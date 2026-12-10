#!/usr/bin/env bash
# Deploys a tested commit on this host. Run as the user that owns the checkout (and its .env):
#   sudo -u ec2-user /home/ec2-user/ampatlas/scripts/deploy.sh <full-commit-sha>
# Jenkins calls it this way; see the sudoers rule in the Jenkinsfile header.
#
# The body is one { } block so bash reads it whole before running: `git merge` below
# may rewrite this file while it runs.
{
set -euo pipefail

commit="${1:-}"
if [[ ! "$commit" =~ ^[0-9a-f]{40}$ ]]; then
  echo "usage: $0 <full 40-char commit sha>" >&2
  exit 2
fi

cd "$(dirname "$(readlink -f "$0")")/.."

git fetch --quiet origin main
# Fast-forward only: stops instead of merging if the server has local commits.
git merge --ff-only "$commit"

# Rebuild (NEXT_PUBLIC_* come from this checkout's .env) and wait for the health check.
docker compose up -d --build --wait --wait-timeout 300
docker image prune -f

echo "Deployed $(git rev-parse --short HEAD)"
exit 0
}
