import test from 'node:test'
import assert from 'node:assert/strict'
import { ask, provider, searchProvider } from './agent.mjs'
import { parseTable, report, toolkit } from './tools.mjs'
const signal = new AbortController().signal
const mock = (...frames) =>
  new Response(
    frames.map((frame) => 'data: ' + JSON.stringify({ choices: [frame] }) + '\r\n\r\n').join('') +
      'data: [DONE]\n\n',
  )
test('DeepSeek only; no key fails closed', () => {
  assert.throws(() => provider())
})
test('stream first sentence before end, no invented tools', async () => {
  const events = []
  const generate = provider({
    key: 'test',
    send: async (url, opts) => {
      assert.equal(url, 'https://api.deepseek.com/chat/completions')
      const body = JSON.parse(opts.body)
      assert.equal(body.stream, true)
      assert.equal(body.model, 'deepseek-flash')
      return mock(
        { delta: { content: '你好。\n\n今' } },
        { delta: { content: '天很忙吗？' }, finish_reason: 'stop' },
      )
    },
  })
  await ask({ question: '你好', signal, generate, emit: (e) => events.push(e) })
  assert.deepEqual(
    events.filter((e) => e.type === 'sentence').map((e) => e.text),
    ['你好。', '今天很忙吗？'],
  )
  assert.equal(events.filter((e) => e.name).length, 0)
})
test('streamed tool arguments assemble before use and results reach the next request', async () => {
  let n = 0
  const generate = provider({
    key: 'test',
    send: async (url, opts) => {
      if (!n++)
        return mock(
          {
            delta: {
              tool_calls: [
                { index: 0, id: 'abc', function: { name: 'read_profile', arguments: '{' } },
              ],
            },
          },
          {
            delta: { tool_calls: [{ index: 0, function: { arguments: '}' } }] },
            finish_reason: 'tool_calls',
          },
        )
      const last = JSON.parse(opts.body).messages.at(-1)
      assert.equal(last.tool_call_id, 'abc')
      assert.equal(last.content, '{"test":1}')
      return mock({ delta: { content: '好的。' }, finish_reason: 'stop' })
    },
  })
  await ask({
    question: '我适合做什么',
    generate,
    run: async () => ({ test: 1 }),
    emit: () => {},
    signal,
  })
  assert.equal(n, 2)
})
test('local files inaccessible: send error metadata and do not display a checkmark', async () => {
  const events = []
  await ask({
    question: '推荐选题',
    signal,
    generate: async () => ({ content: '资料不足。' }),
    run: toolkit(async () => {
      throw Error()
    }),
    emit: (e) => events.push(e),
  })
  assert.equal(events.filter((e) => e.type === 'finish').length, 0)
  assert.equal(events.filter((e) => e.type === 'fail').length, 4)
})
test('snapshot range, missing counts and platform column order', () => {
  const rows = parseTable(
    '## 一、抖音作品主表\n| 2026-12-19 | A | 1.2万 | 待补截图 | — / 25% / 8秒（完播5%） | — | 2026-12-22 | 口述 |\n## 二、小红书作品主表\n| 2026-12-19 | B | 500 | 1 / 0 / 0 / 0 | — / 25% / 35% | — | 2026-12-22 | 后台 |',
  )
  assert.equal(rows[0].views, 12000)
  assert.equal(rows[0].five, '25%')
  assert.equal(rows[0].full, '5%')
  assert.equal(rows[1].five, '35%')
  const result = report(rows, 7, new Date('2026-12-24T02:00:00Z'))
  assert.equal(result.抖音.有收藏数据, 0)
  assert.equal(result.小红书.有收藏数据, 1)
  assert.equal(report(rows, 1, new Date('2026-12-24T02:00:00Z')).抖音.作品数, 0)
})
import { intent, offlineMessage } from './web.mjs'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  STUDIO_SERVICE,
  STUDIO_VERSION,
  checkVoiceRuntime,
  diagnoseStartup,
  hasDeepSeekKey,
  probeEndpoint,
} from './runtime.mjs'
import { assembleRelease, verifyRelease } from './package_release.mjs'
import { createHash } from 'node:crypto'

