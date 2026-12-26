import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { createContextReader, type Entry, type Grant } from './context.ts'

const grant: Grant = {
  project: 'test',
  role: 'work',
  expires: Date.now() + 60000,
  sections: ['memory'],
}
const entry: Entry = {
  project: grant.project,
  section: 'memory',
  version: 2,
  source: '样例',
  text: '试讲计划',
  id: 'm',
  roles: ['work'],
  state: 'active',
  tags: ['试讲'],
  remote: 'approved',
  scope: { kind: 'confirmed' },
  links: [],
}
const search = { section: 'memory', query: '试讲' }
test('每次查询重新检查权限，撤销后不访问数据', () => {
  let current: Grant | null = grant
  let reads = 0
  const read = createContextReader({
    grant: () => current,
    records: () => {
      reads++
      return [entry]
    },
  })
  assert.equal(read(search).items.length, 1)
  assert.throws(() => read({ section: 'skills' }))
  current = { ...grant, expires: 1 }
  assert.throws(() => read(search))
  current = null
  assert.throws(() => read(search))
  assert.equal(reads, 1)
})
test('拒绝在查询中自行指定权限及扩大结果上限', () => {
  const read = createContextReader({ grant: () => grant, records: () => [entry] })
  for (const fields of [
    { target: 'local' },
    { project: 'other' },
    { role: 'decision' },
    { limit: 9 },
    { query: ' ' },
    { limit: 1.1 },
  ])
    assert.throws(() => read({ ...search, ...fields }))
})
test('关联边不能带出已撤销、未确认或无权限资料与元数据', () => {
  const hidden: Partial<Entry>[] = [
    { section: 'profile' },
    { scope: { kind: 'session', session: 'external' } },
    { scope: { kind: 'hypothesis', session: 'external', branch: 'a' } },
    { remote: 'local-only' },
    { state: 'revoked' },
    { project: 'other' },
    { roles: ['creator'] },
  ]
  const records = hidden.map((x, i) => ({
    ...entry,
    ...x,
    id: String(i),
    source: '不可见',
    tags: [],
    text: '隐私',
  }))
  const read = createContextReader({
    grant: () => grant,
    records: () => [{ ...entry, links: records.map((r) => r.id) }, ...records],
  })
  assert.deepEqual(read(search).items, [{ id: 'm', version: 2, source: '样例', text: '试讲计划' }])
})
test('超长条目跳过，仍可命中短资料正文', () => {
  const read = createContextReader({
    grant: () => grant,
    records: () => [{ ...entry, id: 'a', text: '试讲'.repeat(3000) }, entry],
  })
  assert.equal(read(search).truncated, true)
  assert.equal(read({ ...search, query: '计划' }).items[0].id, 'm')
})
test('无密钥时 CLI 与 MCP 子进程输出同一组带版本的样例', () => {
  const run = (args: string[], input = '') =>
    spawnSync(process.execPath, args, { input, encoding: 'utf8', env: {} })
  const cli = run(['src/adapters/cli.ts', 'memory', 'search', '创业'])
  assert.equal(cli.status, 0, cli.stderr)
  const args = { name: 'lifeos_context', arguments: { section: 'memory', query: '创业' } }
  const input =
    [
      { id: 0, method: 'tools/list' },
      {
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'test', version: '1' },
        },
      },
      { method: 'notifications/initialized' },
      { id: 2, method: 'tools/list' },
      { id: 3, method: 'tools/call', params: args },
      { id: 4, method: 'tools/call', params: { ...args, name: 'approve' } },
    ]
      .map((m) => JSON.stringify({ jsonrpc: '2.0', ...m }))
      .join('\n') + '\n'
  const mcp = run(['src/adapters/mcp.ts'], input)
  assert.equal(mcp.status, 0, mcp.stderr)
  const replies = mcp.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.deepEqual(
    replies.map((r) => r.id),
    [0, 1, 2, 3, 4],
  )
  assert.ok(replies[0].error)
  assert.equal(replies[2].result.tools.length, 1)
  const result = JSON.parse(cli.stdout)
  assert.equal(result.demo, true)
  assert.equal(result.items.length, 2)
  assert.deepEqual(replies[3].result.structuredContent, result)
  assert.ok(replies[4].error)
})
