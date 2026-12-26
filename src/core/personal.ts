import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, chmodSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseQuery } from './context.ts'

export const categories = ['身份', '目标', '偏好', '工作', '习惯', '约束', '经历'] as const
export type Fact = { category: string; topic: string; text: string }
type RecordRow = Fact & {
  id: number
  updated: number
  cloud: number
  tools: number
  pinned: number
}
type Change = {
  action: string
  revision: number
  id?: number
  fact?: Fact
  cloud?: boolean
  tools?: boolean
  pinned?: boolean
}
export class MemoryError extends Error {}
export const personalPath = () =>
  resolve(
    process.env.LIFEOS_PERSONAL_DIR ||
      fileURLToPath(new URL('../../data/personal', import.meta.url)),
    'profile.sqlite',
  )
const aliases: Record<string, string> = {
  称呼: '称呼',
  姓名: '称呼',
  昵称: '称呼',
  职业: '职业',
  工作岗位: '职业',
  岗位: '职业',
  职业身份: '职业',
  月收入目标: '月收入目标',
  每月收入目标: '月收入目标',
  月收入预期: '月收入目标',
  回答风格: '回答风格',
  回复风格: '回答风格',
  沟通风格: '回答风格',
  回答偏好: '回答风格',
  回复偏好: '回答风格',
  所在城市: '城市',
  居住地: '城市',
  居住城市: '城市',
  城市: '城市',
}
export function safeContent(s: string) {
  return !/(?:sk-|bearer\s|https?:\/\/|@|\/Users\/|密码|验证码|身份证|密钥|银行卡|私钥|手机号|微信号|住址|\d{10}|[\u0000-\u001f\u007f])/i.test(
    s.normalize('NFKC'),
  )
}
export function validateFact(value: unknown): Fact {
  if (!value || typeof value !== 'object') throw new MemoryError('缺少记忆内容')
  const { category, topic, text } = value as Fact
  if (
    !categories.some((x) => x === category) ||
    typeof topic !== 'string' ||
    typeof text !== 'string'
  )
    throw new MemoryError('请选择分类并填写主题')
  const key = topic.normalize('NFKC').trim().replace(/\s+/g, ' ')
  if (!/^[\p{L}\p{N} .+_-]{1,24}$/u.test(key) || !text.trim() || text.length > 140)
    throw new MemoryError('主题限 24 字，内容限 140 字')
  if (!safeContent(key + ' ' + text)) throw new MemoryError('请移除敏感信息、链接或换行')
  return { category, topic: Object.hasOwn(aliases, key) ? aliases[key] : key, text: text.trim() }
}

