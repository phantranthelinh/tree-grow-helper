import { describe, expect, it } from 'vitest'
import { builder, html, notes, section, slides, text } from './deckHarness'

describe('task 5: retrieval, augmentation, sources', () => {
  it('s10 explains hybrid search: dense and BM25 side by side, the RRF merge, then the selection', () => {
    const s = slides.find((x) => x.id === 's10-hybrid')!
    expect([s.part, s.steps, s.min]).toEqual(['tim-ghep', 4, 2])
    for (const t of ['Hybrid search: hai cách tìm, rồi trộn', 'Dense search', 'Keyword search · BM25', 'Trộn · RRF', '1/(60 + hạng dense)', '1/(60 + hạng BM25)', '6-BAP', 'MMR', 'top-K'])
      expect(text('s10-hybrid')).toContain(t)
    expect(text('s10-hybrid')).not.toMatch(/0,\d\d|Ninh Bình|Cần Thơ|VAAS/)
    for (const t of ['RAG_REL_MARGIN', 'RAG_MMR_LAMBDA', 'k = 60', 'prevQuery', 'λ = 0,7', '0,15']) expect(notes('s10-hybrid')).toContain(t)
    expect(html).not.toMatch(/s11-|s10-chip/)
    expect(builder('s10-hybrid')).toContain("addLabel('step4')")
  })

  it('s12 explains augmentation as instruction, context and query, then the conflict', () => {
    const s = slides.find((x) => x.id === 's12-profile')!
    expect([s.part, s.steps]).toEqual(['tim-ghep', 4])
    for (const t of ['Augmentation: ghép chunk vào prompt', 'Instruction', 'Context · top-K chunk', 'Query', 'nói không biết', 'nguồn do người chọn']) expect(text('s12-profile')).toContain(t)
    expect(text('s12-profile')).not.toMatch(/°C|Cần Thơ|VAAS|giá đỗ/)
    for (const t of ['27–30°C', '22–24°C', 'ĐH Cần Thơ', 'VAAS', 'bản nháp', '7 ví dụ mẫu', 'summarizeRanges']) expect(notes('s12-profile')).toContain(t)
    expect(builder('s12-profile')).toContain("addLabel('step4')")
  })
})
