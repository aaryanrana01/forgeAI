"""The web app's API, driven with the scripted fake model (no network, no real model)."""

import shutil
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture()
def client(monkeypatch, tmp_path):
    runs = tmp_path / "runs"
    runs.mkdir()
    for name in ("hr_policy", "ship_spares"):  # copies, so tests never touch the committed runs
        shutil.copytree(ROOT / "runs" / name, runs / name)
    monkeypatch.setenv("FORGE_BACKEND", "fake")
    monkeypatch.setenv("FORGE_CACHE_DIR", str(tmp_path / "cache"))
    monkeypatch.setenv("FORGE_RUNS_DIR", str(runs))
    from forgeai.api import server
    server.JOBS.clear()
    return TestClient(server.create_app())


def _wait(client, job_id, timeout=120):
    t0 = time.time()
    while time.time() - t0 < timeout:
        j = client.get(f"/api/jobs/{job_id}").json()
        if j["status"] != "running":
            return j
        time.sleep(0.2)
    raise AssertionError("job did not finish")


def test_runs_ledger_reads_the_committed_runs(client):
    rows = {r["name"]: r for r in client.get("/api/runs").json()}
    hr = rows["hr_policy"]
    assert hr["kind"] == "agent" and hr["n_cases"] == 21
    assert abs(hr["pass_rate"] - 0.714) < 0.001 and hr["ci95"] == [0.5, 0.862]
    assert rows["ship_spares"]["agent_name"]


def test_run_detail_has_every_artifact_the_ui_shows(client):
    d = client.get("/api/runs/hr_policy").json()
    for key in ("requirements", "groundability", "tools", "tournament", "eval_set", "calibration",
                "scorecards", "iterations", "results", "agent", "report_md", "brief"):
        assert d[key], key
    assert len(d["results"]) == 21 and d["dropped"]["n"] >= 1


def test_run_names_cannot_escape_the_runs_folder(client):
    assert client.get("/api/runs/..%2F..%2Fetc").status_code in (400, 404)
    assert client.get("/api/runs/not_a_run").status_code == 404
    assert client.get("/api/nothing/here").status_code == 404


def test_job_events_stream_ends_with_the_final_job(client):
    from forgeai.api import server
    j = server.Job("build", "done-job", None)
    j.log("\n━━ 0. Inputs ━━")
    j.status = "done"
    server.JOBS[j.id] = j
    body = client.get(f"/api/jobs/{j.id}/events").text
    assert "0. Inputs" in body and "event: end" in body


def test_chat_answers_and_returns_the_cited_passages(client):
    r = client.post("/api/chat", json={"run": "hr_policy", "question": "How many days of sick leave do I get?"})
    assert r.status_code == 200
    body = r.json()
    for key in ("answer", "citations", "refused", "retrieved_ids", "sources", "contract_valid"):
        assert key in body
    assert all(s["text"] and s["doc"] for s in body["sources"])


def test_demos_list_the_bundled_briefs(client):
    names = {d["name"] for d in client.get("/api/demos").json()}
    assert {"hr_policy", "ship_spares", "maritime_safety"} <= names


def test_build_job_runs_the_factory_and_streams_its_stages(client):
    demo = next(d for d in client.get("/api/demos").json() if d["name"] == "hr_policy")
    r = client.post("/api/build", json={"brief": demo["brief"], "demo": "hr_policy", "run_name": "web_test",
                                        "intake_mode": "notes", "notes": demo["notes"], "n_candidates": 1,
                                        "max_iterations": 0})
    assert r.status_code == 200, r.text
    job = _wait(client, r.json()["id"])
    assert job["status"] == "done", job
    assert job["stages"][0] == "0. Inputs" and any(s.startswith("9. Report") for s in job["stages"])
    assert "web_test" in {x["name"] for x in client.get("/api/runs").json()}


def test_only_one_job_at_a_time(client, monkeypatch):
    from forgeai.api import server
    blocker = server.Job("build", "busy", None)
    server.JOBS[blocker.id] = blocker  # status "running"
    demo = next(d for d in client.get("/api/demos").json() if d["name"] == "hr_policy")
    r = client.post("/api/build", json={"brief": demo["brief"], "demo": "hr_policy", "run_name": "second"})
    assert r.status_code == 409 and "another job is running" in r.json()["detail"]


def test_exam_only_build_and_retrieval_benchmark_jobs(client):
    demo = next(d for d in client.get("/api/demos").json() if d["name"] == "hr_policy")
    r = client.post("/api/build", json={"brief": demo["brief"], "demo": "hr_policy", "run_name": "exam_test",
                                        "notes": demo["notes"], "exam_only": True, "n_questions": 30})
    job = _wait(client, r.json()["id"])
    assert job["status"] == "done", job
    row = next(x for x in client.get("/api/runs").json() if x["name"] == "exam_test")
    assert row["kind"] == "exam"
    r = client.post("/api/retrieval-eval", json={"run": "exam_test"})
    job = _wait(client, r.json()["id"])
    assert job["status"] == "done" and job["result"]["variants"][0]["variant"] == "BM25"
    assert client.get("/api/runs/exam_test").json()["retrieval_eval"]


def test_uploads_accept_documents_only(client):
    r = client.post("/api/uploads", files=[("files", ("notes.txt", b"Annual leave is 21 days.", "text/plain")),
                                           ("files", ("evil.exe", b"MZ", "application/octet-stream"))])
    assert r.status_code == 200 and r.json()["files"] == ["notes.txt"]
    bad = client.post("/api/uploads", files=[("files", ("x.exe", b"MZ", "application/octet-stream"))])
    assert bad.status_code == 400
