# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An **AI Server** that sits between a chat app and the `plant-tree-iot/mcp-server`. It takes
Vietnamese chat about plants, reasons with a **local OpenAI-compatible LLM**, and either answers
from a RAG knowledge base or **controls IoT devices via MCP** (always confirming control actions
first). Phase 1 runs **bean sprouts by default** (`DEFAULT_PLANT=bean-sprout`); strawberry stays available as a
profile (`DEFAULT_PLANT=strawberry`). A new plant = a new JSON profile, no code change.

**All user-facing text is Vietnamese** — replies, prompts, the `/setup` UI, log lines. Keep it that
way when editing prompts, summaries, or UI copy.

## Commands

```bash
npm start                 # run the server (tsx, no build step) → http://localhost:8787
npm run dev               # same, watch mode
npm test                  # vitest run — unit + integration, needs NO external services
npm run test:watch        # vitest watch
npm run typecheck         # tsc --noEmit (the only "build" check; start/dev never compile)
npm run eval              # measure the small model's tool-selection accuracy — needs a live LLM
npm run scrape [plant]    # Crawl4AI + PDFs → data/staging/<plant>-docs.raw.jsonl (needs Crawl4AI container + Java)
npm run mcp:catalog       # print the live MCP tool list — needs the MCP running
```

Run a single test: `npm test -- tests/orchestrator.test.ts` or filter by name with
`npm test -- -t "confirmation"`. Tests live both in [tests/](tests/) and colocated as
`src/**/*.test.ts` (both globs are in [vitest.config.ts](vitest.config.ts)). Go through `npm test`
rather than `npx vitest`: on Windows, a terminal opened in `c:\…` (VS Code does this) makes Vitest
load itself twice and every suite fails at `describe`; [scripts/vitest.mjs](scripts/vitest.mjs)
restarts it from `C:\…`.

This is an **ESM** project (`"type": "module"`) run directly through `tsx` — there is no compiled
`dist/`. Import paths are extensionless and resolved by the bundler-style moduleResolution.

## Architecture

### Two-phase startup (config is runtime, not boot-time)

[src/index.ts](src/index.ts) starts Fastify **immediately** in `waiting_config` phase, then tries to
auto-connect from a saved `data/llm-config.json`. The LLM is chosen at runtime via the `/setup` UI,
not from env. [src/setup/init.ts](src/setup/init.ts) `applyLlmConfig` probes the connection, persists
the config, then runs `runInitPipeline` in the background: build LLM engine → connect MCP → build RAG
index → assemble the `Orchestrator` → mark ready.

- [src/setup/state.ts](src/setup/state.ts) `AppState` is the lifecycle state machine
  (`waiting_config → connecting → initializing → ready`/`error`). Chat routes gate on
  `state.orchestrator` being set, **not** on `phase` — so a runtime re-configure keeps serving the
  old orchestrator until the new one is ready.
- **Graceful degradation is intentional**: if MCP won't connect, init falls back to the static
  [src/mcp/knownTools.ts](src/mcp/knownTools.ts) catalog (control commands then error until MCP is up);
  if embeddings fail, it runs with no RAG. Only an unexpected throw reaches the `error` phase.
- `PlantMcpClient` drops a broken MCP session so the next call reconnects, and resends a call that got 404
  "Session not found" (the MCP restarted) once on a new session. The server rejects such a call before running the
  tool, so a control command never runs twice; no other failure is retried.
- [config.ts](src/config.ts) `llmDefaults` **only prefill the setup form** — they never auto-connect.
  The saved `data/llm-config.json` is what auto-connects.
- The MCP URL is likewise runtime-configured: the `/setup` form has an MCP URL field (+ a
  "Kiểm tra MCP" probe via `POST /api/setup/mcp/test`), saved to `data/mcp-config.json`
  ([src/setup/mcpConfig.ts](src/setup/mcpConfig.ts)). Env `MCP_URL` only prefills/falls back;
  the saved file wins once written.

### The agent loop and tool-safety policy (the core safety invariant)

