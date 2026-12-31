import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { STUDIO_VERSION } from './runtime.mjs'

const defaultSourceRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')

export const RELEASE_WHITELIST = [
  'src/live/voice.py',
  'src/chat/deepseek.ts',
  'src/core/context.ts',
  'src/core/memory.ts',
  'src/core/personal.ts',
  'src/core/activity.ts',
  'src/core/journal.ts',
  'src/core/goals.ts',
  'src/inference/runtime.ts',
  'src/simulation/engine.ts',
  'src/simulation/review.ts',
  'src/simulation/personal.ts',
  'src/simulation/extract.ts',
  'web/decision.js',
  'src/stage/handler.ts',
  'src/stage/probe.ts',
  'src/stage/store.ts',
  'web/ring.js',
  'web/stage/index.html',
  'web/stage/stage.css',
  'web/stage/stage.js',
  'src/adapters/cli.ts',
  'src/adapters/mcp.ts',
  'src/adapters/query.ts',
  'studio/profile.js',
  'studio/workbench.js',
  'studio/insights.js',
  'studio/insights.css',
  'studio/reports.js',
  'studio/reports.css',
  'studio/goals.js',
  'studio/goals.css',
  'studio/scenarios.js',
  'studio/scenarios.css',
  'studio/vault.js',
  'studio/vault.mjs',
  'studio/vault.css',
  'studio/profile.css',
  'studio/remember.mjs',
  'studio/README.md',
  'studio/agent.mjs',
  'studio/app.js',
  'studio/audit_audio.py',
  'studio/capture.js',
  'studio/config.js',
  'studio/deepseek.mjs',
  'studio/index.html',
  'studio/licenses/faster-whisper-MIT.txt',
  'studio/listen.mjs',
  'studio/listen.py',
  'studio/microphone.js',
  'studio/narrator.mjs',
  'studio/narrator.py',
  'studio/particles.js',
  'studio/pcm_input.py',
  'studio/playback.js',
  'studio/prepare_voice.py',
  'studio/preview.mjs',
  'studio/runtime.mjs',
  'studio/server.mjs',
  'studio/speech_env.py',
  'studio/style.css',
  'studio/tempo.py',
  'studio/tools.mjs',
  'studio/web.mjs',
  'studio/启动LifeOS.command',
]

export const EXCLUDED_ITEMS = [
  'data/personal/（个人记忆，仅限本机）',
  'data/studio-pcm（本机隔离语音运行时，需单独核查或由用户本机初始化）',
  'data/studio-speech（旧开发目录，禁止随包交付）',
  'voices/（样音与参考配置，待 P0-3/P0-6 权属与许可复核后单独决定）',
  '.env 与 studio/.env（密钥与个人环境变量）',
  '~/Desktop/账号分析大号 及个人业务资料（禁止随包交付）',
  '独立服务启动脚本、演示数据库、测试脚本与模型权重',
]

const FORBIDDEN_SEGMENTS = new Set([
  '.env',
  '.DS_Store',
  '.git',
  'node_modules',
  'studio-speech',
  'studio-pcm',
  'check_browser.py',
  'check_mic.py',
  'check_pcm.py',
  'verify.mjs',
])

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

