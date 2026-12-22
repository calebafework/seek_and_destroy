# MinIO that seeds its own deliberately-misconfigured bucket on startup.
#
# On Kubernetes the chart does this with a one-shot Job. The vulnlab worker runs
# long-lived services only, so the seeding is baked into the image instead: the
# `mc` client is copied in from its official image and an entrypoint script starts
# MinIO, then seeds it.
#
# Runs as root (vendor image, minio/minio): accepted rather than fixed. This is
# a disposable lab container reset on every run, not persistent production
# storage, and /data's ownership/volume semantics aren't well-understood enough
# to safely retrofit a non-root user without risking the self-seeding flow.
# Non-root hardening is scoped to first-party services (orchestrator, worker,
# lab app containers), not vendored infra images.
FROM minio/mc:RELEASE.2024-01-13T08-44-48Z AS mc
FROM minio/minio:RELEASE.2024-01-16T16-07-38Z
COPY --from=mc /usr/bin/mc /usr/bin/mc
COPY docker/minio-seed-and-serve.sh /usr/local/bin/seed-and-serve.sh
ENTRYPOINT ["/bin/sh", "/usr/local/bin/seed-and-serve.sh"] # nosemgrep: dockerfile.security.missing-user-entrypoint.missing-user-entrypoint