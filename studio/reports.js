'use strict'
;(() => {
  const labels = {
    course: '课程经营',
    ads: '广告投流',
    equipment: '设备购置',
    career: '职业选择',
    startup: '创业',
    education: '教育进修',
    purchase: '消费决策',
  }
  const inputLabels = {
    monthlyTarget: '月净收入目标（元）',
    unitNetIncome: '单笔净收入（元）',
    leads: '线索（人）',
    paid: '付费（人）',
    refunds: '全额退款（人）',
    fixedCost: '月固定成本（元）',
    upfront: '一次投入（元）',
    reserve: '可用现金（元）',
    hours: '月工时（小时）',
  }
  // Only this decision is included. Neither the surrounding page nor other records are exported.
  function report(item) {
    const { custom, input, forecasts: plans, actual, plan } = item
    const scenario = custom ? custom.scenario : input.scenario
    const metric = custom ? '月净增益' : '月净收入'
    const answers = custom
      ? Object.entries(custom.inputs)
      : Object.entries(inputLabels).map(([k, label]) => [label, input[k]])
    const rows = []
    function add(type, ...cells) {
      rows.push({ type, cells: cells.map((c) => c ?? '待核实') })
    }
    const amounts = (name, fn) => add('data', name, ...plans.map(fn))
    add('title', 'LifeOS   /   决策报告   ·   ' + (labels[scenario] || scenario))
    add('data', '决策问题', item.question)
    add(
      'data',
      '建立日期',
      new Date(item.created).toLocaleDateString('zh-CN'),
      '计划复盘',
      item.due,
    )
    add('data', '已选方案', plans[plan].title)
    add('heading', '01   方案比较    /    金额单位：元')
    amounts('方案', (p, i) => (i === plan ? '已选 · ' : '') + p.title)
    amounts(metric, (p) => p.monthly)
    amounts('一次投入', (p, i) => (custom ? custom.plans[i].upfront : p.assumption.upfront))
    for (const [i, months] of [3, 6, 12].entries())
      amounts(`${months} 个月累计`, (p) => p.periods[i])
    if (custom) {
      amounts('测算依据', (_, i) => custom.plans[i].detail)
      add(
        'hint',
        '本场景按相对原状的月净增益比较，非总收入；教育收益指结业后的预期增益，消费收益指节省。',
      )
    } else {
      amounts('现金缺口', (p) => p.cashGap)
      amounts('低情景月净收入', (p) => p.low)
      amounts('高情景月净收入', (p) => p.high)
      amounts('月有效客户（人）', (p) => p.assumption.orders)
      amounts('每笔净收入', (p) => p.assumption.unit)
      amounts('月固定成本', (p) => p.assumption.fixed)
      amounts('月工时（小时）', (p) => p.assumption.hours || null)
      add(
        'hint',
        '低 / 高情景按月有效客户数减少 / 增加 20% 向下 / 向上取整。现金缺口按一次投入及三个月固定成本估算。',
      )
    }
    add('heading', '02   决策时的基础参数')
    for (let i = 0; i < answers.length; i += 2)
      add('data', ...answers[i], ...(answers[i + 1] || ['', '']))
    add('heading', '03   行动与复盘')
    add('data', '下一步行动', item.note || '未记录')
    add('data', '预计' + metric, plans[plan].monthly, '实际' + metric, actual ?? '待复盘')
    add('data', '实际 − 预计（元）', actual == null ? '待复盘' : actual - plans[plan].monthly)
    add('data', '复盘记录', item.reflection || (actual == null ? '待复盘' : '未填写'))
    add(
      'hint',
      '累计值已扣一次投入。以上是决策时的假设，并非收益承诺。报告含个人信息，请妥善保管。',
    )
    return rows
  }

  // Six small UTF-8 OOXML parts, stored uncompressed so the browser needs no ZIP dependency.
  function zip(parts) {
    const encoder = new TextEncoder()
    const word = (n) => [n & 255, (n >>> 8) & 255]
    const dword = (n) => [...word(n), ...word(n >>> 16)]
    const body = [],
      directory = []
    let offset = 0
    const entries = Object.entries(parts)
    for (const [path, xml] of entries) {
      const name = encoder.encode(path)
      const bytes = encoder.encode(xml)
      let crc = -1
      for (const byte of bytes) {
        crc ^= byte
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
      }
      const meta = [
        ...word(20),
        ...word(0),
        ...word(0),
        ...word(0),
        ...word(33),
        ...dword(~crc),
        ...dword(bytes.length),
        ...dword(bytes.length),
        ...word(name.length),
        ...word(0),
      ]
      const header = new Uint8Array([...dword(0x04034b50), ...meta, ...name])
      body.push(header, bytes)
      directory.push(
        ...dword(0x02014b50),
        ...word(20),
        ...meta,
        ...word(0),
        ...word(0),
        ...word(0),
        ...dword(0),
        ...dword(offset),
        ...name,
      )
      offset += header.length + bytes.length
    }
    const footer = [
      ...dword(0x06054b50),
      ...dword(0),
      ...word(entries.length),
      ...word(entries.length),
      ...dword(directory.length),
      ...dword(offset),
      ...word(0),
    ]
    return new Blob([...body, new Uint8Array(directory), new Uint8Array(footer)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    })
  }
  function escaped(value) {
    return String(value)
      .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
      .replace(/_x[0-9a-f]{4}_/gi, (s) => '_x005F_' + s.slice(1))
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
  }
  const ns = 'http://schemas.openxmlformats.org/'
  const sheetNS = ns + 'spreadsheetml/2006/main'
  const relNS = ns + 'officeDocument/2006/relationships'
  function relationships(items) {
    return `<Relationships xmlns="${ns}package/2006/relationships">${items.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${relNS}/${type}" Target="${target}"/>`).join('')}</Relationships>`
  }
  function styles() {
    const font = (size, color, bold) =>
      `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/><name val="Microsoft YaHei"/></font>`
    const fill = (color) =>
      `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`
    const xf = (fontId, fillId, numFmtId = 0) =>
      `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyAlignment="1" applyNumberFormat="1" applyFont="1" applyFill="1"><alignment vertical="center" wrapText="1"/></xf>`
    return `<styleSheet xmlns="${sheetNS}">
      <fonts count="4">${font(10, '193A40', false)}${font(15, 'FFFFFF', true)}${font(11, 'FFFFFF', true)}${font(9, '475A67', false)}</fonts>
      <fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('12343F')}${fill('157568')}${fill('E7F4F1')}</fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="6">${xf(0, 0)}${xf(1, 2)}${xf(2, 3)}${xf(3, 0)}${xf(0, 4)}${xf(0, 0, 3)}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  }
  function workbook(rows) {
    const merges = []
    const cells = rows
      .map(({ type, cells }, index) => {
        const n = index + 1
        const base = { title: 1, heading: 2, hint: 3 }[type]
        const span = 5 - cells.length
        let height = type === 'title' ? 38 : 26
        const columns = cells.map((v, i) => {
          const coord = 'ABCD'[i] + n
          const width = i === cells.length - 1 ? span : 1
          if (width > 1) merges.push(`<mergeCell ref="${coord}:D${n}"/>`)
          if (Number.isFinite(v)) return `<c r="${coord}" s="5"><v>${v}</v></c>`
          const length = String(v).replace(/[^\x00-\x7f]/g, 'xx').length
          height = Math.max(height, Math.ceil(length / (width * 21)) * 17 + 6)
          // Force even formula-like comments to be plain text.
          return `<c r="${coord}" s="${base ?? (i === 0 ? 4 : 0)}" t="inlineStr"><is><t xml:space="preserve">${escaped(v)}</t></is></c>`
        })
        return `<row r="${n}" ht="${Math.min(height, 409)}" customHeight="1">${columns.join('')}</row>`
      })
      .join('')
    const content = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
    return zip({
      '[Content_Types].xml': `<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${content}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${content}worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${content}styles+xml"/></Types>`,
      '_rels/.rels': relationships([['officeDocument', 'xl/workbook.xml']]),
      'xl/workbook.xml': `<workbook xmlns="${sheetNS}" xmlns:r="${relNS}"><sheets><sheet name="决策报告" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      'xl/_rels/workbook.xml.rels': relationships([
        ['worksheet', 'worksheets/sheet1.xml'],
        ['styles', 'styles.xml'],
      ]),
      'xl/styles.xml': styles(),
      'xl/worksheets/sheet1.xml': `<worksheet xmlns="${sheetNS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:D${rows.length}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="4" width="28" customWidth="1"/></cols><sheetData>${cells}</sheetData><mergeCells count="${merges.length}">${merges.join('')}</mergeCells><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/></worksheet>`,
    })
  }
  function download(item) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(workbook(report(item)))
    a.download = `LifeOS-决策报告-${item.id}.xlsx`
    document.body.append(a)
    try {
      a.click()
    } finally {
      a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    }
  }
  function print(item) {
    const table = document.createElement('table')
    table.id = 'life-print-sheet'
    for (const { type, cells } of report(item)) {
      const row = table.insertRow()
      row.className = type
      cells.forEach((value, i) => {
        const cell = row.insertCell()
        if (i === cells.length - 1) cell.colSpan = 5 - cells.length
        if (Number.isFinite(value)) {
          cell.className = 'amount'
          cell.textContent = value.toLocaleString('zh-CN')
        } else cell.textContent = value
      })
    }
    document.body.append(table)
    document.body.classList.add('life-printing')
    function cleanup() {
      window.removeEventListener('afterprint', cleanup)
      table.remove()
      document.body.classList.remove('life-printing')
    }
    window.addEventListener('afterprint', cleanup)
    try {
      window.print()
    } catch (error) {
      cleanup()
      throw error
    }
  }
  window.reportButtons = (item) => {
    const root = document.createElement('div')
    root.className = 'report-actions'
    const status = document.createElement('small')
    status.setAttribute('role', 'status')
    for (const [label, action] of [
      ['导出 Excel', download],
      ['打印 / 另存 PDF', print],
    ]) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.onclick = () => {
        status.textContent = ''
        try {
          action(item)
        } catch {
          status.textContent = '无法导出，请刷新后重试或更换浏览器。'
        }
      }
      root.append(button)
    }
    root.append(status)
    return root
  }
})()
