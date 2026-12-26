import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const appRootDefault = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')

export function resolveDataSource({
  env = process.env,
  home = homedir(),
  appRoot = appRootDefault,
} = {}) {
  const configuredEnv = env.STUDIO_ACCOUNT?.trim()
  if (configuredEnv) {
    const dir = resolve(configuredEnv)
    return existsSync(dir)
      ? { configured: true, source: 'env', root: dir, message: '已使用 STUDIO_ACCOUNT 指定的资料目录' }
      : {
          configured: false,
          source: 'env_missing',
          root: dir,
          message: 'STUDIO_ACCOUNT 指定的资料目录不存在，请检查路径或重新导入资料。',
        }
  }
  const localUserData = resolve(appRoot, 'user-data')
  if (existsSync(localUserData)) {
    return {
      configured: true,
      source: 'user_data',
      root: localUserData,
      message: '已使用安装目录下的 user-data 资料目录',
    }
  }
  const legacyDesktop = join(home, 'Desktop/账号分析大号')
  if (existsSync(legacyDesktop)) {
    return {
      configured: true,
      source: 'desktop_legacy',
      root: legacyDesktop,
      message: '已使用本机默认资料目录',
    }
  }
  return {
    configured: false,
    source: 'none',
    root: null,
    message:
      '尚未导入个人资料目录。普通对话仍可直接使用；如需分析作品或选题，请设置 STUDIO_ACCOUNT 或将资料导入 user-data 目录。',
  }
}

