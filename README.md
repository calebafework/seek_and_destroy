# Seek and Destroy (vulnlab)

A local-first vulnerability lab launcher, in the spirit of
[GOAD](https://github.com/Orange-Cyberdefense/GOAD). Clone it, run one command,
pick a lab in the dashboard, and it spins up a deliberately vulnerable
environment on your own Docker. Labs are plain folders, so adding one never
means touching the code.

> **Everything this tool launches is intentionally insecure.** It is built to
> run on your own machine, bound to localhost. Do not expose it to a network
> and do not run it on a shared or production host.

## How it works

```
 browser :3000                                     your Docker engine
┌───────────┐   REST    ┌──────────────┐  job    ┌────────┐  Docker API   ┌──────────────────────┐
│ dashboard │ ────────▶ │ orchestrator │ ──────▶ │ RabbitMQ│ ───────────▶ │ one private network  │
└───────────┘  :4000    └──────┬───────┘ queue   └────┬───┘   (worker)    │ per lab: its services│
                               │ status               │                   └──────────────────────┘
                               ▼                      ▼
                           MongoDB ◀──────────── worker (reads labs/*/lab.yaml)
```

- **orchestrator** validates requests and tracks each lab's state in MongoDB.
  It never touches Docker.
- **worker** consumes jobs from RabbitMQ and does the Docker work: build/pull
  images, create the lab's network, start its services in order, tear down.
- **labs/** is the registry. One folder per lab, described by a `lab.yaml`.

Lab lifecycle: `PENDING → DEPLOYING → RUNNING ⇄ RESETTING`, then
`DESTROYING → DESTROYED`. `FAILED` carries a plain-text reason and can be
destroyed or relaunched.

## Quick start

Requirements: Docker (Docker Desktop on Windows/macOS) and Docker Compose v2.

```bash
cp .env.example .env
docker compose up --build
```

Open **http://localhost:3000**, click ENTER, pick a lab, press LAUNCH LAB.
The first launch of a lab builds its images, which can take a few minutes.

### Docker Desktop (Windows / macOS)

The worker reaches Docker over TCP. In Docker Desktop go to
*Settings → General* and tick **Expose daemon on tcp://localhost:2375 without TLS**.

That port is unauthenticated remote code execution for anyone who can reach it.
Docker Desktop only listens on localhost, which is why this is acceptable for a
local tool. Do not forward it, and keep your firewall on.

### Linux

Use the unix socket instead of TCP:

```bash
docker compose -f docker-compose.yml -f docker-compose.socket.yml up --build
```

Mounting the Docker socket is root-equivalent on the host. Only the worker gets
it, never a lab container.

## Using it

| Button | What it does |
|---|---|
| LAUNCH LAB | Builds/pulls images if needed, starts the lab, shows its URL |
| RESET LAB | Destroys the lab's containers and starts a fresh copy (databases are re-seeded) |
| DESTROY LAB | Removes the containers, their volumes and the network |

Objectives are a self-tracked checklist. vulnlab does not verify answers.

## Adding a lab

Create `labs/<id>/lab.yaml` (and any Dockerfiles it builds). The lab appears in
the dashboard on the next refresh, with no restart. Full reference and an
example: [labs/README.md](labs/README.md).

Included labs:

| lab | what it is |
|---|---|
| `dvwa` | The classic DVWA, one public image. The minimal example. |
| `meridian-bank` | A four-service neobank (web, API, internal ledger, Postgres) with a multi-step attack chain. |
| `bazaar-market` | A marketplace with three independent footholds (template injection, a public storage bucket, GraphQL mass assignment) that converge on one crown jewel. |
| `rag-lab` | An internal HR chatbot backed by a document store and a local LLM, for practicing prompt injection and other LLM attacks. Needs [Ollama](https://ollama.com) running on the host (see the lab's `HANDOFF.md`). |

## Configuration

Set these in `.env` (see `.env.example`):

| variable | default | meaning |
|---|---|---|
| `VULNLAB_DOCKER_HOST` | `tcp://host.docker.internal:2375` | How the worker reaches Docker. `unix:///var/run/docker.sock` on Linux. |
| `LAB_BIND_ADDRESS` | `127.0.0.1` | Host address lab ports are published on. See the warning below. |
| `FORCE_REBUILD` | `false` | Rebuild lab images on every deploy (useful while editing a lab). |
| `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Web origins allowed to call the API. |

`LAB_BIND_ADDRESS=0.0.0.0` publishes the vulnerable apps to your whole network.
Only use it to attack from a VM on a network you trust, and turn it back off.

## Security model

vulnlab is a single-user local tool, so there is no login. The protections it
does have:

- Every published port (dashboard, API, MongoDB, RabbitMQ, labs) is bound to
  `127.0.0.1`.
- CORS only allows the dashboard's own origin, so other websites open in your
  browser cannot start or destroy labs.
- Each lab runs on its own private Docker network, separate from other labs and
  from MongoDB/RabbitMQ.
- Lab containers get a hard memory cap, no swap, no privileged mode, and no
  host mounts.
- Lab names and text are rendered as plain text in the dashboard, and a lab's
  build context cannot reach outside its own folder.

Known limits:

- Lab containers can still reach the internet through Docker's NAT. Strict
  egress control would need the Kubernetes substrate.
- Labs written by other people run code on your Docker engine. Read a lab's
  Dockerfiles and `lab.yaml` before running it.
- The Docker daemon connection (TCP 2375 or the socket) is the sensitive part
  of the setup. See the notes above.

## Not built yet

- **Kubernetes (kind) substrate.** Labs whose attack chain needs real
  Kubernetes (for example Meridian's final "cluster-admin" objective) run only
  up to the container stage today and mark those objectives unavailable.
- **Answer verification.** Labs do not plant flags yet, so progress is
  self-tracked.
- **Lab TTL / auto-destroy.**

## Troubleshooting

**Worker exits with "Cannot reach the Docker daemon".** Enable the TCP setting
in Docker Desktop (above), or use the socket override on Linux.

**A lab ends up FAILED.** The dashboard shows the reason, usually the last
lines of the container that broke or the build step that failed.

**Leftover lab containers** (for example after wiping the database):

```bash
docker ps -a --filter label=vulnlab.lab                 # list them
docker rm -f -v $(docker ps -aq --filter label=vulnlab.lab)
docker network rm $(docker network ls -q --filter label=vulnlab.lab)
```

**Labs from before this version** (no labels) show up as a warning in the event
log. Remove them with `curl -X DELETE http://localhost:4000/labs/<id>`.

**Port 3000 or 4000 already in use.** Stop whatever holds it, or change the
host side of the port mapping in `docker-compose.yml`.

## Project layout

```
labs/                      lab registry (one folder per lab, see labs/README.md)
packages/shared/           types + the lab.yaml schema and loader
services/orchestrator/     REST API, lab state machine
services/worker/           job consumer, Docker engine
frontend/static/           the dashboard (served by nginx)
infra/docker/              Dockerfiles for the two services
docker-compose.yml         the whole control plane
docker-compose.socket.yml  Linux override (unix socket)
```
