import { describe, expect, it } from 'vitest'
import { notes, text } from './deckHarness'

describe('s09-embed', () => {
    it('states the embedding, dedupe and storage facts on the slide', () => {
        for (const s of ['1024', '0,95', 'vector DB', 'RAM', '30 đoạn']) expect(text('s09-embed')).toContain(s)
    })
    it('names the source files in the notes', () => {
        for (const s of ['src/rag/embedCache.ts', 'src/rag/dedupe.ts', 'src/rag/store.ts', '/api/setup/rag/rebuild']) expect(notes('s09-embed')).toContain(s)
    })
})
