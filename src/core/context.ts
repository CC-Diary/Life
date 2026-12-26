import { selectRecords, type Memory, type Role } from './memory.ts'

export const sections = ['profile', 'goals', 'skills', 'decisions', 'memory'] as const
type Section = (typeof sections)[number]
export type Entry = Memory & Readonly<{ section: Section; version: number; source: string }>
export type Grant = Readonly<{
  project: string
  role: Role
  sections: readonly Section[]
  expires: number
}>
export type Repository = {
  // Trusted, application-owned ports. Never accept a grant from tool arguments.
  grant(): Grant | null
  records(project: string): readonly Entry[]
}
export type Query = { section: Section; query?: string; limit: number }

export function parseQuery(raw: unknown): Query {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('查询格式错误')
  if (Object.keys(raw).some((k) => !['section', 'query', 'limit'].includes(k)))
    throw Error('不支持的字段')
  const { section, query, limit } = raw as Query
  if (!sections.includes(section)) throw Error('未知资料类别')
  if (query !== undefined && (typeof query !== 'string' || !query.trim() || query.length > 256))
    throw Error('查询应为 1 至 256 个字符')
  if (section === 'memory' && !query) throw Error('请提供检索词')
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 8))
    throw Error('每次允许 1 至 8 条')
  return { section, query: query?.trim(), limit: limit ?? 4 }
}

// AI-facing access is treated as disclosure, even via a local executable.
export function createContextReader(repo: Repository) {
  return (raw: unknown) => {
    const { section, query, limit } = parseQuery(raw)
    const grant = repo.grant()
    if (!grant || !(grant.expires > Date.now()) || !grant.sections.includes(section))
      throw Error('未授权或授权已过期')
    const records = repo
      .records(grant.project)
      .filter((r) => r.section === section && r.scope.kind === 'confirmed')
    const visible = selectRecords(
      records,
      {
        project: grant.project,
        role: grant.role,
        target: 'remote',
        session: 'external',
      },
      query,
    )
    const items = []
    let remaining = 4096
    for (const hit of visible.records) {
      if (items.length === limit) break
      const { version, source } = hit
      const item = { id: hit.id, version, source, text: hit.text }
      const cost = JSON.stringify(item).length
      if (cost > remaining) continue
      items.push(item)
      remaining -= cost
    }
    return {
      schema: 1,
      section,
      items,
      truncated: visible.truncated || items.length < visible.records.length,
    }
  }
}
