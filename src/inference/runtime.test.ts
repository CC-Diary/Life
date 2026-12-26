import test from 'node:test'
import assert from 'node:assert/strict'
import { answer, Budget, type Route, type Provider } from './runtime.ts'
import { retrieve, type Memory } from '../core/memory.ts'
const access = { project: 'LifeOS', role: 'creator', session: 's' } as const
const base: Memory = {
  id: 'a',
  project: 'LifeOS',
  roles: ['creator'],
  text: '视频',
  tags: ['选题'],
  links: [],
  remote: 'approved',
  state: 'active',
  scope: { kind: 'confirmed' },
}
const q = '推荐选题'
const signal = new AbortController().signal
const limits = { input: 500, output: 100 }
function fixture() {
  const sent: string[] = []
  const provider: Provider = {
    target: 'remote',
    count: (p) => p.length,
    async generate(p) {
      sent.push(p)
      return { text: '回答', usage: { input: p.length, output: 10 } }
    },
  }
  const route = {
    target: 'remote',
    provider,
    approvedQuestion: q,
    budget: new Budget(10000),
    rate: { input: 2, output: 8 },
  } as const
  const run = (records: Memory[], r: Route = route) => answer(access, records, q, r, limits, signal)
  return { sent, route, run }
}
test('关联只走一跳，不能通过关联读取禁用资料', async () => {
  const { sent, run } = fixture()
  const blocked: Partial<Memory>[] = [
    { state: 'revoked' },
    { roles: ['work'] },
    { project: '其他' },
    { remote: 'local-only' },
    { scope: { kind: 'session', session: '其他' } },
    { scope: { kind: 'hypothesis', session: 's', branch: 'b' } },
  ]
  const hidden = blocked.map((x, i) => ({ ...base, ...x, id: String(i), text: '隐私', tags: [] }))
  const result = await run([
    { ...base, links: ['b', ...hidden.map((x) => x.id)] },
    { ...base, id: 'b', tags: [], links: ['c'] },
    { ...base, id: 'c', tags: [] },
    ...hidden,
  ])
  assert.deepEqual(result.sources, ['a', 'b'])
  assert.doesNotMatch(sent[0], /隐私|links|roles/)
})
test('本地会话允许同分支假设，其他分支不允许', () => {
  const m: Memory = {
    ...base,
    remote: 'local-only',
    scope: { kind: 'hypothesis', session: 's', branch: 'b' },
  }
  const read = (branch: string) => retrieve([m], { ...access, target: 'local', branch }, q)
  assert.equal(read('b')[0].kind, 'hypothesis')
  assert.deepEqual(read('c'), [])
})
test('跳过过长资料，保留问题与短证据，并退还未用预算', async () => {
  const { sent, route, run } = fixture()
  const r = await run([
    { ...base, text: '长'.repeat(1000) },
    { ...base, id: 'b' },
  ])
  assert.equal(r.omitted, 1)
  assert.deepEqual(r.sources, ['b'])
  assert.equal(JSON.parse(sent[0]).question, q)
  assert.ok(sent[0].length <= limits.input)
  assert.equal(route.budget.remaining, 10000 - sent[0].length * 2 - 80)
})
test('更换问题、路由冒用、额度不足和输入过长均不调用模型', async () => {
  const { sent, route, run } = fixture()
  await assert.rejects(run([], { ...route, approvedQuestion: '其他' }), /授权/)
  await assert.rejects(run([], { target: 'local', provider: route.provider }), /路由/)
  await assert.rejects(run([], { ...route, budget: new Budget(1) }), /预算/)
  await assert.rejects(answer(access, [], q, route, { ...limits, input: 1 }, signal), /过长/)
  assert.equal(sent.length, 0)
})
test('并发共享余额，失败保留预扣', async () => {
  const { run, route, sent } = fixture()
  const r = { ...route, budget: new Budget(1500) }
  const results = await Promise.allSettled([run([], r), run([], r)])
  assert.deepEqual(
    results.map((x) => x.status),
    ['fulfilled', 'rejected'],
  )
  assert.equal(sent.length, 1)
  await assert.rejects(
    run([], {
      ...route,
      provider: {
        ...route.provider,
        async generate() {
          throw Error('超时')
        },
      },
    }),
    /超时/,
  )
  assert.ok(route.budget.remaining < 10000)
})
test('大历史记录下关联环不扩大候选上限', () => {
  const records = Array.from({ length: 10000 }, (_, i) => ({
    ...base,
    id: String(i),
    links: ['0', '1'],
  }))
  assert.ok(retrieve(records, { ...access, target: 'local' }, q).length <= 20)
})
