# LangChain Branch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Tasks run in order; each one leaves `npm test` and `npm run typecheck` green.

**Goal:** On branch `langchain`, add a LangChain implementation of each of the four AI layers (LLM engine, MCP gateway, retrieval, agent loop) behind per-layer switches that default to the existing native code, so the two can be measured against each other and merged layer by layer.

**Architecture:** Each layer already sits behind a seam (`LlmEngine`, `McpGateway`, the `retrieve` call, the `Orchestrator` class). Task 1 turns the last two into interfaces (`KnowledgeRetriever`, `ChatAgent`) and moves the orchestrator's pure helpers into a shared module. Task 2 adds the switches and one factory module that every caller (init, eval) goes through. Tasks 3–6 each add one LangChain implementation and run the existing test suite against both. Task 7 writes the docs and the comparison note.

**Tech Stack:** TypeScript ESM run by tsx, Vitest, Zod 4, Fastify; LangChain JS pinned exactly: `@langchain/core@1.5.1`, `@langchain/openai@1.8.5`, `@langchain/langgraph@1.7.5`, `@langchain/mcp-adapters@2.0.3`, `@langchain/classic@1.0.62` (all installed and committed before Task 1). `@langchain/community` is **not** used: 1.1.29 is deprecated upstream and its non-optional peer `@browserbasehq/stagehand` requires `openai@^4`, which clashes with the project's `openai@6`; `legacy-peer-deps` works around that but then npm drops `vite`, so Vitest cannot start.

**Spec:** `docs/superpowers/specs/2026-12-01-langchain-branch-design.md` (Vietnamese). Read it before starting; this plan argues from it.

**Worktree:** `C:\workspace\tree-grow-helper-langchain` on branch `langchain`. Never touch `C:\workspace\tree-grow-helper` (branch `main`).

## Global Constraints

- Default for every switch is `native`; with no `AI_IMPL*` variable set, behaviour is identical to `main` (all existing tests pass unchanged except for import paths).
- No byte of the system prompt, few-shot sets, `AGENT_DECISION_JSON_SCHEMA`/`MESSAGE_PATTERN`, reply notes or any Vietnamese user-facing text changes.
- A CONTROL tool never executes without a "có" on a later turn, under any switch combination.
- The HTTP/SSE contract is unchanged: frames `token`/`tool_status`/`reset`/`done`/`error`, `X-Session-Id`, 503 `{error:"not_configured"}`, 400 `{error:"invalid_request"}`. `/health` only gains an `impl` field.
- `reasoning` and tool-call JSON never reach the wire in stream mode.
- Sessions (history + pending, TTL) stay in `SessionStore`; no LangGraph checkpointer, no `interrupt()` at runtime.
- LangChain packages are pinned with exact versions (`npm i -E`), never `^`.
- No LangSmith: never set `LANGSMITH_TRACING`/`LANGCHAIN_TRACING_V2`; nothing leaves the machine.
- Tests need no external service (fake HTTP servers, in-process MCP server, fake engines).
- Log lines and comments follow the repo: logs in Vietnamese, comments say why.
- Commit after each task on `langchain`; never push, never touch `main`.

## Review Focus

1. **Two chats at once on one `GraphOrchestrator`.** The graph is compiled once and shared; state must be per invocation. Two concurrent `handleChat` calls on different sessions must each get their own reply and history. → Task 6, test `concurrent sessions do not share graph state`.
2. **`OpenAIEmbeddings` against LM Studio.** It may request base64 or send token-id arrays; LM Studio then returns float arrays decoded as zeros, or rejects the request. Embeddings must go out as strings with `encoding_format: "float"`, and an all-zero vector must throw the same Vietnamese error as native. → Task 3, tests `embed sends text input as float` and `embed rejects zero vectors`.
3. **RAG rebuild with the LangChain retriever.** The retriever caches LangChain indexes per store; after `withRag(newStore, …)` it must answer from the new store, not the cached old one. → Task 5, test `rebuilds its indexes for a new store`.
4. **MCP down with the LangChain gateway.** `listTools()` must reject so init falls back to `KNOWN_TOOLS`; `callTool()` on a dead server must throw an error `describeMcpError` can classify, not hang. → Task 4, tests `listTools rejects when the server is down` and `callTool throws when the server is down`.
5. **Empty store / `RAG_DISABLED=1` with the LangChain retriever.** Must return `{chunks: [], contextText: ''}` without calling embed or throwing. → Task 5, test `returns empty context for an empty store`.

