export type Role = 'work' | 'creator' | 'decision'
export type Scope = Readonly<{ project: string; role: Role; branch?: string }>
export type Memory = Readonly<{
  id: string
  project: string
  roles: readonly Role[]
  text: string
  tags: readonly string[]
  links: readonly string[]
  remote: 'local-only' | 'approved'
  state: 'active' | 'revoked'
  scope:
    | { kind: 'confirmed' }
    | { kind: 'session'; session: string }
    | { kind: 'hypothesis'; session: string; branch: string }
}>

export type Access = Scope & { session: string; target: 'local' | 'remote' }

// Only application-owned, validated records enter this index. IDs are stable and unique.
export function selectRecords<T extends Memory>(
  records: readonly T[],
  access: Access,
  query?: string,
) {
  const visible = new Map<string, T>()
  if (!access.project || !access.session || (query !== undefined && !query.trim()))
    throw new Error('缺少检索范围或问题')
  for (const m of records) {
    if (m.state !== 'active' || m.project !== access.project || !m.roles.includes(access.role))
      continue
    if (access.target !== 'local' && m.remote !== 'approved') continue
    const scope = m.scope
    if (scope.kind !== 'confirmed' && scope.session !== access.session) continue
    if (scope.kind === 'hypothesis' && (!access.branch || scope.branch !== access.branch)) continue
    if (visible.has(m.id)) throw new Error('重复记忆标识')
    visible.set(m.id, m)
  }
  const needle = query?.toLowerCase()
  const hits = [...visible.values()]
    .map((m) => ({
      m,
      score: needle
        ? m.tags.filter((t) => t.trim() && needle.includes(t.toLowerCase())).length +
          Number(m.text.toLowerCase().includes(needle))
        : 1,
    }))
    .filter((h) => h.score > 0)
    .sort((a, b) => b.score - a.score || a.m.id.localeCompare(b.m.id))

  const selected = new Map(hits.slice(0, 12).map(({ m }) => [m.id, m]))
  for (const { m } of hits.slice(0, 12)) {
    for (const id of m.links) {
      const related = visible.get(id)
      if (related) selected.set(id, related)
      if (selected.size >= 20) break
    }
    if (selected.size >= 20) break
  }
  return {
    records: [...selected.values()],
    truncated:
      hits.length > 12 ||
      hits.slice(0, 12).some(({ m }) => m.links.some((id) => visible.has(id) && !selected.has(id))),
  }
}

export function retrieve(records: readonly Memory[], access: Access, query: string) {
  const selected = selectRecords(records, access, query).records
  return selected.map((m) => ({ id: m.id, kind: m.scope.kind, text: m.text }))
}
