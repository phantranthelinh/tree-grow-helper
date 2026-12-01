import { dirname, join, resolve } from 'node:path'
import type { Config } from '../config'
import { type Disease, loadDiseases } from '../domain/diseases'
import { loadProfile, plantDisplayName, type PlantProfile } from '../domain/profiles'
import type { ChatMessage, LlmEngine } from '../llm'
import { assembleMessages, knowledgeLabel } from '../llm/prompt'
import { type EmbedCache, embedWithCache, loadEmbedCache, saveEmbedCache } from '../rag/embedCache'
import { profileToChunks } from '../rag/ingest'
import { buildDiseaseChunks } from '../rag/ingestDiseases'
import { readReviewedDocs, type SourceDoc } from '../rag/ingestDocs'
import { FIELD_LABELS_VI } from '../rag/labels'
import { type RetrievalTrace, type RetrievedChunk, retrieve, type TraceCandidate } from '../rag/retrieve'
import { InMemoryVectorStore, type VectorRecord } from '../rag/store'
import { dropShortChunks, splitSentences } from '../rag/textChunk'
import type { AppState } from '../setup/state'
import {
  annotateChunks,
  type ChunkStats,
  type ChunkStrategy,
  type ChunkView,
  chunkStats,
  fixedChunks,
  recursiveChunks,
  semanticChunks,
  structureChunks,
} from './chunkers'

export interface LabRagSettings {
  chunkSize: number
  chunkOverlap: number
  minChunkLen: number
  topK: number
  minScore: number
  relMargin: number
  mmrLambda: number
}

export interface LabDeps {
  /** The running LLM engine, or null until /setup has connected one. */
  engine: () => LlmEngine | null
  embedModel: () => string
  profile: () => PlantProfile
  /** Reviewed documents of the current plant. */
  docs: () => SourceDoc[]
  diseases: () => Disease[]
  rag: LabRagSettings
  /** Production embedding cache: read so known vectors are reused, never written. */
  sharedCachePath?: string
  /** The lab's own cache file for the vectors it embeds itself. */
  labCachePath?: string
}

export interface ChunkConfig {
  strategy: ChunkStrategy
  size: number
  overlap: number
  /** Semantic only: break at this lowest percentage of neighbour similarities. */
  breakPercentile: number
}

export interface SearchConfig extends ChunkConfig {
  question: string
  hybrid: boolean
  mmr: boolean
  /** Add the plant profile and disease chunks, as production does. */
  includeProfile: boolean
}

export class LabNotReadyError extends Error {
  constructor() {
    super('Chưa cấu hình LLM — mở /setup trước.')
  }
}

export interface LabSource {
  id: string
  title: string
  short: string
  url: string
  category: string
  length: number
}

export interface ChunkedDoc {
  id: string
  short: string
  title: string
  chunks: ChunkView[]
  stats: ChunkStats
  /** Semantic only: the similarity under which a boundary became a cut. */
  threshold?: number
}

export type ChunkGroup = 'doc' | 'profile' | 'disease'

export interface SearchRow extends TraceCandidate {
  label: string
  group: ChunkGroup
  text: string
}

export interface SearchResult {
  chunks: RetrievedChunk[]
  contextText: string
  trace: Omit<RetrievalTrace, 'candidates'>
  rows: SearchRow[]
  storeSize: number
}

export type AnswerEvent = { type: 'prompt'; messages: ChatMessage[]; chunkIds: string[] } | { type: 'token'; text: string }

const EMBED_BATCH = 32
// /api/lab has no auth and every size/overlap/percentile builds a new store, so memory and the lab cache file stay
// bounded: the least recently used stores are dropped, and the vector cache restarts from disk once it has grown by
// MAX_CACHE_ENTRIES since it was loaded.
const MAX_CORPORA = 8
const MAX_CACHE_ENTRIES = 4000
const MAX_SAVED_KEYS = 2000
const DEFAULT_MMR_LAMBDA = 0.7
const ANSWER_TEMPERATURE = 0.1
const ANSWER_MAX_TOKENS = 400

