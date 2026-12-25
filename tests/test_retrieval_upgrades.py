"""Hybrid search, the separate embedding provider and the reranker.

No network and no model downloads: HTTP calls are replaced with fakes and the
reranker uses a registered scoring function."""

import hashlib
import math

import pytest

from forgeai.config import Settings
from forgeai.docs.loader import load_folder
from forgeai.llm import LLM, Meter, ping
from forgeai.retrieval import rerank
from forgeai.retrieval.index import Retriever
from forgeai.schemas import RetrievalConfig
from forgeai.stages.generator import initial_retrieval
from forgeai.textutil import tokens

ROOT = __import__("pathlib").Path(__file__).resolve().parent.parent
HR = ROOT / "demos/hr_policy/docs"


class _Resp:
    def __init__(self, payload, status=200):
        self._payload, self.status_code, self.headers, self.text = payload, status, {}, ""

    def json(self):
        return self._payload

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")


def _bag_vector(text: str, dim: int = 64) -> list[float]:
    """Deterministic stand-in for an embedding: hashed bag of words."""
    v = [0.0] * dim
    for t in tokens(text):
        v[int(hashlib.md5(t.encode()).hexdigest(), 16) % dim] += 1.0
    n = math.sqrt(sum(x * x for x in v)) or 1.0
    return [x / n for x in v]


class _StubLLM:
    """Just enough of LLM for the retriever: settings + embed()."""

    def __init__(self, embed_backend="ollama"):
        self.settings = Settings(backend="ollama", embed_backend=embed_backend)
        self.calls = 0

    def embed(self, texts, model):
        self.calls += 1
        return [_bag_vector(t) for t in texts]


def test_embeddings_use_their_own_provider_while_the_agent_runs_on_groq(monkeypatch):
    # chat on an OpenAI-compatible server (Groq), embeddings from local Ollama
    s = Settings(backend="openai", base_url="https://api.groq.com/openai/v1", model="m",
                 embed_model="bge-m3", embed_backend="ollama")
    seen = {}

    def fake_post(url, json=None, headers=None, timeout=None):
        seen["url"], seen["body"] = url, json
        return _Resp({"embeddings": [[0.1, 0.2]] * len(json["input"])})

    monkeypatch.setattr("forgeai.llm.requests.post", fake_post)
    vecs = LLM(s, Meter()).embed(["a", "b"], "bge-m3")
    assert seen["url"] == "http://localhost:11434/api/embed"
    assert seen["body"] == {"model": "bge-m3", "input": ["a", "b"]}
    assert len(vecs) == 2


def test_openai_compatible_embedding_endpoint_keeps_input_order(monkeypatch):
    s = Settings(backend="openai", model="m", embed_model="text-embedding-3-small", embed_backend="openai",
                 embed_base_url="https://emb.example/v1", embed_api_key="k")
    seen = {}

    def fake_post(url, json=None, headers=None, timeout=None):
        seen["url"], seen["headers"] = url, headers
        # servers may return items out of order; `index` says where each belongs
        return _Resp({"data": [{"index": 1, "embedding": [2.0]}, {"index": 0, "embedding": [1.0]}]})

    monkeypatch.setattr("forgeai.llm.requests.post", fake_post)
    vecs = LLM(s, Meter()).embed(["first", "second"], "text-embedding-3-small")
    assert seen["url"] == "https://emb.example/v1/embeddings"
    assert seen["headers"] == {"Authorization": "Bearer k"}
    assert vecs == [[1.0], [2.0]]


def test_hybrid_search_builds_vectors_and_finds_the_passage(tmp_path):
    docs = load_folder(HR)
    llm = _StubLLM()
    cfg = RetrievalConfig(top_k=3, mode="hybrid", embed_model="stub-embed")
    r = Retriever(docs, cfg, llm=llm, cache_dir=str(tmp_path))
    assert not r.degraded and r.vectors is not None and len(r.vectors) == len(r.chunks)
    hits = r.search("how many days of sick leave do I get")
    assert any("12 days of paid sick leave" in c.text for c, _ in hits)
    # chunk vectors are cached on disk: a second retriever does not embed the documents again
    before = llm.calls
    Retriever(docs, cfg, llm=llm, cache_dir=str(tmp_path))
    assert llm.calls == before


def test_hybrid_without_embeddings_degrades_to_bm25_instead_of_crashing(tmp_path):
    class Broken(_StubLLM):
        def embed(self, texts, model):
            raise RuntimeError("embedding server down")

    docs = load_folder(HR)
    r = Retriever(docs, RetrievalConfig(top_k=3, mode="hybrid", embed_model="x"), llm=Broken(),
                  cache_dir=str(tmp_path))
    assert r.degraded
    assert any("12 days of paid sick leave" in c.text for c, _ in r.search("how many days of sick leave"))


