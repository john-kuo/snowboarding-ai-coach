# Retrieval eval

- Date: 2026-12-17T08:40:30.672Z
- Embedder: `local:multilingual-e5-small`
- Queries: 30 (14 EN / 8 JA / 8 ZH), K = 5
- recall@5 = fraction of the expected documents found in the top 5 documents (averaged); MRR = mean reciprocal rank of the first expected document.

| Retriever | recall@5 | MRR | recall@5 EN | recall@5 JA | recall@5 ZH |
|---|---|---|---|---|---|
| vector only | 0.939 | 1.000 | 0.929 | 0.938 | 0.958 |
| full-text only | 0.922 | 0.846 | 0.857 | 1.000 | 0.958 |
| hybrid (RRF) | 0.906 | 0.933 | 0.857 | 0.938 | 0.958 |
| hybrid + safety-first rule | 0.950 | 0.861 | 0.893 | 1.000 | 1.000 |

"hybrid + safety-first rule" adds the forced safety cards on top of the hybrid ranking; the other three rows measure the rankers alone.

## Hybrid misses (no expected document in top 5)

- r14 [en] "how do I get off the chairlift without falling" expected terrain-lift-etiquette, got drill-falling-leaf, drill-toeside-falling-leaf, safety-injury-general, drill-switch-intro, fault-falling-technique