/** "tapchi.vaas.vn" → "vaas.vn", "ctujsvn.ctu.edu.vn" → "ctu.edu.vn". */
export function shortHost(url: string): string {
  try {
    const parts = new URL(url).hostname.split('.')
    const keep = /^(edu|gov|com|org|net|ac)$/.test(parts.at(-2) ?? '') ? 3 : 2
    return parts.slice(-keep).join('.')
  } catch {
    return url
  }
}

/**
 * Same system prompt for every answer column, so the only difference between "không RAG" and "có RAG" is the
 * knowledge block that assembleMessages adds the production way.
 */
export function labSystemPrompt(profile: PlantProfile): string {
  return (
    'Bạn là trợ lý nông nghiệp. Trả lời ngắn gọn bằng tiếng Việt, viết thành một đoạn văn. ' +
    `Nếu tin nhắn có phần [${knowledgeLabel(profile)}] thì dựa vào phần đó để trả lời.`
  )
}

interface Corpus {
  store: InMemoryVectorStore
  meta: Map<string, { label: string; group: ChunkGroup }>
}

/**
 * Backs the /lab page: chunks the reviewed documents with a chosen strategy, builds one vector store per chunking
 * config (memoised), and runs the production `retrieve` with a trace so every candidate's fate is visible.
 */
export class RagLab {
  private cache?: EmbedCache
  private cacheLoadedSize = 0
  private readonly corpora = new Map<string, Promise<Corpus>>()

  constructor(private readonly deps: LabDeps) {}

  ready(): boolean {
    return this.deps.engine() !== null
  }

  info() {
    const profile = this.deps.profile()
    const { rag } = this.deps
    return {
      ready: this.ready(),
      plant: profile.plant,
      plantName: plantDisplayName(profile),
      embedModel: this.deps.embedModel(),
      defaults: { size: rag.chunkSize, overlap: rag.chunkOverlap, minChunkLen: rag.minChunkLen },
      retrieval: {
        topK: rag.topK,
        minScore: rag.minScore,
        relMargin: rag.relMargin,
        mmrLambda: this.mmrLambda(),
      },
      sources: this.sources(),
    }
  }

  sources(): LabSource[] {
    return this.deps.docs().map((d, i) => ({
      id: `d${i}`,
      title: d.title ?? d.source_url,
      short: shortHost(d.source_url),
      url: d.source_url,
      category: d.category,
      length: d.text.length,
    }))
  }

  async chunk(cfg: ChunkConfig): Promise<{ docs: ChunkedDoc[]; total: ChunkStats }> {
    const docs: ChunkedDoc[] = []
    const all: ChunkView[] = []
    for (const [i, d] of this.deps.docs().entries()) {
      const { chunks, threshold } = await this.chunkDoc(d, cfg)
      const views = annotateChunks(chunks)
      all.push(...views)
      docs.push({
        id: `d${i}`,
        short: shortHost(d.source_url),
        title: d.title ?? d.source_url,
        chunks: views,
        stats: chunkStats(views),
        threshold,
      })
    }
    return { docs, total: chunkStats(all) }
  }

  async search(cfg: SearchConfig): Promise<SearchResult> {
    const engine = this.requireEngine()
    const corpus = await this.corpus(cfg)
    let trace: RetrievalTrace | undefined
    const { rag } = this.deps
    const res = await retrieve(corpus.store, engine, cfg.question, rag.topK, rag.minScore, {
      relMargin: rag.relMargin,
      mmrLambda: cfg.mmr ? this.mmrLambda() : 1,
      hybrid: cfg.hybrid,
      onTrace: (t) => (trace = t),
    })
    const texts = new Map(corpus.store.all().map((r) => [r.id, r.text]))
    const { candidates = [], ...summary } = trace ?? ({} as Partial<RetrievalTrace>)
    return {
      chunks: res.chunks,
      contextText: res.contextText,
      trace: summary as Omit<RetrievalTrace, 'candidates'>,
      rows: candidates.map((c) => ({
        ...c,
        label: corpus.meta.get(c.id)?.label ?? c.id,
        group: corpus.meta.get(c.id)?.group ?? 'doc',
        text: texts.get(c.id) ?? '',
      })),
      storeSize: corpus.store.size(),
    }
  }

