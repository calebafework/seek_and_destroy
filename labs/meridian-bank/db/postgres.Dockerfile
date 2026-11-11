# Postgres with Meridian's seed data baked in.
#
# Why bake it in instead of bind-mounting seed.sql like the Compose/Helm
# versions do? The vulnlab worker talks to Docker over an API, and a bind mount
# path would be resolved by the *Docker daemon's* filesystem (your host), not
# the worker container's. Copying the file into the image sidesteps that, and
# means every fresh container starts with a clean, freshly-seeded database,
# which is exactly what "reset lab" needs.
FROM postgres:15-alpine
COPY chart/files/seed.sql /docker-entrypoint-initdb.d/seed.sql