function grams(s: string) {
  const out = new Set<string>()
  for (const word of s
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []) {
    for (let i = 1; i < word.length; i++) out.add(word.slice(i - 1, i + 1))
  }
  return out
}
const cues: Record<string, RegExp> = {
  身份: /我是谁|怎么称呼|叫什么|哪里人|我的职业/,
  目标: /目标|规划|计划|打算|下一步|接下来|该做什么|方向/,
  偏好: /喜欢|偏好|风格|口味|推荐|习惯用/,
  约束: /预算|时间安排|安排|限制|成本|该不该|适合|能不能/,
  工作: /项目|工作|职业|比赛|拍什么|创业|选题/,
  习惯: /作息|习惯|日常|安排/,
  经历: /过去|之前|曾经|经历|上次/,
}
export function rankPersonal(rows: RecordRow[], question: string, limit = 4, now = Date.now()) {
  const query = grams(question)
  const overview = /我的画像|你了解我|记得我|我是谁|关于我|我的情况|你对我/.test(question)
  const docs = rows.map((r) => grams(r.topic + ' ' + r.text))
  const counts = new Map<string, number>()
  for (const doc of docs) for (const term of doc) counts.set(term, (counts.get(term) || 0) + 1)
  const scored = rows
    .map((r, i) => {
      let score = 0
      for (const term of query)
        if (docs[i].has(term)) score += 1 + Math.log((1 + rows.length) / (1 + counts.get(term)!))
      if (question.toLowerCase().includes(r.topic.toLowerCase())) score += 6
      if (cues[r.category]?.test(question)) score += 2
      if (r.topic === '回答风格') score += 1
      if (!score && !overview) return { r, score: 0 }
      const freshness = 2 ** (-Math.max(0, now - r.updated) / (90 * 86400000))
      return { r, score: score + freshness + (r.pinned ? 3 : 0) }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.r.updated - a.r.updated || b.r.id - a.r.id)
  const items = []
  let remaining = 360
  for (const { r } of scored) {
    if (items.length >= Math.min(limit, 4)) break
    const { id, category, topic, text, updated } = r
    const size = category.length + topic.length + text.length
    if (size > remaining) continue
    remaining -= size
    items.push({ id, category, topic, text, updated })
  }
  return { items, truncated: items.length < scored.length }
}
export function openPersonal(file = personalPath()) {
  mkdirSync(resolve(file, '..'), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(file)
  chmodSync(file, 0o600)
  db.exec(`PRAGMA busy_timeout=2500; PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL) STRICT;
 INSERT OR IGNORE INTO meta VALUES(1,0);
 CREATE TABLE IF NOT EXISTS profile(
 id INTEGER PRIMARY KEY AUTOINCREMENT,category TEXT NOT NULL,topic TEXT NOT NULL COLLATE NOCASE UNIQUE,
 text TEXT NOT NULL,updated INTEGER NOT NULL,cloud INTEGER NOT NULL CHECK(cloud IN (0,1)),
 tools INTEGER NOT NULL CHECK(tools IN (0,1)),pinned INTEGER NOT NULL CHECK(pinned IN (0,1))) STRICT;`)
  function snapshot() {
    return {
      revision: Number(db.prepare('SELECT revision FROM meta').get()!.revision),
      rows: db
        .prepare('SELECT * FROM profile ORDER BY pinned DESC,updated DESC,id DESC')
        .all() as RecordRow[],
    }
  }
  function transact<T>(mode: string, fn: () => T) {
    db.exec(mode)
    try {
      const data = fn()
      db.exec('COMMIT')
      return data
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function change(c: Change) {
    return transact('BEGIN IMMEDIATE', () => {
      const s = snapshot()
      if (c.revision !== s.revision) throw new MemoryError('记忆已变化，请刷新列表后再确认')
      const old = s.rows.find((r) => r.id === c.id)
      if (c.action === 'save') {
        const f = validateFact(c.fact)
        const conflict = s.rows.find((r) => r.topic.toLowerCase() === f.topic.toLowerCase())
        if (conflict && conflict.id !== c.id)
          throw new MemoryError('已有同名主题，请编辑原记录或换一个主题')
        if (c.id !== undefined && !old) throw new MemoryError('记录已不存在')
        const flags = [
          Number(c.cloud === true),
          Number(c.tools === true),
          Number(c.pinned === true),
        ]
        const updated =
          old && old.text === f.text && old.topic === f.topic && old.category === f.category
            ? old.updated
            : Date.now()
        if (old)
          db.prepare(
            'UPDATE profile SET category=?,topic=?,text=?,updated=?,cloud=?,tools=?,pinned=? WHERE id=?',
          ).run(f.category, f.topic, f.text, updated, ...flags, old.id)
        else
          db.prepare(
            'INSERT INTO profile(category,topic,text,updated,cloud,tools,pinned) VALUES(?,?,?,?,?,?,?)',
          ).run(f.category, f.topic, f.text, updated, ...flags)
      } else if (c.action === 'forget' && old)
        db.prepare('DELETE FROM profile WHERE id=?').run(old.id)
      else if (c.action === 'private') db.exec('UPDATE profile SET tools=0,cloud=0')
      else throw new MemoryError('未知操作')
      db.exec('UPDATE meta SET revision=revision+1')
      return snapshot()
    })
  }
  return {
    read: () => transact('BEGIN', snapshot),
    change,
    close: () => db.close(),
    recall: (q: string) =>
      rankPersonal(db.prepare('SELECT * FROM profile WHERE cloud=1').all() as RecordRow[], q).items,
  }
}
export function readPersonal(input: unknown, file = personalPath()) {
  const { section, query, limit } = parseQuery(input)
  if (section !== 'memory' || !query) throw new MemoryError('仅支持记忆检索')
  if (!existsSync(file)) throw new MemoryError('未授权')
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const rows = db.prepare('SELECT * FROM profile WHERE tools=1').all() as RecordRow[]
    if (!rows.length) throw new MemoryError('未授权')
    return { demo: false, schema: 1, section, ...rankPersonal(rows, query, limit) }
  } finally {
    db.close()
  }
}