test('LifeOS 固定使用已选定的自然男声和同一份参考音频', () => {
  const folder = new URL('../voices/', import.meta.url)
  const voice = JSON.parse(readFileSync(new URL('default.json', folder), 'utf8'))
  assert.equal(voice.style, '自然男声')
  assert.equal(voice.seed, 37)
  assert.equal(voice.narration.model, 'openbmb/VoxCPM2')
  assert.equal(voice.preview.file, 'friday/preview.wav')
  assert.equal(voice.preview.text, '早上好，我是星期五。今天有什么安排？我们可以一起理一理。')
  const digest = 'c58fced8d579452ea4e2414e12ad32dc4fa1c46f094b1c8716d94f6ce4986dd3'
  assert.equal(voice.narration.referenceSha256, digest)
})
test('核对本机参考音频', (t) => {
  const folder = new URL('../voices/', import.meta.url)
  const voice = JSON.parse(readFileSync(new URL('default.json', folder), 'utf8'))
  const digest = voice.narration.referenceSha256
  if (!existsSync(new URL(voice.preview.file, folder))) return t.skip('干净源码未分发男声 WAV')
  const sample = readFileSync(new URL(voice.preview.file, folder))
  assert.equal(createHash('sha256').update(sample).digest('hex'), digest)
})
test('本地作品和普通聊天可继续使用', () => {
  for (const q of [
    '你好',
    '今天有哪些安排',
    '查一下我的作品播放数据',
    '不要联网查今天的新闻',
    '帮我找找下一期该拍什么选题',
  ])
    assert.equal(intent(q), null)
})
test('未开启外搜时拒绝网页查询且不调用模型或读取资料', async () => {
  for (const question of [
    '联网查今天的新闻',
    '联网搜一下 DeepSeek 官网',
    '最近三天的 AI 热点有哪些',
  ]) {
    const events = []
    const fail = () => assert.fail('unexpected call')
    await ask({ question, signal, generate: fail, run: fail, emit: (e) => events.push(e) })
    assert.deepEqual(events, [{ type: 'error', text: offlineMessage }])
  }
})
test('开启 DeepSeek 官方 Search API 时只发搜索词、返回来源且不读本地私有资料', async () => {
  const events = []
  let searchReq = null
  const search = searchProvider({
    key: 'test-key',
    send: async (url, opts) => {
      searchReq = { url, headers: opts.headers, body: JSON.parse(opts.body) }
      return new Response(
        JSON.stringify({
          results: [
            {
              title: 'DeepSeek 官方文档',
              url: 'https://api-docs.deepseek.com/zh-cn/guides/search',
              snippet: '官方 Search API 指南',
              summary: 'DeepSeek 官方提供 Search API 用于实时网页检索。',
              rerank_score: 2.5,
            },
            {
              title: '不安全链接应被过滤',
              url: 'http://insecure.example.com/',
              snippet: 'should be skipped',
            },
          ],
        }),
      )
    },
  })
  const generate = provider({
    key: 'test-key',
    send: async (url, opts) => {
      const body = JSON.parse(opts.body)
      assert.ok(body.messages.some((m) => m.content.includes('DeepSeek 官方文档')))
      return mock({
        delta: { content: '查到了，DeepSeek 官方支持联网搜索。' },
        finish_reason: 'stop',
      })
    },
  })
  await ask({
    question: '帮我联网搜一下 DeepSeek 官方搜索接口',
    signal,
    generate,
    search,
    run: () => assert.fail('联网查询不应读取本地私人资料'),
    emit: (e) => events.push(e),
  })
  assert.equal(searchReq.url, 'https://api.deepseek.com/v1/tools/search')
  assert.equal(searchReq.headers.Authorization, 'Bearer test-key')
  assert.equal(searchReq.body.query, 'DeepSeek 官方搜索接口')
  assert.equal(searchReq.body.need_content, false)
  const sourcesEvent = events.find((e) => e.type === 'sources')
  assert.ok(sourcesEvent)
  assert.equal(sourcesEvent.entries.length, 1)
  assert.equal(sourcesEvent.entries[0].url, 'https://api-docs.deepseek.com/zh-cn/guides/search')
  assert.equal(sourcesEvent.entries[0].source, 'api-docs.deepseek.com')
})
test('P0-1: 准确区分新版、旧版、代理、空闲和端口冲突', async () => {
  const mkFetch = (routes) => async (url) => {
    const path = new URL(url).pathname
    if (!Object.hasOwn(routes, path)) throw Error('ECONNREFUSED')
    const entry = routes[path]
    if (entry instanceof Error) throw entry
    return new Response(typeof entry.body === 'string' ? entry.body : JSON.stringify(entry.body), {
      status: entry.status ?? 200,
    })
  }
  const free = await probeEndpoint('http://127.0.0.1:4319', { fetchImpl: mkFetch({}) })
  assert.equal(free.state, 'free')

  const current = await probeEndpoint('http://127.0.0.1:4319', {
    fetchImpl: mkFetch({
      '/status': {
        status: 200,
        body: {
          service: STUDIO_SERVICE,
          version: STUDIO_VERSION,
          mode: 'server',
          capabilities: { chat: true, microphone: true, tts: true, webSearch: false },
          voiceRuntime: { ok: true, ready: true, code: 'ready' },
        },
      },
    }),
  })
  assert.equal(current.state, 'studio_current')

  const legacy = await probeEndpoint('http://127.0.0.1:4319', {
    fetchImpl: mkFetch({
      '/status': { status: 404, body: '' },
      '/config.js': { status: 200, body: 'window.studioConfig = {}' },
      '/microphone.js': { status: 404, body: '' },
    }),
  })
  assert.equal(legacy.state, 'studio_legacy')
  assert.equal(legacy.hasMicrophone, false)

  const preview = await probeEndpoint('http://127.0.0.1:4320', {
    fetchImpl: mkFetch({
      '/status': {
        status: 200,
        body: { service: STUDIO_SERVICE, version: STUDIO_VERSION, mode: 'preview' },
      },
    }),
  })
  assert.equal(preview.state, 'studio_preview')

  const conflict = await probeEndpoint('http://127.0.0.1:4319', {
    fetchImpl: mkFetch({
      '/status': { status: 200, body: '<html>other app</html>' },
      '/config.js': { status: 404, body: '' },
    }),
  })
  assert.equal(conflict.state, 'port_conflict')
})
test('P0-1: 启动诊断覆盖旧服务、端口冲突、无密钥、缺少语音环境且不误开旧页', () => {
  const okVoice = { ok: true, code: 'runtime_present', message: 'ok' }
  const missingVoice = {
    ok: false,
    code: 'missing_voice_runtime',
    message: '缺少独立语音环境（data/studio-pcm）',
  }
  const hasKey = { ok: true, source: 'env' }
  const noKey = { ok: false, source: 'none' }

  // 旧版 4319 + 空闲 4320：绝不能直接打开缺麦克风的 4319，应启动 4320 临时代理
  const dLegacy = diagnoseStartup({
    p4319: { state: 'studio_legacy', baseUrl: 'http://127.0.0.1:4319', hasMicrophone: false },
    p4320: { state: 'free', baseUrl: 'http://127.0.0.1:4320' },
    voiceRuntime: okVoice,
    apiKey: noKey,
  })
  assert.equal(dLegacy.action, 'start_preview')
  assert.equal(dLegacy.url, 'http://127.0.0.1:4320/')

  // 旧版 4319 + 4320 已有代理：直接打开 4320
  const dPreview = diagnoseStartup({
    p4319: { state: 'studio_legacy', baseUrl: 'http://127.0.0.1:4319' },
    p4320: { state: 'studio_preview', baseUrl: 'http://127.0.0.1:4320' },
    voiceRuntime: okVoice,
    apiKey: noKey,
  })
  assert.equal(dPreview.action, 'open')
  assert.equal(dPreview.url, 'http://127.0.0.1:4320/')

  // 旧版 4319 + 4320 被占用：阻断并提示，不关闭进程
  const dLegacyConflict = diagnoseStartup({
    p4319: { state: 'studio_legacy', baseUrl: 'http://127.0.0.1:4319' },
    p4320: { state: 'port_conflict', baseUrl: 'http://127.0.0.1:4320' },
    voiceRuntime: okVoice,
    apiKey: hasKey,
  })
  assert.equal(dLegacyConflict.action, 'blocked')

  // 4319 被其他程序占用：阻断并提示
  const dConflict = diagnoseStartup({
    p4319: { state: 'port_conflict', baseUrl: 'http://127.0.0.1:4319' },
    p4320: { state: 'free', baseUrl: 'http://127.0.0.1:4320' },
    voiceRuntime: okVoice,
    apiKey: hasKey,
  })
  assert.equal(dConflict.action, 'blocked')

  // 4319 空闲 + 无密钥：要求密钥
  const dNoKey = diagnoseStartup({
    p4319: { state: 'free', baseUrl: 'http://127.0.0.1:4319' },
    p4320: { state: 'free', baseUrl: 'http://127.0.0.1:4320' },
    voiceRuntime: okVoice,
    apiKey: noKey,
  })
  assert.equal(dNoKey.action, 'need_key')

  // 4319 空闲 + 有密钥 + 缺少独立语音环境：仍可启动（保留文字与字幕回退）并给出明确提示
  const dNoVoice = diagnoseStartup({
    p4319: { state: 'free', baseUrl: 'http://127.0.0.1:4319' },
    p4320: { state: 'free', baseUrl: 'http://127.0.0.1:4320' },
    voiceRuntime: missingVoice,
    apiKey: hasKey,
  })
  assert.equal(dNoVoice.action, 'start_server')
  assert.ok(dNoVoice.warnings.some((w) => w.includes('studio-pcm')))
})
test('P0-1: 独立语音环境检查不回退到旧目录，且正确检测密钥来源与无密钥退出', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lifeos-p01-'))
  try {
    // 即使存在旧目录 data/studio-speech，也绝不回退
    mkdirSync(join(dir, 'data/studio-speech/bin'), { recursive: true })
    writeFileSync(join(dir, 'data/studio-speech/bin/python'), '')
    const missing = checkVoiceRuntime({ rootDir: dir })
    assert.equal(missing.ok, false)
    assert.equal(missing.code, 'missing_voice_runtime')

    // 损坏的 manifest.json 必须拒绝
    mkdirSync(join(dir, 'data/studio-pcm/bin'), { recursive: true })
    writeFileSync(join(dir, 'data/studio-pcm/bin/python'), '')
    writeFileSync(join(dir, 'data/studio-pcm/manifest.json'), '{broken')
    const invalid = checkVoiceRuntime({ rootDir: dir })
    assert.equal(invalid.ok, false)
    assert.equal(invalid.code, 'invalid_voice_runtime')

    // 合法的 manifest.json 通过检查
    writeFileSync(join(dir, 'data/studio-pcm/manifest.json'), '{"packages":71}')
    const ok = checkVoiceRuntime({ rootDir: dir })
    assert.equal(ok.ok, true)

    // 密钥文件检测（不返回密钥内容）
    const studioDir = join(dir, 'studio')
    mkdirSync(studioDir, { recursive: true })
    assert.equal(hasDeepSeekKey({ env: {}, rootDir: dir, studioDir }).ok, false)
    writeFileSync(join(dir, '.env'), '# comment\nDEEPSEEK_API_KEY=dummy-placeholder\n')
    assert.deepEqual(hasDeepSeekKey({ env: {}, rootDir: dir, studioDir }), {
      ok: true,
      source: 'root_env',
    })

    // server.mjs 无密钥时给出清晰中文错误并退出
    const serverPath = fileURLToPath(new URL('./server.mjs', import.meta.url))
    const run = spawnSync(process.execPath, [serverPath], {
      env: { PATH: process.env.PATH || '/usr/bin:/bin' },
      encoding: 'utf8',
    })
    assert.equal(run.status, 1)
    assert.match(run.stderr, /未检测到 DEEPSEEK_API_KEY/)
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
function checkPackage(pkgV1) {
  const { manifest } = assembleRelease({ outDir: pkgV1, version: '0.3.0-pcm' })
  assert.equal(manifest.version, '0.3.0-pcm')
  assert.ok(manifest.fileCount >= 25)
  assert.equal(verifyRelease(pkgV1).ok, true)
  for (const path of ['data', 'voices', '.env', 'studio/verify.mjs', 'studio/check_browser.py'])
    assert.equal(existsSync(join(pkgV1, path)), false)
  assert.ok(existsSync(join(pkgV1, 'web/decision.js')))
  const check = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "await import('./src/stage/handler.ts'); await import('./src/simulation/personal.ts')",
    ],
    { cwd: pkgV1, encoding: 'utf8' },
  )
  assert.equal(check.status, 0, check.stderr)
}
test('P0-2: 白名单交付、哈希校验及经营推演模块可加载', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'lifeos-package-'))
  t.after(() => rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
  checkPackage(join(work, 'release'))
})

