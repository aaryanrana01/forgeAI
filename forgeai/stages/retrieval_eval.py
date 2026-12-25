"""Retrieval evaluation: does hybrid search or a reranker find the right passages
more often than BM25, on the same exam?

No answering model is involved, so it is fast, free and repeatable. It reuses a
finished run's frozen exam (04_evals/eval_set.json), its knowledge folder and
its shipped agent's chunking settings (or, for an exam built with `make-exam`,
the chunking the agent generator would choose), then scores each search variant with the
same retrieval-hit rule the report uses:

    hit = every expected source document is retrieved
          AND at least half of the question's key facts appear in the retrieved passages

Only questions the agent should answer from documents are scored (refusal and
tool questions have no passage to find). Query expansion is switched off for all
variants because it needs the chat model.
"""

from __future__ import annotations

import datetime as dt
import json
import math
from pathlib import Path

from ..config import Settings
from ..docs.loader import load_folder
from ..llm import LLM, Meter
from ..retrieval.index import Retriever
from ..runtime.agent import load_definition
from ..schemas import EvalCase, EvalSet, RetrievalConfig
from .generator import initial_retrieval
from .judge import resolve_fact_present


def is_hit(case: EvalCase, chunks, today: dt.date) -> bool:
    """The report's retrieval-hit rule (Judge.score), for one list of retrieved chunks."""
    docs = {c.doc_id for c in chunks}
    if not all(s in docs for s in case.expected_sources):
        return False
    text = " ".join(c.text for c in chunks)
    found = sum(1 for f in case.key_facts if resolve_fact_present(f, text, today))
    return found >= math.ceil(len(case.key_facts) / 2)


def _variants(base: RetrievalConfig, settings: Settings) -> list[tuple[str, RetrievalConfig]]:
    out = [("BM25", base)]
    emb, rr = settings.embed_model, settings.rerank_model
    if emb:
        out.append((f"Hybrid (BM25 + {emb})", base.model_copy(update={"mode": "hybrid", "embed_model": emb})))
    if rr:
        out.append((f"BM25 + reranker", base.model_copy(update={"rerank_model": rr,
                                                                "rerank_depth": settings.rerank_depth})))
    if emb and rr:
        out.append((f"Hybrid + reranker", base.model_copy(update={
            "mode": "hybrid", "embed_model": emb, "rerank_model": rr, "rerank_depth": settings.rerank_depth})))
    return out


def evaluate_retrieval(run_dir: str | Path, settings: Settings | None = None,
                       out_dir: str | Path | None = None, today: dt.date | None = None) -> dict:
    settings = settings or Settings()
    today = today or dt.date.today()
    run = Path(run_dir)
    es = EvalSet.model_validate_json((run / "04_evals/eval_set.json").read_text())
    if (run / "agent_definition.json").exists():   # a full factory run: use the shipped agent's chunking
        d, kdir = load_definition(run / "agent_definition.json")
        docs, name, retrieval = load_folder(kdir), d.name, d.retrieval
        chunking = "the shipped agent's"
    else:                                          # an exam from `make-exam`: no agent was built
        docs = load_folder(run / "knowledge")
        req = json.loads((run / "02_requirements/requirements.json").read_text())
        name, retrieval = req.get("agent_name", run.name), initial_retrieval(docs, "")
        chunking = "the agent generator's default"
    cases = [c for c in es.cases if not c.should_refuse and c.category != "tool"]
    base = retrieval.model_copy(update={"mode": "bm25", "embed_model": "", "rerank_model": "",
                                        "query_expansion": False})
    k = base.top_k
    llm = LLM(settings, Meter()) if settings.embed_model else None

    rows, per_case = [], {c.id: {"category": c.category, "split": c.split} for c in cases}
    for name, cfg in _variants(base, settings):
        r = Retriever(docs, cfg, llm=llm, cache_dir=settings.cache_dir)
        if cfg.mode == "hybrid" and r.degraded:
            rows.append({"variant": name, "error": "embeddings unavailable - run `python -m forgeai doctor`"})
            continue
        hits_k, hits_3 = set(), set()
        for c in cases:
            got = [ch for ch, _ in r.search(c.question)]
            if is_hit(c, got, today):
                hits_k.add(c.id)
            if is_hit(c, got[:3], today):
                hits_3.add(c.id)
        if r.rerank_degraded:
            rows.append({"variant": name, "error": "reranker unavailable - run `python -m forgeai doctor`"})
            continue
        dev = [c for c in cases if c.split == "dev"]
        hold = [c for c in cases if c.split == "holdout"]
        rows.append({
            "variant": name, "n": len(cases),
            "hit_at_k": len(hits_k) / len(cases) if cases else 0.0, "hits_at_k": len(hits_k),
            "hit_at_3": len(hits_3) / len(cases) if cases else 0.0, "hits_at_3": len(hits_3),
            "dev": (sum(c.id in hits_k for c in dev) / len(dev)) if dev else None,
            "holdout": (sum(c.id in hits_k for c in hold) / len(hold)) if hold else None,
            "hit_ids": sorted(hits_k),
        })
        for c in cases:
            per_case[c.id][name] = c.id in hits_k

    result = {"agent": name, "run": str(run), "top_k": k, "n_cases": len(cases), "n_docs": len(docs),
              "chunk_size": base.chunk_size, "chunking": chunking, "settings": settings.describe(), "variants": rows,
              "per_case": per_case, "date": today.isoformat()}
    out = Path(out_dir or run / "retrieval_eval")
    out.mkdir(parents=True, exist_ok=True)
    (out / "retrieval_eval.json").write_text(json.dumps(result, indent=2))
    (out / "RETRIEVAL_EVAL.md").write_text(to_markdown(result))
    result["out_dir"] = str(out)
    return result


