"""Optional cross-encoder reranker.

Hybrid search (BM25 + embeddings) is fast but rough: it scores the question and
each passage separately. A cross-encoder reads the question and one passage
TOGETHER and scores how well that passage answers it, which is slower but far
more precise. So retrieval takes the top `rerank_depth` candidates from hybrid
search and lets the cross-encoder pick the final top_k.

* Uses sentence-transformers (`pip install -r requirements-rerank.txt`); the model
  (e.g. BAAI/bge-reranker-base) downloads once and then runs locally on CPU.
* Scores are cached on disk like every model call, so reruns are repeatable.
* If the library or model is unavailable the retriever falls back to the
  hybrid/BM25 order and records that it degraded - it never crashes a run.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Callable

Scorer = Callable[[str, list[str]], list[float]]

# model name -> scorer, shared across Retriever instances (the optimizer builds
# many retrievers; loading a cross-encoder for each would be slow)
_SCORERS: dict[str, Scorer] = {}


def register_scorer(model: str, scorer: Scorer) -> None:
    """Register a scorer under a model name (used by tests to avoid downloads)."""
    _SCORERS[model] = scorer


def _load(model: str) -> Scorer:
    if model in _SCORERS:
        return _SCORERS[model]
    from sentence_transformers import CrossEncoder  # optional dependency

    ce = CrossEncoder(model, max_length=512)

    def score(query: str, texts: list[str]) -> list[float]:
        return [float(x) for x in ce.predict([(query, t) for t in texts], batch_size=16)]

    _SCORERS[model] = score
    return score


class Reranker:
    def __init__(self, model: str, cache_dir: str | Path = ".forge_cache"):
        self.model = model
        self.cache_dir = Path(cache_dir)

    def scores(self, query: str, texts: list[str]) -> list[float]:
        key = hashlib.sha256((self.model + "\x01" + query + "\x00" + "\x00".join(texts)).encode()).hexdigest()[:24]
        f = self.cache_dir / f"rerank_{key}.json"
        if f.exists():
            return json.loads(f.read_text())
        out = _load(self.model)(query, texts)
        if len(out) != len(texts):
            raise RuntimeError(f"reranker returned {len(out)} scores for {len(texts)} passages")
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps(out))
        return out
