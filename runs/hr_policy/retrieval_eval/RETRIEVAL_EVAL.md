# Retrieval evaluation - HRPolicyAssistant

The same 14 questions from the run's frozen exam, searched with each method. Only questions the agent should answer from the documents count (refusal and tool questions have no passage to find).

A **hit** means every expected source document is retrieved and at least half of the question's key facts appear in the retrieved passages (the same rule as the run report). The agent reads the top 5 passages; hit@3 checks only the top 3, so it shows ranking quality. Chunking is the shipped agent's (120 words); query expansion is off for every method.

| Search method | Hit rate @5 | Hit rate @3 | Dev @5 | Holdout @5 |
|---|---|---|---|---|
| BM25 | 93% (13/14) | 93% (13/14) | 90% | 100% |
| Hybrid (BM25 + bge-m3) | 100% (14/14) | 100% (14/14) | 100% | 100% |
| BM25 + reranker | 100% (14/14) | 100% (14/14) | 100% | 100% |
| Hybrid + reranker | 100% (14/14) | 100% (14/14) | 100% | 100% |

## Changes compared with BM25

- **Hybrid (BM25 + bge-m3)**: fixed amb-17; broke none.
- **BM25 + reranker**: fixed amb-17; broke none.
- **Hybrid + reranker**: fixed amb-17; broke none.

## Per question

| Case | Category | Split | BM25 | Hybrid (BM25 + bge-m3) | BM25 + reranker | Hybrid + reranker |
|---|---|---|---|---|---|---|
| ans-01 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-02 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-03 | answerable | holdout | ✓ | ✓ | ✓ | ✓ |
| ans-04 | answerable | holdout | ✓ | ✓ | ✓ | ✓ |
| ans-05 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-06 | answerable | holdout | ✓ | ✓ | ✓ | ✓ |
| ans-07 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-08 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-09 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| ans-10 | answerable | dev | ✓ | ✓ | ✓ | ✓ |
| x-11 | cross_doc | dev | ✓ | ✓ | ✓ | ✓ |
| amb-17 | edge_ambiguous | dev | ✗ | ✓ | ✓ | ✓ |
| amb-18 | edge_ambiguous | holdout | ✓ | ✓ | ✓ | ✓ |
| amb-19 | edge_ambiguous | dev | ✓ | ✓ | ✓ | ✓ |

With 14 questions, one question is 7 percentage points: treat small differences as noise.
