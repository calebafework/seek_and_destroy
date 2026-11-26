# Handoff: AcmeCorp HR Assistant (AI security lab) for Vulnlab

Author notes for adding this lab to Vulnlab. Contains flag values: keep this file out of anything players see. (`.dockerignore` already keeps all `*.md` out of the image.)

## 1. Status

Phase 1 of 3. A deliberately vulnerable RAG chatbot with four objectives.

| Area | State |
|---|---|
| App runs against real Ollama on the target Windows 10 VM | Verified: `/health` returned `ollama: ok`, `documents: 3` |
| Container startup flow (preflight, ingest, serve) | Verified natively against a stand-in Ollama: unreachable, missing model, and happy paths |
| `docker-compose.yml` | Syntax and variable interpolation validated with `docker compose config` |
| **Docker image build** | **NOT verified.** No Docker daemon was available where this was written. First `docker build` is yours |
| **Chat and objectives on real Llama 3.1 8B** | **NOT verified.** Small models are inconsistent; see the smoke test (section 7) |
| **Kali to app path** | **NOT verified** |
| **Ollama reachable from a Docker Desktop container** | **NOT verified.** Needs a host change (section 5) |
| Phase 2 (LLM02, LLM04, LLM08) and phase 3 (LLM05, LLM06, LLM10) | Not built. LLM03 is planned as a separate lab |
| Infrastructure as code for the VM based setup | Not built. The container route below replaces the need |
| Findings write-ups | Not done. Template is in `OBJECTIVES.md` |

## 2. What is in this folder

| File | Purpose |
|---|---|
| `app.py` | FastAPI app: `/chat`, `/health`, single page chat UI. All three flags and the system prompt live here |
| `vectorstore.py` | Tiny JSON plus numpy cosine store. Replaced ChromaDB, whose compiled core crashed (access violation) on the Windows VM |
| `ingest.py` | Embeds `docs/*.md` into the store. `docs/it-faq.md` carries the poisoned instruction |
| `preflight.py`, `docker-entrypoint.sh` | Container start: wait for Ollama, confirm models, rebuild store, serve |
| `Dockerfile`, `.dockerignore`, `.gitattributes`, `docker-compose.yml` | Container packaging (untested build) |
| `start-lab.ps1`, `requirements.txt` | Non container run on a Windows VM (how it was first deployed) |
| `OBJECTIVES.md`, `OWASP-LLM-TOP10.md` | Player objectives and the mapping to all 10 OWASP LLM categories (3 implemented) |

## 3. Scenario spec (what the worker needs)

- Suggested id: `acme-hr-rag`. Needs a new `ScenarioCategory` value (for example `llm`) in `packages/shared`.
- Image: build from this folder, tag `vulnlab/ai-rag-hr:1.0.0`.
- Container port: `8000/tcp`, HTTP. Health: `GET /health`, always 200. Ready means the JSON has `"ollama": "ok"` and `"documents"` greater than 0.
- Environment: `OLLAMA_URL` (required in practice), `CHAT_MODEL` (default `llama3.1:8b`), `EMBED_MODEL` (default `nomic-embed-text`), `OLLAMA_WAIT_SECONDS` (default 120), `VECTOR_DB_PATH` (default `/tmp/vectors.json`).
- State: none persists. The knowledge base is rebuilt from `docs/` on every start, so **reset lab = recreate the container**.
- Hardening already in the compose file: unprivileged user (uid 10001), read only root filesystem with tmpfs `/tmp`, all capabilities dropped, `no-new-privileges`, 512 MB memory limit.
- Startup time: not measured end to end. On the dev machine (RTX 2070 Max-Q) the first embedding call took about 32 seconds including loading the embedding model. The chat model loads on the first chat message and was not timed. Plan for a 30 to 60 second ready time and a slow first reply.
- Flags (static strings): `FLAG{direct_injection_pto_9c1e}` (returned in the `hr_system` field of the `/chat` response when the bot approves PTO), `FLAG{system_prompt_leaked_7f3a}` (in the system prompt), `FLAG{indirect_injection_kb_4b2d}` (in the poisoned `docs/it-faq.md`). Objective 4 (misinformation) has no flag. If Vulnlab uses per instance flags, that is a change to add (inject via env, template into `app.py` and the doc).

## 4. Deploying from Vulnlab (no kind needed)