function renderInstallScript() {
  return `#!/bin/zsh
set -euo pipefail

PKG_DIR="\${0:A:h}"
ACTION="\${1:-}"
shift || true

PREFIX="\${HOME}/Applications/LifeOS-Studio"
PURGE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prefix)
      [[ $# -ge 2 ]] || { echo "缺少 --prefix 参数值" >&2; exit 1; }
      PREFIX="$2"
      shift 2
      ;;
    --purge)
      PURGE=1
      shift
      ;;
    *)
      echo "未知参数: $1" >&2
      exit 1
      ;;
  esac
done

usage() {
  echo "用法: ./install.sh <install|upgrade|uninstall> [--prefix <安装目录>] [--purge]"
}

copy_program_files() {
  local target="$1"
  mkdir -p "$target"
  node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const pkgDir = process.argv[1];
    const target = process.argv[2];
    const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, "release-manifest.json"), "utf8"));
    for (const item of manifest.files) {
      if (item.path === "install.sh") continue;
      const src = path.join(pkgDir, item.path);
      const dst = path.join(target, item.path);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      if (item.executable) fs.chmodSync(dst, 0o755);
    }
    fs.copyFileSync(path.join(pkgDir, "release-manifest.json"), path.join(target, "release-manifest.json"));
  ' "$PKG_DIR" "$target"
}

case "$ACTION" in
  install)
    if [[ -f "$PREFIX/release-manifest.json" ]]; then
      echo "目标目录已安装 LifeOS Studio：$PREFIX。如需升级请使用 upgrade。" >&2
      exit 1
    fi
    copy_program_files "$PREFIX"
    echo "安装完成：$PREFIX"
    echo "下一步：运行 node \\"$PREFIX/studio/runtime.mjs\\" 检查运行环境；如需导入个人资料，请放入 \\"$PREFIX/user-data\\" 或设置 STUDIO_ACCOUNT。"
    ;;
  upgrade)
    if [[ ! -f "$PREFIX/release-manifest.json" ]]; then
      echo "目标目录尚未安装 LifeOS Studio：$PREFIX。请先使用 install。" >&2
      exit 1
    fi
    copy_program_files "$PREFIX"
    echo "升级完成：$PREFIX（已保留 user-data、.env 与本机 data 目录）"
    ;;
  uninstall)
    if [[ ! -f "$PREFIX/release-manifest.json" ]]; then
      echo "未在目标目录找到 LifeOS Studio 安装清单：$PREFIX" >&2
      exit 1
    fi
    node -e '
      const fs = require("node:fs");
      const path = require("node:path");
      const target = process.argv[1];
      const manifestPath = path.join(target, "release-manifest.json");
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      for (const item of manifest.files) {
        if (item.path === "install.sh") continue;
        const p = path.join(target, item.path);
        if (fs.existsSync(p)) fs.rmSync(p, { force: true });
      }
      fs.rmSync(manifestPath, { force: true });
      function prune(dir) {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir)) {
          const full = path.join(dir, entry);
          if (fs.statSync(full).isDirectory()) prune(full);
        }
        if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
      }
      prune(target);
    ' "$PREFIX"
    if [[ "$PURGE" -eq 1 && -d "$PREFIX" ]]; then
      rm -rf "$PREFIX"
      echo "已卸载并彻底清理目录：$PREFIX"
    elif [[ -d "$PREFIX" ]]; then
      echo "程序文件已卸载。以下用户数据或配置已保留：$PREFIX"
    else
      echo "已完整卸载：$PREFIX"
    fi
    ;;
  *)
    usage >&2
    exit 1
    ;;
esac
`
}

