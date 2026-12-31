import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { STUDIO_SERVICE, STUDIO_VERSION } from './studio/runtime.mjs'

const address = 'http://127.0.0.1:4319/'

async function status() {
  try {
    const response = await fetch(address + 'status', {
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    })
    if (!response.ok) return 'occupied'
    const data = await response.json()
    if (
      data?.service !== STUDIO_SERVICE ||
      data.version !== STUDIO_VERSION ||
      data.mode !== 'server' ||
      !data.capabilities?.personalMemory ||
      !data.capabilities.stage ||
      !data.capabilities.decisionJournal ||
      !data.capabilities.lifeDashboard ||
      data.installed !== (process.env.LIFEOS_INSTALLED === '1')
    )
      return 'occupied'
    return data.capabilities.chat === false ? 'local' : 'cloud'
  } catch (error) {
    return error.cause?.code === 'ECONNREFUSED' ? 'free' : 'occupied'
  }
}

function openPage() {
  console.log('个人工作台：' + address + '    比赛演示：' + address + 'stage/')
  const browser = spawn(join(process.env.SystemRoot, 'explorer.exe'), [address], {
    stdio: 'ignore',
  })
  browser.on('error', () => console.warn('请手动打开浏览器访问 ' + address))
  browser.unref()
}

const current = await status()
if (current === 'local') {
  console.log('本地服务已在运行，无需重复启动。')
  openPage()
} else if (current !== 'free') {
  console.error(
    current === 'cloud'
      ? '检测到已连接云端的 LifeOS。请先在原窗口停止服务，再启动本地模式。'
      : '4319 端口被占用或服务版本不匹配，请关闭占用程序后重试。',
  )
  process.exitCode = 1
} else {
  console.log('正在启动本地模式。请保留此窗口，按 Ctrl+C 停止服务。')
  // Keep the server in this console so its own SIGINT handler closes all databases.
  process.argv.push('--profile-only')
  await import('./studio/server.mjs')
  for (let attempt = 0; attempt < 20; attempt++) {
    await delay(200)
    const state = await status()
    if (state === 'local') {
      openPage()
      break
    }
    if (state !== 'free' || attempt === 19) {
      console.warn('未确认服务就绪，未打开浏览器。请查看上方日志，按 Ctrl+C 停止后重试。')
      break
    }
  }
}
