import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveDataSource } from './tools.mjs'

export const STUDIO_SERVICE = 'lifeos-studio'
export const STUDIO_VERSION = '0.5.0'

const studioDirDefault = fileURLToPath(new URL('.', import.meta.url))
const rootDirDefault = resolve(studioDirDefault, '..')

export function checkNodeVersion(version = process.versions.node) {
  const [major = 0, minor = 0] = String(version)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0)
  const ok = major > 24 || (major === 24 && minor >= 2)
  return {
    ok,
    version: String(version),
    message: ok
      ? `Node v${version} 满足要求`
      : `当前 Node 为 v${version}，建议使用 Node 24.2+ 以支持完整启动参数`,
  }
}

export function checkVoiceRuntime({
  rootDir = rootDirDefault,
  runtimeDir = process.env.STUDIO_VOICE_DIR?.trim() || resolve(rootDir, 'data/studio-pcm'),
} = {}) {
  const manifestPath = resolve(runtimeDir, 'manifest.json')
  const pythonPath = resolve(runtimeDir, 'bin/python')
  if (!existsSync(manifestPath) || !existsSync(pythonPath)) {
    return {
      ok: false,
      code: 'missing_voice_runtime',
      runtimeDir,
      pythonPath,
      message:
        '缺少独立语音环境（data/studio-pcm），将保留文字提问与字幕回退，不回退到旧共享环境。如需语音请运行 python3 -B studio/prepare_voice.py',
    }
  }
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (!manifest || typeof manifest !== 'object') throw Error('invalid')
    return {
      ok: true,
      code: 'runtime_present',
      runtimeDir,
      pythonPath,
      message: '已检测到独立 PCM 语音环境（data/studio-pcm）',
    }
  } catch {
    return {
      ok: false,
      code: 'invalid_voice_runtime',
      runtimeDir,
      pythonPath,
      message:
        '独立语音环境清单（data/studio-pcm/manifest.json）损坏，将停用语音并保留文字与字幕回退，不回退到旧共享环境',
    }
  }
}

function envFileHasKey(filePath) {
  if (!existsSync(filePath)) return false
  try {
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/)
    for (const raw of lines) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const match = line.match(/^(?:export\s+)?DEEPSEEK_API_KEY\s*=\s*(.*)$/)
      if (!match) continue
      const val = match[1].trim().replace(/^['"]|['"]$/g, '').trim()
      if (val) return true
    }
  } catch {
    return false
  }
  return false
}

export function hasDeepSeekKey({
  env = process.env,
  rootDir = rootDirDefault,
  studioDir = studioDirDefault,
} = {}) {
  if (env.DEEPSEEK_API_KEY?.trim()) return { ok: true, source: 'env' }
  if (envFileHasKey(resolve(studioDir, '.env'))) return { ok: true, source: 'studio_env' }
  if (envFileHasKey(resolve(rootDir, '.env'))) return { ok: true, source: 'root_env' }
  return { ok: false, source: 'none' }
}

