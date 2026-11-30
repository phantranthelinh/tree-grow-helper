import { describe, expect, it } from 'vitest'
import { notes, pos, section } from './deckHarness'

describe('the pipeline map', () => {
  it('points each block of the RAG diagram at the slide that explains it, in the notes', () => {
    const refs = [...notes('s22-pipeline').matchAll(/slide (\d+)/g)].map((m) => Number(m[1]))
    expect(refs).toEqual(['s07-ingest', 's08-chunk', 's09-embed', 's10-hybrid', 's12-profile'].map(pos))
    expect(section('s22-pipeline').split('<aside')[0]).not.toMatch(/slide \d/)
  })
})
