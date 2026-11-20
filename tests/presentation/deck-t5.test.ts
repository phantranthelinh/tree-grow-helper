import { describe, expect, it } from 'vitest'
import { builder, html, notes, section, slides, text } from './deckHarness'

describe('task 5: retrieval, augmentation, sources', () => {
  it('s10 carries hybrid search plus the selection steps', () => {
    const s = slides.find((x) => x.id === 's10-hybrid')!
    expect([s.part, s.steps, s.min]).toEqual(['tim-ghep', 5, 2])
    for (const t of ['BM25', '6-BAP', 'MMR', '0,15', 'λ = 0,7', 'minh hoạ', 'câu hỏi trước', 'Chọn 4 đoạn · minh hoạ trên câu hỏi nhiệt độ']) expect(text('s10-hybrid')).toContain(t)
    for (const t of ['RAG_REL_MARGIN', 'RAG_MMR_LAMBDA', 'k = 60', 'prevQuery']) expect(notes('s10-hybrid')).toContain(t)
    expect(section('s10-hybrid')).not.toContain('s10-chip')
    expect(html).not.toContain('s11-select')
    expect(builder('s10-hybrid')).toContain("addLabel('step5')")
  })

  it('s12 opens on the prompt sheet and keeps the conflict', () => {
    const s = slides.find((x) => x.id === 's12-profile')!
    expect([s.part, s.steps]).toEqual(['tim-ghep', 4])
    for (const t of ['Đề bài gửi model', 'Luật trả lời', '7 ví dụ mẫu', 'Tài liệu tìm được', 'Câu hỏi', '27–30°C', '22–24°C', 'Ghép đề bài: khi hai cuốn sách cãi nhau', 'Augmentation']) expect(text('s12-profile')).toContain(t)
    expect(builder('s12-profile')).toContain("addLabel('step4')")
  })

  it('s13 is restored right after s12', () => {
    const s = slides.find((x) => x.id === 's13-sources')!
    expect([s.part, s.steps, s.min]).toEqual(['tim-ghep', 2, 1])
    expect(slides.map((x) => x.id).indexOf('s13-sources')).toBe(slides.map((x) => x.id).indexOf('s12-profile') + 1)
    for (const t of ['Nguồn tham khảo', 's3-cdn.ninhbinh.gov.vn', '23', '3 cặp']) expect(text('s13-sources')).toContain(t)
    expect(notes('s13-sources')).toContain('src/agent/replyNotes.ts')
    expect(section('s13-sources')).not.toContain('class="eyebrow')
    expect(builder('s13-sources')).toContain("addLabel('step2')")
  })
})
