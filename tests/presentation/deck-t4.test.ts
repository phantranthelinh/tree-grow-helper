import { describe, expect, it } from 'vitest'
import { notes, text } from './deckHarness'

describe('s09-embed', () => {
    it('explains embedding on the slide and keeps the project facts in the notes', () => {
        for (const s of ['Embedding: biến chunk thành vector', 'Embedding model', 'Cùng nghĩa thì nằm gần nhau', 'Query cũng thành vector', 'Cosine similarity', 'Vector database']) expect(text('s09-embed')).toContain(s)
        expect(text('s09-embed')).not.toMatch(/bge-m3|1024|0,95|30 đoạn/)
        for (const s of ['embedding model', 'cosine similarity', 'vector database', 'dedupe']) expect(notes('s09-embed')).toContain(s)
    })
})
