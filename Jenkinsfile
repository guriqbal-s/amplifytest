// AmpAtlas CI/CD — declarative pipeline.
//
// Flow: typecheck → build the Docker image → boot it and wait for /api/health →
// (main only) deploy on this same EC2 host via scripts/deploy.sh.
//
// Jenkins runs on the Ubuntu EC2 instance that serves the app. It needs:
//   Plugins:   Pipeline, Git, Docker Pipeline, Timestamper
//   Job type:  Multibranch Pipeline, or Pipeline script from SCM (branch */main)
//   Server:    once, as root:  sudo bash /home/ubuntu/AmpAtlas/scripts/jenkins-setup.sh
//              (docker group for jenkins + ubuntu, and a sudoers rule letting jenkins run
//              ONLY scripts/deploy.sh, ONLY as ubuntu; no other sudo access)
//
// The image built here is only for the smoke test. Deploy rebuilds in the app checkout
// with its own .env, because NEXT_PUBLIC_* values are baked in at build time.

pipeline {
    agent any

    options {
        timestamps()
        timeout(time: 30, unit: 'MINUTES')
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    // User and path are fixed below, not parameters: Jenkins keeps a job's old parameter
    // values between builds, which is how a stale "ec2-user" kept coming back.
    parameters {
        booleanParam(name: 'DEPLOY', defaultValue: true, description: 'Deploy after a green build on main')
    }

    environment {
        NODE_IMAGE            = 'node:24-bookworm-slim'   // matches the Dockerfile's Node 24
        IMAGE                 = "AmpAtlas:ci-${env.BUILD_NUMBER}"
        SMOKE_CONTAINER       = "AmpAtlas-smoke-${env.BUILD_NUMBER}"
        DOCKER_BUILDKIT       = '1'                       // Dockerfile uses RUN --mount caches
        NEXT_TELEMETRY_DISABLED = '1'
        npm_config_cache      = "${env.WORKSPACE}/.npm"   // writable cache inside the node container
        // Deploy target. Must match the sudoers rule written by scripts/jenkins-setup.sh.
        // (Not named DEPLOY_USER/DEPLOY_PATH, so old saved job parameters can't shadow them.)
        APP_USER              = 'ubuntu'
        APP_DIR               = '/home/ubuntu/AmpAtlas'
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
                // Works in both job types: Multibranch sets BRANCH_NAME ("main"); a plain
                // Pipeline-from-SCM job only sets GIT_BRANCH ("origin/main").
                // DEPLOY is null on the very first build of a job, so treat null as "yes".
                expression {
                    def b = (env.BRANCH_NAME ?: env.GIT_BRANCH ?: '').replaceFirst(/^origin\//, '')
                    return b == 'main' && params.DEPLOY != false
                }
            }
            steps {
                // Preflight gives a clear message instead of a bare sudo error. Then the script
                // runs from the app checkout as its owner: fast-forwards to the commit tested
                // above, rebuilds, and waits until the web container is healthy. Any non-zero
                // exit fails this stage and the build. -n: never hang on a password prompt.
                sh '''
                    set -eu
                    echo "Deploy ${GIT_COMMIT} as ${APP_USER} in ${APP_DIR} (Jenkins runs as $(id -un))"
                    if ! id -u "$APP_USER" >/dev/null 2>&1; then
                        echo "ERROR: user '$APP_USER' does not exist on this host. Fix APP_USER in the Jenkinsfile."
                        exit 1
                    fi
                    if ! sudo -n -u "$APP_USER" -l "$APP_DIR/scripts/deploy.sh" >/dev/null 2>&1; then
                        echo "ERROR: $(id -un) is not allowed to run $APP_DIR/scripts/deploy.sh as $APP_USER."
                        echo "Run once on the server:  sudo bash $APP_DIR/scripts/jenkins-setup.sh"
                        exit 1
                    fi
                    sudo -n -H -u "$APP_USER" "$APP_DIR/scripts/deploy.sh" "$GIT_COMMIT"
                '''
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
