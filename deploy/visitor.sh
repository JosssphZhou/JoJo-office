#!/usr/bin/env bash
# Put the visitor office (docs/访客模式.md) on Fly.io: a public page anyone with the link can walk into,
# with demo employees only. Nothing of your own office goes with it.
#
#   deploy/visitor.sh up        create the app if it isn't there, build this checkout and deploy it
#   deploy/visitor.sh build     build locally with Docker, without a Fly.io account
#   deploy/visitor.sh status    the app, its machine and its address
#   deploy/visitor.sh logs      follow its logs
#   deploy/visitor.sh turn      give it a Cloudflare TURN key, so voice gets through strict networks
#   deploy/visitor.sh destroy   delete the app (asks first)
#
# The image is deploy/visitor/Dockerfile and the settings are deploy/visitor/fly.toml. It needs flyctl,
# signed in (`fly auth login`), and a payment method on the Fly.io organization.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
APP="${AGENT_OFFICE_VISITOR_APP:-agent-office-visitor}"
REGION="${AGENT_OFFICE_VISITOR_REGION:-nrt}"
ORG="${AGENT_OFFICE_VISITOR_ORG:-personal}"
YES=0
TEMP_DIR=""
trap '[[ -z "$TEMP_DIR" ]] || rm -rf "${TEMP_DIR:?}"' EXIT

usage() {
  cat <<'EOF'
The visitor office on Fly.io.

Usage: deploy/visitor.sh <command> [options]

Commands
  build      Build the visitor image locally with Docker; no Fly login or deployment
  up         Create the app if it isn't there, build this checkout and deploy it. Prints its address.
  status     The app, its machine and its address
  logs       Follow its logs
  turn       Store a Cloudflare Realtime TURN key (AGENT_OFFICE_TURN_CF_KEY_ID and
             AGENT_OFFICE_TURN_CF_TOKEN, read from the environment) as secrets of the app
  destroy    Delete the app (asks you to type its name first)

Options
  --app <name>      Fly app name, which is also its address: https://<name>.fly.dev
                    (default agent-office-visitor, env AGENT_OFFICE_VISITOR_APP). Names are
                    unique across all of Fly.io, so pick your own
  --region <code>   Where it runs (default nrt, Tokyo; `fly platform regions` lists them)
  --org <slug>      Fly organization (default personal)
  --yes             Don't ask before destroy

Local build: AGENT_OFFICE_VISITOR_IMAGE sets the tag (default agent-office-visitor:local).
DOCKER_DEFAULT_PLATFORM can select linux/amd64 for Fly.io.
EOF
}

die() { echo "visitor.sh: $*" >&2; exit 1; }

[[ $# -gt 0 ]] || { usage; exit 2; }
CMD="$1"
shift
while [[ $# -gt 0 ]]; do
  case "$1" in
    --app) APP="${2:?--app needs a name}"; shift 2 ;;
    --region) REGION="${2:?--region needs a code}"; shift 2 ;;
    --org) ORG="${2:?--org needs a slug}"; shift 2 ;;
    --yes) YES=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) die "unknown option $1 (see deploy/visitor.sh --help)" ;;
  esac
done
[[ "$APP" =~ ^[a-z0-9][a-z0-9-]*$ ]] || die "an app name is lower-case letters, digits and dashes"
[[ "$REGION" =~ ^[a-z0-9]{3}$ ]] || die "--region needs a three-character region code, for example nrt"

preflight() {
  # Homebrew and Fly's installer put both names on PATH.
  FLYCTL=$(command -v flyctl || command -v fly) || die "未安装 flyctl。运行 brew install flyctl，再运行 fly auth login。安装说明：https://fly.io/docs/flyctl/install/"
  export FLY_NO_UPDATE_CHECK=1
  "$FLYCTL" auth whoami >/dev/null 2>&1 </dev/null || die "无法确认 Fly.io 登录状态。先检查网络，再运行 fly auth login。尚未创建或部署应用。"
}