[src/agent/orchestrator.ts](src/agent/orchestrator.ts) `runAgentLoop` runs up to `MAX_TOOL_STEPS`
(default 3) turns. Each turn the LLM returns a JSON decision (schema in
[src/agent/decision.ts](src/agent/decision.ts)): either `{type:"reply"}` or `{type:"tool"}`.

- **READ tools run automatically** and their result is fed back into the message loop.
- **CONTROL tools never execute inline** — they create a `pendingAction` and the loop returns,
  asking the user to confirm. Execution happens only on the next turn, when the user confirms with a
  free-text "có"/"không" (detected by `detectConfirmation` in
  [src/agent/confirmation.ts](src/agent/confirmation.ts)).
- Classification lives in [src/mcp/policy.ts](src/mcp/policy.ts) and is **fail-safe**: unknown tools
  default to `control` (require confirmation) unless they start with a read-style prefix. When adding
  MCP tools, update the `READ_ONLY`/`CONTROL` sets there.

### Small-model prompt constraints (qwen2.5-3b)

The decision prompt is tuned around quirks of the 3B model, and regressions are silent — so
[tests/prompt.test.ts](tests/prompt.test.ts) guards them. Rules that look arbitrary but aren't:

- **`type:"reply"` messages must be flowing prose, no lists.** The model crams the whole answer into
  the JSON `message` string; when it starts a bulleted/numbered list it writes a "here's a list:"
  lead-in, then closes the JSON — the list never appears (truncated reply, `finish_reason=stop`, not
  a token cutoff). The prose rule sits at the very **end** of the system prompt
  ([src/llm/prompt.ts](src/llm/prompt.ts)); the same rule placed mid-prompt was ignored (recency).
- **`type:"tool"` few-shot examples put `message` before `tool`/`args`.** The 3B closes the JSON
  right after `args`, so a `message` placed last is almost never emitted. Keep the field order
  `type → message → tool → args` in [src/domain/fewshot.ts](src/domain/fewshot.ts); do not reorder.
- **Hour quantities are written "giờ", never "h".** At "4 h", "24h", "6-13h" the 3B switches into
  Russian or Chinese ("часов", "小时"); `normalizeHourUnits` rewrites the knowledge block and
  `summarizeRanges` renders "giờ". The switch is not only an "h" problem: quantities such as "1 phút"
  drift into "1 минут", and Sino-Vietnamese words do the same. The decision schema therefore
  constrains `message` with the allow-list `MESSAGE_PATTERN` ([decision.ts](src/agent/decision.ts)),
  which LM Studio compiles into its sampling grammar. A deny-list was bypassed with `\u` escapes, and
  `(?:` groups make LM Studio reject the schema. The orchestrator's regenerate net stays for providers
  that ignore `pattern`; its answer is unwrapped because the regeneration shares the JSON-demanding
  system prompt.
- **The automation-config routing bullet in rule 3 needs its HỎI / YÊU CẦU contrast.** Without it the
  model sends "luật/ngưỡng" questions to `get_latest_sensor`, and a draft that only named the tools
  sent a read question ("ngưỡng … đang là bao nhiêu?") to `set_device_config`.
- **The strawberry set keeps a knowledge reply (Ví dụ 6) immediately before the `get_device_config`
  example.** Without a reply in that slot, "Trồng dâu thủy canh trong container có kiểm soát thì ban đêm
  giữ nhiệt độ bao nhiêu?" goes to `get_device_config`. Moving the config example earlier or dropping it
  makes this worse, because the question itself reads like a device question. That reply names no growing
  setting, because the 3B copied an opening "Trong nhà kính, …" into unrelated answers. The routing
  bullet's "Hỏi kiến thức trồng trọt" clause stays in [prompt.ts](src/llm/prompt.ts), but it does not
  hold this case on its own; removing it would still be an unmeasured change to every routing decision.