---

### Task 1: Agent and retriever interfaces, shared helpers (pure refactor)

**Files:**
- Create: `src/agent/types.ts`, `src/agent/shared.ts`, `src/rag/retriever.ts`
- Modify: `src/agent/orchestrator.ts`, `src/setup/state.ts`, `src/setup/init.ts` (types only), `src/http/openai/adapter.ts`, `src/http/routes.chat.ts`, `src/http/routes.openai.ts` (type imports only)
- Test: `tests/retriever.native.test.ts` (new); every existing test must pass unchanged

**Interfaces:**
- Produces in `src/agent/types.ts`: `PendingActionView`, `ChatResult`, `ChatStreamEvent` (moved verbatim from `orchestrator.ts`), `OrchestratorDeps` (moved, plus `retriever?: KnowledgeRetriever`), and
  ```ts
  export interface ChatAgent {
    handleChat(userId: string, sessionId: string, message: string): Promise<ChatResult>
    handleChatStream(userId: string, sessionId: string, message: string, opts?: { signal?: AbortSignal }): AsyncGenerator<ChatStreamEvent, void, unknown>
    confirm(userId: string, sessionId: string, actionId: string, approved: boolean): Promise<ChatResult>
    withSessions(sessions: SessionStore): ChatAgent
    withRag(store: InMemoryVectorStore, profile: PlantProfile): ChatAgent
    readonly engine: LlmEngine
    readonly sessions: SessionStore
  }
  ```
- Produces in `src/rag/retriever.ts`:
  ```ts
  export interface RagOptions { topK: number; minScore: number; relMargin: number; mmrLambda: number; hybrid: boolean }
  export interface KnowledgeRetriever {
    retrieve(store: InMemoryVectorStore, query: string, prevQuery?: string): Promise<RetrievedContext>
  }
  export class NativeRetriever implements KnowledgeRetriever { constructor(llm: LlmEngine, opts: RagOptions) }
  export function ragOptionsOf(deps: Pick<OrchestratorDeps, 'ragTopK'|'ragMinScore'|'ragRelMargin'|'ragMmrLambda'|'ragHybrid'>): RagOptions
  ```
  `ragOptionsOf` applies today's defaults for unset fields (minScore 0, relMargin 0, mmrLambda 1, hybrid false) so the native result is byte-identical.
- Produces in `src/agent/shared.ts` (moved from `orchestrator.ts`, same bodies): `FALLBACK_REPLY`, `READ_SUMMARY_FALLBACK`, `EXHAUSTED_FALLBACK`, `RETRY_NUDGE`, `PROSE_ANSWER_INSTRUCTION`, `isTruncatedReply`, `hasForeignScript`, `emitRemainder`, `parseDecision`, `replyTextOf`, `toView`, `DecisionOutcome`, and these former private methods as functions taking deps explicitly:
  `sanitizeToolArgs(tools: McpTool[], name: string, args: Record<string, unknown>)`, `callReadTool(mcp: McpGateway, name: string, args: Record<string, unknown>): Promise<{ text: string; routeError: boolean }>`, `remember(sessions: SessionStore, userId: string, sessionId: string, userMessage: string, reply: string)`, `decideBuffered(deps, messages): Promise<AgentDecision | null>` and `decideStreaming(deps, messages, signal?): AsyncGenerator<ChatStreamEvent, DecisionOutcome>` (the two-attempt + nudge logic, including `streamDecisionAttempt`).
