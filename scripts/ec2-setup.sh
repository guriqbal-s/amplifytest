#!/usr/bin/env bash
# One-time EC2 setup for AmpAtlas: Docker Engine + Compose v2 plugin + buildx.
# Supports Amazon Linux 2023 and Ubuntu 22.04/24.04, on x86_64 and arm64 (Graviton).
#
#   sudo bash scripts/ec2-setup.sh
#   # then log out and back in (docker group), cp .env.example .env, fill it in:
#   docker compose up -d --build
#
# Pin or bump versions here (or override: sudo COMPOSE_VERSION=v5.9.0 bash scripts/ec2-setup.sh).
set -euo pipefail

COMPOSE_VERSION="${COMPOSE_VERSION:-v5.8.1}"
BUILDX_VERSION="${BUILDX_VERSION:-v0.39.1}"
PLUGIN_DIR=/usr/local/lib/docker/cli-plugins
TARGET_USER="${SUDO_USER:-$(id -un)}"

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo: sudo bash $0"; exit 1; }

case "$(uname -m)" in
  x86_64)        C_ARCH=x86_64;  B_ARCH=amd64 ;;
  aarch64|arm64) C_ARCH=aarch64; B_ARCH=arm64 ;;
  *) echo "Unsupported CPU: $(uname -m)"; exit 1 ;;
esac

. /etc/os-release
echo "==> Installing Docker Engine on ${PRETTY_NAME}"
case "${ID}" in
  amzn)
    dnf install -y docker
    ;;
  ubuntu|debian)
    if ! command -v docker >/dev/null; then
      apt-get update -y
      apt-get install -y ca-certificates curl
      curl -fsSL https://get.docker.com | sh
    fi
    ;;
  *) echo "Unsupported distro '${ID}'. Install Docker manually, then re-run for the plugins."; command -v docker >/dev/null || exit 1 ;;
esac

systemctl enable --now docker

# Compose and buildx as CLI plugins (`docker compose`, `docker buildx`). /usr/local takes
# precedence over distro packages, so this also upgrades an older apt-installed plugin.
echo "==> Installing Docker Compose ${COMPOSE_VERSION} and buildx ${BUILDX_VERSION}"
mkdir -p "${PLUGIN_DIR}"
curl -fsSL -o "${PLUGIN_DIR}/docker-compose" \
  "https://github.com/docker/compose/releases/download/${COMPOSE_VERSION}/docker-compose-linux-${C_ARCH}"
curl -fsSL -o "${PLUGIN_DIR}/docker-buildx" \
  "https://github.com/docker/buildx/releases/download/${BUILDX_VERSION}/buildx-${BUILDX_VERSION}.linux-${B_ARCH}"
chmod +x "${PLUGIN_DIR}/docker-compose" "${PLUGIN_DIR}/docker-buildx"

# Let the login user run docker without sudo (takes effect after re-login).
if [ "${TARGET_USER}" != root ]; then
  usermod -aG docker "${TARGET_USER}"
fi

# `next build` needs ~2 GB RAM; small instances (t2/t3.micro, t4g.small) get OOM-killed without swap.
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "${MEM_MB}" -lt 3500 ] && ! swapon --show | grep -q /swapfile; then
  echo "==> ${MEM_MB} MB RAM: adding a 2 GB swapfile for the build"
  fallocate -l 2G /swapfile || dd if=/dev/zero of=/swapfile bs=1M count=2048
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo
docker --version
docker compose version
docker buildx version
echo
echo "Done. Log out and back in so '${TARGET_USER}' can use docker without sudo, then:"
echo "  cp .env.example .env    # fill in your keys"
echo "  docker compose up -d --build"
echo
echo "HTTPS: point your domain's DNS A record at this server's Elastic IP and open"
echo "ports 80 + 443 in the security group; Caddy then gets the certificate itself."
