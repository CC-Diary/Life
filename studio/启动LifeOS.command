#!/bin/zsh
cd "${0:A:h}" || exit 1
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  echo '未找到 node 命令，请先安装 Node 24.2+。' >&2
  exit 1
fi

DIAG_JSON="$(node runtime.mjs --json)" || {
  echo '运行环境诊断失败，请检查 studio/runtime.mjs。' >&2
  exit 1
}

read_field() {
  node -e '
    const d = JSON.parse(process.argv[1]);
    const path = process.argv[2].split(".");
    let cur = d;
    for (const k of path) cur = cur?.[k];
    if (Array.isArray(cur)) process.stdout.write(cur.join("\n"));
    else if (cur !== undefined && cur !== null) process.stdout.write(String(cur));
  ' "$DIAG_JSON" "$1"
}

ACTION="$(read_field diagnosis.action)"
URL="$(read_field diagnosis.url)"
MSG="$(read_field diagnosis.message)"
WARNINGS="$(read_field diagnosis.warnings)"

if [[ "$1" != "--stage" || "$ACTION" == blocked ]]; then
  echo "$MSG"
fi
if [[ -n "$WARNINGS" ]]; then
  while IFS= read -r line; do
    [[ -n "$line" ]] && echo "提示：$line"
  done <<< "$WARNINGS"
fi

mode=()
target="http://127.0.0.1:4319/"
if [[ "$1" == "--stage" ]]; then
  target="${target}stage/"
  if [[ "$ACTION" == "need_key" ]]; then
    mode=(--profile-only)
    ACTION=local_stage
  fi
fi
if [[ "$ACTION" == open && "$URL" == http://127.0.0.1:4319/ ]]; then
  if [[ "$(read_field p4319.status.capabilities.stage)" != true ]]; then
    echo '当前 4319 为旧版，请在旧终端按 Ctrl+C 关闭后再启动。'
    exit 1
  fi
  URL="$target"
elif [[ "$1" == "--stage" && ( "$ACTION" == start_preview || "$ACTION" == open ) ]]; then
  echo '旧服务不支持比赛演示，请先关闭旧服务再启动。'
  exit 1
fi
case "$ACTION" in
  open)
    echo "正在打开 $URL"
    open "$URL"
    exit 0
    ;;
  blocked)
    exit 1
    ;;
  start_preview)
    (for i in {1..30}; do
      sleep .3
      if curl -fsS http://127.0.0.1:4320/status 2>/dev/null | grep -q '"lifeos-studio"'; then
        open http://127.0.0.1:4320/
        break
      fi
    done) &
    exec node preview.mjs
    ;;
  local_stage)
    echo "比赛演示使用本机虚构案例，可离线验证。$target"
    ;;
  need_key)
    echo '仅使用 DeepSeek。提问、最近四轮对话和匹配到的已授权个人记忆、作品指标、标题、受众摘要、候选方向及规则会发给 DeepSeek。配音留在本机。'
    if [[ ! -t 0 ]]; then
      echo '当前非交互终端且未配置 DEEPSEEK_API_KEY，已停止启动。' >&2
      exit 1
    fi
    read -rs 'DEEPSEEK_API_KEY?DeepSeek API Key（隐藏输入，直接回车可管理本机记忆和比赛演示） › '
    echo
    if [[ -n "$DEEPSEEK_API_KEY" ]]; then
      export DEEPSEEK_API_KEY
    else
      mode=(--profile-only)
    fi
    ;;
  start_server)
    echo '仅使用 DeepSeek。提问、最近四轮对话和匹配到的已授权个人记忆、作品指标、标题、受众摘要、候选方向及规则会发给 DeepSeek。配音留在本机。'
    ;;
  *)
    echo "未知启动状态：$ACTION" >&2
    exit 1
    ;;
esac

(for i in {1..30}; do
  sleep .3
  if curl -fsS http://127.0.0.1:4319/status 2>/dev/null | grep -q '"lifeos-studio"'; then
    open "$target"
    break
  fi
done) &
exec node --env-file-if-exists=../.env --env-file-if-exists=.env server.mjs "${mode[@]}"