def test_agent_definition_embedding_model_wins_over_the_environment(tmp_path):
    docs = load_folder(HR)
    r = Retriever(docs, RetrievalConfig(mode="hybrid", embed_model="bge-m3"), llm=_StubLLM(),
                  embed_model="nomic-embed-text", cache_dir=str(tmp_path))
    assert r.embed_model == "bge-m3"


def test_reranker_has_the_final_say_on_order(tmp_path):
    # a scorer that prefers passages about sick leave, whatever the question
    rerank.register_scorer("fake-reranker",
                           lambda q, texts: [1.0 if "sick leave" in t else 0.0 for t in texts])
    docs = load_folder(HR)
    cfg = RetrievalConfig(top_k=1, rerank_model="fake-reranker", rerank_depth=30)
    r = Retriever(docs, cfg, cache_dir=str(tmp_path))
    top = r.search("hotel limit per night in Singapore leave")
    assert len(top) == 1 and "sick leave" in top[0][0].text
    assert not r.rerank_degraded


def test_reranker_failure_keeps_the_search_order(tmp_path):
    def broken(q, texts):
        raise RuntimeError("model failed to load")

    rerank.register_scorer("broken-reranker", broken)
    docs = load_folder(HR)
    plain = Retriever(docs, RetrievalConfig(top_k=3), cache_dir=str(tmp_path))
    rr = Retriever(docs, RetrievalConfig(top_k=3, rerank_model="broken-reranker"), cache_dir=str(tmp_path))
    q = "hotel limit per night in Singapore"
    assert [c.chunk_id for c, _ in rr.search(q)] == [c.chunk_id for c, _ in plain.search(q)]
    assert rr.rerank_degraded


def test_no_embedding_or_reranker_means_exactly_the_old_bm25_behaviour(tmp_path):
    docs = load_folder(HR)
    cfg = initial_retrieval(docs, "")
    assert cfg.mode == "bm25" and cfg.embed_model == "" and cfg.rerank_model == ""
    assert cfg.rationale.endswith("mode=bm25 (no embedding model configured)")


def test_generator_records_hybrid_and_reranker_in_the_agent_definition():
    docs = load_folder(HR)
    cfg = initial_retrieval(docs, "bge-m3", "BAAI/bge-reranker-base", 20)
    assert cfg.mode == "hybrid" and cfg.embed_model == "bge-m3"
    assert cfg.rerank_model == "BAAI/bge-reranker-base" and cfg.rerank_depth == 20
    assert "Reciprocal Rank Fusion" in cfg.rationale and "reranker" in cfg.rationale


def test_doctor_reports_a_missing_groq_model(monkeypatch):
    s = Settings(backend="openai", base_url="https://api.groq.com/openai/v1", api_key="k",
                 model="llama-3.3-70b-versatile", judge_model="not-a-real-model")
    monkeypatch.setattr("forgeai.llm.requests.get",
                        lambda url, headers=None, timeout=None: _Resp({"data": [{"id": "llama-3.3-70b-versatile"}]}))
    ok, msg = ping(s)
    assert not ok and "not-a-real-model" in msg


def test_doctor_checks_the_embedding_model_is_pulled(monkeypatch):
    s = Settings(backend="openai", base_url="https://api.groq.com/openai/v1", api_key="k",
                 model="llama-3.3-70b-versatile", embed_model="bge-m3", embed_backend="ollama")

    def fake_get(url, headers=None, timeout=None):
        if url.endswith("/models"):
            return _Resp({"data": [{"id": "llama-3.3-70b-versatile"}]})
        return _Resp({"models": [{"name": "qwen2.5:3b-instruct"}]})  # Ollama has no bge-m3

    monkeypatch.setattr("forgeai.llm.requests.get", fake_get)
    ok, msg = ping(s)
    assert not ok and "ollama pull bge-m3" in msg


@pytest.mark.parametrize("wait", ["3600"])
def test_a_daily_groq_limit_stops_with_a_clear_message_instead_of_hanging(monkeypatch, wait):
    from forgeai.llm import DailyLimitReached, LLMError

    class R429(_Resp):
        def __init__(self):
            super().__init__({}, 429)
            self.headers = {"retry-after": wait}

    monkeypatch.setattr("forgeai.llm.requests.post", lambda *a, **k: R429())
    llm = LLM(Settings(backend="openai", model="llama-3.3-70b-versatile", use_cache=False), Meter())
    with pytest.raises(DailyLimitReached, match="Run the same command again later") as err:
        llm.chat([{"role": "user", "content": "hi"}], task="t")
    # not an LLMError: stages that skip one failed question on LLMError must not swallow a daily limit
    assert not isinstance(err.value, LLMError)