- **No few-shot example may give a specific disease as its answer.** The 3B reused the strawberry
  example's "thán thư (Colletotrichum spp.)" for gray mold, powdery mildew and bacterial leaf spot, with
  the right `[bệnh]` entry ranked first. Examples that explain causes (the bean set's Ví dụ 6) are fine.
  Keep disease-naming examples out of every set in [fewshot.ts](src/domain/fewshot.ts). When removing a
  strawberry example, keep a reply example directly in front of the config example.
- **With LM Studio, structured output decides `type` first.** LM Studio's grammar emits the only required key before
  the optional ones, so `reasoning` never comes before the decision. Requiring it, which puts it first,
  made the 3B reason knowledge questions onto sensor reads. The schema's `reasoning` description and the
  bean set's Ví dụ 6 (written `reasoning`-first, header "nghĩ ngắn trước") still read as reason-first; both are
  model-facing text left unchanged because editing them is an unmeasured prompt change.

### Profile drives both thresholds and RAG

[src/domain/profiles.ts](src/domain/profiles.ts): a plant profile JSON in
[src/domain/knowledge/](src/domain/knowledge/) has two roles. **Numeric ranges** (`soil_moisture_range`
etc.) → `deriveControlThresholds` + `summarizeRanges` → injected into the system prompt, and are the
reason a strawberry gets 75–80% target moisture instead of the MCP's generic 30% default. **Text
fields** (`care_notes`, `watering`, `diseases`…) are chunked + embedded for RAG. The prompt rule is:
if sources conflict with the numeric optimal ranges, the ranges win. The 3B does not follow it on its
own (kb-temp quotes a study's 15–26°C every run), so general range questions also get the profile
range stated by the server (see Reply notes).

**Adding a plant**: drop `src/domain/knowledge/<plant>.json` (validated by `PlantProfileSchema`) and
set `DEFAULT_PLANT=<plant>`. That runs with no code change, but on a format-only neutral few-shot set
(init logs a warning). For real use also add a per-plant set to `BY_PLANT` in
[src/domain/fewshot.ts](src/domain/fewshot.ts): the 3B copies the examples' advice and actions, so
another plant's set teaches the wrong care (strawberry's "bật đèn" would ruin bean sprouts, which
grow in the dark). Keep the message-before-tool field order in every set.

### Reply notes (server text after the model's reply)

[src/agent/replyNotes.ts](src/agent/replyNotes.ts) builds two deterministic paragraphs that the
orchestrator appends after the model's text, in both chat paths, only to a reply decided at step 0
(before any tool ran this turn): a plain reply, a reply carrying a sensor-read offer (notes go before
the "(Có/Không)" question, and not after a cut-off lead-in), and a repaired reply. Never to a tool
lead-in, a control confirmation, a confirm/cancel reply, a sensor summary, the step-exhausted answer or
the fallback. Both exist because no prompt placement made the 3B do either reliably.

- **Range statement** ("Khoảng tối ưu chung hệ thống áp dụng cho cây …"): added when the question names
  the profile's plant (`name_vi` or an alias), `generalRangeFields` reads it as a general range question
  (temperature, air humidity, soil moisture or light, asking for a value, with no device, setting, time,
  duration, stage, region, disease or limit word), and the reply does not state both profile bounds.
  Unaccented questions ("nhiet do cho dau tay bao nhieu") never fire; it errs toward silence.
- **Sources line** ("Nguồn tham khảo: …"): names the retrieved chunks the reply shares ≥ 3 rare phrase
  bigrams with (in ≤ 3 store chunks, not in the question), at most three: the host for document and
  disease chunks, the inline institutions for profile chunks. Keep the prefix: "Nguồn:" would make
  `hasCitation` pass every line, while today a line passes only by naming a marked source. The
  `toxicity` entry contributes no names, because it holds no pet data and a source would lend authority
  to a pet verdict. The line is chunk-level, not claim-level: a reply that invents a number while
  paraphrasing a chunk still gets that chunk's source.

### RAG pipeline (human-review gate)

Retrieval is a brute-force in-memory cosine store ([src/rag/store.ts](src/rag/store.ts)) — fine for a
few hundred curated chunks, zero native deps. Data gets in three ways, all ingested at init:
1. The plant profile ([src/rag/ingest.ts](src/rag/ingest.ts)) and disease KB
   ([src/rag/ingestDiseases.ts](src/rag/ingestDiseases.ts)) — curated JSON, always loaded.
2. Reviewed source docs from `data/docs/*.jsonl` ([src/rag/ingestDocs.ts](src/rag/ingestDocs.ts)).

The scrape → review → ingest flow is deliberate: `npm run scrape [plant]` writes **raw** records to
`data/staging/<plant>-docs.raw.jsonl`, a **human trims/reviews** them, then copies good records into
`data/docs/`. Nothing scraped touches the store automatically. HTML goes through a self-hosted
Crawl4AI (`docker compose --profile scrape up -d crawl4ai`, needs `CRAWL4AI_API_TOKEN`; falls back to
cheerio when it is down). Sources marked `pdf` in [sources.ts](src/rag/scrape/sources.ts) are
downloaded once into `data/pdf/<plant>/` (committed) and read with opendataloader-pdf, which needs
Java 11+. Both paths fix the degree sign (`30oC`, and the PDF `300C` artifact for `30⁰C`) before staging. Embeddings are cached on disk
([src/rag/embedCache.ts](src/rag/embedCache.ts)) and near-duplicates are dropped
([src/rag/dedupe.ts](src/rag/dedupe.ts)). All sources are Vietnamese, and `bge-m3` handles Vietnamese queries well. Retrieval embeds the current message plus (when a previous user turn exists) `previous + current` in one call, merges hits by max score, drops hits more than `RAG_REL_MARGIN` (default 0.15) below the best (bge-m3 scores are compressed on a single-topic corpus, so the margin only trims the tail when one hit stands out; a few queries return 2–3 chunks), then picks the final top-K (`RAG_TOP_K`, default 4) with MMR (`RAG_MMR_LAMBDA`, default 0.7; 1 = plain top-K). `RAG_MIN_SCORE` (default 0) is the absolute cosine floor — calibrate it from the score distribution `npm run eval` prints; BM25 + reciprocal rank fusion is on by default (`RAG_HYBRID=0` = dense only). An embed failure at query time degrades to no RAG context for that turn. The embed cache is keyed by sha256 and pruned to the entries of the current build. The shared builder is `ingestAll`
([src/rag/buildStore.ts](src/rag/buildStore.ts)), used by both init and the runtime
`POST /api/setup/rag/rebuild` (edit a profile / drop docs into `data/docs/`, then rebuild — no restart).

### LLM provider abstraction

[src/llm/index.ts](src/llm/index.ts) `OpenAICompatEngine` is a single OpenAI-SDK-backed engine that
serves LM Studio, Ollama, Gemini (OpenAI-compat layer), and any OpenAI-compatible server.
[src/llm/providers.ts](src/llm/providers.ts) `PROVIDERS` only carries per-provider presets (default
base URL, whether an API key is required, display copy). It relies on `response_format: json_schema`
for structured decisions — providers must support it, including string `pattern` (the `message`
allow-list). LM Studio accepted the plan's pattern string in a live check; the shipped `MESSAGE_PATTERN`
additionally excludes the raw quote and is confirmed by the first live eval call. Gemini, Ollama and the
`openai-compat` preset (vLLM, LiteLLM, OpenAI) are unverified: with a key or server, confirm once that
its OpenAI-compatible layer accepts the `pattern` keyword, since a rejected schema fails every chat;
drop `pattern` for that provider if it does not. `LlmEngine` also has streaming twins
(`completeStream`/`completeJsonStream`, `stream: true` + optional `AbortSignal`) used only by the
SSE path; a provider that buffers structured output despite `stream: true` degrades gracefully to
one big token frame. `maxTokens` caps a call: the orchestrator passes `LLM_DECISION_MAX_TOKENS`
(default 400, 0 = off; the longest legitimate decision measured is 237 tokens) to decision calls only,
and a capped decision fails to parse and takes the existing retry-then-fallback path. `completeJson`'s
`onLogprobs` is for the eval; the chat path never requests log-probabilities.

### HTTP surface

[src/http/server.ts](src/http/server.ts) wires CORS (`@fastify/cors`, reflective origin — browser
chat apps POST from other origins), Swagger UI at `/docs`, then registers setup + chat routes.
Endpoints: `POST /chat/stream` (SSE) ([routes.chat.ts](src/http/routes.chat.ts)), the
OpenAI-compatible `POST /v1/chat/completions` + `GET /v1/models`
([routes.openai.ts](src/http/routes.openai.ts)) — **stateful**: keys the persistent `SessionStore` on
`(body.user ?? 'openai', body.session_id)`, minting a `uuidv4` when `session_id` is absent and returning
it via the `X-Session-Id` response header (a brand-new session is seeded from the caller's `messages[]`,
so legacy full-history clients still work; control confirmations live server-side — a later "có"/"không"
runs them, no `tool_calls` echo needed) — the `/setup` UI + `/api/setup/*`
([routes.setup.ts](src/http/routes.setup.ts)), `GET /health`. `POST /api/setup/rag/rebuild`
re-ingests the RAG store at runtime and hot-swaps store+profile into the live orchestrator
(synchronous; **build-then-swap** — a failed ingest keeps the old store; MCP/LLM/sessions untouched;
503 not_configured / 409 busy|rag_disabled / 502 embed_failed).
`GET /lab` is the RAG Lab demo page ([src/lab/](src/lab/), [routes.lab.ts](src/http/routes.lab.ts)): it chunks the
reviewed docs with fixed-size / recursive / semantic / structure chunking (two side by side), runs the production
`retrieve` with its `onTrace` callback to show each candidate's dense/BM25/RRF scores and the step (min score, margin,
MMR, top-K) that kept or dropped it, and streams the same LLM's answer without and with the retrieved chunks. Each
chunking config gets its own in-memory store; the lab reuses `data/cache/embeddings.jsonl` read-only and writes new
vectors to `data/cache/lab-embeddings.jsonl`, because a production build prunes its cache to the keys it used.
Before config completes, the chat endpoints return **503 `{error:"not_configured"}`**. Validation uses Zod DTOs
([src/http/dto.ts](src/http/dto.ts)) with `attachValidation: true` so failures return the
`{error:"invalid_request", details}` envelope rather than Fastify's default.

