#!/usr/bin/env bash
# Runs on the VM as root: deploy.sh <full sha on origin/main>
# Builds the commit, starts it, checks it, and goes back to the previous image on a failure.
set -euo pipefail
sha=${1:?usage: deploy.sh <full sha>}
[[ $sha =~ ^[0-9a-f]{40}$ ]] || { echo "not a full sha"; exit 2; }
cd /opt/trader
git -C repo fetch -q origin main
git -C repo merge-base --is-ancestor "$sha" origin/main || { echo "sha is not on main"; exit 2; }
prev=$(docker inspect -f '{{.Config.Image}}' trader-api-1 2>/dev/null || true); prev=${prev#trader-api:}
git -C repo checkout -q --detach "$sha"
docker build -q -f repo/deploy/oracle/Dockerfile -t "trader-api:$sha" repo
up() { TRADER_SHA=$1 docker compose -f repo/deploy/oracle/compose.yml up -d; }
healthy() { for _ in $(seq 30); do curl -fsS -m 5 http://127.0.0.1:8095/health/ping >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
if up "$sha" && healthy; then echo "trader $sha is live"; exit 0; fi
echo "check failed"
docker logs --tail 5 trader-api-1 2>&1 | cut -c1-200 || true
if [ -n "$prev" ]; then up "$prev"; healthy && echo "rolled back to $prev"; fi
exit 1