test('P0-2: 音频门禁及干净 Mac 用户安装/升级/卸载', { skip: process.platform !== 'darwin' }, () => {
  const work = mkdtempSync(join(tmpdir(), 'lifeos-p02-'))
  try {
    const pkgV1 = join(work, 'release-v1')
    const pkgV2 = join(work, 'release-v2')
    const cleanHome = join(work, 'clean-home')
    const installPrefix = join(cleanHome, 'Applications/LifeOS-Studio')
    mkdirSync(cleanHome, { recursive: true })

    checkPackage(pkgV1)

    // 2. 对实际待交付目录运行音频依赖检查
    const auditScript = fileURLToPath(new URL('./audit_audio.py', import.meta.url))
    const python = process.env.PYTHON || 'python3'
    const auditRun = spawnSync(python, ['-B', auditScript, pkgV1], { encoding: 'utf8' })
    assert.equal(auditRun.status, 0, auditRun.stderr)
    assert.match(auditRun.stdout, /音频依赖检查通过/)

    const cleanEnv = {
      HOME: cleanHome,
      PATH: process.env.PATH || '/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin',
    }

    // 3. 在干净 Mac 用户下安装
    const inst = spawnSync(
      '/bin/zsh',
      [join(pkgV1, 'install.sh'), 'install', '--prefix', installPrefix],
      {
        env: cleanEnv,
        encoding: 'utf8',
      },
    )
    assert.equal(inst.status, 0, inst.stderr)
    assert.equal(existsSync(join(installPrefix, 'studio/server.mjs')), true)
    assert.equal(existsSync(join(installPrefix, 'release-manifest.json')), true)

    // 4. 在无开发者桌面路径、无共享环境、无密钥条件下运行诊断
    const diag1 = spawnSync(
      process.execPath,
      [join(installPrefix, 'studio/runtime.mjs'), '--json'],
      {
        env: cleanEnv,
        encoding: 'utf8',
      },
    )
    assert.equal(diag1.status, 0, diag1.stderr)
    const parsed1 = JSON.parse(diag1.stdout)
    assert.equal(parsed1.voiceRuntime.ok, false)
    assert.equal(parsed1.dataSource.configured, false)
    assert.match(parsed1.dataSource.message, /导入/)
    assert.equal(parsed1.apiKey.ok, false)
    assert.equal(parsed1.diagnosis.action, 'need_key')

    // 5. 导入用户资料到 user-data 后再次检测，并测试升级保留用户资料
    mkdirSync(join(installPrefix, 'user-data'), { recursive: true })
    writeFileSync(join(installPrefix, 'user-data/note.txt'), 'my-data', 'utf8')
    const diag2 = spawnSync(
      process.execPath,
      [join(installPrefix, 'studio/runtime.mjs'), '--json'],
      {
        env: cleanEnv,
        encoding: 'utf8',
      },
    )
    assert.equal(diag2.status, 0, diag2.stderr)
    assert.equal(JSON.parse(diag2.stdout).dataSource.source, 'user_data')

    assembleRelease({ outDir: pkgV2, version: '0.3.1-pcm' })
    const upg = spawnSync(
      '/bin/zsh',
      [join(pkgV2, 'install.sh'), 'upgrade', '--prefix', installPrefix],
      {
        env: cleanEnv,
        encoding: 'utf8',
      },
    )
    assert.equal(upg.status, 0, upg.stderr)
    const upgradedManifest = JSON.parse(
      readFileSync(join(installPrefix, 'release-manifest.json'), 'utf8'),
    )
    assert.equal(upgradedManifest.version, '0.3.1-pcm')
    assert.equal(readFileSync(join(installPrefix, 'user-data/note.txt'), 'utf8'), 'my-data')

    // 6. 卸载程序文件但保留 user-data
    const uninst = spawnSync(
      '/bin/zsh',
      [join(pkgV2, 'install.sh'), 'uninstall', '--prefix', installPrefix],
      { env: cleanEnv, encoding: 'utf8' },
    )
    assert.equal(uninst.status, 0, uninst.stderr)
    assert.equal(existsSync(join(installPrefix, 'studio/server.mjs')), false)
    assert.equal(existsSync(join(installPrefix, 'user-data/note.txt')), true)
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})

import { suggest } from './remember.mjs'
test('提取仅见本轮用户原话，虚构内容被丢弃，禁止记忆与联网均不重复调用', async () => {
  let calls = 0
  const q = '请记住，我习惯晚上写稿'
  const items = await suggest(
    q,
    async (messages, tools) => {
      calls++
      assert.equal(messages.length, 2)
      assert.equal(messages[1].content, q)
      assert.equal(tools, false)
      return {
        content: JSON.stringify([
          { category: '习惯', topic: '工作时间', text: '我习惯晚上写稿' },
          { category: '身份', topic: '职业', text: '我是一名导演' },
        ]),
      }
    },
    signal,
  )
  assert.equal(items.length, 1)
  assert.equal(items[0].topic, '工作时间')
  for (const text of ['不要记住我的习惯', '假设我是一名记者', '联网搜一下最新消息', '我的密码'])
    assert.deepEqual(
      await suggest(
        text,
        () => {
          calls++
        },
        signal,
      ),
      [],
    )
  assert.equal(calls, 1)
})
test('长期记忆用于普通对话，联网请求不带个人记忆、对话历史或工具权限', async () => {
  const question = '我的目标是什么？'
  const history = [{ role: 'user', content: '旧会话' }]
  const events = []
  let runs = 0
  const recall = (text) => {
    runs++
    assert.equal(text, question)
    return [{ category: '目标', topic: '事业目标', text: '筹备线下展览' }]
  }
  const generate = async (messages, tools) => {
    const web = messages.some((m) => m.content.includes('联网查一下天气'))
    assert.equal(JSON.stringify(messages).includes('筹备线下展览'), !web)
    assert.equal(JSON.stringify(messages).includes('旧会话'), !web)
    assert.equal(tools, !web)
    return { content: '好的。' }
  }
  const opts = { signal, history, recall, generate, emit: (e) => events.push(e) }
  await ask({ ...opts, question })
  assert.deepEqual(events.find((e) => e.type === 'evidence').topics, ['事业目标'])
  await ask({ ...opts, question: '联网查一下天气', search: async () => [] })
  assert.equal(runs, 1)
})
test('不接受丢掉否定词的片段，单独疑问句不产生额外调用', async () => {
  const generate = async () => ({
    content: '[{"category":"偏好","topic":"饮品","text":"喜欢咖啡"}]',
  })
  assert.deepEqual(await suggest('我不喜欢咖啡', generate, signal), [])
  assert.deepEqual(await suggest('我喜欢什么饮品？', () => assert.fail('不应重复调用'), signal), [])
})
