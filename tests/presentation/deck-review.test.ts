import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { css, html, notes, rule } from './deckHarness'

describe('notes say what the merged deck and the code do', () => {
  it('the knowledge-gap slide hands over to the two ways to add knowledge', () => {
    expect(notes('s03-local')).not.toMatch(/tên và file model/)
    expect(notes('s31-why-rag')).toContain('Chuyển: "Vậy làm sao đưa kiến thức mới cho model? Có hai cách."')
  })

  it('s01 gives the agenda without the dropped system part', () => {
    expect(notes('s01-title')).not.toContain('bài có ba phần')
    expect(notes('s01-title')).not.toContain('hệ thống quanh model')
    expect(notes('s01-title')).not.toContain('Thứ tự hôm nay')
  })

  it('defines RAG where it first appears, not on the cover', () => {
    expect(notes('s01-title')).not.toMatch(/Retrieval-Augmented|Lewis/)
    for (const s of ['Retrieval-Augmented Generation', 'Lewis và cộng sự (2020)']) expect(notes('s32-finetune')).toContain(s)
    expect(notes('s32-finetune')).not.toContain('phổ biến nhất')
  })
})

describe('small review follow-ups', () => {
  it('s19 demo prep checks that .env does not override the plant', () => {
    expect(notes('s19-demo')).toContain('DEFAULT_PLANT')
    expect(notes('s19-demo')).toContain('.env')
    for (const s of ['Ngâm đỗ xanh làm giá bao lâu', 'http://localhost:8787/lab', 'rag-lab-demo.html', '6-BAP là gì?', 'Live Server', 'Bấm P', 'Share → Window', 'bge-m3'])
      expect(notes('s19-demo')).toContain(s)
  })

  it('the six-part bar keeps one line: small, no wrap, ellipsis', () => {
    expect([...html.matchAll(/<li data-part="/g)].length).toBe(6)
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

describe('presenter window for a screen share', () => {
  it('keeps the only closing body tag at the end of the file, where dev servers inject their reload script', () => {
    expect(html.match(/<\/body>/gi)?.length).toBe(1)
    expect(html.trimEnd().endsWith('</html>')).toBe(true)
    expect(html.slice(html.search(/<\/body>/i))).not.toMatch(/<script/i)
  })

  it('sets every audience question on its own line, in bold, with its answer right after', () => {
    expect(html).not.toMatch(/<b>Có thể bị hỏi:<\/b> /)
    const qa = [...html.matchAll(/<p><b>("[^"]*\?")<\/b>(.*)<\/p>/g)]
    expect(qa.length).toBeGreaterThan(30)
    for (const [, q, answer = ''] of qa) expect([q, answer.trim() !== '', /"[^"]*\?"/.test(answer)]).toEqual([q, true, false])
  })

  it('opens the notes, the step, the next slide and a timer in their own window, on the P key only', () => {
    expect(html).not.toMatch(/btn-presenter|btn-notes|notes-panel|toggleNotes/)
    for (const s of ["case 'p': case 'P': openPresenter()", "window.open('', 'rag-deck-presenter'", 'p-notes', 'p-next', 'p-time', "presenter.document.addEventListener('keydown', onKey)"])
      expect(html).toContain(s)
  })
})
