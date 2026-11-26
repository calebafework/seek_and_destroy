#!/bin/sh
# Starts MinIO, waits until it answers, then plants the Path B misconfiguration:
# a bucket that is anonymously readable and holds a leaked CI config file.
set -eu
export MC_CONFIG_DIR=/tmp/.mc
BUCKET="${BUCKET:-bazaar-assets}"

minio server /data --address ":9000" --console-address ":9001" &
MINIO_PID=$!
trap 'kill "$MINIO_PID" 2>/dev/null || true' TERM INT

echo "waiting for minio..."
tries=0
until mc alias set lab http://127.0.0.1:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null 2>&1; do
  tries=$((tries + 1))
  if [ "$tries" -gt 60 ]; then
    echo "minio never became ready" >&2
    exit 1
  fi
  sleep 1
done

mc mb -p "lab/$BUCKET" || true
# VULN: anonymous public download + list on a bucket that holds CI secrets.
mc anonymous set public "lab/$BUCKET"

# The "leaked" file. The Kubernetes version also leaks a kubeconfig; there is no
# cluster on the Docker substrate, so that part is omitted here.
cat > /tmp/dotenv <<ENV
# Bazaar CI deploy config - DO NOT COMMIT
BAZAAR_FLAG=BAZAAR{public_bucket_deploy_token}
# CI pushes promo images to the internal registry (no auth):
REGISTRY=registry:5000
ENV
mc cp /tmp/dotenv "lab/$BUCKET/ci/.env"

# The healthcheck waits for this file, so the lab is not "ready" until seeded.
touch /tmp/seeded
echo "seed complete"

wait "$MINIO_PID"
