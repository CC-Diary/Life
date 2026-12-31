import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { dirname, join } from 'node:path'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs'
import { MemoryError, personalPath } from '../src/core/personal.ts'

// Data only. Never execute SQL from a backup or attach a user-supplied database.
const tables = {
  'main.profile': ['id', 'category', 'topic', 'text', 'updated', 'cloud', 'tools', 'pinned'],
  'records.decisions': ['id', 'snapshot', 'actual', 'reflection'],
  'plans.goals': ['id', 'revision', 'title', 'note', 'due', 'tasks'],
  'audit.activity': ['id', 'at', 'source', 'count'],
}
const files = { main: 'profile', records: 'journal', plans: 'goals', audit: 'activity' }
const magic = Buffer.from('LifeOS01')
const maxBytes = 48 * 1024 * 1024
const filename = /^(manual|auto|rollback)-(\d{13})-[a-f0-9-]{36}\.lifeos$/
const fail = (message) => {
  throw new MemoryError(message)
}
function derive(password, salt) {
  return scryptSync(password, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 })
}
function seal(data, password) {
  const plain = Buffer.from(JSON.stringify(data))
  if (plain.length > maxBytes) fail('个人库超过 48 MB，请先手动停服备份。')
  const salt = randomBytes(16),
    iv = randomBytes(12)
  const key = derive(password, salt)
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(magic)
    const body = Buffer.concat([cipher.update(plain), cipher.final()])
    return Buffer.concat([magic, salt, iv, cipher.getAuthTag(), body])
  } finally {
    key.fill(0)
    plain.fill(0)
  }
}
function unseal(data, password) {
  if (!data.subarray(0, 8).equals(magic) || data.length <= 52) fail('不支持的备份格式。')
  const key = derive(password, data.subarray(8, 24))
  let plain
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(24, 36))
    cipher.setAAD(magic)
    cipher.setAuthTag(data.subarray(36, 52))
    plain = cipher.update(data.subarray(52))
    cipher.final()
    const snapshot = JSON.parse(plain.toString('utf8'))
    if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) throw Error()
    for (const [name, keys] of Object.entries(tables)) {
      const rows = snapshot[name]
      if (!Array.isArray(rows)) throw Error()
      for (const row of rows) {
        if (!Number.isSafeInteger(row.id) || keys.some((k) => !Object.hasOwn(row, k))) throw Error()
        if (name === 'records.decisions' && !Array.isArray(JSON.parse(row.snapshot).forecasts))
          throw Error()
        if (name === 'plans.goals' && !Array.isArray(JSON.parse(row.tasks))) throw Error()
      }
    }
    return snapshot
  } catch {
    fail('密码错误、备份损坏或版本不兼容，未恢复数据。')
  } finally {
    key.fill(0)
    plain?.fill(0)
  }
}

// A file-backed main database and rollback journals allow atomic multi-file commits.
function transaction(dir, restore, run) {
  for (const file of Object.values(files)) {
    const path = join(dir, file + '.sqlite')
    if (!existsSync(path) || !lstatSync(path).isFile())
      fail('个人库尚未初始化，请重新打开个人工作台。')
  }
  const db = new DatabaseSync(join(dir, 'profile.sqlite'))
  try {
    db.exec('PRAGMA busy_timeout=2000; PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON')
    for (const [alias, file] of Object.entries(files)) {
      if (alias !== 'main')
        db.prepare(`ATTACH DATABASE ? AS ${alias}`).run(join(dir, file + '.sqlite'))
      if (
        !['delete', 'truncate', 'persist'].includes(
          db.prepare(`PRAGMA ${alias}.journal_mode`).get().journal_mode,
        )
      )
        fail('当前数据库模式不支持一致性备份，请先关闭其他数据库工具。')
    }
    db.exec('BEGIN IMMEDIATE')
    const current = { revision: db.prepare('SELECT revision FROM meta WHERE id=1').get().revision }
    for (const [name, keys] of Object.entries(tables)) {
      const rows = db.prepare(`SELECT * FROM ${name} ORDER BY id`).all()
      if (rows.length && Object.keys(rows[0]).join() !== keys.join())
        fail('数据库版本不匹配，操作已取消。')
      current[name] = rows
    }
    run(current)
    if (restore) {
      for (const [name, keys] of Object.entries(tables)) {
        db.exec(`DELETE FROM ${name}`)
        const insert = db.prepare(
          `INSERT INTO ${name} (${keys.join()}) VALUES (${keys.map(() => '?').join()})`,
        )
        for (const row of restore[name]) {
          if (name === 'main.profile') row.cloud = row.tools = 0
          insert.run(...keys.map((k) => row[k]))
        }
      }
      db.prepare('UPDATE meta SET revision=? WHERE id=1').run(
        Math.max(current.revision, restore.revision) + 1,
      )
    }
    db.exec('COMMIT')
  } finally {
    // SQLite rolls back any still-open transaction on close, including failed inserts.
    db.close()
  }
}

