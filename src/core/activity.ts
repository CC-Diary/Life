import { DatabaseSync } from 'node:sqlite'
import { chmodSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { personalPath, readPersonal } from './personal.ts'

// Keep the profile read-only for tools. Only the studio creates the separate log.
function activityFile() {
  return join(dirname(personalPath()), 'activity.sqlite')
}

export function openActivity() {
  const db = new DatabaseSync(activityFile())
  chmodSync(activityFile(), 0o600)
  db.exec(`PRAGMA busy_timeout=1500;
    CREATE TABLE IF NOT EXISTS activity (
      id INTEGER PRIMARY KEY, at INTEGER NOT NULL, source TEXT NOT NULL, count INTEGER NOT NULL
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS cap_activity AFTER INSERT ON activity BEGIN
      DELETE FROM activity WHERE id <= NEW.id - 50;
    END;`)
  return {
    list: () => db.prepare('SELECT at,source,count FROM activity ORDER BY id DESC LIMIT 50').all(),
    clear: () => db.exec('DELETE FROM activity'),
    close: () => db.close(),
  }
}

// No queries, memory contents, IDs or conversation text. -1 denotes denial.
export function recordAccess(source: 'CLI' | 'MCP' | 'LifeOS' | '经营推演', count: number) {
  if (!existsSync(activityFile())) return
  let db
  try {
    db = new DatabaseSync(activityFile())
    db.exec('PRAGMA busy_timeout=1000')
    db.prepare('INSERT INTO activity(at,source,count) VALUES(?,?,?)').run(Date.now(), source, count)
  } catch {
    // A log failure must not change the result of a memory query.
    console.error('本次记忆调用未能记录')
  } finally {
    db?.close()
  }
}

export function readForTool(input: unknown, source: 'CLI' | 'MCP') {
  try {
    const result = readPersonal(input)
    recordAccess(source, result.items.length)
    return result
  } catch (err) {
    if (err instanceof Error && err.message === '未授权') recordAccess(source, -1)
    throw err
  }
}