- `orchestrator.ts` re-exports `hasForeignScript`, `isTruncatedReply`, `replyTextOf` and the moved types so existing imports keep working; `Orchestrator implements ChatAgent`; `chatEvents` calls `(this.deps.retriever ?? new NativeRetriever(llm, ragOptionsOf(this.deps))).retrieve(store, message, prevQuery)` instead of `retrieve(...)`.
- `AppState.orchestrator`, `setReady`, `AppState.ready` take `ChatAgent`.

- [ ] **Step 1: Write the failing test** `tests/retriever.native.test.ts`

```ts
it('NativeRetriever returns exactly what retrieve() returns for the same options', async () => {
  // store + TableLlm as in src/rag/retrieve.test.ts (copy its helpers)
  const opts = { topK: 2, minScore: 0, relMargin: 0.15, mmrLambda: 0.7, hybrid: true }
  const direct = await retrieve(store, llm, 'q', 2, 0, { prevQuery: 'p', relMargin: 0.15, mmrLambda: 0.7, hybrid: true })
  const viaClass = await new NativeRetriever(llm, opts).retrieve(store, 'q', 'p')
  expect(viaClass).toEqual(direct)
})
it('ragOptionsOf fills the defaults the orchestrator used', () => {
  expect(ragOptionsOf({ ragTopK: 4 })).toEqual({ topK: 4, minScore: 0, relMargin: 0, mmrLambda: 1, hybrid: false })
})
```

- [ ] **Step 2: Run** `npm test -- tests/retriever.native.test.ts` — Expected: FAIL, module `src/rag/retriever` not found.
- [ ] **Step 3: Create `src/rag/retriever.ts`, `src/agent/types.ts`, `src/agent/shared.ts`; slim `orchestrator.ts` to use them; retype `AppState` and route/adapter imports.**
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: all 536 existing tests + 2 new pass, typecheck clean.
- [ ] **Step 5: Commit** `refactor(agent): ChatAgent and KnowledgeRetriever seams, shared helpers`

---

### Task 2: Per-layer switches, factories, eval wiring, `/health`

**Files:**
- Create: `src/setup/impl.ts`
- Modify: `src/config.ts`, `src/setup/init.ts`, `src/http/routes.chat.ts` (`/health`), `src/eval/run.ts`
- Test: `tests/impl.test.ts` (new), extend `tests/config.test.ts`, extend `tests/http.test.ts` (health)

**Interfaces:**
- Consumes: `ChatAgent`, `OrchestratorDeps`, `KnowledgeRetriever`, `RagOptions`, `NativeRetriever` (Task 1).
- Produces in `src/config.ts`: `export type Impl = 'native' | 'langchain'`, `export interface ImplConfig { llm: Impl; mcp: Impl; rag: Impl; agent: Impl }`, `export function parseImpl(env: NodeJS.ProcessEnv): ImplConfig` (layer var `AI_IMPL_LLM|MCP|RAG|AGENT` wins over `AI_IMPL`, default `native`; any other value throws `Error` whose message names the variable and the value), and `config.impl = parseImpl(process.env)`.
- Produces in `src/setup/impl.ts`:
  ```ts
  export function createEngine(impl: Impl, opts: EngineOptions): LlmEngine
  export function createMcp(impl: Impl, url: string): McpGateway
  export function createRetriever(impl: Impl, llm: LlmEngine, opts: RagOptions): KnowledgeRetriever
  export function createAgent(impl: Impl, deps: OrchestratorDeps): ChatAgent
  export function describeImpl(c: ImplConfig): string   // "llm=native mcp=native rag=native agent=native"
  ```
  Until Tasks 3–6 land, the `'langchain'` branch of each factory throws `Error('AI_IMPL_<LAYER>=langchain chưa được cài đặt')`. Each later task replaces exactly its own branch.
- `defaultSetupDeps()` uses `createEngine(config.impl.llm, …)` and `createMcp(config.impl.mcp, …)`; `runInitPipeline` builds `retriever: createRetriever(config.impl.rag, llm, ragOptionsOf(...))` into the deps and calls `createAgent(config.impl.agent, deps)`; it logs `[setup] impl ${describeImpl(config.impl)}` before `sẵn sàng`.
- `/health` returns `{ status, phase, impl }` where `impl` is the `ImplConfig` object; add it to the response schema.
- `src/eval/run.ts` builds `llm` with `createEngine(config.impl.llm, …)` and both retrieval passes with `createRetriever(config.impl.rag, llm, …)` (ungated pass: `{ topK, minScore: 0, relMargin: 0, mmrLambda: 1, hybrid }`); prints `impl=${describeImpl(config.impl)}` in the header line and writes `impl` into the report JSON.

