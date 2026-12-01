import { describe, expect, it } from 'vitest'
import { builder, css, html, notes, rule, section, slides, text } from './deckHarness'

describe('document loading and chunking slides', () => {
  it('places s08-chunk right after s07-ingest, in part nap-cat', () => {
    const ids = slides.map((s) => s.id)
    expect(ids.indexOf('s08-chunk')).toBe(ids.indexOf('s07-ingest') + 1)
    expect(ids.indexOf('s09-embed')).toBe(ids.indexOf('s08-chunk') + 1)
    expect(slides.find((s) => s.id === 's07-ingest')).toMatchObject({ part: 'nap-cat', steps: 3, min: 1.5 })
    expect(slides.find((s) => s.id === 's08-chunk')).toMatchObject({ part: 'nap-cat', steps: 3, min: 2 })
  })

  it('s08 names the strategies and the project parameters', () => {
    for (const s of ['600', '80', 'Kích thước cố định', 'Đệ quy', 'Theo nghĩa', 'Theo cấu trúc', 'token']) expect(text('s08-chunk')).toContain(s)
    expect(notes('s08-chunk')).toContain('src/rag/textChunk.ts')
    expect(notes('s08-chunk')).toContain('src/rag/ingest.ts')
    expect(notes('s08-chunk')).toContain('Do đó')
    expect(section('s08-chunk')).toContain('<p class="eyebrow">Chuẩn bị · Chunking</p>')
  })

  it('s08 text is 15px or more and its builder is registered before s09', () => {
    expect(rule('.s08-src')).toMatch(/font-size:\s*(1[5-9]|[2-9]\d)px/)
    expect(rule('.s08-chunk h4')).toMatch(/font-size:\s*(1[5-9]|[2-9]\d)px/)
    expect(html.indexOf("Deck.register('s08-chunk'")).toBeGreaterThan(0)
    expect(html.indexOf("Deck.register('s08-chunk'")).toBeLessThan(html.indexOf("Deck.register('s09-embed'"))
    expect(css.indexOf('/* 8 · chunking */')).toBeLessThan(css.indexOf('/* 9 · embedding map */'))
    expect(builder('s08-chunk')).toContain("addLabel('step3')")
  })

  it('s07 names the loaders and shows the real record without a date', () => {
    for (const s of ['opendataloader', 'Crawl4AI', 'source_url', 'category', 'grow', 'HỆ THỐNG ƯƠM RAU MẦM SẠCH TỰ ĐỘNG', '30oC']) expect(text('s07-ingest')).toContain(s)
    expect(section('s07-ingest')).toContain('<p class="eyebrow">Chuẩn bị · Document loading</p>')
    expect(text('s07-ingest')).not.toMatch(/\bdate\b/)
    expect(notes('s07-ingest')).toContain('date')
    expect(notes('s07-ingest')).toContain('src/rag/scrape/markdown.ts')
    expect(builder('s07-ingest')).toContain("addLabel('step3')")
  })
})