export function createVault({
  closeStores,
  dir = dirname(personalPath()),
  schedule = setInterval,
  unschedule = clearInterval,
}) {
  const folder = join(dir, 'backups')
  let timer,
    retained,
    minutes = 0,
    warning = ''
  function stop() {
    if (timer) unschedule(timer)
    timer = null
    retained?.fill(0)
    retained = null
    minutes = 0
  }
  function list() {
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    if (!lstatSync(folder).isDirectory()) fail('请检查本机备份目录。')
    return readdirSync(folder, { withFileTypes: true })
      .filter((f) => f.isFile() && filename.test(f.name))
      .map((f) => {
        const [, kind, time] = filename.exec(f.name)
        return {
          id: f.name,
          kind,
          created: Number(time),
          bytes: lstatSync(join(folder, f.name)).size,
        }
      })
      .sort((a, b) => b.created - a.created)
  }
  function save(snapshot, password, kind) {
    const target = join(folder, `${kind}-${Date.now()}-${randomUUID()}.lifeos`)
    const tmp = target + '.tmp'
    const data = seal(snapshot, password)
    try {
      writeFileSync(tmp, data, { mode: 0o600, flag: 'wx', flush: true })
      if (!readFileSync(tmp).equals(data)) fail('备份未完整写入。')
      renameSync(tmp, target)
    } finally {
      if (existsSync(tmp)) unlinkSync(tmp)
    }
  }
  function auto(password) {
    if (list().filter((x) => x.kind === 'auto').length >= 24)
      fail('已保留 24 份自动备份。请移走较早的自动备份后重新开启。')
    transaction(dir, null, (data) => save(data, password, 'auto'))
  }
  function run(body) {
    let password
    try {
      const items = list()
      if (body.action === 'vault-list') return { items, enabled: !!timer, minutes, warning }
      if (body.action === 'vault-stop') {
        stop()
        warning = ''
        return { items, enabled: false }
      }
      if (
        typeof body.password !== 'string' ||
        body.password.trim().length < 10 ||
        body.password.length > 128
      )
        fail('请使用 10 到 128 个字符的备份密码。')
      password = Buffer.from(body.password)
      if (body.action === 'vault-restore') {
        if (body.confirm !== true) fail('请先确认覆盖当前个人数据。')
        const item = items.find((x) => x.id === body.id)
        if (!item || item.bytes > maxBytes + 52) fail('未找到有效的备份文件。')
        const snapshot = unseal(readFileSync(join(folder, item.id)), password)
        closeStores()
        transaction(dir, snapshot, (current) => save(current, password, 'rollback'))
        stop()
        warning = ''
        return { restored: true, enabled: false }
      }
      if (body.action === 'vault-backup')
        transaction(dir, null, (data) => save(data, password, 'manual'))
      else if (body.action === 'vault-start') {
        if (![15, 60, 1440].includes(body.minutes)) fail('请选择备份间隔。')
        auto(password)
        stop()
        minutes = body.minutes
        warning = ''
        retained = Buffer.from(password)
        timer = schedule(() => {
          try {
            auto(retained)
          } catch (error) {
            warning =
              error instanceof MemoryError ? error.message : '自动备份失败并暂停，请检查本机存储。'
            stop()
          }
        }, minutes * 60000)
        timer.unref?.()
      } else fail('未知备份操作。')
      return { items: list(), enabled: !!timer, minutes, warning }
    } catch (error) {
      if (error instanceof MemoryError) throw error
      fail('备份操作未完成，请检查磁盘空间、文件权限或数据库占用。')
    } finally {
      password?.fill(0)
    }
  }
  return { run, close: stop }
}
