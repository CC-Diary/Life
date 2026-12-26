#!/usr/bin/env node
import { queryContext } from './query.ts'
const [section, action, ...words] = process.argv
  .slice(2)
  .filter((arg) => arg !== '--stage' && arg !== '--competition' && arg !== '--personal')
if (!section || section === '--help') {
  console.log(
    'LifeOS · 默认只读虚构样例，个人资料用 lifeos --personal memory search <关键词>\nlifeos profile | goals | skills | decisions history | memory search <关键词>',
  )
} else {
  try {
    const query = words.join(' ')
    if (
      section === 'memory'
        ? action !== 'search'
        : section === 'decisions'
          ? action !== 'history' || words.length
          : action !== undefined
    )
      throw Error('请查看 --help')
    console.log(JSON.stringify(queryContext({ section, query: query || undefined }, 'CLI')))
  } catch (error) {
    console.error(JSON.stringify({ error: error instanceof Error ? error.message : '查询失败' }))
    process.exitCode = 1
  }
}
