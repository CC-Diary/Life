import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openPersonal } from '../src/core/personal.ts'
import { openJournal } from '../src/core/journal.ts'
import { openGoals } from '../src/core/goals.ts'
import { createVault } from './vault.mjs'

const password = 'local test only'
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'life-vault-'))
  const profile = join(dir, 'profile.sqlite')
  const store = openPersonal(profile)
  store.change({
    action: 'save',
    revision: 0,
    fact: { category: '偏好', topic: '颜色', text: '喜欢薄荷绿' },
    cloud: true,
    tools: true,
  })
  store.close()
  const goals = openGoals(join(dir, 'goals.sqlite'))
  goals.run({
    action: 'goal-save',
    title: '计划',
    due: '2028-01-02',
    tasks: [{ title: '核对', done: false, due: '2028-01-01' }],
  })
  goals.close()
  openJournal(join(dir, 'journal.sqlite')).close()
  const audit = new DatabaseSync(join(dir, 'activity.sqlite'))
  audit.exec(
    'CREATE TABLE activity(id INTEGER PRIMARY KEY,at INTEGER,source TEXT,count INTEGER) STRICT',
  )
  audit.close()
  let callback
  const vault = createVault({
    dir,
    closeStores() {},
    schedule(fn, ms) {
      assert.equal(ms, 900000)
      callback = fn
      return 1
    },
    unschedule() {
      callback = null
    },
  })
  t.after(() => {
    vault.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  return { vault, dir, profile, tick: () => callback?.() }
}
test('加密快照不包含明文；恢复须密码与确认，收回授权并创建可回退快照', (t) => {
  const { vault, dir, profile } = fixture(t)
  const {
    items: [{ id }],
  } = vault.run({ action: 'vault-backup', password })
  const file = join(dir, 'backups', id)
  const bytes = readFileSync(file)
  assert.equal(bytes.includes('薄荷绿'), false)
  const request = { action: 'vault-restore', id, password, confirm: true }
  const db = openPersonal(profile)
  db.change({ action: 'forget', revision: 1, id: 1 })
  db.close()
  assert.throws(() => vault.run({ ...request, confirm: false }), /确认/)
  assert.throws(() => vault.run({ ...request, password: 'incorrect password' }), /密码错误/)
  assert.throws(() => vault.run({ ...request, id: '../profile.sqlite' }), /备份文件/)
  const tampered = Buffer.from(bytes)
  tampered[tampered.length - 1] ^= 1
  writeFileSync(file, tampered)
  assert.throws(() => vault.run(request), /损坏/)
  writeFileSync(file, bytes)
  assert.equal(vault.run(request).restored, true)
  const restored = openPersonal(profile)
  const { rows, revision } = restored.read()
  assert.equal(revision, 3)
  assert.equal(rows[0].text, '喜欢薄荷绿')
  assert.equal(rows[0].cloud + rows[0].tools, 0)
  restored.close()
  const undo = vault.run({ action: 'vault-list' }).items.find((r) => r.kind === 'rollback')
  vault.run({ ...request, id: undo.id })
  const rolledBack = openPersonal(profile)
  assert.equal(rolledBack.read().rows.length, 0)
  rolledBack.close()
})
test('自动备份立即执行并按期保存，暂停后不再运行', (t) => {
  const { vault, tick } = fixture(t)
  const start = { action: 'vault-start', minutes: 15, password }
  assert.throws(() => vault.run({ ...start, password: 'short' }), /密码/)
  assert.throws(() => vault.run({ ...start, minutes: 0 }), /间隔/)
  assert.equal(vault.run(start).items.length, 1)
  tick()
  assert.equal(vault.run({ action: 'vault-stop' }).enabled, false)
  tick()
  assert.equal(vault.run({ action: 'vault-list' }).items.length, 2)
})
test('多库恢复中途失败时回滚已写入的个人库', (t) => {
  const { dir, profile, vault } = fixture(t)
  const {
    items: [{ id }],
  } = vault.run({ action: 'vault-backup', password })
  const db = openPersonal(profile)
  db.change({ action: 'forget', revision: 1, id: 1 })
  db.close()
  const goals = new DatabaseSync(join(dir, 'goals.sqlite'))
  goals.exec("CREATE TRIGGER block BEFORE INSERT ON goals BEGIN SELECT RAISE(ABORT,'test'); END;")
  goals.close()
  assert.throws(() => vault.run({ action: 'vault-restore', id, password, confirm: true }), /未完成/)
  const reopened = openPersonal(profile)
  assert.deepEqual(reopened.read(), { revision: 2, rows: [] })
  reopened.close()
})