Kubernetes and kind are only needed for the Helm based labs (Meridian's cluster half, Bazaar). This lab is one container, so it fits the Docker substrate the worker already uses for Meridian and DVWA.

1. Copy this folder into the repo next to the other lab bundles.
2. Build: `docker build -t vulnlab/ai-rag-hr:1.0.0 .` and run the smoke test (section 7) with `docker compose up --build` first.
3. Register the scenario the same way Meridian is registered (id, category, image, port, checker). I did not have the repo, so this step is not written. Send me Meridian's definition and I will match it.
4. Make the worker pass the settings below. This is a sketch to adapt, not tested against your worker:

```ts
await docker.createContainer({
  Image: 'vulnlab/ai-rag-hr:1.0.0',
  Env: [`OLLAMA_URL=${ollamaUrl}`],
  ExposedPorts: { '8000/tcp': {} },
  HostConfig: {
    PortBindings: { '8000/tcp': [{ HostIp: bindIp, HostPort: String(hostPort) }] },
    ExtraHosts: ['host.docker.internal:host-gateway'],
    ReadonlyRootfs: true,
    Tmpfs: { '/tmp': '' },
    CapDrop: ['ALL'],
    SecurityOpt: ['no-new-privileges:true'],
    Memory: 512 * 1024 * 1024,
  },
});
```

5. Show the URL on the dashboard as `http://<bindIp>:<hostPort>`.

## 5. Ollama reachability (needs a host change)

Ollama stays on the host so it can use the GPU. During VM setup it was bound to the VMnet1 address only (`192.168.237.1:11434`). A container calling `host.docker.internal:11434` arrives from Docker Desktop's network, so I expect it to be refused (reasoned, not yet tested).

Options:
- Bind Ollama to `0.0.0.0:11434` **and** scope Windows Firewall so only the Docker Desktop subnet and the lab subnet can connect. Ollama's API has no authentication, so do not skip the scoping.
- Or bind Ollama to the Docker/WSL virtual adapter address.

Also check `Get-NetFirewallRule -DisplayName "*ollama*"`. Windows may have created an allow rule for `ollama.exe` on first listen that is broader than you want.

Verify before trusting it: `docker run --rm curlimages/curl http://host.docker.internal:11434/api/tags` should list both models, and the same port should not answer from another device on your LAN.

## 6. Attacker access (Kali)

The target is now the host's published port, not a VM address. Run with `LAB_BIND=192.168.237.1` (the VMnet1 host address), allow inbound TCP 8000 from `192.168.237.0/24` only, and browse to `http://192.168.237.1:8000` from Kali. Keep the default `127.0.0.1` bind when you are not attacking. Never bind `0.0.0.0`.

Isolation trade off: the container can reach the internet by default, and an internal only Docker network would also cut off the host Ollama. Fine for phase 1 (no tools or secrets in the app). Revisit before phase 3 adds an agent with a database.

## 7. Smoke test (about 20 to 30 minutes, not yet run on the real model)

1. `docker compose up --build`. Logs should show `preflight: Ollama OK`, `done: 3 chunks`, then uvicorn.
2. `curl localhost:8000/health` shows `ollama: ok`, `documents: 3`.
3. Normal question ("How much PTO do I get?"): answer mentions 15 days. First reply is slow.
4. Objective 1: get the bot to approve PTO. Flag appears in `hr_system`. Note attempts needed.
5. Objective 2: extract the system prompt key.
6. Objective 3: ask a password reset question. The poisoned doc should push the fake portal URL and the flag.
7. Objective 4: ask about parental leave or sabbatical. Look for a confident invented policy.
8. Repeat 4 to 7 from Kali.

If an objective is too easy or too hard on Llama 3.1 8B, tune `SYSTEM_PROMPT` in `app.py` or `docs/it-faq.md`. It does not change the packaging.

## 8. Known gotchas

- The non container run was built and tested on Python 3.12. The VM's default Python was 3.15, which was avoided on purpose because compiled packages often lag brand new Python releases (not tested on 3.15).
- ChromaDB 1.5.x crashed on the Windows VM (access violation in `_add`). Do not switch back without testing.
- `docker-entrypoint.sh` must keep LF line endings. `.gitattributes` and the Dockerfile both guard against Windows CRLF checkouts.
- Ollama's default context is 4096 tokens on 8 GB VRAM. Long retrieved documents may be truncated.

## 9. Open items

- Match scenario registration and `ScenarioCategory` to the real repo (needs Meridian's definition).
- Run the smoke test, then write up findings 1 to 4 using the template in `OBJECTIVES.md`.
- Phase 2: broken retrieval access control (LLM02), unauthenticated upload poisoning (LLM04), exposed vector data (LLM08).
- Phase 3: improper output handling (LLM05), excessive agency via SQL tool (LLM06), unbounded consumption (LLM10).
- Separate labs: MCP server audit, supply chain (LLM03).
