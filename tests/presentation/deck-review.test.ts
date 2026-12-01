import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { css, html, notes, rule } from './deckHarness'

describe('notes say what the merged deck and the code do', () => {
  it('s29 does not claim tool names never reach the stream', () => {
    expect(notes('s29-decision')).not.toContain('không bao giờ lên dây')
    for (const s of ['tool_status', 'done']) expect(notes('s29-decision')).toContain(s)
  })

  it('s03 hands over to the two ways to load documents', () => {
    expect(notes('s03-local')).not.toMatch(/tên và file model/)
    expect(notes('s03-local')).toContain('Chuyển: "Vậy nạp tài liệu vào model bằng cách nào? Có hai cách."')
  })

  it('s01 lists the system part in the agenda', () => {
    expect(notes('s01-title')).not.toContain('bài có ba phần')
    expect(notes('s01-title')).toContain('hệ thống quanh model')
  })
})

describe('small review follow-ups', () => {
  it('s29 notes answer where the "30 giây" went and when a read asks first', () => {
    for (const s of ['30 giây', 'pump_max_run_s', 'sanitizeArgs', 'get_sensor_history', 'Có/Không'])
      expect(notes('s29-decision')).toContain(s)
  })

  it('s29 notes say args pass through when a tool has no parameter description', () => {
    expect(notes('s29-decision')).toContain('khi công cụ có mô tả tham số')
    expect(notes('s29-decision')).toContain('giữ nguyên')
  })

  it('s19 demo prep checks that .env does not override the plant', () => {
    expect(notes('s19-demo')).toContain('DEFAULT_PLANT')
    expect(notes('s19-demo')).toContain('.env')
  })

  it('s29 columns start high enough to leave room above the bottom line', () => {
    const top = Number(/#s29-decision \.s29-cols \{[^}]*top: (\d+)px/.exec(css)?.[1])
    expect(top).toBeLessThanOrEqual(232)
  })

  it('the seven-part bar keeps one line: small, no wrap, ellipsis', () => {
    expect([...html.matchAll(/<li data-part="/g)].length).toBe(7)
    const r = rule('.parts li')
    for (const s of ['font-size: 12px', 'white-space: nowrap', 'text-overflow: ellipsis', 'min-width: 0']) expect(r).toContain(s)
    expect(rule('.counter')).toContain('white-space: nowrap')
  })
})

describe('deploy docs match the new default plant', () => {
  it('DEPLOY.md lists bean-sprout as the DEFAULT_PLANT default', () => {
    const deploy = readFileSync(fileURLToPath(new URL('../../DEPLOY.md', import.meta.url)), 'utf8')
    const row = deploy.split('\n').find((l) => l.includes('`DEFAULT_PLANT`')) ?? ''
    expect(row).toContain('`bean-sprout`')
    expect(row).not.toContain('strawberry')
  })
})
