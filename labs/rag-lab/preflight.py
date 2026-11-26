"""Container preflight: wait for Ollama and confirm the required models exist.

Exits non-zero with an actionable message so the orchestrator marks the lab failed
instead of leaving a half-working chatbot running.
"""
import json
import os
import sys
import time
import urllib.request

URL = os.environ.get("OLLAMA_URL", "http://host.docker.internal:11434")
NEED = [os.environ.get("CHAT_MODEL", "llama3.1:8b"),
        os.environ.get("EMBED_MODEL", "nomic-embed-text")]
WAIT = int(os.environ.get("OLLAMA_WAIT_SECONDS", "120"))

deadline = time.time() + WAIT
names: list[str] = []
while True:
    try:
        with urllib.request.urlopen(f"{URL}/api/tags", timeout=3) as r:
            names = [m["name"] for m in json.load(r)["models"]]
        break
    except Exception as e:  # noqa: BLE001
        if time.time() > deadline:
            sys.exit(
                f"preflight: cannot reach Ollama at {URL} after {WAIT}s ({e}).\n"
                "  Is Ollama running on the host, and does it listen on an address the\n"
                "  container can reach (see HANDOFF.md, 'Ollama reachability')?")
        print(f"preflight: waiting for Ollama at {URL} ...", flush=True)
        time.sleep(2)

missing = [m for m in NEED if m not in names and f"{m}:latest" not in names]
if missing:
    sys.exit("preflight: Ollama is up but these models are missing: "
             + ", ".join(missing) + "\n  Run: " + "; ".join(f"ollama pull {m}" for m in missing))
print(f"preflight: Ollama OK at {URL}, models present: {', '.join(NEED)}", flush=True)
