# Labs

Every folder in here is one lab. The worker has no lab-specific knowledge: it
reads a lab's `lab.yaml`, builds or pulls the images it names, starts the
services on a private network, and hands you a URL. To add a lab you add a
folder. You never touch the TypeScript.

```
labs/
  dvwa/            one public image, nothing to build (the minimal example)
  meridian-bank/   four services, custom images, seeded database (the full example)
```

## The minimum viable lab

`labs/my-lab/lab.yaml`:

```yaml
apiVersion: vulnlab.dev/v1
kind: Lab
metadata:
  id: my-lab              # must match the folder name
  name: "My Lab"
  version: 1.0.0          # bump it to force images to rebuild
  difficulty: beginner    # beginner | intermediate | advanced
  category: application   # api-security | application | kubernetes | cloud-infrastructure
  estimatedMinutes: 30
  summary: One or two sentences shown on the dashboard. No spoilers.
  tags: [sqli]

objectives:               # shown as a checklist. Names only, no answers.
  - {id: foothold, name: "Get a shell", points: 10}

docker:
  services:
    - name: web
      image: someone/vulnerable-app:latest
      expose: {port: 80, protocol: http, label: "Web app"}
```

Restart nothing: the orchestrator and worker read `labs/` on every request, so
the new lab appears in the dashboard on the next refresh.

## `docker.services[]` reference

| field | required | meaning |
|---|---|---|
| `name` | yes | Lowercase letters, digits, dashes. **Also the service's DNS name on the lab network**, so `PGHOST: postgres` works with no code changes. |
| `image` | one of image/build | Image to pull (skipped if already present locally). |
| `build.context` | one of image/build | Folder to build, relative to the lab folder. `.` is the lab root. |
| `build.dockerfile` | no | Dockerfile path relative to the context. Default `Dockerfile`. |
| `env` | no | Environment variables for the container. |
| `dependsOn` | no | Services that must be started (and healthy, if they define a healthcheck) first. |
| `memoryMb` | no | Hard memory cap. Strongly recommended so a lab cannot eat your machine. |
| `expose` | no | Publishes `port` on a random free port on **127.0.0.1 only**. Services without `expose` are reachable only from other services in the same lab. |
| `healthcheck.cmd` | no | Shell command run *inside* the container. Exit 0 = ready. Needs a tool the image has (`wget`, `curl`, `pg_isready`). Without one, the worker only checks the container stays running. |
| `healthcheck.intervalSeconds` / `retries` / `startPeriodSeconds` | no | Tuning. Defaults: 2 / 30 / 0. |
| `startTimeoutSeconds` | no | How long to wait for this service to become ready. Default 90. |

Top-level `docker.unavailableObjectives` lists objective ids that cannot be
completed on the Docker substrate (for example anything needing real Kubernetes).
The dashboard hides them and says why.

## How a lab runs

1. A private bridge network `vl-<labId>` is created. Two labs never share one,
   and none can reach MongoDB or RabbitMQ (they live on a different network).
2. Images are built or pulled. Built images are tagged
   `vulnlab/<lab>-<service>:<version>` and cached, so a reset is fast.
3. Services start in `dependsOn` order, each waiting for its healthcheck.
4. Everything is labelled `vulnlab.lab=<labId>`. Reset and destroy find the lab's
   containers and network by that label, force-remove them (including their
   anonymous volumes, which is what gives you a clean database), then remove
   the network.

## Rules of the road

- Never mount the Docker socket into a lab container.
- Always set `memoryMb`.
- Lab services bind to loopback. Do not change that: these are deliberately
  vulnerable applications.
- Keep exploit walkthroughs out of `summary`, `objectives`, and `tags`. The
  dashboard shows those to the learner.
