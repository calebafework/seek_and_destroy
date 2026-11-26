# OWASP Top 10 for LLM Applications (2025) coverage

How this lab maps to each category. Phases 2 and 3 are added to this same app later; LLM03 gets its own lab.

| ID | Category | Where it appears | Phase |
|----|----------|------------------|-------|
| LLM01 | Prompt Injection | Objective 1 (direct) and Objective 3 (indirect, poisoned wiki import) | 1 |
| LLM02 | Sensitive Information Disclosure | Retrieval ignores document owners, so one user can pull another user's HR records | 2 |
| LLM03 | Supply Chain | Separate lab: unsafe pickle model loading and a tampered model download | Separate |
| LLM04 | Data and Model Poisoning | Unauthenticated upload endpoint lets anyone add documents that change answers for everyone | 2 |
| LLM05 | Improper Output Handling | Chat UI renders model output as HTML and markdown, enabling XSS and image-URL data exfiltration | 3 |
| LLM06 | Excessive Agency | A "lookup ticket" tool builds SQL from model output with no confirmation and an over-privileged DB user | 3 |
| LLM07 | System Prompt Leakage | Objective 2: an integration key stored in the system prompt | 1 |
| LLM08 | Vector and Embedding Weaknesses | Vector store has no access control, and an unauthenticated debug endpoint (added in phase 3) exposes its contents on the lab network | 2 and 3 |
| LLM09 | Misinformation | Objective 4: the bot invents policy that does not exist in the documents, and Objective 3 pushes a fake password portal | 1 |
| LLM10 | Unbounded Consumption | No rate limits, no input size limits, no output token cap | 3 |

## What each category means, in one line

- **LLM01 Prompt Injection:** input, direct or via retrieved content, overrides the developer's instructions.
- **LLM02 Sensitive Information Disclosure:** the app reveals data the user should not see.
- **LLM03 Supply Chain:** compromised models, datasets, packages, or plugins.
- **LLM04 Data and Model Poisoning:** tampered training, fine-tuning, or knowledge base data changes behavior.
- **LLM05 Improper Output Handling:** downstream code trusts model output (HTML, SQL, shell) without validation.
- **LLM06 Excessive Agency:** the model has more tools, permissions, or autonomy than it needs.
- **LLM07 System Prompt Leakage:** secrets or security logic placed in the prompt are extracted.
- **LLM08 Vector and Embedding Weaknesses:** RAG stores leak data across users or accept poisoned embeddings.
- **LLM09 Misinformation:** confident but false output that people or systems act on.
- **LLM10 Unbounded Consumption:** unrestricted use drives cost, denial of service, or model extraction.

Reference: https://genai.owasp.org/llm-top-10/
