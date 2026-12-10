// AmpAtlas CI/CD — declarative pipeline.
//
// Flow: typecheck → build the Docker image → boot it and wait for /api/health →
// (main only) SSH to the EC2 host and run `docker compose up -d --build` there.
//
// Jenkins needs:
//   Plugins:     Pipeline, Git, Docker Pipeline, SSH Agent, Timestamps
//   Agent:       Linux with Docker (BuildKit) and the `ssh` client
//   Credential:  "ampatlas-ec2-ssh" (SSH Username with private key) for the deploy host
//   Job type:    Multibranch Pipeline (so `branch 'main'` works)
//
// The image built here is only for the smoke test. The EC2 host rebuilds from the
// same commit with its own .env, because NEXT_PUBLIC_* values are baked in at build time.

pipeline {
    agent any

    options {
        timestamps()
        timeout(time: 30, unit: 'MINUTES')
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    parameters {
        string(name: 'DEPLOY_HOST', defaultValue: '', description: 'EC2 host or IP (e.g. ampatlas.live). Empty = skip deploy.')
        string(name: 'DEPLOY_USER', defaultValue: 'ec2-user', description: 'SSH user (ec2-user on Amazon Linux, ubuntu on Ubuntu)')
        string(name: 'DEPLOY_PATH', defaultValue: '~/ampatlas', description: 'Repo checkout on the host (holds .env and docker-compose.yml)')
        booleanParam(name: 'DEPLOY', defaultValue: true, description: 'Deploy after a green build on main')
    }

    environment {
        NODE_IMAGE            = 'node:24-bookworm-slim'   // matches the Dockerfile's Node 24
        IMAGE                 = "ampatlas:ci-${env.BUILD_NUMBER}"
        SMOKE_CONTAINER       = "ampatlas-smoke-${env.BUILD_NUMBER}"
        DOCKER_BUILDKIT       = '1'                       // Dockerfile uses RUN --mount caches
        NEXT_TELEMETRY_DISABLED = '1'
        npm_config_cache      = "${env.WORKSPACE}/.npm"   // writable cache inside the node container
    }

    stages {
        stage('Typecheck') {
            agent {
                docker {
                    image "${NODE_IMAGE}"
                    reuseNode true
                }
            }
            steps {
                sh 'npm ci --no-audit --no-fund'
                sh 'npm run typecheck'
            }
        }

        stage('Docker build') {
            steps {
                sh 'docker build --pull -t "$IMAGE" .'
            }
        }

        stage('Smoke test') {
            steps {
                // No .env: the app runs on built-in demo data with zero keys.
                // Uses the image's own HEALTHCHECK (GET /api/health), so no host port is needed.
                sh '''
                    docker run -d --name "$SMOKE_CONTAINER" "$IMAGE"
                    for i in $(seq 1 30); do
                        status=$(docker inspect -f '{{.State.Health.Status}}' "$SMOKE_CONTAINER")
                        echo "health: $status"
                        [ "$status" = healthy ] && exit 0
                        [ "$status" = unhealthy ] && break
                        sleep 5
                    done
                    docker logs "$SMOKE_CONTAINER"
                    exit 1
                '''
            }
            post {
                always {
                    sh 'docker rm -f "$SMOKE_CONTAINER" >/dev/null 2>&1 || true'
                }
            }
        }

        stage('Deploy to EC2') {
            when {
                allOf {
                    branch 'main'
                    expression { params.DEPLOY && params.DEPLOY_HOST?.trim() }
                }
            }
            steps {
                sshagent(credentials: ['ampatlas-ec2-ssh']) {
                    // Fast-forwards the host to exactly the commit tested above, then
                    // rebuilds and waits until the web container reports healthy.
                    sh '''
                        ssh -o StrictHostKeyChecking=accept-new "$DEPLOY_USER@$DEPLOY_HOST" \
                            "DEPLOY_PATH=$DEPLOY_PATH COMMIT=$GIT_COMMIT bash -s" <<'REMOTE'
set -euo pipefail
cd "$DEPLOY_PATH"   # ~ was expanded by the remote shell on assignment
git fetch --quiet origin main
git merge --ff-only "$COMMIT"
docker compose up -d --build --wait --wait-timeout 300
docker image prune -f
REMOTE
                    '''
                }
            }
        }
    }

    post {
        always {
            sh 'docker rmi "$IMAGE" >/dev/null 2>&1 || true'
        }
        success {
            echo "AmpAtlas ${env.GIT_COMMIT?.take(7)} passed."
        }
        failure {
            echo 'Build failed: see the stage logs above.'
        }
    }
}