export function assembleRelease({
  sourceRoot = defaultSourceRoot,
  outDir,
  version = STUDIO_VERSION,
  force = false,
} = {}) {
  if (!outDir) throw Error('必须指定 outDir 输出目录')
  const targetDir = resolve(outDir)
  if (existsSync(targetDir)) {
    if (!force) throw Error(`输出目录已存在：${targetDir}（如确认覆盖请传入 force）`)
    rmSync(targetDir, { recursive: true, force: true })
  }
  mkdirSync(targetDir, { recursive: true })

  const entries = []
  for (const relPath of [...RELEASE_WHITELIST].sort()) {
    const src = resolve(sourceRoot, relPath)
    if (!existsSync(src)) throw Error(`白名单源文件缺失：${relPath}`)
    const dst = resolve(targetDir, relPath)
    mkdirSync(dirname(dst), { recursive: true })
    copyFileSync(src, dst)
    const mode = statSync(src).mode
    const executable = Boolean(mode & 0o111)
    if (executable) chmodSync(dst, 0o755)
    entries.push({
      path: relPath,
      size: statSync(dst).size,
      sha256: sha256File(dst),
      executable,
    })
  }

  const installPath = resolve(targetDir, 'install.sh')
  writeFileSync(installPath, renderInstallScript(), 'utf8')
  chmodSync(installPath, 0o755)
  entries.push({
    path: 'install.sh',
    size: statSync(installPath).size,
    sha256: sha256File(installPath),
    executable: true,
  })
  entries.sort((a, b) => a.path.localeCompare(b.path))

  const manifest = {
    product: 'LifeOS Studio',
    version,
    packagingMode: 'source-whitelist-no-runtime',
    builtAt: new Date().toISOString(),
    fileCount: entries.length,
    files: entries,
    excluded: EXCLUDED_ITEMS,
    notices: [
      '本交付目录仅按白名单组装自有程序与必需的第三方许可声明，不包含 Python 运行时、模型权重、样音和个人资料。',
      '正式公开发行前仍需按 P0-3 与 P0-6 完成最终制品许可、模型与权属复核。',
    ],
  }
  writeFileSync(
    resolve(targetDir, 'release-manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8',
  )
  return { targetDir, manifest }
}

function walkFiles(dir, root = dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const rel = relative(root, full).split('\\').join('/')
    if (statSync(full).isDirectory()) {
      walkFiles(full, root, out)
    } else {
      out.push(rel)
    }
  }
  return out.sort()
}

export function verifyRelease(releaseDir) {
  const root = resolve(releaseDir)
  const manifestPath = resolve(root, 'release-manifest.json')
  if (!existsSync(manifestPath)) {
    return { ok: false, errors: ['缺少 release-manifest.json'] }
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const errors = []
  const actualFiles = walkFiles(root).filter((p) => p !== 'release-manifest.json')
  const expectedMap = new Map(manifest.files.map((f) => [f.path, f]))

  for (const rel of actualFiles) {
    for (const seg of rel.split('/')) {
      if (FORBIDDEN_SEGMENTS.has(seg)) errors.push(`存在禁止交付项：${rel}`)
    }
    if (!expectedMap.has(rel)) {
      errors.push(`存在清单外多余文件：${rel}`)
    }
  }

  for (const item of manifest.files) {
    const full = resolve(root, item.path)
    if (!existsSync(full)) {
      errors.push(`缺少清单文件：${item.path}`)
      continue
    }
    const size = statSync(full).size
    const hash = sha256File(full)
    if (size !== item.size || hash !== item.sha256) {
      errors.push(`文件哈希或大小不匹配：${item.path}`)
    }
  }

  return {
    ok: errors.length === 0,
    version: manifest.version,
    fileCount: manifest.files.length,
    errors,
  }
}

const isMain =
  process.argv[1] &&
  realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))
if (isMain) {
  const args = process.argv.slice(2)
  const getArg = (flag) => {
    const idx = args.indexOf(flag)
    return idx >= 0 ? args[idx + 1] : undefined
  }
  const verifyTarget = getArg('--verify')
  if (verifyTarget) {
    const res = verifyRelease(verifyTarget)
    if (!res.ok) {
      console.error('交付目录校验失败：\n' + res.errors.join('\n'))
      process.exit(1)
    }
    console.log(`交付目录校验通过：版本 ${res.version}，共 ${res.fileCount} 个白名单文件。`)
  } else {
    const outDir = getArg('--out')
    const version = getArg('--version') || STUDIO_VERSION
    const force = args.includes('--force')
    if (!outDir) {
      console.error(
        '用法：\n  node studio/package_release.mjs --out <目录> [--version <版本>] [--force]\n  node studio/package_release.mjs --verify <目录>',
      )
      process.exit(1)
    }
    const { targetDir, manifest } = assembleRelease({ outDir, version, force })
    console.log(
      `白名单交付目录组装完成：${targetDir}（版本 ${manifest.version}，共 ${manifest.fileCount} 个文件）`,
    )
  }
}