async function fetchWithTimeout(url, fetchImpl, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { redirect: 'error', signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

export async function probeEndpoint(baseUrl, { fetchImpl = fetch, timeoutMs = 1500 } = {}) {
  const cleanBase = baseUrl.replace(/\/+$/, '')
  let statusRes
  try {
    statusRes = await fetchWithTimeout(`${cleanBase}/status`, fetchImpl, timeoutMs)
  } catch {
    return { state: 'free', baseUrl: cleanBase }
  }
  if (statusRes.ok) {
    try {
      const data = await statusRes.json()
      if (data?.service === STUDIO_SERVICE) {
        if (data.mode === 'preview') {
          return { state: 'studio_preview', baseUrl: cleanBase, status: data }
        }
        if (data.capabilities?.microphone || data.capabilities?.personalMemory) {
          return { state: 'studio_current', baseUrl: cleanBase, status: data }
        }
        return {
          state: 'studio_legacy',
          baseUrl: cleanBase,
          status: data,
          hasMicrophone: Boolean(data.capabilities?.microphone),
          reason: 'missing_microphone',
        }
      }
    } catch {
      // Not a Studio JSON status endpoint; fall through to legacy/conflict checks.
    }
  }
  try {
    const cfgRes = await fetchWithTimeout(`${cleanBase}/config.js`, fetchImpl, timeoutMs)
    if (cfgRes.ok) {
      const cfgText = await cfgRes.text()
      if (cfgText.includes('studioConfig')) {
        let hasMicrophone = false
        try {
          const micRes = await fetchWithTimeout(`${cleanBase}/microphone.js`, fetchImpl, timeoutMs)
          if (micRes.ok) {
            const micText = await micRes.text()
            hasMicrophone = micText.includes('toggleMic')
          }
        } catch {
          hasMicrophone = false
        }
        return {
          state: 'studio_legacy',
          baseUrl: cleanBase,
          hasMicrophone,
          reason: hasMicrophone ? 'missing_status_endpoint' : 'missing_microphone',
        }
      }
    }
  } catch {
    // Ignore secondary probe error and classify as port_conflict because /status responded.
  }
  return {
    state: 'port_conflict',
    baseUrl: cleanBase,
    httpStatus: statusRes.status,
  }
}

export function diagnoseStartup({
  p4319,
  p4320,
  voiceRuntime,
  apiKey,
  dataSource,
  nodeVersion = process.versions.node,
}) {
  const warnings = []
  const nodeCheck = checkNodeVersion(nodeVersion)
  if (!nodeCheck.ok) warnings.push(nodeCheck.message)
  if (voiceRuntime && !voiceRuntime.ok) warnings.push(voiceRuntime.message)
  if (dataSource && !dataSource.configured) warnings.push(dataSource.message)

  if (p4319.state === 'studio_current') {
    const serverVoice = p4319.status?.voiceRuntime
    if (serverVoice && serverVoice.ok === false && serverVoice.message) {
      warnings.push(`当前服务语音状态：${serverVoice.message}`)
    }
    return {
      action: 'open',
      code: 'current_running',
      url: `${p4319.baseUrl}/`,
      message: '新版 LifeOS 服务已在 4319 运行，正在打开页面。',
      warnings: [...new Set(warnings)],
    }
  }

  if (p4319.state === 'studio_legacy') {
    if (p4320.state === 'studio_preview') {
      return {
        action: 'open',
        code: 'preview_running',
        url: `${p4320.baseUrl}/`,
        message: '4319 正在运行旧版 LifeOS 服务（已保留原会话与密钥），4320 新版临时代理已就绪，正在打开 4320。',
        warnings: [...new Set(warnings)],
      }
    }
    if (p4320.state === 'free') {
      return {
        action: 'start_preview',
        code: 'legacy_4319_need_preview',
        url: 'http://127.0.0.1:4320/',
        message:
          '检测到 4319 运行的是旧版 LifeOS 服务（缺少新版能力或麦克风）。为保留旧会话与已有密钥，不会关闭 4319，将在 4320 启动新版临时代理。',
        warnings: [...new Set(warnings)],
      }
    }
    return {
      action: 'blocked',
      code: 'legacy_4319_and_4320_conflict',
      url: '',
      message:
        '4319 正在运行旧版 LifeOS 服务，且 4320 端口已被其他程序占用。未关闭任何进程；请释放 4320 端口，或在确认新密钥可用后重启 4319。',
      warnings: [...new Set(warnings)],
    }
  }

  if (p4319.state === 'port_conflict') {
    return {
      action: 'blocked',
      code: 'port_4319_conflict',
      url: '',
      message:
        '127.0.0.1:4319 端口已被其他程序占用（非 LifeOS 服务）。未关闭任何进程，请先检查并释放 4319 端口。',
      warnings: [...new Set(warnings)],
    }
  }

  if (!apiKey?.ok) {
    return {
      action: 'need_key',
      code: 'missing_api_key',
      url: 'http://127.0.0.1:4319/',
      message:
        '未检测到 DEEPSEEK_API_KEY。请在终端输入密钥（隐藏输入），或在项目根目录 / studio 目录配置 .env。',
      warnings: [...new Set(warnings)],
    }
  }

  return {
    action: 'start_server',
    code: 'ready_to_start',
    url: 'http://127.0.0.1:4319/',
    message: voiceRuntime?.ok
      ? '运行环境检查通过，准备启动新版 LifeOS 服务（4319）。'
      : '未检测到独立语音环境，将以纯文字与字幕模式启动新版 LifeOS 服务（4319）。',
    warnings: [...new Set(warnings)],
  }
}

export async function inspectLocal({
  fetchImpl = fetch,
  env = process.env,
  home,
  rootDir = rootDirDefault,
  studioDir = studioDirDefault,
} = {}) {
  const [p4319, p4320] = await Promise.all([
    probeEndpoint('http://127.0.0.1:4319', { fetchImpl }),
    probeEndpoint('http://127.0.0.1:4320', { fetchImpl }),
  ])
  const voiceRuntime = checkVoiceRuntime({ rootDir })
  const apiKey = hasDeepSeekKey({ env, rootDir, studioDir })
  const dataSource = resolveDataSource({ env, home, appRoot: rootDir })
  const diagnosis = diagnoseStartup({ p4319, p4320, voiceRuntime, apiKey, dataSource })
  return { p4319, p4320, voiceRuntime, apiKey, dataSource, diagnosis }
}

const isMain =
  process.argv[1] &&
  realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))
if (isMain) {
  const args = new Set(process.argv.slice(2))
  const result = await inspectLocal()
  if (args.has('--json')) {
    console.log(JSON.stringify(result))
  } else {
    console.log(`[LifeOS Studio 运行环境诊断]`)
    console.log(`- 4319 状态: ${result.p4319.state}`)
    console.log(`- 4320 状态: ${result.p4320.state}`)
    console.log(`- 独立语音环境: ${result.voiceRuntime.ok ? '可用' : '不可用'}（${result.voiceRuntime.code}）`)
    console.log(`- 个人资料目录: ${result.dataSource.configured ? `已配置（${result.dataSource.source}）` : '未导入'}`)
    console.log(`- DeepSeek 密钥: ${result.apiKey.ok ? `已配置（${result.apiKey.source}）` : '未配置'}`)
    console.log(`- 建议动作: ${result.diagnosis.action}（${result.diagnosis.code}）`)
    console.log(`- 说明: ${result.diagnosis.message}`)
    for (const w of result.diagnosis.warnings) console.log(`- 提示: ${w}`)
  }
}