`POST /chat/stream` is the streaming chat endpoint (body `{userId, sessionId, message}`): the reply
arrives as SSE frames (`token`/`tool_status`/`reset`/`done`/`error` — contract documented on the
route's Swagger description). It rides `Orchestrator.handleChatStream`, which shares one event-generator core with
the buffered path; the decision JSON is scanned incrementally
([src/agent/streamParser.ts](src/agent/streamParser.ts)) so only the `message` field streams out —
`reasoning` and tool calls never reach the wire, and no token is emitted before the decision `type`
is known. The buffered path (`Orchestrator.handleChat`, used by non-stream `/v1/chat/completions`)
still uses the non-streaming LLM calls (provider behavior unchanged). A reply that gets reply notes
ends with one more `token` frame carrying them (no `reset`), so streamed and buffered text match.
Pre-stream failures (400/503) stay plain JSON; smoke-test streaming with
`curl -N -X POST localhost:8787/chat/stream -H 'content-type: application/json' -d '{"userId":"u1","sessionId":"s1","message":"..."}'`.

### LangChain implementations (branch `langchain`)

Each of the four AI layers has a native and a LangChain implementation, chosen per layer by env
(`AI_IMPL_LLM`, `AI_IMPL_MCP`, `AI_IMPL_RAG`, `AI_IMPL_AGENT`; `AI_IMPL` sets all four, a layer variable
wins; values `native` (default) | `langchain`, anything else fails at startup). With nothing set the
server behaves exactly like `main`. The choice is made only in [src/setup/impl.ts](src/setup/impl.ts)
(`createEngine`/`createMcp`/`createRetriever`/`createAgent`), used by init and by `npm run eval`;
`GET /health` and the startup log show the active combination. Design and rationale:
[docs/superpowers/specs/2026-12-01-langchain-branch-design.md](docs/superpowers/specs/2026-12-01-langchain-branch-design.md);
measurements: [docs/langchain-comparison.md](docs/langchain-comparison.md).

| Layer | Native | LangChain |
|---|---|---|
| LLM | `OpenAICompatEngine` | [src/llm/langchain.ts](src/llm/langchain.ts) `LangChainEngine` (`ChatOpenAI`, `OpenAIEmbeddings`) |
| MCP | `PlantMcpClient` | [src/mcp/langchain.ts](src/mcp/langchain.ts) `LangChainMcpGateway` (`MultiServerMCPClient`) |
| RAG | `NativeRetriever` → `retrieve` | [src/rag/langchainRetriever.ts](src/rag/langchainRetriever.ts) `LangChainRetriever` (`MemoryVectorStore`, `EnsembleRetriever`, own BM25 retriever) |
| Agent | `Orchestrator` | [src/agent/graph.ts](src/agent/graph.ts) `GraphOrchestrator` (LangGraph `StateGraph`) |

- The agent seam is `ChatAgent` ([src/agent/types.ts](src/agent/types.ts)); retrieval is the
  `KnowledgeRetriever` dependency ([src/rag/retriever.ts](src/rag/retriever.ts)). Rules both agents
  must share (decision parsing, repair, foreign-script check, `emitRemainder`, MCP read calls) live in
  [src/agent/shared.ts](src/agent/shared.ts) — change them there, never in one implementation.
- `LangChainEngine` passes the raw `response_format` per call, never `withStructuredOutput`, so the
  `MESSAGE_PATTERN` reaches LM Studio untouched; embeddings use `stripNewLines: false` and
  `encodingFormat: 'float'` so query vectors match the embed cache. Both models use `maxRetries: 2`, the
  OpenAI SDK default native relies on. `OpenAIEmbeddings` keeps the response order instead of re-sorting by
  `index` like native, and batches requests at 512 inputs.
- `LangChainRetriever` deliberately lacks the native margin cut, BM25 rescue, previous-turn query
  variant, MMR after RRF and trace — that gap is what the eval comparison measures. Its BM25 side wraps
  `Bm25Index`: `@langchain/community` (home of `BM25Retriever`) is deprecated and its non-optional
  `stagehand` peer needs `openai@^4`; forcing it with `legacy-peer-deps` makes npm drop `vite`.
  Other intentional retrieval gaps: `prevQuery` is ignored (one query embedding); there is no
  `relMargin` and no BM25 rescue; MMR is not applied when hybrid is on (the default; it only runs for
  dense-only retrieval); `EnsembleRetriever` merges chunks with identical text into one. `minScore` is
  applied like native (floor first, then top-K, from a `topK * 3` candidate pool).
- `LangChainMcpGateway` reads `listTools` from the adapter's underlying client (the adapter's tools drop
  `inputSchema`) and resets the adapter after any failure. Like `PlantMcpClient`, it resends a call once
  when the MCP answered 404 "Session not found"; the adapter wraps that status deep in `cause`.
