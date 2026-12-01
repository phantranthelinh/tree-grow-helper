import { config, type Config, type ImplConfig } from '../config'
import type { OrchestratorDeps } from '../agent/types'
import { getFewshot, hasPlantFewshot } from '../domain/fewshot'
import { loadProfile } from '../domain/profiles'
import type { LlmEngine } from '../llm'
import type { McpGateway, McpTool } from '../mcp/client'
import { KNOWN_TOOLS } from '../mcp/knownTools'
import { SessionStore } from '../memory/sessions'
import { ingestAll } from '../rag/buildStore'
import { ragOptionsOf } from '../rag/retriever'
import { InMemoryVectorStore } from '../rag/store'
import { createAgent, createEngine, createMcp, createRetriever, describeImpl } from './impl'
import type { LlmConfig } from './llmConfig'
import { saveLlmConfig } from './llmConfig'
import { loadMcpConfig, saveMcpConfig } from './mcpConfig'
import { testLlmConnection, type ProbeFn } from './probe'
import type { ProbeResult } from './probe'
import type { AppState } from './state'

/** Injectable construction seams so tests can run the pipeline with fakes. */
export interface SetupDeps {
  probe: ProbeFn
  buildEngine: (cfg: LlmConfig) => LlmEngine
  buildMcp: (url: string) => McpGateway
}

export function defaultSetupDeps(impl: ImplConfig = config.impl): SetupDeps {
  return {
    probe: testLlmConnection,
    buildEngine: (cfg) =>
      createEngine(impl.llm, {
        baseURL: cfg.baseURL,
        apiKey: cfg.apiKey,
        model: cfg.model,
        embedModel: cfg.embedModel,
      }),
    buildMcp: (url) => createMcp(impl.mcp, url),
  }
}

export type ApplyResult =
  | ProbeResult
  | { ok: false; stage: 'busy'; code: 'busy'; message: string }

/**
 * Probe the config, persist it on success, then kick off the init pipeline in the
 * background (exposed via `state.initPromise`). Returns after the probe settles —
 * callers/UI observe pipeline progress by polling `state.getStatus()`.
 */
export async function applyLlmConfig(
  cfg: LlmConfig,
  state: AppState,
  appCfg: Config,
  deps: Partial<SetupDeps> = {},
  opts: { mcpUrl?: string } = {},
): Promise<ApplyResult> {
  if (state.isBusy()) {
    return { ok: false, stage: 'busy', code: 'busy', message: 'Đang xử lý cấu hình khác, vui lòng đợi.' }
  }
  const d = { ...defaultSetupDeps(appCfg.impl), ...deps }
  // Explicit UI choice > saved mcp-config.json > MCP_URL env fallback.
  const mcpUrl = opts.mcpUrl ?? loadMcpConfig(appCfg.mcp.configPath)?.url ?? appCfg.mcp.url

  state.beginConnecting()
  const probe = await d.probe(cfg, { timeoutMs: appCfg.setup.probeTimeoutMs })
  if (!probe.ok) {
    state.fail(probe.stage, probe.code, probe.message)
    return probe
  }

  saveLlmConfig(appCfg.setup.configPath, cfg)
  // Persist only on an explicit choice — boot auto-reconnect keeps env-only setups pure.
  if (opts.mcpUrl !== undefined) saveMcpConfig(appCfg.mcp.configPath, { url: mcpUrl })
  state.beginInitializing(cfg, mcpUrl)
  state.initPromise = runInitPipeline(cfg, mcpUrl, state, appCfg, d).catch((err) => {
    state.crash((err as Error).message)
  })

  return probe
}

/**
 * Build the LLM engine, connect MCP (degrading to KNOWN_TOOLS), build the RAG index
 * (degrading to no-RAG), then assemble the Orchestrator and mark the app ready.
 * Extracted from the original single-shot main().
 */
