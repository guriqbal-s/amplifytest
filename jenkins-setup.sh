
#!/bin/bash
set -euo pipefail

echo "Configuring Jenkins deployment permissions..."

JENKINS_USER="jenkins"
DEPLOY_USER="ubuntu"
DEPLOY_SCRIPT="/home/ubuntu/AmpAtlas/scripts/deploy.sh"
SUDOERS_FILE="/etc/sudoers.d/jenkins-ampatlas"

# Verify required users
id "$JENKINS_USER" >/dev/null
id "$DEPLOY_USER" >/dev/null

# Verify deployment script
if [ ! -f "$DEPLOY_SCRIPT" ]; then
    echo "ERROR: Deployment script not found: $DEPLOY_SCRIPT"
    exit 1
fi

# Ensure deployment script is executable
chmod 755 "$DEPLOY_SCRIPT"

# Configure restricted sudo permission
echo "$JENKINS_USER ALL=($DEPLOY_USER) NOPASSWD: $DEPLOY_SCRIPT" > /tmp/jenkins-ampatlas-sudoers

chmod 0440 /tmp/jenkins-ampatlas-sudoers

# Validate sudoers configuration
visudo -cf /tmp/jenkins-ampatlas-sudoers

# Install sudoers configuration
install -o root -g root -m 0440 \
    /tmp/jenkins-ampatlas-sudoers "$SUDOERS_FILE"

rm -f /tmp/jenkins-ampatlas-sudoers

# Verify configuration
visudo -c

echo "Jenkins deployment permissions configured successfully!"
