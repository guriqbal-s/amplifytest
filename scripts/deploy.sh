#!/usr/bin/env bash
# Deploys a tested commit of AmpAtlas on this host. Runs as the user that owns the app
# checkout and its .env (ubuntu). Jenkins calls it through a sudoers rule that allows
# only this script (set up by jenkins-setup.sh in the repo root):
#
#   sudo -n -H -u ubuntu /home/ubuntu/AmpAtlas/scripts/deploy.sh <full-commit-sha>
#
# What it never does: write or print .env, remove containers or volumes (no `down`,
# no `-v`), run `docker compose config` (that would print secrets), or use `set -x`.
#
# The body is one { } block so bash reads it whole before running: `git merge` below
# may rewrite this file while it runs.
{
set -Eeuo pipefail

log()  { echo "[deploy $(date -u +%H:%M:%SZ)] $*"; }
fail() { echo "[deploy $(date -u +%H:%M:%SZ)] ERROR: $*" >&2; exit 1; }
trap 'echo "[deploy] ERROR: line ${LINENO}: command failed (exit $?)" >&2' ERR

commit="${1:-}"
if [[ ! "$commit" =~ ^[0-9a-f]{40}$ ]]; then
  echo "usage: $0 <full 40-char commit sha>" >&2
  exit 2
fi

APP_DIR="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
cd "$APP_DIR"
log "user=$(id -un) groups=$(id -Gn) dir=$APP_DIR target=${commit:0:12}"

# One deploy at a time (a manual run and a Jenkins run must not overlap).
exec 9>"/tmp/ampatlas-deploy-$(id -u).lock"
flock -w 600 9 || fail "another deploy has held the lock for 10 minutes"

# ── Preflight ─────────────────────────────────────────────────────────────
[ -f docker-compose.yml ] || fail "no docker-compose.yml in $APP_DIR"
[ -f .env ] || fail ".env is missing in $APP_DIR (compose requires it). Create it from .env.example; this script never writes it."
command -v docker >/dev/null || fail "docker is not installed"
docker info >/dev/null 2>&1 \
  || fail "$(id -un) cannot reach the Docker daemon. Fix: sudo usermod -aG docker $(id -un)"
log "$(docker --version); $(docker compose version)"

# ── Code ──────────────────────────────────────────────────────────────────
before="$(git rev-parse HEAD)"
log "before: ${before:0:7} ($(git rev-parse --abbrev-ref HEAD))"
dirty="$(git status --porcelain --untracked-files=no)"
[ -z "$dirty" ] || log "warning: tracked files changed on the server (merge may refuse):"$'\n'"$dirty"

git fetch --quiet origin main \
  || fail "git fetch failed as $(id -un). Check: cd $APP_DIR && git fetch origin main"
git merge-base --is-ancestor "$commit" FETCH_HEAD \
  || fail "commit ${commit:0:12} is not on origin/main; refusing to deploy it"
git merge --ff-only "$commit" \
  || fail "cannot fast-forward to ${commit:0:12}: the server checkout has its own commits or edits. See git status / git log in $APP_DIR"
log "after:  $(git rev-parse --short HEAD) $(git log -1 --format=%s)"

# ── Containers ────────────────────────────────────────────────────────────
# NEXT_PUBLIC_* come from this checkout's .env at build time. Named volumes
# (Caddy certificates) and .env are left alone.
log "building and starting containers (waits up to 300 s for health checks)"
if ! docker compose up -d --build --wait --wait-timeout 300; then
  echo "--- docker compose ps"
  docker compose ps || true
  echo "--- last 80 lines of web logs"
  docker compose logs --no-color --tail 80 web || true
  fail "containers did not become healthy"
fi

# The Caddyfile is a single-file bind mount: git replaces the file, but a running
# container keeps reading the old one. Recreate caddy only when it changed, after
# validating the new file in a throwaway container (no ports published).
if ! git diff --quiet "$before" HEAD -- Caddyfile; then
  log "Caddyfile changed: validating"
  docker compose run --rm --no-deps -T caddy \
      caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile \
    || fail "new Caddyfile is invalid; caddy left running with the old one"
  log "recreating caddy (a second or two of downtime; certificates are kept in caddy_data)"
  docker compose up -d --no-deps --force-recreate --wait --wait-timeout 120 caddy \
    || fail "caddy did not come back up: docker compose logs caddy"
fi

docker compose ps
log "removing dangling images"
docker image prune -f
log "deployed $(git rev-parse --short HEAD)"
exit 0
}
