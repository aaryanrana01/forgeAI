"""FastAPI backend for the ForgeAI web app.

A thin layer over the same pipeline the CLI runs - no logic is duplicated here:

* runs      - list finished runs and read every artifact a run saved
* jobs      - start a factory build / exam build / retrieval benchmark in a
              background thread and stream its log live (Server-Sent Events)
* chat      - ask any built agent a question; the reply includes the text of the
              passages it cited, so the UI can show its sources
* demos     - the bundled demo briefs, notes and document lists
* uploads   - documents for a custom build
* health    - model backend check (same as `forgeai doctor`)

Run it with `python -m forgeai serve` (it also serves the built frontend).
Only one job runs at a time: a laptop running a local model cannot do two.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from ..config import Budget, Settings
from ..llm import LLM, Meter, default_responder, ping

ROOT = Path(__file__).resolve().parent.parent.parent
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$")


def runs_dir() -> Path:
    return Path(os.getenv("FORGE_RUNS_DIR", str(ROOT / "runs"))).resolve()


def demos_dir() -> Path:
    return Path(os.getenv("FORGE_DEMOS_DIR", str(ROOT / "demos"))).resolve()


def _read_json(path: Path, default: Any = None) -> Any:
    try:
        return json.loads(path.read_text())
    except (OSError, json.JSONDecodeError):
        return default


def _read_text(path: Path) -> str | None:
    try:
        return path.read_text()
    except OSError:
        return None


def _run_path(name: str) -> Path:
    if not NAME_RE.match(name):
        raise HTTPException(400, "invalid run name")
    p = (runs_dir() / name).resolve()
    if p.parent != runs_dir() or not p.is_dir():
        raise HTTPException(404, f"no run called {name!r}")
    return p


# ------------------------------------------------------------------ run reading
def run_summary(p: Path) -> dict | None:
    """One row of the runs ledger, or None if the folder is not a run."""
    meta = _read_json(p / "run_meta.json", {}) or {}
    has_report, has_exam = (p / "REPORT.md").exists(), (p / "EXAM.md").exists()
    if not (has_report or has_exam):
        return None
    req = _read_json(p / "02_requirements/requirements.json", {}) or {}
    cards = _read_json(p / "05_iterations/scorecards.json", []) or []
    es = _read_json(p / "04_evals/eval_set.json", {}) or {}
    if (p / "agent_definition.json").exists():
        kind = "agent"
    elif meta.get("mode") == "exam_only" and (p / "04_evals/eval_set.json").exists():
        kind = "exam"
    else:
        kind = "stopped"
    best = None
    if cards:
        shipped = meta.get("final_version")
        best = next((c for c in cards if c.get("definition_version") == shipped and "reverted" not in c.get("label", "")),
                    cards[0])
    settings = meta.get("settings", {}) or {}
    return {
        "name": p.name, "kind": kind, "agent_name": req.get("agent_name") or p.name,
        "scope": req.get("scope", ""), "started": meta.get("started"), "finished": meta.get("finished"),
        "model": settings.get("model"), "embed_model": settings.get("embed_model"),
        "pass_rate": best.get("pass_rate") if best else None, "ci95": best.get("ci95") if best else None,
        "dev_pass_rate": best.get("dev_pass_rate") if best else None,
        "holdout_pass_rate": best.get("holdout_pass_rate") if best else None,
        "n_cases": (best or {}).get("n_cases") or len(es.get("cases", [])),
        "has_retrieval_eval": (p / "retrieval_eval/retrieval_eval.json").exists(),
        "stop_reason": meta.get("stop_reason") or meta.get("halted"),
    }


def run_detail(p: Path) -> dict:
    s = run_summary(p) or {"name": p.name, "kind": "stopped"}
    files = {
        "meta": "run_meta.json", "inventory": "00_inputs/inventory.json", "questions": "01_intake/questions.json",
        "transcript": "01_intake/transcript.json", "requirements": "02_requirements/requirements.json",
        "groundability": "02_requirements/groundability.json", "tools": "03_agent/tool_selection.json",
        "tournament": "03_agent/tournament.json", "eval_set": "04_evals/eval_set.json",
        "dropped": "04_evals/dropped_cases.json", "calibration": "04_evals/judge_calibration.json",
        "scorecards": "05_iterations/scorecards.json", "iterations": "05_iterations/iteration_log.json",
        "results": "05_iterations/final_results.json", "agent": "agent_definition.json",
        "retrieval_eval": "retrieval_eval/retrieval_eval.json",
    }
    out = {"summary": s, **{k: _read_json(p / v) for k, v in files.items()}}
    if out["dropped"] is not None:  # the full list can be long; the UI only needs counts and a sample
        dropped = out["dropped"]
        reasons: dict[str, int] = {}
        for d in dropped:
            key = d.get("reason", "")[:80]
            reasons[key] = reasons.get(key, 0) + 1
        out["dropped"] = {"n": len(dropped), "reasons": sorted(reasons.items(), key=lambda x: -x[1])[:10]}
    out["brief"] = _read_text(p / "00_inputs/brief.md")
    out["report_md"] = _read_text(p / "REPORT.md") or _read_text(p / "EXAM.md")
    out["retrieval_md"] = _read_text(p / "retrieval_eval/RETRIEVAL_EVAL.md")
    return out


# ------------------------------------------------------------------------- jobs
class Job:
    def __init__(self, kind: str, label: str, out_dir: str | None):
        self.id = uuid.uuid4().hex[:12]
        self.kind, self.label, self.out_dir = kind, label, out_dir
        self.status = "running"          # running | done | failed | stopped
        self.lines: list[str] = []
        self.stages: list[str] = []
        self.result: dict | None = None
        self.error: str | None = None
        self.started = time.time()

    def log(self, msg: str) -> None:
        for line in str(msg).splitlines() or [""]:
            m = re.match(r"^━━ (.+?) ━━$", line.strip())
            if m:
                self.stages.append(m.group(1))
            self.lines.append(line)

    def public(self, since: int = 0) -> dict:
        return {"id": self.id, "kind": self.kind, "label": self.label, "status": self.status,
                "out_dir": self.out_dir, "run_name": Path(self.out_dir).name if self.out_dir else None,
                "stages": self.stages, "lines": self.lines[since:], "n_lines": len(self.lines),
                "result": self.result, "error": self.error, "elapsed_s": round(time.time() - self.started, 1)}


JOBS: dict[str, Job] = {}
_JOB_LOCK = threading.Lock()


def _start_job(kind: str, label: str, out_dir: str | None, fn) -> Job:
    with _JOB_LOCK:
        busy = next((j for j in JOBS.values() if j.status == "running"), None)
        if busy:
            raise HTTPException(409, f"another job is running ({busy.label}). Wait for it to finish.")
        job = Job(kind, label, out_dir)
        JOBS[job.id] = job

    def target():
        try:
            res = fn(job)
            job.result = res if isinstance(res, dict) else {"value": res}
            job.status = "stopped" if isinstance(res, dict) and res.get("halted") else "done"
        except Exception as e:  # noqa: BLE001 - surfaced to the UI, never a silent failure
            job.error = f"{type(e).__name__}: {e}"
            job.log(f"✗ {job.error}")
            job.status = "failed"

    threading.Thread(target=target, daemon=True).start()
    return job


# ---------------------------------------------------------------------- schemas
class BuildRequest(BaseModel):
    brief: str = Field(min_length=10)
    demo: str | None = None              # a folder in demos/ ...
    upload_id: str | None = None         # ... or documents uploaded through /api/uploads
    run_name: str = Field(min_length=1, max_length=80)
    intake_mode: str = "notes"           # notes | answers | unattended
    notes: str = ""
    answers: list[dict] = []             # [{question, answer, default_assumption}] when intake_mode == "answers"
    n_candidates: int = Field(3, ge=1, le=3)
    max_iterations: int = Field(3, ge=0, le=3)
    tournament_cases: int = Field(12, ge=4, le=30)
    max_minutes: float = Field(240, ge=1, le=480)
    exam_only: bool = False
    n_questions: int | None = Field(None, ge=10, le=400)
    force: bool = False


class QuestionsRequest(BaseModel):
    brief: str = Field(min_length=10)
    demo: str | None = None
    upload_id: str | None = None


class ChatRequest(BaseModel):
    run: str
    question: str = Field(min_length=1, max_length=2000)
    history: list[dict] = []


class RetrievalEvalRequest(BaseModel):
    run: str
    embed_model: str = ""
    rerank_model: str = ""


# -------------------------------------------------------------------------- app
def create_app() -> FastAPI:
    app = FastAPI(title="ForgeAI API", version="1.0")
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                       allow_methods=["*"], allow_headers=["*"])
    uploads: dict[str, Path] = {}
    runtimes: dict[str, Any] = {}

    def docs_for(demo: str | None, upload_id: str | None) -> Path:
        if upload_id:
            if upload_id not in uploads:
                raise HTTPException(404, "upload not found - upload the documents again")
            return uploads[upload_id]
        if demo:
            if not NAME_RE.match(demo) or not (demos_dir() / demo / "docs").is_dir():
                raise HTTPException(404, f"no demo called {demo!r}")
            return demos_dir() / demo / "docs"
        raise HTTPException(400, "choose a demo or upload documents")

    # ---------------------------------------------------------------- health
    @app.get("/api/health")
    def health() -> dict:
        s = Settings()
        ok, msg = ping(s)
        return {"ok": ok, "message": msg, "settings": s.describe()}

    # ----------------------------------------------------------------- demos
    @app.get("/api/demos")
    def demos() -> list[dict]:
        out = []
        for d in sorted(demos_dir().iterdir()) if demos_dir().exists() else []:
            if not (d / "brief.md").exists():
                continue
            docs = sorted(x.name for x in (d / "docs").iterdir()) if (d / "docs").is_dir() else []
            out.append({"name": d.name, "brief": (d / "brief.md").read_text().strip(),
                        "notes": _read_text(d / "requester_notes.md") or "", "docs": docs})
        return out

    # ------------------------------------------------------------------ runs
    @app.get("/api/runs")
    def runs() -> list[dict]:
        rows = [run_summary(p) for p in sorted(runs_dir().iterdir()) if p.is_dir()] if runs_dir().exists() else []
        rows = [r for r in rows if r]
        return sorted(rows, key=lambda r: r.get("finished") or r.get("started") or "", reverse=True)

    @app.get("/api/runs/{name}")
    def run(name: str) -> dict:
        return run_detail(_run_path(name))

    # --------------------------------------------------------------- uploads
    @app.post("/api/uploads")
    async def upload(files: list[UploadFile] = File(...)) -> dict:
        allowed = {".pdf", ".txt", ".md", ".csv", ".docx", ".json"}
        d = Path(tempfile.mkdtemp(prefix="forge_upload_"))
        saved = []
        for f in files:
            name = Path(f.filename or "").name
            if not name or Path(name).suffix.lower() not in allowed:
                continue
            (d / name).write_bytes(await f.read())
            saved.append(name)
        if not saved:
            shutil.rmtree(d, ignore_errors=True)
            raise HTTPException(400, "no supported files (PDF, TXT, MD, CSV, DOCX, JSON)")
        uid = uuid.uuid4().hex[:12]
        uploads[uid] = d
        return {"upload_id": uid, "files": saved}

    # ---------------------------------------------------------- intake questions
    @app.post("/api/intake/questions")
    def intake_questions(req: QuestionsRequest) -> dict:
        from ..docs.loader import inventory, load_folder
        from ..pipeline import make_context
        from ..stages.intake import generate_questions
        s = Settings()
        ctx = make_context(Path(tempfile.mkdtemp(prefix="forge_intake_")), s, Budget())
        ql = generate_questions(ctx, req.brief, inventory(load_folder(docs_for(req.demo, req.upload_id))))
        return {"questions": [q.model_dump() for q in ql.questions]}

    # ----------------------------------------------------------------- build
    @app.post("/api/build")
    def build(req: BuildRequest) -> dict:
        from ..pipeline import build_exam, run_factory
        from ..schemas import QAPair
        if not NAME_RE.match(req.run_name):
            raise HTTPException(400, "run name: letters, numbers, dot, dash and underscore only")
        docs = docs_for(req.demo, req.upload_id)
        out = runs_dir() / req.run_name
        brief_file = Path(tempfile.mkdtemp(prefix="forge_brief_")) / "brief.md"
        brief_file.write_text(req.brief)
        settings, budget = Settings(), Budget(max_seconds=int(req.max_minutes * 60))
        preset = None
        mode = {"notes": "notes", "unattended": "unattended", "answers": "unattended"}.get(req.intake_mode)
        if mode is None:
            raise HTTPException(400, "intake_mode must be notes, answers or unattended")
        if req.intake_mode == "answers":
            preset = [QAPair(question=a.get("question", ""),
                             answer=(a.get("answer") or "").strip() or a.get("default_assumption")
                             or "No preference stated.",
                             source="requester" if (a.get("answer") or "").strip() else "default_assumption")
                      for a in req.answers]

        def work(job: Job):
            if req.exam_only:
                return build_exam(brief_file, docs, out, settings=settings, budget=budget, intake_mode=mode,
                                  requester_notes=req.notes, n_questions=req.n_questions, force=req.force,
                                  log_fn=job.log)
            return run_factory(brief_file, docs, out, settings=settings, budget=budget, intake_mode=mode,
                               requester_notes=req.notes, preset_qa=preset, n_candidates=req.n_candidates,
                               tournament_cases=req.tournament_cases, max_iterations=req.max_iterations,
                               force=req.force, log_fn=job.log)

        job = _start_job("exam" if req.exam_only else "build", req.run_name, str(out), work)
        runtimes.pop(req.run_name, None)
        return job.public()

    # ---------------------------------------------------- retrieval benchmark
    @app.post("/api/retrieval-eval")
    def retrieval_eval(req: RetrievalEvalRequest) -> dict:
        from ..stages.retrieval_eval import evaluate_retrieval
        p = _run_path(req.run)
        if not (p / "04_evals/eval_set.json").exists():
            raise HTTPException(400, "this run has no exam to benchmark")
        s = Settings()
        s.embed_model, s.rerank_model = req.embed_model.strip(), req.rerank_model.strip()

        def work(job: Job):
            job.log(f"Measuring search on {p.name}: BM25" + (f", hybrid ({s.embed_model})" if s.embed_model else "")
                    + (f", reranker ({s.rerank_model})" if s.rerank_model else ""))
            res = evaluate_retrieval(p, s)
            for v in res["variants"]:
                job.log(f"  {v['variant']}: " + (v["error"] if "error" in v else
                                                 f"{v['hits_at_k']}/{v['n']} hits @{res['top_k']}"))
            return {"run": p.name, "variants": res["variants"]}

        return _start_job("retrieval", f"search benchmark - {p.name}", str(p), work).public()

    # ------------------------------------------------------------------ jobs
    @app.get("/api/jobs")
    def jobs() -> list[dict]:
        return [j.public(since=len(j.lines)) for j in sorted(JOBS.values(), key=lambda j: -j.started)][:20]

    @app.get("/api/jobs/{job_id}")
    def job(job_id: str, since: int = 0) -> dict:
        if job_id not in JOBS:
            raise HTTPException(404, "job not found (the server may have restarted)")
        return JOBS[job_id].public(since=max(0, since))

    @app.get("/api/jobs/{job_id}/events")
    def job_events(job_id: str):
        if job_id not in JOBS:
            raise HTTPException(404, "job not found")
        j = JOBS[job_id]

        def stream():
            sent = 0
            while True:
                lines, status = j.lines[sent:], j.status
                if lines:
                    sent += len(lines)
                    yield f"data: {json.dumps({'lines': lines, 'stages': j.stages, 'status': status})}\n\n"
                if status != "running" and sent >= len(j.lines):
                    yield f"event: end\ndata: {json.dumps(j.public(since=sent))}\n\n"
                    return
                time.sleep(0.5)

        return StreamingResponse(stream(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    # ------------------------------------------------------------------ chat
    @app.post("/api/chat")
    def chat(req: ChatRequest) -> dict:
        from ..runtime.agent import AgentRuntime, load_definition
        p = _run_path(req.run)
        if not (p / "agent_definition.json").exists():
            raise HTTPException(400, "this run has no agent to chat with")
        if req.run not in runtimes:
            s = Settings()
            d, kdir = load_definition(p / "agent_definition.json")
            llm = LLM(s, Meter(Budget()), responder=default_responder(s))
            runtimes[req.run] = AgentRuntime(d, kdir, llm, embed_model=s.embed_model)
        rt = runtimes[req.run]
        history = [{"role": h.get("role"), "content": h.get("content", "")} for h in req.history
                   if h.get("role") in ("user", "assistant")]
        r = rt.answer(req.question, history=history)
        by_id = rt.retriever.by_id
        out = r.to_dict()
        out["sources"] = [{"id": cid, "doc": by_id[cid].doc_id, "text": by_id[cid].text}
                          for cid in r.citations if cid in by_id]
        out["search_fallback"] = bool(getattr(rt.retriever, "degraded", False))
        return out

    # ------------------------------------------------- built frontend (optional)
    dist = Path(os.getenv("FORGE_WEB_DIST", str(ROOT / "web/dist")))
    if (dist / "index.html").exists():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

        @app.get("/{path:path}", include_in_schema=False)
        def spa(path: str):
            if path.startswith("api/") or path == "api":  # unknown API address: a real 404, not the web page
                raise HTTPException(404, "no such API endpoint")
            f = (dist / path).resolve()
            if path and f.is_file() and dist.resolve() in f.parents:
                return FileResponse(f)
            return FileResponse(dist / "index.html")  # client-side routes

    return app


app = create_app()
