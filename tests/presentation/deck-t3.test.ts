import { describe, expect, it } from 'vitest'
import { builder, css, html, notes, rule, section, slides, text } from './deckHarness'

describe('document loading and chunking slides', () => {
  it('places s08-chunk right after the RAG overview, in part nap-cat', () => {
    const ids = slides.map((s) => s.id)
    expect(ids.indexOf('s08-chunk')).toBe(ids.indexOf('s22-pipeline') + 1)
    expect(ids.indexOf('s09-embed')).toBe(ids.indexOf('s08-chunk') + 1)
    expect(slides.find((s) => s.id === 's08-chunk')).toMatchObject({ part: 'nap-cat', steps: 4, min: 2 })
  })

  it('s08 lists the four ways to chunk and the two parameters, and keeps the project data in the notes', () => {
    for (const s of ['Bốn cách cắt tài liệu thành chunk', 'Fixed-size', 'Recursive', 'Semantic', 'Structure', 'Chunk size', 'Overlap', 'token'])
      expect(text('s08-chunk')).toContain(s)
    expect(section('s08-chunk').split('<aside')[0]?.match(/class="s08-way"/g)?.length).toBe(4)
    expect(section('s08-chunk')).toContain('<a href="https://www.chunkviz.com/" target="_blank" rel="noopener noreferrer">chunkviz.com</a>')
    expect(text('s08-chunk')).not.toMatch(/600|Cần Thơ|giá/)
    for (const s of ['Fixed-size', 'Recursive', 'Semantic', 'Structure', 'chunk size', 'overlap', 'metadata']) expect(notes('s08-chunk')).toContain(s)
    expect(notes('s08-chunk')).toContain('Do đó')
    expect(section('s08-chunk')).toContain('<p class="eyebrow">Chuẩn bị · Chunking</p>')
  })

  it('s08 notes set each audience question on its own line and answer it with the project values too', () => {
    const qa = section('s08-chunk').split('<b>Có thể bị hỏi:</b></p>')[1] ?? ''
    for (const q of ['Chunk size bao nhiêu là vừa?', 'Overlap bao nhiêu?', 'Cách nào tốt nhất?', 'Mỗi chunk có kèm gì?'])
      expect(qa).toContain(`<p><b>"${q}"</b>`)
    for (const s of ['600 ký tự', '60 ký tự', '80 ký tự', 'cắt recursive tiếp', 'Nguồn tham khảo']) expect(notes('s08-chunk')).toContain(s)
  })

  it('s08 text is 15px or more and its builder is registered before s09', () => {
    expect(rule('.s08-way p')).toMatch(/font-size:\s*(1[5-9]|[2-9]\d)px/)
    expect(rule('.s08-params p')).toMatch(/font-size:\s*(1[5-9]|[2-9]\d)px/)
    expect(html.indexOf("Deck.register('s08-chunk'")).toBeGreaterThan(0)
    expect(html.indexOf("Deck.register('s08-chunk'")).toBeLessThan(html.indexOf("Deck.register('s09-embed'"))
    expect(css.indexOf('/* 8 · chunking */')).toBeLessThan(css.indexOf('/* 9 · embedding map */'))
    expect(builder('s08-chunk')).toContain("addLabel('step4')")
  })

  it('drops the document-loading slide and keeps its review gate in the overview notes', () => {
    expect(html).not.toMatch(/s07-ingest|.s07-/)
    for (const s of ['người duyệt', 'Rác vào thì rác ra'.toLowerCase()]) expect(notes('s22-pipeline').toLowerCase()).toContain(s)
  })
})
