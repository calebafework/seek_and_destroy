# Starts the AcmeCorp HR Assistant lab.
# Usage: .\start-lab.ps1 -OllamaUrl http://192.168.x.1:11434
# Add -Ingest to reload docs\ into the vector store.
param(
    [string]$OllamaUrl = "http://127.0.0.1:11434",
    [switch]$Ingest
)

Set-Location $PSScriptRoot
. .\venv\Scripts\Activate.ps1
$env:OLLAMA_URL = $OllamaUrl

Write-Host "Using Ollama at $OllamaUrl"
if ($Ingest -or -not (Test-Path .\vectors.json)) {
    Write-Host "Loading documents into the vector store..."
    python ingest.py
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Ingest failed (exit code $LASTEXITCODE). Fix that first." -ForegroundColor Red
        exit 1
    }
}

Write-Host "Lab running at http://0.0.0.0:8000 (Ctrl+C to stop)"
python -m uvicorn app:app --host 0.0.0.0 --port 8000
