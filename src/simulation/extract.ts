import type { Scenario } from './engine.ts'

type Field = Exclude<keyof Scenario, 'scenario'>
type Candidate = { field: Field; value: number; topic: string }

// Each pattern describes a complete clause with exactly one quantity (#).
// No inference from salary, turnover, savings, weekly hours or partial refunds.
const rules: [Field, string, number, number, RegExp][] = [
  [
    'monthlyTarget',
    '月收入目标',
    1,
    1000000,
    /^(?:月(?:净?收入)?目标(?:是|为)?|目标月净?收入|希望每个?月能?净?赚|每个?月净?收入目标(?:是|为)?)#(?:元|块钱?)?$/,
  ],
  [
    'unitNetIncome',
    '单客净收入',
    1,
    1000000,
    /^(?:每(?:位|个)?(?:付费)?(?:客户|学员)|每(?:人|单|笔)|单(?:客|笔))(?:净收入|净赚|净收益)(?:是|为)?#(?:元|块钱?)?$/,
  ],
  [
    'leads',
    '潜在客户数',
    1,
    10000,
    /^(?:(?:潜在客户数?|报名人数|线索数)(?:是|为|有)?#(?:个人|人|个)?|(?:报名(?:了)?|来了)#个?人|#个?人报名(?:了)?)$/,
  ],
  [
    'paid',
    '付费人数',
    0,
    10000,
    /^(?:(?:实际)?付费人数(?:是|为)?#(?:个人|人)?|(?:实际)?付费(?:了)?#个?人|(?:实际)?#个?人(?:已|已经)?(?:付费|付款|交钱)(?:了)?)$/,
  ],
  [
    'refunds',
    '全额退款人数',
    0,
    10000,
    /^(?:(?:全额)?退款人数(?:是|为)?#(?:个人|人)?|全额退款(?:了)?#个?人|#个?人(?:已)?全额退款(?:了)?|全额退了#个学员的钱)$/,
  ],
  [
    'fixedCost',
    '月固定成本',
    0,
    1000000,
    /^(?:每个?)?月固定(?:成本|开支|支出)(?:是|为)?#(?:元|块钱?)?$/,
  ],
  [
    'upfront',
    '一次性投入',
    0,
    10000000,
    /^(?:一次性投入|购机款|设备购置费)(?:是|为|了)?#(?:元|块钱?)?$/,
  ],
  [
    'reserve',
    '可用现金',
    0,
    10000000,
    /^(?:可用现金(?:是|为|有)?#(?:元|块钱?)?|有?#(?:元|块钱?)?可用现金)$/,
  ],
  [
    'hours',
    '月工时',
    1,
    744,
    /^(?:(?:每个?)?月工时(?:是|为)?#(?:个?小时)?|每个?月(?:工作|投入)#个?小时)$/,
  ],
]

function section(text: string): number {
  const digits = '零一二三四五六七八九'
  if (text === '零') return 0
  let total = 0
  let last = 10000
  let zero = false
  for (const token of text.match(/(?:[一二三四五六七八九]?[千百十]|[零一二三四五六七八九])/g) ??
    []) {
    if (token === '零') {
      if (!total || zero) return NaN
      zero = true
      continue
    }
    const unit = 10 ** ('十百千'.indexOf(token.slice(-1)) + 1)
    if (unit >= last || (total && last > 10 * unit !== zero)) return NaN
    const digit = digits.indexOf(token[0])
    if (digit < 0 && (unit !== 10 || total)) return NaN
    total += (digit < 0 ? 1 : digit) * unit
    last = unit
    zero = false
  }
  return !total || zero ? NaN : total
}

function quantity(raw: string): number {
  if (/^\d+$/.test(raw)) return Number(raw)
  if (/^\d+(?:\.\d{1,4})?万$/.test(raw)) {
    const [whole, decimals = ''] = raw.slice(0, -1).split('.')
    return Number(whole + decimals.padEnd(4, '0'))
  }
  if (/\d|\./.test(raw)) return NaN
  const parts = raw.replaceAll('两', '二').split('万')
  if (parts.length === 1) return section(parts[0])
  if (parts.length !== 2 || parts[0] === '零') return NaN
  const tail = parts[1]
  const rest = tail ? section(tail.replace(/^零/, '')) : 0
  if (tail && (!rest || rest < 1000 !== tail.startsWith('零'))) return NaN
  return section(parts[0]) * 10000 + rest
}

/** Candidate values only. The user must review them before applying to the form. */
export function extract(text: string): Candidate[] {
  if (typeof text !== 'string' || text.length > 2000) return []
  const normalized = text.normalize('NFKC').replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
  if (
    /[?#或]|如果|假设|假如|比如|例如|预计|可能|大约|并非|不是|不确定|尚未|没有|更正|不对|有误/.test(
      normalized,
    )
  )
    return []
  const found = new Map<Field, Candidate | null>()
  for (const clause of normalized.split(/[,、;。!\n]+/)) {
    if (/\d\s+\d/.test(clause)) continue
    const part = clause
      .trim()
      .replace(/\s+/g, '')
      .replace(/^我?(?:目前|现在|这期|本期|本月|其中|共计|共)?/, '')
    const amounts: string[] = []
    const pattern = part.replace(
      /(?!一次性)[\d零一二两三四五六七八九十百千万]+(?:\.\d+万)?/g,
      (token) => {
        amounts.push(token)
        return '#'
      },
    )
    if (amounts.length !== 1) continue
    for (const [field, topic, min, max, rule] of rules) {
      if (!rule.test(pattern)) continue
      const value = quantity(amounts[0])
      const valid = Number.isInteger(value) && value >= min && value <= max
      const conflict = found.has(field) && found.get(field)?.value !== value
      found.set(field, valid && !conflict ? { field, value, topic } : null)
    }
  }
  const leads = found.get('leads')?.value
  const paid = found.get('paid')?.value
  const refunds = found.get('refunds')?.value
  if (paid !== undefined && leads !== undefined && paid > leads) return []
  if (refunds !== undefined && refunds > (paid ?? leads ?? Infinity)) return []
  return Array.from(found.values()).filter((item): item is Candidate => item !== null)
}
