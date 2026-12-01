import { Document } from '@langchain/core/documents'
import { describe, expect, it } from 'vitest'
import { Bm25LangChainRetriever, LangChainRetriever, LlmEngineEmbeddings } from '../src/rag/langchainRetriever'
import type { RagOptions } from '../src/rag/retriever'
import { cosineSimilarity, InMemoryVectorStore } from '../src/rag/store'

/** Every query embeds to [1,0,0]; counts calls so tests can assert one embed per query. */
class CountingLlm {
  embedCalls = 0
  async embed(texts: string[]): Promise<number[][]> {
    this.embedCalls++
    return texts.map(() => [1, 0, 0])
  }
}

const opts: RagOptions = { topK: 2, minScore: 0, relMargin: 0, mmrLambda: 1, hybrid: false }
const qVec = [1, 0, 0]
const aVec = [0.9, 0.1, 0]
const bVec = [0.6, 0.6, 0]

function storeOf(rows: Array<[string, string, number[], Record<string, unknown>?]>): InMemoryVectorStore {
  const s = new InMemoryVectorStore()
  s.add(rows.map(([id, text, embedding, metadata]) => ({ id, text, embedding, metadata })))
  return s
}

const store = () =>
  storeOf([
    ['a', 'nhiệt độ tối ưu cho giá đỗ', aVec, { field: 'temperature', source_url: 'https://x.gov.vn' }],
    ['b', 'độ ẩm không khí vừa phải', bVec, { category: 'grow' }],
    ['botrytis-chunk', 'bệnh botrytis gây mốc xám', [0, 0, 1], { category: 'disease' }],
  ])

describe('LangChainRetriever', () => {
  it('returns empty context for an empty store', async () => {
    const llm = new CountingLlm()
    expect(await new LangChainRetriever(llm as never, opts).retrieve(new InMemoryVectorStore(), 'nhiệt độ')).toEqual({
      chunks: [],
      contextText: '',
    })
    expect(llm.embedCalls).toBe(0)
  })

  it('dense-only returns topK chunks by cosine with RetrievedChunk fields', async () => {
    const res = await new LangChainRetriever(new CountingLlm() as never, opts).retrieve(store(), 'q')
    expect(res.chunks.map((c) => c.id)).toEqual(['a', 'b'])
    expect(res.chunks[0]).toMatchObject({ field: 'temperature', source: 'https://x.gov.vn' })
    expect(res.chunks[0]?.score).toBeCloseTo(cosineSimilarity(qVec, aVec))
    expect(res.contextText).toContain('nhiệt độ tối ưu')
  })

  it('hybrid finds an exact Vietnamese term dense ranks last', async () => {
    const res = await new LangChainRetriever(new CountingLlm() as never, { ...opts, hybrid: true, topK: 1 }).retrieve(
      store(),
      'bệnh botrytis?',
    )
    expect(res.chunks[0]?.id).toBe('botrytis-chunk')
  })

  it('hybrid does not credit chunks with zero BM25 score', async () => {
    const dense = await new LangChainRetriever(new CountingLlm() as never, { ...opts, topK: 3 }).retrieve(store(), 'zzz')
    const hyb = await new LangChainRetriever(new CountingLlm() as never, { ...opts, topK: 3, hybrid: true }).retrieve(
      store(),
      'zzz',
    )
    expect(hyb.chunks.map((c) => c.id)).toEqual(dense.chunks.map((c) => c.id))
  })

  it('embeds the query exactly once per hybrid query', async () => {
    const llm = new CountingLlm()
    await new LangChainRetriever(llm as never, { ...opts, hybrid: true }).retrieve(store(), 'nhiệt độ')
    expect(llm.embedCalls).toBe(1)
  })

  it('embeds the query exactly once with MMR', async () => {
    const llm = new CountingLlm()
    const res = await new LangChainRetriever(llm as never, { ...opts, mmrLambda: 0.5 }).retrieve(store(), 'q')
    expect(llm.embedCalls).toBe(1)
    expect(res.chunks).toHaveLength(2)
  })

  it('minScore drops chunks below the cosine floor', async () => {
    const res = await new LangChainRetriever(new CountingLlm() as never, { ...opts, topK: 3, minScore: 0.5 }).retrieve(
      store(),
      'q',
    )
    expect(res.chunks.map((c) => c.id)).toEqual(['a', 'b'])
  })

  it('minScore filters before the top-K cut: hybrid top ranks below the floor are replaced', async () => {
    const st = storeOf([
      ['l1', 'xyzterm xyzterm', [0, 0, 1]],
      ['l2', 'xyzterm', [0, 0, 1]],
      ['h1', 'chunk một', [1, 0, 0]],
      ['h2', 'chunk hai', [0.9, 0.1, 0]],
      ['h3', 'chunk ba', [0.8, 0.2, 0]],
    ])
    const res = await new LangChainRetriever(new CountingLlm() as never, {
      ...opts,
      hybrid: true,
      topK: 2,
      minScore: 0.5,
    }).retrieve(st, 'xyzterm')
    expect(res.chunks.map((c) => c.id)).toEqual(['h1', 'h2'])
  })

  it('rebuilds its indexes for a new store', async () => {
    const r = new LangChainRetriever(new CountingLlm() as never, opts)
    await r.retrieve(store(), 'q')
    const b = storeOf([['z', 'chunk mới', [1, 0, 0]]])
    expect((await r.retrieve(b, 'q')).chunks.map((c) => c.id)).toEqual(['z'])
  })
})

describe('Bm25LangChainRetriever', () => {
  it('returns only positive hits, best first, at most k', async () => {
    const docs = [
      new Document({ pageContent: 'giá đỗ cần nước' }),
      new Document({ pageContent: 'botrytis botrytis mốc' }),
      new Document({ pageContent: 'botrytis nhẹ' }),
    ]
    const hits = await new Bm25LangChainRetriever(docs, 1).invoke('Botrytis!')
    expect(hits.map((d) => d.pageContent)).toEqual(['botrytis botrytis mốc'])
    expect(await new Bm25LangChainRetriever(docs, 5).invoke('xyz')).toEqual([])
  })
})

describe('LlmEngineEmbeddings', () => {
  it('delegates to LlmEngine.embed', async () => {
    const e = new LlmEngineEmbeddings(new CountingLlm() as never)
    expect(await e.embedQuery('x')).toEqual([1, 0, 0])
    expect(await e.embedDocuments(['x', 'y'])).toHaveLength(2)
  })
})