- [ ] **Step 1: Write failing tests**

```ts
// tests/config.test.ts
it('parseImpl defaults every layer to native', () => {
  expect(parseImpl({})).toEqual({ llm: 'native', mcp: 'native', rag: 'native', agent: 'native' })
})
it('AI_IMPL sets all layers and a layer variable overrides it', () => {
  expect(parseImpl({ AI_IMPL: 'langchain', AI_IMPL_MCP: 'native' })).toEqual({ llm: 'langchain', mcp: 'native', rag: 'langchain', agent: 'langchain' })
})
it('parseImpl rejects an unknown value and names the variable', () => {
  expect(() => parseImpl({ AI_IMPL_RAG: 'lc' })).toThrow(/AI_IMPL_RAG.*lc/)
})
// tests/impl.test.ts
it('native factories return the existing classes', () => {
  expect(createEngine('native', engineOpts)).toBeInstanceOf(OpenAICompatEngine)
  expect(createMcp('native', 'http://x/mcp')).toBeInstanceOf(PlantMcpClient)
  expect(createRetriever('native', fakeLlm, ragOpts)).toBeInstanceOf(NativeRetriever)
  expect(createAgent('native', deps)).toBeInstanceOf(Orchestrator)
})
it('describeImpl lists the four layers', () => {
  expect(describeImpl({ llm: 'langchain', mcp: 'native', rag: 'native', agent: 'langchain' })).toBe('llm=langchain mcp=native rag=native agent=langchain')
})
// tests/http.test.ts
it('GET /health reports the impl switches', async () => {
  const res = await app.inject({ method: 'GET', url: '/health' })
  expect(res.json().impl).toEqual({ llm: 'native', mcp: 'native', rag: 'native', agent: 'native' })
})
```

