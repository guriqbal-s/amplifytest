#!/usr/bin/env bash
# One-time setup so Jenkins (on this same EC2 host) can deploy AmpAtlas. Safe to re-run.
#
#   sudo bash /home/ubuntu/ampatlas/scripts/jenkins-setup.sh
#
# Override defaults if your layout differs:
#   sudo APP_USER=ubuntu APP_DIR=/home/ubuntu/ampatlas bash scripts/jenkins-setup.sh
#
# It checks the server first and stops with a message instead of guessing. Changes it makes:
#   - adds jenkins and APP_USER to the docker group (if not already)
#   - makes scripts/deploy.sh owned by APP_USER, mode 755 (that one file only)
#   - installs /etc/sudoers.d/ampatlas-jenkins-deploy, allowing jenkins to run ONLY
#     scripts/deploy.sh, ONLY as APP_USER (validated with visudo before install)
#   - restarts Jenkins if its groups changed
# It does not touch .env, containers, volumes or any other file in the checkout.
set -euo pipefail

APP_USER="${APP_USER:-ubuntu}"
APP_DIR="${APP_DIR:-/home/${APP_USER}/ampatlas}"
JENKINS_USER="${JENKINS_USER:-jenkins}"
SUDOERS_FILE=/etc/sudoers.d/ampatlas-jenkins-deploy   # no '.' in the name, or sudo skips it

ok()   { echo "  ok    $*"; }
info() { echo "  ->    $*"; }
die()  { echo "  FAIL  $*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run with sudo: sudo bash $0"

echo "==> Checking the server"
id "$APP_USER" >/dev/null 2>&1      || die "user '$APP_USER' does not exist (set APP_USER=...)"
ok "user $APP_USER exists"
id "$JENKINS_USER" >/dev/null 2>&1  || die "user '$JENKINS_USER' does not exist: is Jenkins installed?"
ok "user $JENKINS_USER exists"
[ -d "$APP_DIR/.git" ]              || die "$APP_DIR is not a git checkout (set APP_DIR=...)"
APP_DIR="$(readlink -f "$APP_DIR")"
ok "checkout at $APP_DIR"
owner="$(stat -c %U "$APP_DIR")"
[ "$owner" = "$APP_USER" ]          || die "$APP_DIR is owned by '$owner', not '$APP_USER'"
ok "checkout owned by $APP_USER"
SCRIPT="$APP_DIR/scripts/deploy.sh"
[ -f "$SCRIPT" ]                    || die "$SCRIPT not found: run 'git pull' in $APP_DIR first"
ok "deploy script present"
[ -f "$APP_DIR/.env" ] && ok ".env present" \
  || info "warning: $APP_DIR/.env is missing; deploys will fail until you create it from .env.example"
getent group docker >/dev/null      || die "no 'docker' group: install Docker first (sudo bash scripts/ec2-setup.sh)"
ok "docker group exists"
command -v visudo >/dev/null        || die "visudo not found (apt-get install sudo)"

echo "==> Deploy script permissions"
chown "$APP_USER:$APP_USER" "$SCRIPT"
chmod 755 "$SCRIPT"
ok "$SCRIPT: $(stat -c '%U:%G %a' "$SCRIPT")"
# The sudoers rule is only as safe as the script: jenkins must not be able to change it.
for p in "$SCRIPT" "$APP_DIR/scripts" "$APP_DIR" "$(dirname "$APP_DIR")"; do
  if sudo -u "$JENKINS_USER" test -w "$p"; then
    die "$JENKINS_USER can write to $p; fix that first (e.g. chmod o-w,g-w $p)"
  fi
done
ok "$JENKINS_USER cannot modify the deploy script or its folders"

echo "==> Docker access"
restart_jenkins=no
for u in "$JENKINS_USER" "$APP_USER"; do
  if id -nG "$u" | tr ' ' '\n' | grep -qx docker; then
    ok "$u already in docker group"
  else
    usermod -aG docker "$u"
    info "added $u to docker group"
    [ "$u" = "$JENKINS_USER" ] && restart_jenkins=yes
  fi
done

echo "==> Sudoers rule"
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
cat > "$tmp" <<EOF
# Managed by $APP_DIR/scripts/jenkins-setup.sh
# Jenkins may run exactly one command, as $APP_USER only, without a password.
# deploy.sh itself accepts nothing but a 40-char commit sha that is on origin/main.
$JENKINS_USER ALL=($APP_USER) NOPASSWD: $SCRIPT
EOF
visudo -cf "$tmp" >/dev/null || die "generated sudoers rule failed validation; nothing installed"
install -m 0440 -o root -g root "$tmp" "$SUDOERS_FILE"
visudo -c >/dev/null || { rm -f "$SUDOERS_FILE"; die "sudo config invalid after install; rule removed"; }
ok "installed $SUDOERS_FILE"
old=/etc/sudoers.d/jenkins-deploy   # name used in earlier instructions
if [ -e "$old" ]; then
  info "note: an older rule exists at $old; review it (sudo cat $old) and delete it if it is the ec2-user one"
fi

if [ "$restart_jenkins" = yes ]; then
  echo "==> Restarting Jenkins so it picks up the docker group"
  systemctl restart jenkins
fi

echo "==> Verifying"
sudo -u "$JENKINS_USER" sudo -n -u "$APP_USER" -l "$SCRIPT" >/dev/null \
  && ok "$JENKINS_USER may run deploy.sh as $APP_USER" || die "sudo rule not effective"
sudo -u "$JENKINS_USER" sudo -n -u root true 2>/dev/null \
  && die "$JENKINS_USER can run commands as root via sudo; remove that rule" \
  || ok "$JENKINS_USER has no other sudo access"
sudo -u "$JENKINS_USER" docker info >/dev/null 2>&1 && ok "$JENKINS_USER can use Docker" \
  || die "$JENKINS_USER cannot reach Docker"
sudo -u "$APP_USER" docker info >/dev/null 2>&1 && ok "$APP_USER can use Docker" \
  || die "$APP_USER cannot reach Docker"
sudo -H -u "$APP_USER" git -C "$APP_DIR" fetch --quiet --dry-run origin main \
  && ok "$APP_USER can fetch from GitHub" \
  || die "$APP_USER cannot 'git fetch' in $APP_DIR (check the remote URL / deploy key)"

echo
echo "Done. Start a build of the Jenkins job; the Deploy to EC2 stage should now pass."