- `GraphOrchestrator` keeps pending actions and history in `SessionStore`, not in a LangGraph
  checkpointer, and does not use `interrupt()`: a checkpointer would hold a second copy of session state
  without the disk persistence, TTL and OpenAI-facade seeding `SessionStore` has. Stream events leave the
  graph through `config.writer` (`streamMode: 'custom'`).
- Tests run both implementations of each layer (`describe.each` over `native`/`langchain`).
- LangChain packages are pinned exactly; never enable LangSmith tracing env vars.

## Testing conventions

Tests run with **no external services** because the app is built around DI seams: `LlmEngine`,
`McpGateway` ([src/mcp/client.ts](src/mcp/client.ts)), and `SetupDeps`
([src/setup/init.ts](src/setup/init.ts)) are all interfaces with production impls and test fakes.
When adding a feature that touches the LLM, MCP, or the init pipeline, thread it through the existing
interface rather than newing up a concrete class, so it stays fakeable. `npm run eval` (needs a live
LLM) is a separate accuracy measurement, not part of `npm test`. It grades the text users see (`reply`
= model message + reply notes) and reports the model's own text beside it (`modelReply`,
`groundingModel`, "model text alone" in the summary), so a grounding gain from the notes is not read as
a better model. It records the type-token margin Δ = log p(reply) − log p(tool) per case (`typeMargin`)
and lists |Δ| < 1 as `nearTies`. [run.ts](src/eval/run.ts) mirrors the step-0 notes rule by hand; it
also notes the rare truncated or foreign-script reply that production would regenerate first.