- [ ] **Step 2: Run** `npm test -- tests/config.test.ts tests/impl.test.ts tests/http.test.ts` — Expected: FAIL (`parseImpl`, `src/setup/impl` missing; `impl` undefined).
- [ ] **Step 3: Implement `parseImpl`/`config.impl`, `src/setup/impl.ts`, wire init, `/health`, eval.**
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(setup): per-layer AI_IMPL switches, factories, impl in /health and eval`

---

### Task 3: `LangChainEngine` (LLM layer)

**Files:**
- Create: `src/llm/langchain.ts`
- Modify: `src/setup/impl.ts` (langchain branch of `createEngine`); packages are already installed
- Test: `tests/llm-engine.test.ts`, `tests/llm-embed.test.ts` — run every existing case for both engines

**Interfaces:**
- Consumes: `LlmEngine`, `EngineOptions`, `TokenLogprob`, `ChatMessage` from `src/llm/index.ts`.
- Produces: `export class LangChainEngine implements LlmEngine { constructor(opts: EngineOptions) }`.

Approach: `ChatOpenAI({ model, apiKey, configuration: { baseURL }, useResponsesApi: false })`; pass OpenAI-format `ChatMessage[]` straight to `invoke`/`stream` (LangChain coerces `{role, content}`); per call pass `temperature`, `maxTokens` only when `> 0`, `signal`, and for JSON calls the raw `response_format` object exactly as `OpenAICompatEngine` builds it (`{ type: 'json_schema', json_schema: { name, strict: false, schema } }`) through call options or `withConfig` — **not** `withStructuredOutput`. `onLogprobs`: set `logprobs: true, topLogprobs: 5` for that call and map `response_metadata.logprobs.content` to `TokenLogprob[]`. Embeddings: `OpenAIEmbeddings({ model: embedModel, apiKey, configuration: { baseURL }, stripNewLines: false, checkEmbeddingCtxLength: false, encodingFormat: 'float' })` (use the pinned version's option names; the tests decide). Keep native's zero-vector guard and its exact Vietnamese message.

- [ ] **Step 1: Parametrize the engine tests.** In both files replace the single `engine(baseURL)` factory with `describe.each([['native', OpenAICompatEngine], ['langchain', LangChainEngine]])` around the existing cases, and add:

```ts
it('completeJson sends the schema with its pattern untouched', async () => {
  const seen: Array<Record<string, unknown>> = []
  await engine(await chatServer(seen)).completeJson(msgs, { type: 'object', properties: { message: { type: 'string', pattern: '^[^"]*$' } } }, 'agent_decision')
  expect(seen[0]?.response_format).toEqual({ type: 'json_schema', json_schema: { name: 'agent_decision', strict: false, schema: { type: 'object', properties: { message: { type: 'string', pattern: '^[^"]*$' } } } } })
})
it('embed sends text input as float', async () => {
  // fake /embeddings server records the body
  expect(seen[0]).toMatchObject({ model: 'embed', input: ['a\nb'], encoding_format: 'float' })
})
it('embed rejects zero vectors', async () => {
  await expect(engine(zeroServer).embed(['a'])).rejects.toThrow(/vector rỗng hoặc toàn số 0/)
})
```

- [ ] **Step 2: Run** `npm test -- tests/llm-engine.test.ts tests/llm-embed.test.ts` — Expected: native cases pass, langchain cases FAIL (`LangChainEngine` missing).
- [ ] **Step 3: Install the two packages exactly; implement `LangChainEngine`; switch the factory branch.**
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: all pass, including `max_tokens` absent when cap is 0, `logprobs`/`top_logprobs: 5` only with `onLogprobs`, streaming yields `{"type":"reply"}`.
- [ ] **Step 5: Commit** `feat(llm): LangChainEngine behind AI_IMPL_LLM`

---

### Task 4: `LangChainMcpGateway` (MCP layer)

**Files:**
- Create: `src/mcp/langchain.ts`, `tests/mcp-gateway.contract.test.ts`
- Modify: `src/setup/impl.ts` (langchain branch of `createMcp`), `src/setup/probe.ts` only if its `close()` call needs the new class

**Interfaces:**
- Consumes: `McpGateway`, `McpTool`, `McpToolResult` from `src/mcp/client.ts`; `describeMcpError` from `src/mcp/errors.ts`.
- Produces: `export class LangChainMcpGateway implements McpGateway { constructor(url: string); close(): Promise<void> }`.

Approach: `MultiServerMCPClient` with one Streamable-HTTP server at `url`. `listTools()` must return the MCP JSON tool list (`name`, `description`, `inputSchema`), because the prompt and `sanitizeArgs` read `inputSchema`; if the adapter's `StructuredTool`s lose it, read the list from the adapter's underlying MCP client. `callTool()` returns `{ text, structured?, isError }` with native semantics: a tool-reported error → `isError: true`, text = the error text, no throw; a transport or unknown-tool failure → throw an error that `describeMcpError` classifies the same way as for `PlantMcpClient`.

- [ ] **Step 1: Write the contract test** running the same cases for `PlantMcpClient` and `LangChainMcpGateway` against an in-process MCP server (`McpServer` + `StreamableHTTPServerTransport` from `@modelcontextprotocol/sdk` on `127.0.0.1:0`) registering `get_latest_sensor` (returns text `"nhiệt độ 25"`) and `broken` (returns `isError: true`, text `"thiết bị mất kết nối"`):

```ts
describe.each([['native', (u: string) => new PlantMcpClient(u)], ['langchain', (u: string) => new LangChainMcpGateway(u)]])('%s McpGateway', (_n, make) => {
  it('lists tools with their JSON input schema', async () => {
    const tools = await make(url).listTools()
    expect(tools.map((t) => t.name).sort()).toEqual(['broken', 'get_latest_sensor'])
    expect(tools.find((t) => t.name === 'get_latest_sensor')?.inputSchema).toMatchObject({ type: 'object' })
  })
  it('callTool returns the text', async () => {
    expect(await make(url).callTool('get_latest_sensor', {})).toMatchObject({ text: 'nhiệt độ 25', isError: false })
  })
  it('a tool-reported error is isError, not a throw', async () => {
    expect(await make(url).callTool('broken', {})).toMatchObject({ text: 'thiết bị mất kết nối', isError: true })
  })
  it('an unknown tool fails the same way as native', async () => {
    const outcome = (g: McpGateway) =>
      g.callTool('nope', {}).then((r) => (r.isError ? 'isError' : 'ok'), (e) => (describeMcpError(e).route ? 'throw-route' : 'throw'))
    expect(await outcome(make(url))).toBe(await outcome(new PlantMcpClient(url)))
  })
  it('listTools rejects when the server is down', async () => {
    await expect(make('http://127.0.0.1:1/mcp').listTools()).rejects.toThrow()
  })
  it('callTool throws when the server is down', async () => {
    await expect(make('http://127.0.0.1:1/mcp').callTool('get_latest_sensor', {})).rejects.toThrow()
  })
})
```
- [ ] **Step 2: Run** `npm test -- tests/mcp-gateway.contract.test.ts` — Expected: native passes, langchain FAILS (class missing).
- [ ] **Step 3: Install; implement `LangChainMcpGateway`; switch the factory branch.**
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(mcp): LangChainMcpGateway behind AI_IMPL_MCP`

