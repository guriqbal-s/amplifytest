// AmpAtlas CI/CD — declarative pipeline.
//
// Flow: typecheck → build the Docker image → boot it and wait for /api/health →
// (main only) deploy on this same EC2 host via scripts/deploy.sh.
//
// Jenkins runs on the EC2 instance that serves the app. It needs:
//   Plugins:   Pipeline, Git, Docker Pipeline, Timestamper
//   Docker:    sudo usermod -aG docker jenkins && sudo systemctl restart jenkins
//   Job type:  Multibranch Pipeline, or Pipeline script from SCM (branch */main)
//   Sudoers:   let jenkins run ONLY the deploy script as the checkout's owner.
//              sudo visudo -f /etc/sudoers.d/jenkins-deploy   and add the line:
//                jenkins ALL=(ec2-user) NOPASSWD: /home/ec2-user/ampatlas/scripts/deploy.sh
//              (Ubuntu: replace ec2-user with ubuntu, and DEPLOY_USER/DEPLOY_PATH below.)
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

    parameters {
        string(name: 'DEPLOY_USER', defaultValue: 'ec2-user', description: 'Owner of the app checkout (ec2-user on Amazon Linux, ubuntu on Ubuntu)')
        string(name: 'DEPLOY_PATH', defaultValue: '/home/ec2-user/ampatlas', description: 'Absolute path of the app checkout (holds .env and docker-compose.yml)')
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
                // Works in both job types: Multibranch sets BRANCH_NAME ("main"); a plain
                // Pipeline-from-SCM job only sets GIT_BRANCH ("origin/main").
                // DEPLOY is null on the very first build of a job, so treat null as "yes".
                expression {
                    def b = (env.BRANCH_NAME ?: env.GIT_BRANCH ?: '').replaceFirst(/^origin\//, '')
                    return b == 'main' && params.DEPLOY != false
                }
            }
            environment {
                // Explicit, so the first build (before Jenkins has stored the parameters) has them too.
                DEPLOY_USER = "${params.DEPLOY_USER ?: 'ec2-user'}"
                DEPLOY_PATH = "${params.DEPLOY_PATH ?: '/home/ec2-user/ampatlas'}"
            }
            steps {
                // Runs the script from the app checkout as its owner: fast-forwards it to the
                // commit tested above, rebuilds, and waits until the web container is healthy.
                // -n: fail at once (instead of hanging) if the sudoers rule is missing.
                sh 'sudo -n -u "$DEPLOY_USER" "$DEPLOY_PATH/scripts/deploy.sh" "$GIT_COMMIT"'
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