def _pct(x) -> str:
    return "-" if x is None else f"{x * 100:.0f}%"


def to_markdown(res: dict) -> str:
    k, n = res["top_k"], res["n_cases"]
    md = [f"# Retrieval evaluation - {res['agent']}", "",
          f"The same {n} questions from the run's frozen exam over {res.get('n_docs', '?')} documents, searched with "
          f"each method. Only questions the agent "
          f"should answer from the documents count (refusal and tool questions have no passage to find).", "",
          f"A **hit** means every expected source document is retrieved and at least half of the question's key "
          f"facts appear in the retrieved passages (the same rule as the run report). The agent reads the top "
          f"{k} passages; hit@3 checks only the top 3, so it shows ranking quality. Chunking is "
          f"{res.get('chunking', 'the shipped agent' + chr(39) + 's')} ({res['chunk_size']} words); query expansion is "
          f"off for every method.", "",
          f"| Search method | Hit rate @{k} | Hit rate @3 | Dev @{k} | Holdout @{k} |",
          "|---|---|---|---|---|"]
    ok = [v for v in res["variants"] if "error" not in v]
    for v in res["variants"]:
        if "error" in v:
            md.append(f"| {v['variant']} | not run: {v['error']} | | | |")
        else:
            md.append(f"| {v['variant']} | {_pct(v['hit_at_k'])} ({v['hits_at_k']}/{v['n']}) | "
                      f"{_pct(v['hit_at_3'])} ({v['hits_at_3']}/{v['n']}) | {_pct(v['dev'])} | {_pct(v['holdout'])} |")
    md.append("")
    if len(ok) > 1:
        base = set(ok[0]["hit_ids"])
        md += ["## Changes compared with BM25", ""]
        for v in ok[1:]:
            fixed = sorted(set(v["hit_ids"]) - base)
            broke = sorted(base - set(v["hit_ids"]))
            md.append(f"- **{v['variant']}**: fixed {', '.join(fixed) or 'none'}; broke {', '.join(broke) or 'none'}.")
        md.append("")
    if ok:
        names = [v["variant"] for v in ok]
        md += ["## Per question", "", "| Case | Category | Split | " + " | ".join(names) + " |",
               "|---|---|---|" + "---|" * len(names)]
        for cid, row in res["per_case"].items():
            md.append(f"| {cid} | {row['category']} | {row['split']} | "
                      + " | ".join("✓" if row.get(nm) else "✗" for nm in names) + " |")
        md.append("")
    md += [f"With {n} questions, one question is {100 / n:.0f} percentage points: treat small differences as "
           "noise." if n else "", ""]
    return "\n".join(md)