---

### Task 5: `LangChainRetriever` (retrieval layer)

**Files:**
- Create: `src/rag/langchainRetriever.ts`, `tests/retriever.langchain.test.ts`
- Modify: `src/setup/impl.ts` (langchain branch of `createRetriever`); packages are already installed

**Interfaces:**
- Consumes: `KnowledgeRetriever`, `RagOptions` (Task 1); `InMemoryVectorStore`, `cosineSimilarity` (`src/rag/store.ts`); `Bm25Index` (`src/rag/lexical.ts`); `RetrievedContext`, `RetrievedChunk`, `formatContextText` (`src/rag/retrieve.ts`); `LlmEngine`.
- Produces: `export class LangChainRetriever implements KnowledgeRetriever { constructor(llm: LlmEngine, opts: RagOptions) }` `export class LlmEngineEmbeddings extends Embeddings` (wraps `LlmEngine.embed`, so the RAG switch is independent of the LLM switch), and `export class Bm25LangChainRetriever extends BaseRetriever` (`@langchain/core/retrievers`) over a fixed `Document[]`, scoring with the project's `Bm25Index`, returning only hits with score > 0, best first, at most `k`.

Behaviour (spec §Lớp 3, decisions in §"Các quyết định do Claude đưa ra"):
- Empty store, blank query or `topK <= 0` → `{ chunks: [], contextText: '' }` without embedding.
- Per store instance (a `WeakMap<InMemoryVectorStore, Indexes>`), build once: `MemoryVectorStore` filled with `addVectors(record.embedding[], Document{ pageContent: text, metadata: { ...metadata, id } })` (no re-embedding); `Bm25LangChainRetriever` over the same documents (replaces `@langchain/community`'s `BM25Retriever`, see Tech Stack; this also settles the Vietnamese tokenisation problem, since `Bm25Index` uses the Unicode tokenizer).
- Per query: embed the query once via `llm.embed([query])` (`prevQuery` is ignored: the spec does not port the second variant). Dense: `similaritySearchVectorWithScore` (or MMR via `maxMarginalRelevanceSearch` with `lambda: opts.mmrLambda`, `fetchK: topK * 3` when `mmrLambda < 1` and hybrid is off). Hybrid on: `EnsembleRetriever` (`@langchain/classic/retrievers/ensemble`, RRF) over a dense retriever (the `MemoryVectorStore` as retriever, `k = topK * 3`) and `Bm25LangChainRetriever` (`k = topK * 3`), weights `[0.5, 0.5]`, then keep the first `topK`. The dense retriever must reuse the query vector already embedded this turn (wrap it so `llm.embed` is called once per query).
- Every chunk's `score` = `cosineSimilarity(queryVector, storedEmbedding)`; apply `minScore` (> 0) on that; map metadata to `RetrievedChunk` (`id`, `field`, `category`, `source` from `source_url`); `contextText = formatContextText(chunks)`.
- No margin cut, no BM25 rescue, no MMR after RRF, no trace (spec: deliberate).

- [ ] **Step 1: Write failing tests** (store helper with 3-dim vectors and Vietnamese texts, `TableLlm` as in `src/rag/retrieve.test.ts`):

```ts
it('returns empty context for an empty store', async () => {
  const llm = new CountingLlm()
  expect(await new LangChainRetriever(llm, opts).retrieve(new InMemoryVectorStore(), 'nhiệt độ')).toEqual({ chunks: [], contextText: '' })
  expect(llm.embedCalls).toBe(0)
})
it('dense-only returns topK chunks by cosine with RetrievedChunk fields', async () => {
  const res = await new LangChainRetriever(llm, { ...opts, hybrid: false, mmrLambda: 1, topK: 2 }).retrieve(store, 'q')
  expect(res.chunks.map((c) => c.id)).toEqual(['a', 'b'])
  expect(res.chunks[0]).toMatchObject({ field: 'temperature', source: 'https://x.gov.vn' })
  expect(res.chunks[0]?.score).toBeCloseTo(cosineSimilarity(qVec, aVec))
})
it('hybrid finds an exact Vietnamese term dense ranks last', async () => {
  const res = await new LangChainRetriever(llm, { ...opts, hybrid: true, topK: 1 }).retrieve(store, 'bệnh botrytis?')
  expect(res.chunks[0]?.id).toBe('botrytis-chunk')   // punctuation stripped by tokenize
})
it('hybrid does not credit chunks with zero BM25 score', async () => { /* term absent from all docs → same order as dense-only */ })
it('minScore drops chunks below the cosine floor', async () => { /* minScore 0.5 */ })
it('rebuilds its indexes for a new store', async () => {
  const r = new LangChainRetriever(llm, opts)
  await r.retrieve(storeA, 'q')
  expect((await r.retrieve(storeB, 'q')).chunks.map((c) => c.id)).toEqual(idsOfB)
})
```

- [ ] **Step 2: Run** `npm test -- tests/retriever.langchain.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Install; implement; switch the factory branch.**
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(rag): LangChainRetriever behind AI_IMPL_RAG`

---

### Task 6: `GraphOrchestrator` (agent layer)

**Files:**
- Create: `src/agent/graph.ts`
- Modify: `src/setup/impl.ts` (langchain branch of `createAgent`); `tests/orchestrator.test.ts`, `tests/orchestrator.stream.test.ts` (run for both impls); `tests/http.test.ts`, `tests/http.stream.test.ts`, `tests/openai.http.test.ts` (one extra `describe` each running a representative subset with the graph agent)

**Interfaces:**
- Consumes: `ChatAgent`, `OrchestratorDeps`, `ChatStreamEvent`, everything in `src/agent/shared.ts` (Task 1); `detectConfirmation`, `createPendingAction`, `executeAction`; `classifyTool`, `confirmsBeforeRead`; `buildSystemPrompt`, `assembleMessages`, `knowledgeLabel`; `bigramDocFreq`, `withReplyNotes`; `KnowledgeRetriever`/`NativeRetriever`/`ragOptionsOf`.
- Produces: `export class GraphOrchestrator implements ChatAgent { constructor(deps: OrchestratorDeps) }`.

Graph (spec §Lớp 4): `StateGraph` with an `Annotation.Root` state `{ userId, sessionId, question, mode, messages, ragChunks, step, finalReply, pendingView }` and nodes `resolvePending`, `retrieve`, `decide`, `callTool`, `exhausted`; conditional edges exactly as the spec's diagram. Compile once in the constructor; no checkpointer; `recursionLimit` = `4 * maxToolSteps + 10` (a safety bound, not the business limit). Nodes emit `ChatStreamEvent`s with `config.writer`; `handleChatStream` runs `graph.stream(input, { streamMode: 'custom', signal })` and yields each event; `handleChat` runs the same graph with `mode: 'buffered'` and returns the `done` event's `{ reply, pendingAction }`. Every branch reuses the shared helpers so its text, notes, resets and fallbacks match `Orchestrator.chatEvents` line for line. History is written once, at the end, via `remember` (an aborted or failed run writes nothing). `confirm`, `withSessions`, `withRag` mirror `Orchestrator`. Add a short comment block in `graph.ts` showing how the control branch would use `interrupt()` + a checkpointer, and why it does not (spec).

- [ ] **Step 1: Parametrize the orchestrator tests.** Wrap each top-level `describe` in `describe.each([['native', (d) => new Orchestrator(d)], ['langchain', (d) => new GraphOrchestrator(d)]])` and replace `new Orchestrator(deps)` with the factory. Add to `tests/orchestrator.test.ts`:

```ts
it('concurrent sessions do not share graph state', async () => {
  llm.jsonQueue = ['{"type":"reply","message":"Một"}', '{"type":"reply","message":"Hai"}']
  const [a, b] = await Promise.all([agent.handleChat('u1', 's1', 'câu một'), agent.handleChat('u1', 's2', 'câu hai')])
  expect(new Set([a.reply.split('\n')[0], b.reply.split('\n')[0]])).toEqual(new Set(['Một', 'Hai']))
  expect(deps.sessions.getHistory('u1', 's1')).toHaveLength(2)
  expect(deps.sessions.getHistory('u1', 's2')).toHaveLength(2)
})
```

Add the graph-agent `describe` to the three HTTP test files (plain reply, control → pending → "có" executes, SSE frame sequence for a streamed reply).

- [ ] **Step 2: Run** `npm test -- tests/orchestrator.test.ts tests/orchestrator.stream.test.ts` — Expected: native cases pass, langchain cases FAIL (`GraphOrchestrator` missing).
- [ ] **Step 3: Implement `GraphOrchestrator`; switch the factory branch.** A test that holds for one impl only gets a comment saying why; there should be none.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: all pass for both impls.
- [ ] **Step 5: Smoke-test the real server** (no LLM needed for the 503 path): `AI_IMPL=langchain npm start`, then `curl localhost:8787/health` shows all four layers `langchain`; stop the server.
- [ ] **Step 6: Commit** `feat(agent): GraphOrchestrator (LangGraph) behind AI_IMPL_AGENT`

---

### Task 7: Docs and comparison note

**Files:**
- Create: `docs/langchain-comparison.md`
- Modify: `CLAUDE.md`

- [ ] **Step 1: `CLAUDE.md`** — add a section "LangChain implementations (branch `langchain`)": the four switches and default, the factory module `src/setup/impl.ts`, where each LangChain class lives, that tests run both impls, the deliberate retrieval differences, and why confirmation does not use `interrupt()`.
- [ ] **Step 2: `docs/langchain-comparison.md`** (Vietnamese, like the spec): one table per measured layer (LLM, RAG) with columns run 1/2/3, mean, Δ vs native for tool accuracy and grounding; the exact commands (`DEFAULT_PLANT=bean-sprout AI_IMPL_LLM=native npm run eval` ×3, `… AI_IMPL_LLM=langchain …` ×3, same for `AI_IMPL_RAG`); the merge rule from the spec (mean not lower than native by more than 1 case, tests green, no anti-goal broken); lines of code per layer (`wc -l` of native vs LangChain files); why `@langchain/community` was dropped (deprecated, peer clash) and the custom BM25 retriever; what was learned per layer. Leave number cells empty if no live LLM is available.
- [ ] **Step 3: Run** `npm test && npm run typecheck` — Expected: all pass.
- [ ] **Step 4: Commit** `docs: LangChain switches in CLAUDE.md, comparison note`

The 12 live eval runs (gemma-4-e4b, bean sprouts, LM Studio up) are Linh's to run or allow; fill the tables afterwards in a separate commit.