const kb = '账号分析/knowledge_base/'
const skill = '.agents/skills/'
const files = {
  table: kb + '数据复盘/双平台作品数据主表_最新口径.md',
  topics: skill + 'superc-topics/SKILL.md',
  playbook: skill + 'superc-creator/references/account_playbook.md',
  douyin: kb + '账号策略/2026-12-08_抖音粉丝画像与选题匹配校准.md',
  red: kb + '账号策略/小红书受众画像_历史迁移版.md',
  ideas: kb + '选题池/candidates.md',
}
export const read = (key) => {
  const ds = resolveDataSource()
  if (!ds.configured || !ds.root) {
    const err = Error('data_not_configured')
    err.code = 'DATA_NOT_CONFIGURED'
    return Promise.reject(err)
  }
  return readFile(join(ds.root, files[key]), 'utf8')
}
export function redact(s) {
  return s.replace(
    /(?:sk-|Bearer\s+)[\w.-]+|https?:\/\/[^\s，。]+|[\w.+-]+@[\w.-]+|(?:\+?86)?1\d{10}|\/Users\/[^\s，。]+|(?:微信号|手机号|密钥|账号ID)[:： ]*[-\w]+/gi,
    '〔已隐藏〕',
  )
}
const clean = (s) => redact(s.replace(/[*`]/g, '').trim())
export function number(s = '') {
  const m = s.replace(/,/g, '').match(/^(\d+(?:\.\d+)?)(万)?$/)
  return m ? Math.round(Number(m[1]) * (m[2] ? 10000 : 1)) : null
}
function percent(s = '') {
  return /^\d+(?:\.\d+)?%$/.test(s) ? s : null
}
export function parseTable(raw) {
  let platform,
    rows = []
  for (const line of raw.split('\n')) {
    if (line.startsWith('## '))
      platform = line.includes('抖音作品主表')
        ? '抖音'
        : line.includes('小红书作品主表')
          ? '小红书'
          : null
    if (!platform || !line.startsWith('|')) continue
    const [date, title, views, interaction, retention, boost, update, status] = line
      .split('|')
      .slice(1)
      .map(clean)
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !status || /已删除/.test(views + status)) continue
    const [likes, saves, comments, shares] = interaction.split(/\s*\/\s*/).map(number)
    const fields = retention.split(/\s*\/\s*/)
    rows.push({
      platform,
      date,
      title: title.split('（')[0].slice(0, 40),
      views: number(views),
      likes,
      saves,
      comments,
      shares,
      five: percent(fields[platform === '抖音' ? 1 : 2]),
      full: percent(retention.match(/(?:总)?完播\s*(\d+(?:\.\d+)?%)/)?.[1]),
      snapshot: update.match(/\d{4}-\d\d-\d\d/)?.[0] || null,
      note: [
        /口述/.test(status) && '口述',
        /投流|DOU\+|激励/i.test(boost + status) && '含推广相关备注',
        views.includes('万') && '约数',
      ]
        .filter(Boolean)
        .join(' '),
    })
  }
  if (!rows.length) throw Error('table')
  return rows
}
export function report(rows, days, now = new Date()) {
  const day = (offset) =>
    new Date(now.getTime() + 8 * 3600000 + 86400000 * offset).toISOString().slice(0, 10)
  const from = day(1 - days),
    to = day(0)
  const result = {
    口径: '按北京时间发布日期筛选，表内累计快照，非区间增量，非实时。缺项未知，不推定自然流量。',
    from,
    to,
  }
  for (const p of ['抖音', '小红书']) {
    const all = rows
      .filter((r) => r.platform === p && r.date >= from && r.date <= to)
      .sort((a, b) => b.date.localeCompare(a.date))
    const top = (key) => all.filter((r) => r[key] != null).sort((a, b) => b[key] - a[key])[0]
    const selected = [...new Set([...all.slice(0, 4), top('views'), top('saves')])].filter(Boolean)
    result[p] = {
      作品数: all.length,
      有收藏数据: all.filter((r) => r.saves != null).length,
      有5秒完播: all.filter((r) => r.five).length,
      列: '发布日|标题|播放|赞|藏|评|分享|5秒完播|全片完播|快照日|备注',
      最新及已知播放收藏最高: selected.map((r) =>
        [
          r.date,
          r.title,
          r.views,
          r.likes,
          r.saves,
          r.comments,
          r.shares,
          r.five,
          r.full,
          r.snapshot,
          r.note,
        ]
          .map((v) => v ?? '未知')
          .join('|'),
      ),
    }
  }
  return result
}
export const labels = {
  read_video_data: ['正在读取双平台作品数据主表', '已读取双平台作品快照'],
  load_skill: ['正在读取 SuperC 选题漏斗与避坑规则', '已载入四道选题漏斗与避坑规则'],
  read_profile: ['正在核对双平台受众偏好', '已读取受众偏好与候选方向'],
  analyze_video: ['正在核对作品表现', '已核对播放、收藏与留存字段'],
}
function lines(raw, regex, n) {
  const out = raw
    .split('\n')
    .filter((s) => regex.test(s))
    .map(clean)
    .slice(0, n)
  if (out.length < n) throw Error('schema')
  return out
}
export function toolkit(load = read) {
  let rows
  return async (name, days = 7) => {
    if (name === 'read_video_data' || name === 'analyze_video') {
      rows ??= parseTable(await load('table'))
      if (name === 'read_video_data')
        return {
          来源: '作品主表，非实时',
          最近发布日: Object.fromEntries(
            ['抖音', '小红书'].map((p) => [
              p,
              rows
                .filter((r) => r.platform === p)
                .map((r) => r.date)
                .sort()
                .at(-1),
            ]),
          ),
        }
      return report(rows, days)
    }
    if (name === 'load_skill') {
      const [t, b] = await Promise.all([load('topics'), load('playbook')])
      return { 漏斗: lines(t, /^- .*漏斗 [1-4]｜/, 4), 避坑: lines(b, /^### 坑 /, 6) }
    }
    if (name === 'read_profile') {
      const [d, x, c] = await Promise.all([load('douyin'), load('red'), load('ideas')])
      return {
        抖音: lines(d, /^- .*主号优先主攻|^- .*谨慎或砍掉/, 2),
        小红书: lines(x, /^- .*核心需求|^- .*高适配题材/, 2),
        候选非已实现: [...c.matchAll(/^- \[.*?\]\s*`([^`]+)`/gm)]
          .slice(0, 4)
          .map((m) => clean(m[1]).slice(0, 42)),
      }
    }
    throw Error('unknown')
  }
}
