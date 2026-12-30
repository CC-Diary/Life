import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openActivity, readForTool, recordAccess } from './activity.ts'
import { openPersonal } from './personal.ts'
import { openStage } from '../stage/store.ts'
import { verifyPair } from '../stage/probe.ts'

test('调用记录仅存时间、渠道和条数，保留最近 50 次，独立清空', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lifeos-activity-'))
  process.env.LIFEOS_PERSONAL_DIR = join(dir, 'profile')
  process.env.LIFEOS_STAGE_DIR = join(dir, 'demo')
  const profile = openPersonal()
  const stage = openStage()
  const log = openActivity()
  t.after(() => {
    log.close()
    profile.close()
    stage.close()
    delete process.env.LIFEOS_PERSONAL_DIR
    delete process.env.LIFEOS_STAGE_DIR
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  const query = { section: 'memory', query: '我的画像' }
  const original = profile.change({
    action: 'save',
    revision: 0,
    tools: true,
    fact: { category: '目标', topic: '年度目标', text: '今年完成短片' },
  })
  assert.equal(readForTool(query, 'CLI').items.length, 1)
  const expected = readForTool(query, 'MCP')
  assert.equal((await verifyPair('personal', expected)).matches, true)
  assert.equal((await verifyPair('stage', null)).matches, true)
  assert.equal(log.list().length, 4)
  for (const row of log.list()) {
    assert.deepEqual(Object.keys(row), ['at', 'source', 'count'])
    assert.equal(row.count, 1)
  }
  for (let i = 0; i < 52; i++) recordAccess('LifeOS', i % 4)
  assert.equal(log.list().length, 50)
  assert.equal(log.list().at(-1)?.count, 2)
  log.clear()
  assert.deepEqual(log.list(), [])
  assert.deepEqual(profile.read(), original)
  profile.change({ action: 'private', revision: 1 })
  assert.equal((await verifyPair('personal', null)).matches, true)
  assert.deepEqual(
    log.list().map((x) => x.count),
    [-1, -1],
  )
})