  /** Prompt first, then the answer tokens. Without RAG the question goes in bare; with RAG it carries the chunks. */
  async *answer(cfg: SearchConfig, mode: 'none' | 'rag', signal?: AbortSignal): AsyncGenerator<AnswerEvent> {
    const engine = this.requireEngine()
    const profile = this.deps.profile()
    let contextText = ''
    let chunkIds: string[] = []
    if (mode === 'rag') {
      const found = await this.search(cfg)
      contextText = found.contextText
      chunkIds = found.chunks.map((c) => c.id ?? '')
    }
    const messages = assembleMessages({
      system: labSystemPrompt(profile),
      history: [],
      ragContext: contextText,
      knowledgeLabel: knowledgeLabel(profile),
      userMessage: cfg.question,
    })
    yield { type: 'prompt', messages, chunkIds }
    for await (const text of engine.completeStream(messages, {
      temperature: ANSWER_TEMPERATURE,
      maxTokens: ANSWER_MAX_TOKENS,
      signal,
    })) {
      yield { type: 'token', text }
    }
  }

  private mmrLambda(): number {
    const l = this.deps.rag.mmrLambda
    return l < 1 ? l : DEFAULT_MMR_LAMBDA
  }

  private requireEngine(): LlmEngine {
    const engine = this.deps.engine()
    if (!engine) throw new LabNotReadyError()
    return engine
  }

  private async chunkDoc(d: SourceDoc, cfg: ChunkConfig): Promise<{ chunks: string[]; threshold?: number }> {
    const opts = { size: cfg.size, overlap: cfg.overlap }
    let chunks: string[]
    let threshold: number | undefined
    switch (cfg.strategy) {
      case 'fixed':
        chunks = fixedChunks(d.text, opts)
        break
      case 'recursive':
        chunks = recursiveChunks(d.text, opts)
        break
      case 'structure':
        chunks = structureChunks(d.text, opts)
        break
      case 'semantic': {
        const sentences = splitSentences(d.text)
        const embeddings = await this.embed(sentences)
        ;({ chunks, threshold } = semanticChunks({
          sentences,
          embeddings,
          size: cfg.size,
          breakPercentile: cfg.breakPercentile,
        }))
        break
      }
    }
    return { chunks: dropShortChunks(chunks, this.deps.rag.minChunkLen), threshold }
  }

  private corpus(cfg: SearchConfig): Promise<Corpus> {
    const key = JSON.stringify([
      cfg.strategy,
      cfg.size,
      cfg.overlap,
      cfg.strategy === 'semantic' ? cfg.breakPercentile : 0,
      cfg.includeProfile,
      this.deps.embedModel(),
    ])
    let built = this.corpora.get(key)
    if (built) {
      this.corpora.delete(key)
      this.corpora.set(key, built)
      return built
    }
    built = this.buildCorpus(cfg)
    this.corpora.set(key, built)
    built.catch(() => this.corpora.delete(key))
    for (const oldest of this.corpora.keys()) {
      if (this.corpora.size <= MAX_CORPORA) break
      this.corpora.delete(oldest)
    }
    return built
  }

