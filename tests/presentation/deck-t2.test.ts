import { describe, expect, it } from 'vitest'
import { extractScriptBlock } from '../../scripts/deck-blocks'
import { html, notes, pos, section, text } from './deckHarness'

describe('slide 6 comparison and the pipeline map', () => {
  it('compares the same question with and without RAG, quoting the 20/11 recordings', () => {
    const rec = JSON.parse(extractScriptBlock(html, 'demo-recordings'))
    const bare = 'Ủ giá đỗ thường được thực hiện ở nhiệt độ phòng (khoảng 20-25°C)'
    const full = 'nhiệt độ ngâm và trồng nên nằm trong khoảng 27-30°C'
    expect(rec.left['bs-kb-temp']).toContain(bare)
    expect(rec.right['bs-kb-temp']).toContain(full)
    expect(text('s06-rag')).toContain(bare)
    expect(text('s06-rag')).toContain(full)
    expect(notes('s06-rag')).toContain('demo-recordings')
  })

  it('points each block of the RAG diagram at the slide that explains it, in the notes', () => {
    const refs = [...notes('s22-pipeline').matchAll(/slide (\d+)/g)].map((m) => Number(m[1]))
    expect(refs).toEqual(['s07-ingest', 's08-chunk', 's09-embed', 's10-hybrid', 's12-profile', 's13-sources'].map(pos))
    expect(section('s22-pipeline').split('<aside')[0]).not.toMatch(/slide \d/)
  })
})