async function runInitPipeline(
  cfg: LlmConfig,
  mcpUrl: string,
  state: AppState,
  appCfg: Config,
  deps: SetupDeps,
): Promise<void> {
  const profile = loadProfile(appCfg.defaultPlant)
  const llm = deps.buildEngine(cfg)
  const mcp = deps.buildMcp(mcpUrl)
  let store = new InMemoryVectorStore()
  const sessions = new SessionStore({
    path: appCfg.memory.sessionsPath,
    pendingTtlMs: appCfg.memory.pendingTtlMs,
  })

  // MCP connect — degrade to the static catalog so control actions are known.
  state.setStep('mcp', 'running')
  let tools: McpTool[] = []
  try {
    tools = await mcp.listTools()
    state.setStep('mcp', 'done', `${tools.length} tools`)
    console.log(`[mcp] connected at ${mcpUrl} — ${tools.length} tools`)
  } catch (err) {
    tools = KNOWN_TOOLS
    const msg = `MCP không kết nối được (${(err as Error).message}) — dùng ${tools.length} tool tĩnh (điều khiển sẽ lỗi đến khi MCP sẵn sàng).`
    state.setStep('mcp', 'failed', msg)
    console.warn(`[mcp] ${msg}`)
  }

  // RAG index — skipped entirely when RAG_DISABLED (store stays empty, so the
  // orchestrator sends no [Tri thức tham khảo] block); otherwise degrade to no-RAG
  // if embeddings are unavailable.
  state.setStep('rag', 'running')
  if (appCfg.rag.disabled) {
    const msg = 'RAG đã tắt (RAG_DISABLED) — chạy KHÔNG có tri thức tham khảo, model tự trả lời.'
    state.setStep('rag', 'done', msg)
    console.log(`[rag] ${msg}`)
  } else {
    try {
      const { store: built, detail } = await ingestAll(llm, appCfg, profile, cfg.embedModel)
      store = built
      state.setStep('rag', 'done', detail)
      console.log(`[rag] ingested ${detail}`)
      if (!store.uniformDims()) console.warn('[rag] ⚠ chiều embedding không đồng nhất — xóa cache cũ.')
    } catch (err) {
      const msg = `Nạp RAG thất bại (${(err as Error).message}) — chạy KHÔNG có RAG.`
      state.setStep('rag', 'failed', msg)
      console.warn(`[rag] ${msg}`)
    }
  }

  if (!hasPlantFewshot(profile.plant)) {
    console.warn(
      `[setup] chưa có ví dụ mẫu riêng cho cây "${profile.plant}" — dùng bộ trung tính (chỉ dạy định dạng). Thêm bộ riêng trong src/domain/fewshot.ts.`,
    )
  }
  const agentDeps: OrchestratorDeps = {
    llm,
    mcp,
    store,
    sessions,
    profile,
    tools,
    fewshot: getFewshot(profile),
    maxToolSteps: appCfg.agent.maxToolSteps,
    ragTopK: appCfg.rag.topK,
    ragMinScore: appCfg.rag.minScore,
    ragRelMargin: appCfg.rag.relMargin,
    ragMmrLambda: appCfg.rag.mmrLambda,
    ragHybrid: appCfg.rag.hybrid,
    decisionTemp: appCfg.llm.decisionTemp,
    replyTemp: appCfg.llm.replyTemp,
    decisionMaxTokens: appCfg.llm.decisionMaxTokens,
  }
  agentDeps.retriever = createRetriever(appCfg.impl.rag, llm, ragOptionsOf(agentDeps))
  const orch = createAgent(appCfg.impl.agent, agentDeps)

  state.setReady(orch)
  console.log(`[setup] impl ${describeImpl(appCfg.impl)}`)
  console.log(`[setup] sẵn sàng — provider=${cfg.provider} model=${cfg.model}`)
}

export type RebuildResult =
  | { ok: true; profile: number; docs: number; diseases: number; storeSize: number; ms: number }
  | { ok: false; code: 'not_configured' | 'busy' | 'rag_disabled' | 'embed_failed'; message: string }

/**
 * Rebuild ONLY the RAG knowledge at runtime: re-read profile + data/docs + diseases,
 * ingest into a fresh store, and hot-swap store+profile into the running orchestrator.
 * Reuses the orchestrator's LLM engine (no new engine); MCP and sessions are untouched.
 * Build-then-swap: on any ingest error the old orchestrator keeps serving.
 */
export async function rebuildRag(state: AppState, appCfg: Config): Promise<RebuildResult> {
  const orch = state.orchestrator
  if (!orch) {
    return { ok: false, code: 'not_configured', message: 'Chưa cấu hình LLM — mở /setup trước.' }
  }
  if (appCfg.rag.disabled) {
    return { ok: false, code: 'rag_disabled', message: 'RAG đang tắt (RAG_DISABLED).' }
  }
  if (state.isBusy() || state.isRebuilding()) {
    return { ok: false, code: 'busy', message: 'Đang xử lý cấu hình/nạp lại khác, vui lòng đợi.' }
  }

  state.beginRebuild()
  const t0 = Date.now()
  try {
    const profile = loadProfile(appCfg.defaultPlant)
    const { store, counts, detail } = await ingestAll(orch.engine, appCfg, profile, state.embedModel())
    state.orchestrator = orch.withRag(store, profile) // atomic swap AFTER a full build
    state.setStep('rag', 'done', detail)
    console.log(`[rag] rebuilt ${detail}`)
    return { ok: true, ...counts, storeSize: store.size(), ms: Date.now() - t0 }
  } catch (err) {
    const message = `Nạp lại RAG thất bại (${(err as Error).message}) — giữ tri thức cũ.`
    state.setStep('rag', 'failed', message)
    console.warn(`[rag] ${message}`)
    return { ok: false, code: 'embed_failed', message }
  } finally {
    state.endRebuild()
  }
}
