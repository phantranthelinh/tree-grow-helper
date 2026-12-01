import type { OrchestratorDeps } from '../agent/types'
import type { LlmEngine } from '../llm'
import { type RetrievedContext, retrieve } from './retrieve'
import type { InMemoryVectorStore } from './store'

export interface RagOptions {
  topK: number
  minScore: number
  relMargin: number
  mmrLambda: number
  hybrid: boolean
}

/** The retrieval seam: the orchestrator asks this, so a second implementation can replace the native one. */
export interface KnowledgeRetriever {
  retrieve(store: InMemoryVectorStore, query: string, prevQuery?: string): Promise<RetrievedContext>
}

export class NativeRetriever implements KnowledgeRetriever {
  constructor(
    private readonly llm: LlmEngine,
    private readonly opts: RagOptions,
  ) {}

  retrieve(store: InMemoryVectorStore, query: string, prevQuery?: string): Promise<RetrievedContext> {
    const { topK, minScore, relMargin, mmrLambda, hybrid } = this.opts
    return retrieve(store, this.llm, query, topK, minScore, { prevQuery, relMargin, mmrLambda, hybrid })
  }
}

/** Fill the defaults the orchestrator used when a rag* dep was unset, so the native result stays identical. */
export function ragOptionsOf(
  deps: Pick<OrchestratorDeps, 'ragTopK' | 'ragMinScore' | 'ragRelMargin' | 'ragMmrLambda' | 'ragHybrid'>,
): RagOptions {
  return {
    topK: deps.ragTopK,
    minScore: deps.ragMinScore ?? 0,
    relMargin: deps.ragRelMargin ?? 0,
    mmrLambda: deps.ragMmrLambda ?? 1,
    hybrid: deps.ragHybrid ?? false,
  }
}
