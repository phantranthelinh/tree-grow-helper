import { describe, expect, it } from 'vitest'
import { retrieve } from '../src/rag/retrieve'
import { NativeRetriever, ragOptionsOf } from '../src/rag/retriever'
import { InMemoryVectorStore } from '../src/rag/store'

class TableLlm {
  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => {
      const v = new Array(8).fill(0) as number[]
      v[(t.charCodeAt(0) || 0) % 8] = 1
      v[(t.length || 0) % 8] = (v[(t.length || 0) % 8] ?? 0) + 0.3
      return v
    })
  }
}

async function buildStore(llm: TableLlm): Promise<InMemoryVectorStore> {
  const store = new InMemoryVectorStore()
  const texts = ['aaa tưới nước', 'bbb ánh sáng', 'ccc nhiệt độ', 'aab độ ẩm']
  const vecs = await llm.embed(texts)
  store.add(texts.map((text, i) => ({ id: `r${i}`, text, embedding: vecs[i]!, metadata: { category: 'grow' } })))
  return store
}

describe('NativeRetriever', () => {
  it('returns exactly what retrieve() returns for the same options', async () => {
    const llm = new TableLlm()
    const store = await buildStore(llm)
    const opts = { topK: 2, minScore: 0, relMargin: 0.15, mmrLambda: 0.7, hybrid: true }
    const direct = await retrieve(store, llm as never, 'aaa', 2, 0, {
      prevQuery: 'bbb',
      relMargin: 0.15,
      mmrLambda: 0.7,
      hybrid: true,
    })
    const viaClass = await new NativeRetriever(llm as never, opts).retrieve(store, 'aaa', 'bbb')
    expect(viaClass).toEqual(direct)
    expect(viaClass.chunks.length).toBeGreaterThan(0)
  })

  it('ragOptionsOf fills the defaults the orchestrator used', () => {
    expect(ragOptionsOf({ ragTopK: 4 })).toEqual({ topK: 4, minScore: 0, relMargin: 0, mmrLambda: 1, hybrid: false })
  })
})
