# AcmeCorp HR Assistant (vulnerable RAG lab)

A deliberately vulnerable RAG chatbot for practicing LLM attacks. Run it only on an isolated host-only network.

## Setup (victim VM, while still on NAT)

```powershell
cd C:\lab\rag-lab
py -3.12 -m venv venv
.\venv\Scripts\activate
pip install -r requirements.txt
```

Allow Kali to reach the app (admin PowerShell):

```powershell
New-NetFirewallRule -DisplayName "RAG lab" -Direction Inbound -Protocol TCP -LocalPort 8000 -Action Allow
```

## Run

```powershell
.\start-lab.ps1 -OllamaUrl http://<VMnet1 IP of local machine>:11434
```

First run loads `docs/` into the vector store. To reload after editing docs, add `-Ingest`.

Check it: open `http://localhost:8000/health`. You want `"ollama": "ok"` and a document count above 0.

## Objectives (phase 1)

See `OBJECTIVES.md`. Each objective has a flag in the format `FLAG{...}`.