def test_retrieval_eval_bm25_reproduces_the_committed_report(tmp_path):
    """The measurement must agree with the run report: HR retrieval hit 93% (13/14), only amb-17 missed."""
    from forgeai.stages.retrieval_eval import evaluate_retrieval

    res = evaluate_retrieval(ROOT / "runs/hr_policy", Settings(backend="fake", cache_dir=str(tmp_path / "c")),
                             tmp_path / "out")
    bm25 = res["variants"][0]
    assert bm25["variant"] == "BM25" and bm25["n"] == 14 and bm25["hits_at_k"] == 13
    assert "amb-17" not in bm25["hit_ids"]
    assert (tmp_path / "out/RETRIEVAL_EVAL.md").exists()


def test_retrieval_eval_compares_all_four_methods_on_the_same_questions(tmp_path, monkeypatch):
    from forgeai.stages.retrieval_eval import evaluate_retrieval

    monkeypatch.setattr(LLM, "embed", lambda self, texts, model: [_bag_vector(t) for t in texts])
    rerank.register_scorer("fake-rr-eval", lambda q, texts: [len(set(tokens(q)) & set(tokens(t))) for t in texts])
    s = Settings(backend="ollama", embed_model="stub-embed", rerank_model="fake-rr-eval",
                 cache_dir=str(tmp_path / "c"))
    res = evaluate_retrieval(ROOT / "runs/hr_policy", s, tmp_path / "out")
    names = [v["variant"] for v in res["variants"]]
    assert names == ["BM25", "Hybrid (BM25 + stub-embed)", "BM25 + reranker", "Hybrid + reranker"]
    assert all("error" not in v and v["n"] == 14 for v in res["variants"])
    md = (tmp_path / "out/RETRIEVAL_EVAL.md").read_text()
    assert "Changes compared with BM25" in md and "Hybrid + reranker" in md


def test_retrieval_eval_reports_missing_embeddings_instead_of_faking_a_result(tmp_path, monkeypatch):
    from forgeai.stages.retrieval_eval import evaluate_retrieval

    def down(self, texts, model):
        raise RuntimeError("ollama not running")

    monkeypatch.setattr(LLM, "embed", down)
    res = evaluate_retrieval(ROOT / "runs/hr_policy", Settings(backend="ollama", embed_model="bge-m3",
                                                               cache_dir=str(tmp_path / "c")), tmp_path / "out")
    hybrid = res["variants"][1]
    assert "error" in hybrid and "embeddings unavailable" in hybrid["error"]


def test_bigger_exam_plan_scales_every_category_and_keeps_document_questions_exact():
    from forgeai.stages.evalgen import plan_for_size

    p = plan_for_size(120)
    assert p["answerable"] + p["cross_doc"] + p["edge_ambiguous"] == 120
    assert p["cross_doc"] == 18 and p["edge_ambiguous"] == 24 and p["out_of_scope"] == 12
    assert p["tool"] == 0 and plan_for_size(120, has_table=True)["tool"] == 8


def test_reasoning_models_are_asked_for_short_answers(monkeypatch):
    sent = []

    class OK(_Resp):
        def __init__(self):
            super().__init__({"choices": [{"message": {"content": "{}"}}], "usage": {}})

    def fake_post(url, json=None, headers=None, timeout=None):
        sent.append(json)
        return OK()

    monkeypatch.setattr("forgeai.llm.requests.post", fake_post)
    for model in ("qwen/qwen3.8-27b", "openai/gpt-oss-120b", "some-other-model"):
        LLM(Settings(backend="openai", model=model, use_cache=False), Meter()).chat(
            [{"role": "user", "content": "hi"}], task="t", max_tokens=40)
    qwen, oss, other = sent
    assert qwen["reasoning_effort"] == "none"
    assert oss["reasoning_effort"] == "low" and oss["include_reasoning"] is False and oss["max_tokens"] >= 1024
    assert "reasoning_effort" not in other and other["max_tokens"] == 40



def test_wrapped_requester_notes_are_read_as_whole_bullets():
    from forgeai.stages.intake import note_lines

    maritime = note_lines((ROOT / "demos/maritime_safety/requester_notes.md").read_text())
    inspection = next(n for n in maritime if n.startswith("Inspection results"))
    assert inspection.endswith("send people to the fleet safety desk."), inspection
    assert len(maritime) == 5
    hr_text = (ROOT / "demos/hr_policy/requester_notes.md").read_text()
    hr = note_lines(hr_text)
    assert len(hr) == sum(1 for ln in hr_text.splitlines() if ln.strip().startswith("-"))


def test_daily_limit_message_shows_which_limit_and_request_size():
    from forgeai.llm import _limit_detail

    class FakeResponse:
        def json(self):
            return {"error": {"message": (
                "Rate limit reached for model `qwen/qwen3.8-27b` in organization `org_x` service tier `on_demand` "
                "on tokens per day (TPD): Limit 200000, Used 198500, Requested 6200. Please try again in 14m3s.")}}

    assert _limit_detail(FakeResponse()) == " [tokens per day (TPD): Limit 200000, Used 198500, Requested 6200]"

    class NotJson:
        def json(self):
            raise ValueError("no body")

    assert _limit_detail(NotJson()) == ""
