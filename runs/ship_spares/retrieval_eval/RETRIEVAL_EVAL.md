# Retrieval evaluation - SpareFinder

The same 12 questions from the run's frozen exam, searched with each method. Only questions the agent should answer from the documents count (refusal and tool questions have no passage to find).

A **hit** means every expected source document is retrieved and at least half of the question's key facts appear in the retrieved passages (the same rule as the run report). The agent reads the top 6 passages; hit@3 checks only the top 3, so it shows ranking quality. Chunking is the shipped agent's (120 words); query expansion is off for every method.

| Search method | Hit rate @6 | Hit rate @3 | Dev @6 | Holdout @6 |
|---|---|---|---|---|
| BM25 | 92% (11/12) | 92% (11/12) | 90% | 100% |
| Hybrid (BM25 + bge-m3) | 92% (11/12) | 92% (11/12) | 90% | 100% |
| BM25 + reranker | 83% (10/12) | 83% (10/12) | 80% | 100% |
| Hybrid + reranker | 92% (11/12) | 92% (11/12) | 90% | 100% |

## Changes compared with BM25

- **Hybrid (BM25 + bge-m3)**: fixed none; broke none.
- **BM25 + reranker**: fixed none; broke x-09.
- **Hybrid + reranker**: fixed amb-19; broke x-09.

## Per question

| Case | Category | Split | BM25 | Hybrid (BM25 + bge-m3) | BM25 + reranker | Hybrid + reranker |
|---|---|---|---|---|---|---|
| ans-01 | answerable | holdout | ✓ | ✓ | ✓ | ✓ |
| ans-02 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-03 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-04 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-05 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-06 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-07 | answerable | holdout | ✓ | ✓ | ✓ | ✓ |
| ans-08 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| x-09 | cross_doc | dev | ✓ | ✓ | ✗ | ✗ |
| amb-19 | edge_ambiguous | dev | ✗ | ✗ | ✗ | ✓ |
| amb-20 | edge_ambiguous | dev | ✓ | ✓ | ✓ | ✓ |
| amb-21 | edge_ambiguous | dev | ✓ | ✓ | ✓ | ✓ |

With 12 questions, one question is 8 percentage points: treat small differences as noise.
