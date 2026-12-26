import { existsSync } from 'node:fs'
import { readForTool } from '../core/activity.ts'
export const personal = process.argv[2] === '--personal'
export const competition = process.argv.includes('--competition')
const stage = process.argv.includes('--stage')
if (
  (process.argv.includes('--personal') && !personal) ||
  [personal, competition, stage].filter(Boolean).length > 1
)
  throw Error('请在命令开头选择一个资料库')

// Only import the requested backend. Studio releases omit the separate experiments and sample catalog.
async function selectReader(): Promise<(input: unknown, source: 'CLI' | 'MCP') => unknown> {
  if (personal) return readForTool
  if (stage) return (await import('../stage/store.ts')).readStage
  if (!existsSync(new URL('../demo/catalog.ts', import.meta.url)))
    return () => {
      throw Error('发行版请使用 --personal memory search <关键词>')
    }
  if (competition) throw Error('此版本不包含独立实验库')
  return (await import('../demo/catalog.ts')).sampleContext
}
export const queryContext = await selectReader()
