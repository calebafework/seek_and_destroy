#!/bin/sh
# Every container start: check Ollama, rebuild the knowledge base from docs/, then serve.
# Rebuilding on each start means "reset lab" (recreate container) always gives a clean state.
set -e
python preflight.py
python ingest.py
exec python -m uvicorn app:app --host 0.0.0.0 --port 8000
