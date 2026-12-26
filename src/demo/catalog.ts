import { createContextReader, sections, type Entry } from '../core/context.ts'

const samples: [Entry['section'], string, string[]][] = [
  ['profile', '独立创作者，正在尝试教育类短视频。', ['创作者']],
  ['goals', '未来一个月验证是否有人需要视频剪辑课。', ['短视频', '目标']],
  ['skills', '会剪辑和写脚本，尚未验证付费获客能力。', ['剪辑', '脚本']],
  ['decisions', '先试讲两次，再决定是否全职创业。', ['试讲', '创业']],
  ['memory', '上次创业试讲有十人报名，实际到场三人。', ['创业', '试讲']],
  ['memory', '试讲后两位参与者提出需要练习素材。', ['素材']],
]
const entries: Entry[] = samples.map(([section, text, tags], i) => ({
  id: 'sample-' + i,
  section,
  text,
  tags,
  project: '示例',
  version: 1,
  source: '虚构案例',
  roles: ['decision'],
  scope: { kind: 'confirmed' },
  links: i === 4 ? ['sample-5'] : [],
  remote: 'approved',
  state: 'active',
}))
const read = createContextReader({
  grant: () => ({ project: '示例', role: 'decision', sections, expires: Number.MAX_SAFE_INTEGER }),
  records: () => entries,
})
export const sampleContext = (input: unknown) => ({ demo: true, ...read(input) })
