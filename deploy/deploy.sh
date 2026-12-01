#!/bin/sh
# shellcheck disable=SC2029 # the project path and the tag are expanded here on purpose
# Builds the image for the production server (x86-64), sends it over SSH and restarts the game.
# If the new version does not become healthy, the previous image and compose file come back.
#   deploy/deploy.sh [ssh-host]   ssh-host: an alias from ~/.ssh/config (default: hosting)
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
host=${1:-${DEPLOY_HOST:-hosting}}
project=/opt/hosting/projects/flag-atlas
tag="flag-atlas:$(date -u +%Y%m%d-%H%M%S)"

docker buildx build --platform linux/amd64 --load -t "$tag" "$root"
docker save "$tag" | gzip -1 | ssh "$host" "gunzip | sudo docker load -q"
ssh "$host" "sudo tee $project/compose.yaml.next >/dev/null" <"$root/deploy/compose.yaml"

ssh "$host" "sudo sh -s" "$project" "$tag" <<'REMOTE'
set -eu
cd "$1"
tag=$2
up() { docker compose --env-file env/hosts.env --env-file images.env up -d --wait --wait-timeout 60; }

[ -f images.env ] && cp images.env images.env.previous
[ -f compose.yaml ] && cp compose.yaml compose.yaml.previous
mv compose.yaml.next compose.yaml
echo "FLAG_ATLAS_IMAGE=$tag" >images.env

if up; then
  echo "deployed $tag"
  exit 0
fi
echo "$tag is not healthy: rolling back" >&2
[ -f images.env.previous ] && cp images.env.previous images.env
[ -f compose.yaml.previous ] && cp compose.yaml.previous compose.yaml
up
exit 1
REMOTE
