import { describe, expect, it } from 'vitest'
import { html, notes, plainText, section, slideById, text, builder } from './deckHarness'

describe('s23-beyond replaces few-shot, MCP and guardrails', () => {
  it('is one slide in the right part with the right steps and minutes', () => {
    const s = slideById('s23-beyond')
    expect([s.part, s.steps, s.min]).toEqual(['he-thong', 2, 1])
    for (const id of ['s14-fewshot', 's16-mcp', 's17-guardrails']) {
      expect(html).not.toContain(`id="${id}"`)
      expect(html).not.toContain(`Deck.register('${id}'`)
    }
    expect(html).toContain("Deck.register('s23-beyond'")
  })

  it('keeps the pinned facts', () => {
    for (const s of ['Bật đèn', 'Tắt đèn', 'cây ưa sáng', 'часов', '小时', 'giờ', 'rào chắn']) expect(text('s23-beyond')).toContain(s)
    for (const s of ['src/domain/fewshot.ts', 'MESSAGE_PATTERN', 'normalizeHourUnits']) expect(notes('s23-beyond')).toContain(s)
  })

  it('explains the guardrails', () => {
    expect(html).not.toMatch(/[Ll]an can/)
    for (const s of ['Few-shot', 'Guardrails', 'Chặn chữ Nga, chữ Trung', 'đều nghĩa là "giờ"']) expect(text('s23-beyond')).toContain(s)
    expect(text('s19-demo')).toContain('rào chắn')
  })

  it('shows no unmarked foreign script', () => {
    const s23 = section('s23-beyond').split('<aside')[0] as string
    const foreign = /[Ѐ-ӿ　-鿿]/
    expect(s23.replace(/<span class="now">[^<]*<\/span>/g, '').replace(/<span lang="(ru|zh)">[^<]*<\/span>/g, '')).not.toMatch(foreign)
    const bubble = (s23.match(/<div class="s23-bad">[\s\S]*?<\/div>/) ?? [''])[0]
    expect(bubble).toContain('s23-x')
    const before = plainText(bubble.replace(/<span class="s23-x"><span class="was"[^>]*>([^<]*)<\/span><span class="now">[^<]*<\/span><\/span>/g, '$1'))
    expect(before).not.toMatch(foreign)
    expect(before).not.toMatch(/\dgiờ/)
    for (const id of ['s29-decision', 's30-safety']) expect(section(id).split('<aside')[0]).not.toMatch(foreign)
  })

  it('has no card shell and a builder with all step labels', () => {
    expect(section('s23-beyond')).not.toContain('class="card')
    const b = builder('s23-beyond')
    for (const l of ['step0', 'step1', 'step2']) expect(b).toContain(`'${l}'`)
  })

  it('keeps shake only if a builder still calls it', () => {
    const used = (html.match(/shake\(/g) ?? []).length
    expect(html.includes('function shake') ? used > 1 : used === 0).toBe(true)
  })
})
