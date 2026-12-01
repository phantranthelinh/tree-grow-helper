import { describe, expect, it } from 'vitest'
import { html } from './deckHarness'

describe('the trimmed deck drops the next-word, sources and beyond-RAG slides', () => {
  it('leaves no section, builder or style behind for them', () => {
    for (const id of ['s04-next-word', 's13-sources', 's23-beyond', 's14-fewshot', 's16-mcp', 's17-guardrails', 's29-decision', 's07-ingest']) {
      expect(html).not.toContain(`id="${id}"`)
      expect(html).not.toContain(`Deck.register('${id}'`)
    }
    expect(html).not.toMatch(/\.s(04|13|23)-[a-z]/)
    expect(html).not.toContain('bar-row')
  })


  it('keeps shake only if a builder still calls it', () => {
    const used = (html.match(/shake\(/g) ?? []).length
    expect(html.includes('function shake') ? used > 1 : used === 0).toBe(true)
  })
})
