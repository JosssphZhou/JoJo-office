#!/usr/bin/env bash
# One foreground command owns the visitor server and its temporary Cloudflare tunnel.
set -euo pipefail
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${AGENT_OFFICE_VISITOR_PORT:-4720}"
die() { echo "visitor-tunnel.sh: $*" >&2; exit 1; }
while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) [[ $# -ge 2 ]] || die "--port 需要端口号"; PORT="$2"; shift 2 ;;
    -h|--help) echo "用法：deploy/visitor-tunnel.sh [--port 4720]。打印临时地址，Ctrl+C 同时停止办公室和隧道。"; exit 0 ;;
    *) die "未知参数 $1，运行 --help 查看用法" ;;
  esac
done
[[ "$PORT" =~ ^[0-9]{1,5}$ ]] && (( 10#$PORT > 0 && 10#$PORT < 65536 )) || die "端口必须是 1 到 65535 的整数"
PORT=$((10#$PORT))
command -v node >/dev/null || die "请先安装 Node.js 20 或更新版本"
command -v cloudflared >/dev/null || die "请先运行 brew install cloudflared"
[[ -f "$REPO_DIR/dist/server/server/visitor/main.js" && -f "$REPO_DIR/dist/public/index.html" ]] || die "请先在仓库运行 npm run build"

# Fail before opening a tunnel if the port belongs to another service.
node --input-type=module -e '
  import net from "node:net";
  const server = net.createServer();
  server.on("error", () => { console.error("端口已占用，请换一个 --port"); process.exit(1); });
  server.listen(Number(process.argv[1]), "127.0.0.1", () => server.close());
' "$PORT"

TEMP_DIR="$(mktemp -d)"
SERVER_PID=""; TUNNEL_PID=""
cleanup() {
  local code=$?
  trap - EXIT INT TERM HUP
  for pid in "$TUNNEL_PID" "$SERVER_PID"; do
    if [[ -n "$pid" ]]; then kill -TERM "$pid" 2>/dev/null || true; fi
  done
  for pid in "$TUNNEL_PID" "$SERVER_PID"; do
    if [[ -n "$pid" ]]; then wait "$pid" 2>/dev/null || true; fi
  done
  rm -rf "${TEMP_DIR:?}"
  echo "访客办公室和临时隧道已停止。"
  exit "$code"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
node "$REPO_DIR/bin/agent-office.js" visitor --host 127.0.0.1 --port "$PORT" --address-header cf-connecting-ip >"$TEMP_DIR/server.log" 2>&1 &
SERVER_PID=$!
if ! node --input-type=module -e '
  const url = `http://127.0.0.1:${process.argv[1]}/api/health`;
  for (let i = 0; i < 60; i++) {
    try {
      process.kill(Number(process.argv[2]), 0);
    } catch { process.exit(1); }
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(500) });
      if (r.ok && (await r.json()).visitor === true) process.exit(0);
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  process.exit(1);
' "$PORT" "$SERVER_PID"; then
  cat "$TEMP_DIR/server.log" >&2
  die "访客办公室启动失败，没有开启隧道"
fi
echo "本机访客办公室：http://127.0.0.1:$PORT"
# An explicit empty config avoids using the user's named tunnels or credentials.
printf '{}\n' >"$TEMP_DIR/config.yml"
# HTTP/2 also works on networks that block QUIC's outbound UDP port.
cloudflared tunnel --config "$TEMP_DIR/config.yml" --no-autoupdate --protocol http2 --url "http://127.0.0.1:$PORT" >"$TEMP_DIR/tunnel.log" 2>&1 &
TUNNEL_PID=$!
URL=""
for ((i=0; i<90; i++)); do
  kill -0 "$SERVER_PID" 2>/dev/null && kill -0 "$TUNNEL_PID" 2>/dev/null || break
  URL=$(sed -nE 's/.*(https:\/\/[a-z0-9-]+\.trycloudflare\.com).*/\1/p' "$TEMP_DIR/tunnel.log" | head -n 1)
  if [[ -n "$URL" ]] && grep -q 'Registered tunnel connection' "$TEMP_DIR/tunnel.log"; then break; fi
  sleep 1
done
if [[ -z "$URL" ]] || ! grep -q 'Registered tunnel connection' "$TEMP_DIR/tunnel.log"; then
  cat "$TEMP_DIR/tunnel.log" >&2
  die "临时隧道未连接，办公室将同时停止。请检查网络后重试。"
fi
echo "临时访客地址：$URL"
echo "按 Ctrl+C 同时停止办公室和隧道。"
while kill -0 "$SERVER_PID" 2>/dev/null && kill -0 "$TUNNEL_PID" 2>/dev/null; do sleep 1; done
cat "$TEMP_DIR/server.log" "$TEMP_DIR/tunnel.log" >&2
die "办公室或隧道已退出，正在停止另一进程"
