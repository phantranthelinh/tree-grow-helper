import { describe, expect, it } from 'vitest'
import { notes, slides } from './deckHarness'

// The speaker notes teach the theory; the project's files, data and numbers stay out of them.
// The demo slide keeps its run checklist, so it is the one exception.
describe('speaker notes', () => {
  const theory = slides.filter((s) => s.id !== 's19-demo')

  it('name no project file, data path or project section', () => {
    for (const s of theory) expect([s.id, notes(s.id)]).not.toEqual([s.id, expect.stringMatching(/src\/|data\/|\.ts\b|\.json\b|Ở dự án này|dự án này|bean-sprout|giá đỗ/i)])
  })

  it('open and hand over on every slide but the last', () => {
    for (const s of theory) expect([s.id, /Mở:/.test(notes(s.id)), /Chuyển:/.test(notes(s.id))]).toEqual([s.id, true, true])
  })
})