  private async buildCorpus(cfg: SearchConfig): Promise<Corpus> {
    const meta = new Map<string, { label: string; group: ChunkGroup }>()
    const pending: Array<Omit<VectorRecord, 'embedding'>> = []
    for (const [i, d] of this.deps.docs().entries()) {
      const { chunks } = await this.chunkDoc(d, cfg)
      chunks.forEach((text, j) => {
        const id = `d${i}#${j}`
        meta.set(id, { label: `${shortHost(d.source_url)} #${j + 1}`, group: 'doc' })
        pending.push({ id, text, metadata: { category: d.category, source_url: d.source_url, title: d.title ?? null } })
      })
    }
    if (cfg.includeProfile) {
      const profile = this.deps.profile()
      const { rag } = this.deps
      for (const c of profileToChunks(profile, {
        chunkSize: rag.chunkSize,
        chunkOverlap: rag.chunkOverlap,
        minChunkLen: rag.minChunkLen,
      })) {
        meta.set(c.id, { label: `hồ sơ cây · ${FIELD_LABELS_VI[c.field] ?? c.field}`, group: 'profile' })
        pending.push({ id: c.id, text: c.text, metadata: { plant: profile.plant, field: c.field } })
      }
      for (const c of buildDiseaseChunks(this.deps.diseases(), { plant: profile.plant })) {
        meta.set(c.id, { label: `bệnh · ${String(c.metadata.name_vi ?? c.id)}`, group: 'disease' })
        pending.push(c)
      }
    }
    const embeddings = await this.embed(pending.map((p) => p.text))
    const store = new InMemoryVectorStore()
    store.add(
      pending
        .map((p, i) => ({ ...p, embedding: embeddings[i] ?? [] }))
        .filter((r) => r.embedding.length > 0),
    )
    return { store, meta }
  }

  private async embed(texts: string[]): Promise<number[][]> {
    const engine = this.requireEngine()
    this.dropCacheIfGrown()
    const cache = this.loadCache()
    if (cache.used && cache.used.size > MAX_SAVED_KEYS) cache.used = new Set()
    const out: number[][] = []
    for (let i = 0; i < texts.length; i += EMBED_BATCH) {
      out.push(...(await embedWithCache(engine, texts.slice(i, i + EMBED_BATCH), cache, this.deps.embedModel())))
    }
    if (this.deps.labCachePath && cache.used) saveEmbedCache(this.deps.labCachePath, cache, cache.used)
    this.dropCacheIfGrown()
    return out
  }

  /** Counts only what was embedded since the last load, so a large production cache cannot force a reload per call. */
  private dropCacheIfGrown(): void {
    if (this.cache && this.cache.size - this.cacheLoadedSize > MAX_CACHE_ENTRIES) this.cache = undefined
  }

  private loadCache(): EmbedCache {
    if (this.cache) return this.cache
    const cache: EmbedCache = new Map()
    for (const path of [this.deps.sharedCachePath, this.deps.labCachePath]) {
      if (!path) continue
      for (const [k, v] of loadEmbedCache(path)) cache.set(k, v)
    }
    cache.used = new Set()
    this.cache = cache
    this.cacheLoadedSize = cache.size
    return cache
  }
}

/** Production wiring: the engine of the live orchestrator, this plant's reviewed docs, the configured RAG knobs. */
export function labDepsFromApp(state: AppState, config: Config): LabDeps {
  const profile = () => loadProfile(config.defaultPlant)
  const sharedCachePath = resolve(process.cwd(), config.rag.embedCachePath)
  return {
    engine: () => state.orchestrator?.engine ?? null,
    embedModel: () => state.embedModel(),
    profile,
    docs: () => {
      const plant = profile().plant.toLowerCase()
      return readReviewedDocs(resolve(process.cwd(), config.rag.docsDir)).filter(
        (d) => !d.plant || d.plant.trim().toLowerCase() === plant,
      )
    },
    diseases: () => {
      try {
        return loadDiseases(config.defaultPlant)
      } catch {
        return []
      }
    },
    rag: {
      chunkSize: config.rag.chunkSize,
      chunkOverlap: config.rag.chunkOverlap,
      minChunkLen: config.rag.minChunkLen,
      topK: config.rag.topK,
      minScore: config.rag.minScore,
      relMargin: config.rag.relMargin,
      mmrLambda: config.rag.mmrLambda,
    },
    sharedCachePath,
    labCachePath: join(dirname(sharedCachePath), 'lab-embeddings.jsonl'),
  }
}
