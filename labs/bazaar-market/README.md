# Bazaar — vulnerable marketplace lab (lab 2)

An intentionally vulnerable multi-tenant marketplace for pentest training. The
breadth counterpart to Meridian (lab 1): **three independent footholds, any one
wins**, all converging on one crown jewel (the payments API key) and Kubernetes
cluster-admin. Same bundle contract, same per-session kind isolation.

> ⚠️ Intentionally insecure. Deploy only into a throwaway, offline kind cluster.

## The three paths
- **A · AppSec** — SSTI in the seller store-theme (`storefront`, Nunjucks) → RCE.
- **B · Cloud/supply-chain** — anonymous-public MinIO bucket leaks a CI kubeconfig
  + flag; internal registry (`registry:5000`) accepts unauth push.
- **C · API/authz** — GraphQL introspection + mass assignment (`isPlatformAdmin`)
  → admin-only SSRF resolver → reads the ClusterIP-only `payments` service.

Completion: `count(foothold-*) >= 1 AND crown-jewel`; cluster-admin is mastery.
Full chain in `attack/WALKTHROUGH.md`.

## Layout
```
bazaar-lab/
├── lab.yaml                      # Worker contract (build/deploy/score/destroy)
├── app/{storefront,vendor-api,payments}/   # built services (+Dockerfiles)
├── chart/templates/              # Helm: per-path RBAC, netpol, MinIO+seed, registry
├── attack/WALKTHROUGH.md
└── orchestrator/{checker.ts,smoke-test.sh,kind-config.yaml,gitlab-ci.snippet.yml}
```
MinIO (`minio/minio`) and the registry (`registry:2`) are upstream images; only
the three Node services are built.

## Run it
```bash
kind create cluster --name bazaar --config orchestrator/kind-config.yaml
for s in payments storefront vendor-api; do docker build -t bazaar-lab/$s:latest app/$s; done
kind load docker-image bazaar-lab/payments:latest bazaar-lab/storefront:latest bazaar-lab/vendor-api:latest --name bazaar
helm install bazaar ./chart -n bazaar --create-namespace
# storefront :30080 (A) · vendor-api :30081 (C) · minio :30082 (B)
```
Or `bash orchestrator/smoke-test.sh` to deploy, prove all three paths, and tear down.

## Status
v1.0.0, statically validated (services `node --check`, checker `tsc --strict`,
chart parses, smoke-test `bash -n`). First live end-to-end pass = the CI job or a
local `smoke-test.sh` run.
