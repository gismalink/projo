#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <git-ref> [repo-dir]"
  echo "Example: $0 origin/master ~/projo"
  exit 1
fi

GIT_REF="$1"
REPO_DIR="${2:-$HOME/projo}"
COMPOSE_FILE="infra/docker-compose.host.yml"
ENV_FILE="infra/.env.host"

if [[ "$GIT_REF" =~ ^(origin/main|main|origin/master|master)$ ]] && [[ "${ALLOW_TEST_FROM_MAIN:-0}" != "1" ]]; then
  echo "[deploy-test] blocked by policy: test deploy should use feature branch ref (example: origin/feature/<name>)"
  echo "[deploy-test] if this is an explicit exception, set ALLOW_TEST_FROM_MAIN=1"
  exit 1
fi

cd "$REPO_DIR"

echo "[deploy-test] repo: $REPO_DIR"
echo "[deploy-test] fetch ref: $GIT_REF"
if [[ -n "$(git status --porcelain --untracked-files=normal)" ]]; then
  echo "Deployment requires a clean working tree" >&2
  exit 1
fi
git fetch --all --tags --prune

RESOLVED_SHA="$(git rev-parse --verify "${GIT_REF}^{commit}")"
echo "[deploy-test] resolved sha: $RESOLVED_SHA"

export BUILD_VERSION="$RESOLVED_SHA"

git checkout --detach "$RESOLVED_SHA"

if ! git symbolic-ref -q --short HEAD >/dev/null; then
  echo "[deploy-test] warning: repository is in detached HEAD state at $RESOLVED_SHA"
fi

if [[ ! -f "$COMPOSE_FILE" ]]; then
  echo "[deploy-test] missing compose file: $COMPOSE_FILE"
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "[deploy-test] missing env file: $ENV_FILE"
  exit 1
fi

echo "[deploy-test] recreate test services"
TMP_DOCKER_CONFIG="$(mktemp -d)"
trap 'rm -rf "$TMP_DOCKER_CONFIG"' EXIT

# On macOS (Docker Desktop), docker auth can be delegated to Keychain, which is
# not available in non-interactive SSH sessions. Use a temp docker config without
# credsStore, but keep the compose plugin available by copying cli-plugins.
mkdir -p "$TMP_DOCKER_CONFIG/cli-plugins"
if [[ -d "$HOME/.docker/cli-plugins" ]]; then
  cp -R "$HOME/.docker/cli-plugins/." "$TMP_DOCKER_CONFIG/cli-plugins/"
fi
printf '{}' >"$TMP_DOCKER_CONFIG/config.json"

DOCKER_CONFIG="$TMP_DOCKER_CONFIG" docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" build projo-api-test projo-web-test
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d --force-recreate projo-api-test projo-web-test

echo "[deploy-test] wait api health"
for i in {1..180}; do
  if curl -fsS --max-time 5 https://test.projo.gismalink.art/api/health/ready | jq -e --arg sha "$BUILD_VERSION" '.status == "ok" and .version == $sha' >/dev/null &&
     curl -fsS --max-time 5 https://test.projo.gismalink.art/version.json | jq -e --arg sha "$BUILD_VERSION" '.version == $sha' >/dev/null; then
    echo "[deploy-test] api health ok"
    break
  fi

  if [[ "$i" -eq 180 ]]; then
    echo "[deploy-test] api health check failed"
    exit 1
  fi

  sleep 2
done

MARKER_DIR=".deploy"
MARKER_FILE="$MARKER_DIR/last-deploy-test.env"
HISTORY_FILE="$MARKER_DIR/deploy-history.log"
TIMESTAMP_UTC="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

mkdir -p "$MARKER_DIR"
cat >"$MARKER_FILE" <<EOF
DEPLOY_ENV="test"
DEPLOY_REF="$GIT_REF"
DEPLOY_SHA="$RESOLVED_SHA"
DEPLOY_TIMESTAMP_UTC="$TIMESTAMP_UTC"
EOF
printf '%s\tenv=test\tsha=%s\tref=%s\n' "$TIMESTAMP_UTC" "$RESOLVED_SHA" "$GIT_REF" >>"$HISTORY_FILE"

echo "[deploy-test] marker updated: $MARKER_FILE"

echo "[deploy-test] test deploy complete for $RESOLVED_SHA"
