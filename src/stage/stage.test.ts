import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { defaults } from '../simulation/engine.ts'
import { probe } from './probe.ts'
import { compare, context, openStage } from './store.ts'

test('演示授权、跨进程读取、纠正、重启、撤销与重置', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lifeos-stage-'))
  process.env.LIFEOS_STAGE_DIR = dir
  let db = openStage()
  t.after(() => {
    db.close()
    delete process.env.LIFEOS_STAGE_DIR
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  async function check() {
    const s = db.state()
    const expected = s.allowed ? context(s, { section: 'memory', query: '创业' }) : null
    for (const channel of ['cli', 'mcp'] as const) assert.deepEqual(await probe(channel), expected)
  }
  await check()
  const initial = db.change('allow', 1)
  assert.equal(compare(initial).needed, 12)
  await check()
  assert.throws(() => db.change('confirm', 1, 8))
  assert.throws(() => db.change('confirm', 2, 21))
  const next = db.change('confirm', 2, 8)
  assert.equal(compare(next).amount, 4000)
  db.close()
  db = openStage()
  assert.deepEqual(db.state(), next)
  await check()
  assert.equal(compare(db.change('confirm', 3, 12)).amount, 6000)
  const hidden = db.change('revoke', 4)
  assert.equal(compare(hidden).amount, null)
  await check()
  assert.deepEqual(db.change('reset', 5), {
    version: 6,
    ...defaults,
    allowed: 0,
  })
})

import { stageHandler } from './handler.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
test('页面请求经服务层调用双端，拒绝跨来源与陈旧版本', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lifeos-http-'))
  process.env.LIFEOS_STAGE_DIR = dir
  const db = openStage()
  t.after(() => {
    db.close()
    delete process.env.LIFEOS_STAGE_DIR
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  const handler = stageHandler(db)
  const host = '127.0.0.1:4318'
  async function send(action: string, version: number, origin = 'http://' + host) {
    const req = Object.assign(Readable.from([JSON.stringify({ action, version, paid: 8 })]), {
      method: 'POST',
      url: '/act',
      headers: { host, origin, 'content-type': 'application/json' },
    })
    let status = 0,
      body = ''
    const res = {
      setHeader() {},
      writeHead(code: number) {
        status = code
      },
      end(s: string) {
        body = s
      },
    }
    await handler(req as unknown as IncomingMessage, res as unknown as ServerResponse)
    return { status, data: JSON.parse(body) }
  }
  assert.equal((await send('allow', 1, 'https://example.org')).status, 403)
  assert.equal((await send('review', 1)).status, 403)
  assert.equal((await send('allow', 1)).status, 200)
  assert.match((await send('review', 2)).data.error, /离线/)
  assert.equal((await send('confirm', 1)).status, 409)
  assert.equal((await send('confirm', 2)).data.result.amount, 4000)
  const verified = await send('verify', 3)
  assert.equal(verified.data.cli.items[2].version, 3)
  assert.deepEqual(verified.data.cli, verified.data.mcp)
  assert.equal((await send('revoke', 3)).status, 200)
  assert.deepEqual((await send('verify', 4)).data, { cli: null, mcp: null })
})

test('升级旧演示库保留授权和版本，允许超过 20 人，拒绝非法更新', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lifeos-upgrade-'))
  process.env.LIFEOS_STAGE_DIR = dir
  const old = new DatabaseSync(join(dir, 'fiction.sqlite'))
  old.exec(
    'CREATE TABLE story(id INTEGER PRIMARY KEY, version INTEGER, allowed INTEGER, paid INTEGER CHECK(paid BETWEEN 0 AND 20)); INSERT INTO story VALUES (1,7,1,8)',
  )
  old.close()
  const db = openStage()
  t.after(() => {
    db.close()
    delete process.env.LIFEOS_STAGE_DIR
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  assert.deepEqual(db.state(), { ...defaults, version: 7, allowed: 1, paid: 8 })
  const edited = db.change('confirm', 7, {
    scenario: 'ads',
    leads: 40,
    paid: 30,
    refunds: 3,
    fixedCost: 1200,
  })
  assert.equal(compare(edited).amount, 12300)
  assert.throws(() => db.change('confirm', 7, 15), /已更新/)
  assert.throws(() => db.change('confirm', 8, { paid: 2 }), /退款/)
  assert.deepEqual(db.state(), edited)
  db.change('revoke', 8)
  assert.throws(() => db.change('confirm', 9, 10), /未授权/)
})
