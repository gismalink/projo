#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <git-ref> [repo-dir]" >&2
  echo "Example: $0 origin/master ~/projo" >&2
  exit 1
fi

GIT_REF="$1"
REPO_DIR="${2:-$HOME/projo}"
COMPOSE_FILE="infra/docker-compose.host.yml"
ENV_FILE="infra/.env.host"

cd "$REPO_DIR"

echo "[deploy-prod] repo: $REPO_DIR"
echo "[deploy-prod] fetch ref: $GIT_REF"
if [[ -n "$(git status --porcelain --untracked-files=normal)" ]]; then
  echo "Deployment requires a clean working tree" >&2
  exit 1
fi
git fetch --all --tags --prune

RESOLVED_SHA="$(git rev-parse --verify "${GIT_REF}^{commit}")"
echo "[deploy-prod] resolved sha: $RESOLVED_SHA"

DEFAULT_BRANCH="$(git ls-remote --symref origin HEAD | awk '$1 == "ref:" && $3 == "HEAD" { sub(/^refs\/heads\//, "", $2); print $2 }')"
if [[ "$DEFAULT_BRANCH" != main && "$DEFAULT_BRANCH" != master ]]; then
  echo "Cannot confirm main or master as the origin default branch" >&2
  exit 1
fi
DEFAULT_REF="refs/remotes/origin/$DEFAULT_BRANCH"
if ! git merge-base --is-ancestor "$RESOLVED_SHA" "$DEFAULT_REF"; then
  echo "Production commit must have been merged into $DEFAULT_REF" >&2
  exit 1
fi

export BUILD_VERSION="$RESOLVED_SHA"

git checkout --detach "$RESOLVED_SHA"

if ! git symbolic-ref -q --short HEAD >/dev/null; then
  echo "[deploy-prod] warning: repository is in detached HEAD state at $RESOLVED_SHA"
fi

if [[ ! -f "$COMPOSE_FILE" ]]; then
  echo "[deploy-prod] missing compose file: $COMPOSE_FILE" >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "[deploy-prod] missing env file: $ENV_FILE" >&2
  exit 1
fi

echo "[deploy-prod] recreate prod services"
TMP_DOCKER_CONFIG="$(mktemp -d)"
trap 'rm -rf "$TMP_DOCKER_CONFIG"' EXIT

mkdir -p "$TMP_DOCKER_CONFIG/cli-plugins"
if [[ -d "$HOME/.docker/cli-plugins" ]]; then
  cp -R "$HOME/.docker/cli-plugins/." "$TMP_DOCKER_CONFIG/cli-plugins/"
fi
printf '{}' >"$TMP_DOCKER_CONFIG/config.json"

DOCKER_CONFIG="$TMP_DOCKER_CONFIG" docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" build projo-api-prod projo-web-prod
docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d --force-recreate projo-api-prod projo-web-prod

echo "[deploy-prod] wait api health"
for i in {1..180}; do
  if curl -fsS --max-time 5 https://projo.gismalink.art/api/health/ready | jq -e --arg sha "$BUILD_VERSION" '.status == "ok" and .version == $sha' >/dev/null &&
     curl -fsS --max-time 5 https://projo.gismalink.art/version.json | jq -e --arg sha "$BUILD_VERSION" '.version == $sha' >/dev/null; then
    echo "[deploy-prod] api health ok"
    break
  fi

  if [[ "$i" -eq 180 ]]; then
    echo "[deploy-prod] api health check failed" >&2
    exit 1
  fi

  sleep 2
done

MARKER_DIR=".deploy"
MARKER_FILE="$MARKER_DIR/last-deploy-prod.env"
HISTORY_FILE="$MARKER_DIR/deploy-history.log"
TIMESTAMP_UTC="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

mkdir -p "$MARKER_DIR"
cat >"$MARKER_FILE" <<EOF
DEPLOY_ENV="prod"
DEPLOY_REF="$GIT_REF"
DEPLOY_SHA="$RESOLVED_SHA"
DEPLOY_TIMESTAMP_UTC="$TIMESTAMP_UTC"
EOF
printf '%s\tenv=prod\tsha=%s\tref=%s\n' "$TIMESTAMP_UTC" "$RESOLVED_SHA" "$GIT_REF" >>"$HISTORY_FILE"

echo "[deploy-prod] marker updated: $MARKER_FILE"

echo "[deploy-prod] prod deploy complete for $RESOLVED_SHA"
