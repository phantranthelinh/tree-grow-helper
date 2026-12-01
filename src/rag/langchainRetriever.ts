import { EnsembleRetriever } from '@langchain/classic/retrievers/ensemble'
import { MemoryVectorStore } from '@langchain/classic/vectorstores/memory'
import type { CallbackManagerForRetrieverRun } from '@langchain/core/callbacks/manager'
import { Document } from '@langchain/core/documents'
import { Embeddings } from '@langchain/core/embeddings'
import { BaseRetriever } from '@langchain/core/retrievers'
import type { LlmEngine } from '../llm'
import { Bm25Index } from './lexical'
import { formatContextText, type RetrievedChunk, type RetrievedContext } from './retrieve'
import type { KnowledgeRetriever, RagOptions } from './retriever'
import { cosineSimilarity, type InMemoryVectorStore } from './store'

const POOL_FACTOR = 3

/** Wraps LlmEngine.embed so the RAG switch does not depend on the LLM switch. */
export class LlmEngineEmbeddings extends Embeddings {
  constructor(private readonly llm: LlmEngine) {
    super({})
  }

  embedDocuments(documents: string[]): Promise<number[][]> {
    return this.llm.embed(documents)
  }

  async embedQuery(document: string): Promise<number[]> {
    return (await this.llm.embed([document]))[0] ?? []
  }
}

/** BM25 over a fixed document list using the project's Unicode tokenizer; only hits scoring > 0, best first. */
export class Bm25LangChainRetriever extends BaseRetriever {
  static lc_name(): string {
    return 'Bm25LangChainRetriever'
  }
  lc_namespace = ['tree_grow_helper', 'retrievers', 'bm25']
  private readonly index: Bm25Index

  constructor(
    private readonly docs: Document[],
    private readonly k: number,
  ) {
    super()
    this.index = new Bm25Index(docs.map((d) => d.pageContent))
  }

  async _getRelevantDocuments(query: string, _runManager?: CallbackManagerForRetrieverRun): Promise<Document[]> {
    return this.index
      .scores(query)
      .map((score, i) => ({ score, doc: this.docs[i] as Document }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.max(0, this.k))
      .map((x) => x.doc)
  }
}

/** Dense side of the ensemble: searches by a vector already embedded this turn, so embed runs once per query. */
class PrecomputedVectorRetriever extends BaseRetriever {
  static lc_name(): string {
    return 'PrecomputedVectorRetriever'
  }
  lc_namespace = ['tree_grow_helper', 'retrievers', 'dense']

  constructor(
    private readonly store: MemoryVectorStore,
    private readonly vector: number[],
    private readonly k: number,
  ) {
    super()
  }

  async _getRelevantDocuments(_query: string, _runManager?: CallbackManagerForRetrieverRun): Promise<Document[]> {
    return (await this.store.similaritySearchVectorWithScore(this.vector, this.k)).map(([d]) => d)
  }
}

interface Indexes {
  vectors: MemoryVectorStore
  bm25Docs: Document[]
  embeddingById: Map<string, number[]>
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

export class LangChainRetriever implements KnowledgeRetriever {
  private readonly embeddings: LlmEngineEmbeddings
  // Keyed by store instance: a RAG rebuild swaps in a new store, which then gets fresh indexes.
  private readonly cache = new WeakMap<InMemoryVectorStore, Promise<Indexes>>()

  constructor(
    private readonly llm: LlmEngine,
    private readonly opts: RagOptions,
  ) {
    this.embeddings = new LlmEngineEmbeddings(llm)
  }

  private indexesOf(store: InMemoryVectorStore): Promise<Indexes> {
    let built = this.cache.get(store)
    if (!built) {
      built = this.build(store)
      this.cache.set(store, built)
    }
    return built
  }

  private async build(store: InMemoryVectorStore): Promise<Indexes> {
    const records = store.all()
    const docs = records.map((r) => new Document({ pageContent: r.text, metadata: { ...r.metadata, id: r.id } }))
    const vectors = new MemoryVectorStore(this.embeddings)
    await vectors.addVectors(
      records.map((r) => r.embedding),
      docs,
    )
    return { vectors, bm25Docs: docs, embeddingById: new Map(records.map((r) => [r.id, r.embedding])) }
  }

  async retrieve(store: InMemoryVectorStore, query: string, _prevQuery?: string): Promise<RetrievedContext> {
    const empty: RetrievedContext = { chunks: [], contextText: '' }
    const { topK, minScore, mmrLambda, hybrid } = this.opts
    if (store.size() === 0 || query.trim().length === 0 || topK <= 0) return empty

    const queryVector = (await this.llm.embed([query]))[0]
    if (!queryVector || queryVector.length === 0) return empty
    const storeDim = store.dim()
    if (storeDim !== null && queryVector.length !== storeDim) {
      console.warn(
        `[rag] chiều embedding truy vấn (${queryVector.length}) khác chiều của store (${storeDim}) — ` +
          'bỏ qua retrieval. Kiểm tra embed model / xóa cache cũ tại data/cache/embeddings.jsonl.',
      )
      return empty
    }

    const idx = await this.indexesOf(store)
    // A per-query view over the same vectors whose query embedding is the one computed above.
    const view = new MemoryVectorStore({
      embedQuery: async () => queryVector,
      embedDocuments: async () => [],
    })
    view.memoryVectors = idx.vectors.memoryVectors

    // Native drops chunks below the floor before taking the top-K, so rank a wider pool and cut after the floor.
    const floor = minScore > 0
    let docs: Document[]
    if (hybrid) {
      const k = topK * POOL_FACTOR
      const ensemble = new EnsembleRetriever({
        retrievers: [new PrecomputedVectorRetriever(view, queryVector, k), new Bm25LangChainRetriever(idx.bm25Docs, k)],
        weights: [0.5, 0.5],
      })
      docs = (await ensemble.invoke(query)).slice(0, floor ? k : topK)
    } else if (mmrLambda < 1) {
      docs = (await view.maxMarginalRelevanceSearch(query, {
        k: topK,
        fetchK: topK * POOL_FACTOR,
        lambda: Math.max(0, mmrLambda),
      })) as Document[]
    } else {
      const pool = floor ? topK * POOL_FACTOR : topK
      docs = (await view.similaritySearchVectorWithScore(queryVector, pool)).map(([d]) => d)
    }

    const chunks: RetrievedChunk[] = []
    for (const d of docs) {
      const id = str(d.metadata.id)
      const emb = id === undefined ? undefined : idx.embeddingById.get(id)
      const score = emb ? cosineSimilarity(queryVector, emb) : 0
      if (floor && score < minScore) continue
      if (chunks.length >= topK) break
      chunks.push({
        id,
        text: d.pageContent,
        score,
        field: str(d.metadata.field),
        category: str(d.metadata.category),
        source: str(d.metadata.source_url),
      })
    }
    return { chunks, contextText: formatContextText(chunks) }
  }
}
