import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveObjectURL } from 'node:buffer'
import { defaults, forecast } from '../src/simulation/engine.ts'

const input = { ...defaults, paid: 14, refunds: 2, fixedCost: 1000 }
const record = {
  id: 1,
  question: '经营 <A> & B',
  created: 1700000000000,
  due: '2026-10-01',
  input,
  forecasts: forecast(input),
  actual: 0,
  plan: 0,
  note: '=1+1',
  reflection: '重新核实成本',
}
const plans = [0, 100, -80].map((monthly, i) => ({
  title: '计划' + i,
  monthly,
  upfront: 200,
  detail: '按结业后比较',
}))
const personal = {
  ...record,
  plan: 2,
  actual: null,
  input: undefined,
  custom: { scenario: 'education', inputs: { '学费（元）': 200 }, plans },
  forecasts: plans.map((p) => ({
    ...p,
    periods: [3, 6, 12].map((n) => n * p.monthly - p.upfront),
  })),
}

// Exercise both buttons using the same DOM calls as the app, without browser or network dependencies.
test('本地报告仅导出该决策，含中文、公式型备注、实际零收入及个人增量场景', async (t) => {
  const page = new EventTarget()
  let result,
    printed,
    printing = false
  function element(tagName) {
    return {
      tagName,
      children: [],
      setAttribute() {},
      append(child) {
        this.children.push(child)
      },
      insertRow() {
        const row = element('tr')
        this.append(row)
        return row
      },
      insertCell() {
        const cell = element('td')
        this.append(cell)
        return cell
      },
      click() {
        result = resolveObjectURL(this.href)
      },
      remove() {
        this.removed = true
      },
    }
  }
  const body = element('body')
  body.classList = {
    add() {
      printing = true
    },
    remove() {
      printing = false
    },
  }
  page.print = () => {
    assert.equal(printing, true)
    printed = body.children.at(-1).children.flatMap((r) => r.children.map((c) => c.textContent))
    page.dispatchEvent(new Event('afterprint'))
  }
  globalThis.window = page
  globalThis.document = { body, createElement: element }
  t.after(() => {
    delete globalThis.window
    delete globalThis.document
  })
  const delay = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) =>
    ms === 30000 ? fn() : delay(fn, ms, ...args),
  )
  await import('./reports.js')
  for (const item of [record, personal]) {
    const [xlsx, pdf, status] = page.reportButtons(item).children
    xlsx.onclick()
    assert.equal(status.textContent, '')
    assert.match(result.type, /spreadsheetml.sheet/)
    const bytes = Buffer.from(await result.arrayBuffer())
    assert.equal(bytes.readUInt32LE(0), 0x04034b50)
    assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50)
    const xml = bytes.toString('utf8')
    assert.match(xml, /经营 &lt;A&gt; &amp; B/)
    assert.match(xml, /xml:space="preserve">=1\+1<\/t>/)
    assert.doesNotMatch(xml, /<f>|<f /)
    assert.match(xml, item.custom ? /月净增益/ : /<v>-5000<\/v>/)
    pdf.onclick()
    assert.equal(status.textContent, '')
    assert.equal(printing, false)
    assert.ok(body.children.at(-1).removed)
    assert.ok(printed.includes(item.question))
    assert.ok(printed.includes(item.custom ? '待复盘' : '-5,000'))
  }
})
