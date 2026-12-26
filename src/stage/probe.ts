import { isDeepStrictEqual } from 'node:util'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
type Scope = 'stage' | 'personal'
export async function verifyPair(scope: Scope, expected: unknown) {
  const [cli, mcp] = await Promise.all([probe('cli', scope), probe('mcp', scope)])
  return { cli, mcp, matches: isDeepStrictEqual(cli, expected) && isDeepStrictEqual(mcp, expected) }
}

export async function probe(kind: 'cli' | 'mcp', scope: Scope = 'stage') {
  const query = { section: 'memory', query: scope === 'stage' ? '创业' : '我的画像' }
  const input =
    [
      {
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'LifeOS Stage', version: '1.0' },
        },
      },
      { method: 'notifications/initialized' },
      { id: 2, method: 'tools/call', params: { name: 'lifeos_context', arguments: query } },
    ]
      .map((request) => JSON.stringify({ jsonrpc: '2.0', ...request }))
      .join('\n') + '\n'

  const script = fileURLToPath(new URL('../adapters/' + kind + '.ts', import.meta.url))
  return new Promise<unknown>((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [script, '--' + scope, ...(kind === 'cli' ? ['memory', 'search', query.query] : [])],
      {
        timeout: 4000,
        env:
          scope === 'stage'
            ? { LIFEOS_STAGE_DIR: process.env.LIFEOS_STAGE_DIR }
            : { LIFEOS_PERSONAL_DIR: process.env.LIFEOS_PERSONAL_DIR },
      },
      (error, out, err) => {
        try {
          if (kind === 'cli') {
            if (error && err.includes('未授权')) return resolve(null)
            if (error) throw error
            return resolve(JSON.parse(out))
          }
          if (error) throw error
          const reply = JSON.parse(out.trim().split('\n').at(-1)!)
          if (reply.error?.code === -32001) return resolve(null)
          if (!reply.result?.structuredContent) throw Error()
          resolve(reply.result.structuredContent)
        } catch {
          reject(Error('读取工具未响应'))
        }
      },
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(kind === 'mcp' ? input : '')
  })
}
