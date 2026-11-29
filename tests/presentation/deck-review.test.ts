import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { notes } from './deckHarness'

describe('notes say what the merged deck and the code do', () => {
  it('s29 does not claim tool names never reach the stream', () => {
    expect(notes('s29-decision')).not.toContain('không bao giờ lên dây')
    for (const s of ['tool_status', 'done']) expect(notes('s29-decision')).toContain(s)
  })

  it('s03 announces one model slide, not two', () => {
    expect(notes('s03-local')).not.toMatch(/Hai slide tiếp theo/)
    expect(notes('s03-local')).toContain('Slide tiếp theo đọc tên và file model')
  })

  it('s01 lists the system part in the agenda', () => {
    expect(notes('s01-title')).not.toContain('bài có ba phần')
    expect(notes('s01-title')).toContain('hệ thống quanh model')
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
