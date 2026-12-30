import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { openPersonal, readPersonal, rankPersonal, validateFact } from './personal.ts'

function temp(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'lifeos-personal-'))
  let tracked: ReturnType<typeof openPersonal> | undefined
  t.after(() => {
    tracked?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  return {
    file: join(dir, 'profile.sqlite'),
    track(db: ReturnType<typeof openPersonal>) {
      tracked = db
    },
  }
}
const fact = { category: '目标', topic: '月收入目标', text: '我希望月收入达到八千元' }
const q = { section: 'memory', query: '月收入目标' }
test('个人库独立、默认私有，重启保留，旧页面不能覆盖，重复主题必须确认', (t) => {
  const temporary = temp(t)
  const file = temporary.file
  let db = openPersonal(file)
  temporary.track(db)
  assert.deepEqual(db.read(), { revision: 0, rows: [] })
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  const first = db.change({ action: 'save', revision: 0, fact })
  db.close()
  db = openPersonal(file)
  temporary.track(db)
  assert.deepEqual(db.read(), first)
  assert.deepEqual(db.recall(q.query), [])
  assert.throws(() => readPersonal(q, file), /未授权/)
  assert.throws(() => db.change({ action: 'forget', id: first.rows[0].id, revision: 0 }), /已变化/)
  assert.throws(
    () => db.change({ action: 'save', revision: 1, fact: { ...fact, topic: '每月收入目标' } }),
    /同名/,
  )
  const updated = { ...fact, text: '我希望月收入达到一万元' }
  db.change({ action: 'save', revision: 1, id: first.rows[0].id, fact: updated, cloud: true })
  assert.equal(db.recall(q.query)[0].text, updated.text)
  assert.throws(() => readPersonal(q, file), /未授权/)
  db.change({ action: 'forget', id: first.rows[0].id, revision: 2 })
  assert.equal(db.read().rows.length, 0)
  assert.deepEqual(db.recall(q.query), [])
})
test('跨进程验证，工具不能读取只给模型的条目，一键收回即时生效', (t) => {
  const temporary = temp(t)
  const file = temporary.file
  const db = openPersonal(file)
  temporary.track(db)
  db.change({ action: 'save', revision: 0, fact, tools: true })
  db.change({
    action: 'save',
    revision: 1,
    fact: { ...fact, topic: '年度目标', text: '完成课程' },
    cloud: true,
  })
  const input =
    [
      { id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
      { method: 'notifications/initialized' },
      { id: 2, method: 'tools/call', params: { name: 'lifeos_context', arguments: q } },
    ]
      .map((r) => JSON.stringify({ jsonrpc: '2.0', ...r }))
      .join('\n') + '\n'
  function run(kind: string) {
    return spawnSync(
      process.execPath,
      [
        'src/adapters/' + kind + '.ts',
        '--personal',
        ...(kind === 'cli' ? ['memory', 'search', q.query] : []),
      ],
      { env: { LIFEOS_PERSONAL_DIR: join(file, '..') }, input, encoding: 'utf8' },
    )
  }
  const cli = JSON.parse(run('cli').stdout)
  const mcp = () => JSON.parse(run('mcp').stdout.trim().split('\n').at(-1)!)
  assert.deepEqual(cli, mcp().result.structuredContent)
  assert.equal(cli.demo, false)
  assert.deepEqual(
    cli.items.map((r: { text: string }) => r.text),
    [fact.text],
  )
  assert.deepEqual(
    db.recall(q.query).map((r) => r.text),
    ['完成课程'],
  )
  assert.throws(() => readPersonal({ ...q, role: 'owner' }, file))
  db.change({ action: 'private', revision: 2 })
  assert.deepEqual(db.recall(q.query), [])
  assert.equal(run('cli').status, 1)
  assert.equal(mcp().error.code, -32001)
})
test('检索优先相关、近期和标记项，并限制总字数和条数', () => {
  const now = Date.now()
  const rows = Array.from({ length: 9 }, (_, i) => ({
    ...fact,
    id: i,
    updated: now - i * 86400000,
    cloud: 1,
    tools: 1,
    pinned: Number(i === 5),
  }))
  const result = rankPersonal(rows, q.query, 8, now)
  assert.deepEqual(
    result.items.map((r) => r.id),
    [5, 0, 1, 2],
  )
  assert.equal(result.truncated, true)
  assert.equal(rankPersonal(rows, '几点钟').items.length, 0)
  const long = rankPersonal(
    rows.map((r) => ({ ...r, text: '文'.repeat(134) })),
    q.query,
  )
  assert.equal(long.items.length, 2)
  assert.throws(() => validateFact({ ...fact, text: '这是我的密码' }))
  assert.throws(() => validateFact({ ...fact, category: '工具调用' }))
})