case "$CMD" in
  build)
    command -v docker >/dev/null || die "未安装 Docker 命令行。macOS 可运行 brew install colima docker，再运行 colima start --cpu 2 --memory 2。"
    docker info >/dev/null 2>&1 || die "无法连接 Docker。使用 Colima 时先运行 colima start --cpu 2 --memory 2。"
    docker build -f "$SCRIPT_DIR/visitor/Dockerfile" -t "${AGENT_OFFICE_VISITOR_IMAGE:-agent-office-visitor:local}" "$REPO_DIR"
    ;;
  up)
    preflight
    command -v node >/dev/null || die "Node.js is required to read the Fly.io app list"
    # This app's fly.toml: the one in deploy/visitor/ with its name and region put in.
    TEMP_DIR="$(mktemp -d)"
    TOML="$TEMP_DIR/fly.toml"
    sed -e "s/^app = .*/app = \"$APP\"/" -e "s/^primary_region = .*/primary_region = \"$REGION\"/" "$SCRIPT_DIR/visitor/fly.toml" >"$TOML"
    "$FLYCTL" apps list --org "$ORG" --json >"$TEMP_DIR/apps.json" </dev/null || die "无法读取组织 $ORG 的应用。请检查组织名称、网络和权限；尚未创建或部署应用。"
    EXISTS=$(node --input-type=module -e '
      import { readFileSync } from "node:fs";
      const apps = JSON.parse(readFileSync(process.argv[1], "utf8"));
      if (!Array.isArray(apps)) throw new Error("Unexpected Fly.io app list");
      console.log(apps.some(app => (app.Name ?? app.name) === process.argv[2]) ? "yes" : "no");
    ' "$TEMP_DIR/apps.json" "$APP") || die "无法解析 Fly.io 应用列表；尚未创建或部署应用。"
    if [[ "$EXISTS" == no ]]; then
      echo "Creating the Fly.io app $APP"
      "$FLYCTL" apps create "$APP" --org "$ORG" </dev/null || die "couldn't create the app (the name may be taken: pass --app <another-name>)"
    fi
    echo "Building and deploying this checkout as $APP in $REGION (a few minutes)"
    # One machine (--ha=false): everyone has to be in the same office.
    "$FLYCTL" deploy "$REPO_DIR" --config "$TOML" --dockerfile "$SCRIPT_DIR/visitor/Dockerfile" \
      --ignorefile "$SCRIPT_DIR/visitor/Dockerfile.dockerignore" --remote-only --ha=false --primary-region "$REGION" --regions "$REGION" --wait-timeout 10m --yes </dev/null
    echo
    echo "The visitor office is at https://$APP.fly.dev"
    ;;
  status)
    preflight
    "$FLYCTL" status --app "$APP"
    echo "https://$APP.fly.dev"
    ;;
  logs)
    preflight
    "$FLYCTL" logs --app "$APP"
    ;;
  turn)
    preflight
    [[ -n "${AGENT_OFFICE_TURN_CF_KEY_ID:-}" && -n "${AGENT_OFFICE_TURN_CF_TOKEN:-}" ]] ||
      die "set AGENT_OFFICE_TURN_CF_KEY_ID and AGENT_OFFICE_TURN_CF_TOKEN in the environment first (a Cloudflare Realtime TURN key and its API token)"
    # Read from stdin, so neither shows up in the process list.
    printf 'AGENT_OFFICE_TURN_CF_KEY_ID=%s\nAGENT_OFFICE_TURN_CF_TOKEN=%s\n' "$AGENT_OFFICE_TURN_CF_KEY_ID" "$AGENT_OFFICE_TURN_CF_TOKEN" |
      "$FLYCTL" secrets import --app "$APP"
    echo "Stored. The office asks Cloudflare for a TURN login when it next starts."
    ;;
  destroy | down)
    preflight
    if [[ $YES -ne 1 ]]; then
      read -r -p "This deletes the Fly.io app $APP. Type its name to go on: " typed
      [[ "$typed" == "$APP" ]] || die "not deleted"
    fi
    "$FLYCTL" apps destroy "$APP" --yes
    ;;
  -h | --help | help)
    usage
    ;;
  *)
    usage >&2
    exit 2
    ;;
esac
