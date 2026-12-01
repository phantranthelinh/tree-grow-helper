# Nhánh `langchain`: thay từng lớp của ai-server bằng LangChain, có công tắc chọn bản

Trạng thái: Linh chọn phương án A và duyệt bản thiết kế (2026-12-01).

## Ý định

Linh muốn một nhánh riêng viết lại phần AI bằng LangChain JS, còn `main` giữ nguyên. Ba mục đích, theo lời Linh:

1. **Học** LangChain trên chính dự án này.
2. **So sánh** với bản tự viết: cùng dữ liệu, cùng model, cùng eval.
3. **Có thể merge vào `main`** về sau.

Mục đích 3 đặt ra điều kiện: bản LangChain chỉ được merge nếu không làm chất lượng tụt và không phá quy tắc an toàn.
Mục đích 2 cần một cách chạy hai bản trên cùng một build để so sánh công bằng.

## Mục tiêu

- Thay 4 lớp bằng LangChain, mỗi lớp nằm sau interface/DI seam đã có:
  1. Gọi LLM: `LlmEngine` → `LangChainEngine` (`ChatOpenAI` + `OpenAIEmbeddings` của `@langchain/openai`).
  2. MCP: `McpGateway` → `LangChainMcpGateway` (`MultiServerMCPClient` của `@langchain/mcp-adapters`).
  3. Retrieval: hàm `retrieve` → một retriever dựng từ thành phần LangChain (xem mục Retrieval).
  4. Vòng lặp agent: `Orchestrator` → `GraphOrchestrator` dựng bằng LangGraph `StateGraph`.
- Công tắc chọn bản theo từng lớp qua biến môi trường, mặc định `native` (xem mục Công tắc). Không đặt gì thì nhánh
  chạy y hệt `main`.
- `npm run eval` chạy được với bất kỳ tổ hợp công tắc nào, để đo từng lớp LangChain so với bản tự viết.
- Bộ test hiện có chạy cho cả hai bản ở những lớp có hai bản (xem mục Test).

## Không làm

- Không dùng native tool calling / `createReactAgent` (phương án B). Có thể là một thử nghiệm sau, không thuộc lần này.
- Không sửa prompt, few-shot, schema quyết định (`decision.ts`, `MESSAGE_PATTERN`), reply notes, text tiếng Việt.
  Giữ nguyên để phép so sánh chỉ đo khác biệt do LangChain gây ra.
- Không port trang `/lab` sang LangChain: `/lab` tiếp tục dùng `retrieve` tự viết và trace của nó.
- Không đổi pipeline scrape, ingest, embed cache, dedupe. Retriever LangChain dùng lại store đã dựng bởi `ingestAll`.
- Không bật LangSmith hay gửi trace ra ngoài. LangChain chỉ gửi khi có biến `LANGSMITH_TRACING`; nhánh không đặt nó.
- Không đổi gì trên `main`.

## Phản mục tiêu (làm xong mà dính một điều này là hỏng)

- Một tool CONTROL chạy mà người dùng chưa xác nhận "có", ở bất kỳ tổ hợp công tắc nào.
- Hợp đồng HTTP/SSE thay đổi: frame `token`/`tool_status`/`reset`/`done`/`error`, header `X-Session-Id`, envelope lỗi
  503/400, OpenAI facade.
- `reasoning` hay JSON tool call lọt ra wire khi stream.
- Chế độ `native` hành xử khác `main`.
- Phiên chat (lịch sử + pending) mất khi restart, hoặc hết hạn khác với TTL hiện tại.

## Ràng buộc

- Model local nhỏ (mặc định gemma-4-e4b, có thể qwen 3B) qua LM Studio. Không model lớn, không cloud.
- Quyết định mỗi lượt vẫn là JSON theo `AGENT_DECISION_JSON_SCHEMA`, gửi qua `response_format: json_schema` có
  `pattern`. LangChain phải truyền schema này nguyên vẹn. Nếu nó tự chuyển đổi schema và làm rơi `pattern`, model sẽ
  lại trôi sang chữ Nga/Trung.
- ESM, chạy thẳng bằng `tsx`, `moduleResolution` kiểu bundler. Zod 4 đã có trong dự án; LangGraph chấp nhận
  `zod ^4.2`.
- Phiên bản npm hiện tại (2026-12-01): `@langchain/core` 1.5.1, `@langchain/openai` 1.8.5, `@langchain/langgraph`
  1.7.5, `@langchain/mcp-adapters` 2.0.3, `@langchain/community` 1.1.29, `@langchain/classic` 1.0.62. Ghim phiên bản
  chính xác trong `package.json` (không dùng `^`), vì API LangChain JS đổi nhanh.
- Test không được cần dịch vụ ngoài (giữ quy ước DI hiện có).

## Các phương án đã cân nhắc

- **A. Thay từng lớp sau interface có sẵn, có công tắc chọn bản (đã chọn).** Mỗi bước học một phần của LangChain, đo
  được từng bước, merge an toàn vì bản tự viết vẫn còn. Đổi lại: code tạm thời có hai bản, và quyết định bằng JSON
  không phải "kiểu LangChain" chuẩn.
- **B. Viết lại kiểu LangChain chuẩn (`createReactAgent`, native tool calling).** Học đúng kiểu tài liệu, nhưng model
  nhỏ gọi tool native kém, bỏ toàn bộ tinh chỉnh prompt. Khả năng cao eval tụt, không merge được.
- **C. Như A nhưng không có công tắc.** Ít code hơn, nhưng so sánh phải checkout qua lại, và merge thì mất bản cũ.

Linh chọn A vì nó phục vụ đủ ba mục đích.

## Thiết kế

### Công tắc

Bốn biến môi trường, mỗi biến nhận `native` (mặc định) hoặc `langchain`:

| Biến | Lớp |
|---|---|
| `AI_IMPL_LLM` | `LlmEngine` |
| `AI_IMPL_MCP` | `McpGateway` |
| `AI_IMPL_RAG` | retrieval |
| `AI_IMPL_AGENT` | vòng lặp agent |

Thêm `AI_IMPL` đặt cả bốn một lúc; biến theo lớp thắng `AI_IMPL`. Đọc trong `src/config.ts` (nhóm `impl`), giá trị lạ
thì lỗi khi khởi động. Các lớp độc lập: ví dụ `AI_IMPL_AGENT=langchain` với LLM `native` là tổ hợp hợp lệ.

Chọn bản ở đúng một chỗ: `defaultSetupDeps()` trong `src/setup/init.ts` (engine, MCP) và chỗ dựng orchestrator trong
`runInitPipeline`. Retriever được truyền vào orchestrator như một dependency (xem dưới). Log khởi động in tổ hợp đang
dùng, ví dụ `[setup] impl llm=langchain mcp=native rag=native agent=langchain`. `GET /health` trả thêm trường
`impl` (cùng nội dung) để biết server đang chạy bản nào.

### Interface chung cho agent

Rút giao diện công khai của `Orchestrator` thành interface `ChatAgent` (file mới `src/agent/types.ts`): `handleChat`,
`handleChatStream`, `confirm`, `withSessions`, `withRag`, `engine`, `sessions`. Dời các type `ChatResult`,
`ChatStreamEvent`, `PendingActionView` sang đó. `AppState`, các route và `rebuildRag` dùng `ChatAgent` thay vì class
`Orchestrator`. Bản native chỉ thêm `implements ChatAgent`; hành vi không đổi.

Phần dùng chung giữa hai bản (hàm thuần trong `orchestrator.ts`: `isTruncatedReply`, `hasForeignScript`,
`replyTextOf`, `emitRemainder`, `parseDecision`, các hằng câu trả lời dự phòng, `callReadTool`, `sanitizeToolArgs`,
`remember`) được tách ra module dùng chung (`src/agent/shared.ts`), để hai bản không lệch nhau ở các quy tắc đã đo.

### Lớp 1: LLM (`src/llm/langchain.ts`)

`LangChainEngine implements LlmEngine`, cùng `EngineOptions`.

- Chat: `ChatOpenAI` với `configuration.baseURL`, `apiKey`, `model`, ép dùng Chat Completions (không dùng Responses
  API, LM Studio không hỗ trợ đầy đủ).
- `completeJson` / `completeJsonStream`: gửi `response_format: { type: 'json_schema', json_schema: { name, schema,
  strict } }` giống hệt `OpenAICompatEngine`, bằng cách truyền tham số gọi (call options / `withConfig`), **không** dùng
  `withStructuredOutput` nếu nó chuyển đổi schema. Trả chuỗi JSON thô; orchestrator tự parse như hiện tại.
- `maxTokens`, `temperature`, `signal` map sang tham số tương ứng của LangChain. `maxTokens` 0/không đặt thì không gửi.
- `onLogprobs`: bật `logprobs` + `topLogprobs: 5`, đọc từ `response_metadata`, đổi sang `TokenLogprob[]`.
- Streaming: `.stream()` của LangChain, yield `chunk.content` dạng chuỗi.
- Embed: `OpenAIEmbeddings` với cùng `baseURL` và `embedModel`. Tắt phần tự chia token bằng tiktoken
  (`checkEmbeddingCtxLength: false` hoặc tương đương), vì nó gửi mảng token id mà LM Studio không nhận. Đặt
  `stripNewLines: false`: mặc định nó thay xuống dòng bằng dấu cách, nên vector sẽ không khớp với vector trong embed
  cache (cache được dựng bằng văn bản giữ nguyên xuống dòng).

Tiêu chí xong: `tests/llm-engine.test.ts` và `tests/llm-embed.test.ts` (đang dựng server HTTP giả) chạy cho cả hai
engine và cùng kiểm request gửi đi: `max_tokens`, `response_format` còn nguyên `pattern`, `logprobs`.

### Lớp 2: MCP (`src/mcp/langchain.ts`)

`LangChainMcpGateway implements McpGateway`, dựng `MultiServerMCPClient` với một server Streamable HTTP tại URL MCP.

- `listTools()` trả `McpTool[]` (tên, mô tả, `inputSchema` JSON) như bản native, vì prompt và `sanitizeArgs` đọc các
  trường này. Nếu adapter chỉ đưa ra `StructuredTool` mà không giữ JSON schema gốc, lấy danh sách tool qua client MCP
  bên dưới của adapter.
- `callTool()` trả `McpToolResult` với `text`, `isError` đúng nghĩa như bản native: tool báo lỗi thì `isError: true`
  và `text` là nội dung lỗi (không ném exception), lỗi kết nối hay route thì ném lỗi để `describeMcpError` phân loại như
  cũ.
- Có `close()` như `PlantMcpClient` để `probe.ts` dọn kết nối.

Tiêu chí xong: test hợp đồng `McpGateway` chạy cho cả hai bản với một MCP server giả trong tiến trình (SDK MCP đã có
sẵn server class), kiểm tra `listTools`, `callTool` thành công, tool báo lỗi, tool không tồn tại.

### Lớp 3: Retrieval (`src/rag/langchainRetriever.ts`)

Đưa retrieval thành dependency của orchestrator: kiểu `Retrieve = (query, opts) => Promise<RetrievedContext>`. Bản
native bọc hàm `retrieve` hiện có. Bản LangChain dựng từ thành phần LangChain:

- Dense: `MemoryVectorStore` (`@langchain/classic`), nạp bằng `addVectors` từ các record của `InMemoryVectorStore` đã
  dựng (không embed lại, dùng đúng vector trong cache).
- Lexical: `BM25Retriever` (`@langchain/community`) trên cùng các chunk.
- Gộp: `EnsembleRetriever` (RRF) khi `RAG_HYBRID` bật; tắt thì chỉ dense.
- MMR: `maxMarginalRelevanceSearch` của `MemoryVectorStore` với `RAG_MMR_LAMBDA`, khi chạy dense-only.
- `RAG_TOP_K`, `RAG_MIN_SCORE` áp dụng như cũ.
- Đổi `Document` LangChain về `RetrievedChunk` (`id`, `text`, `score`, `field`, `category`, `source` từ metadata), và
  dùng `formatContextText` có sẵn để ghép khối tri thức.

Cấu hình thành phần LangChain cho tiếng Việt thì **được**, vì phép so sánh cần đo cách LangChain làm retrieval, không
đo bộ tách từ mặc định thiên về tiếng Anh (quyết định của Claude, xem mục Các quyết định do Claude đưa ra):

- `BM25Retriever` mặc định chỉ tách theo khoảng trắng, giữ dấu câu dính vào từ, so khớp chuỗi con phân biệt hoa thường,
  đếm độ dài tài liệu bằng `\w+` ASCII, và luôn trả đủ `k` tài liệu kể cả tài liệu 0 điểm (những tài liệu này vẫn được
  cộng điểm RRF trong `EnsembleRetriever`). Bản LangChain truyền `tokenize` của `src/rag/lexical.ts` vào
  `preprocessFunc` (hoặc cơ chế tương đương ở phiên bản ghim), và bỏ các kết quả BM25 0 điểm trước khi gộp. Nếu
  `BM25Retriever` không cho cấu hình đủ để sửa phần so khớp chuỗi con hay độ dài tài liệu, ghi lại giới hạn đó trong
  ghi chú so sánh thay vì viết BM25 riêng.
- `score` của mỗi `RetrievedChunk` luôn là cosine giữa vector câu hỏi và vector đã lưu của chunk, kể cả chunk chỉ đến từ
  BM25 (`EnsembleRetriever` không trả điểm). Vector câu hỏi được embed một lần mỗi lượt và dùng lại cho phần dense.
  `RAG_MIN_SCORE` lọc trên cosine này như bản native. Lượt "ungated" của eval (recall, điểm trung bình) gọi retriever
  LangChain với `minScore` 0.

Phần bản tự viết có mà LangChain không có sẵn, cố ý **không** tự viết thêm cho bản LangChain: cắt theo
`RAG_REL_MARGIN` kèm "cứu" chunk theo BM25, truy vấn thêm biến thể "câu trước + câu này", MMR chạy sau RRF, trace.
Chính chênh lệch này là thứ eval đo được ("retriever LangChain có sẵn so với retriever tự tinh chỉnh"). Nếu eval cho
thấy chênh lệch đáng kể, đó là kết luận của phép so sánh, không phải lỗi cần sửa trong lần này.

`withRag` của cả hai bản nhận store mới và dựng lại retriever tương ứng. Rebuild RAG lúc chạy vẫn là build-then-swap.

### Lớp 4: Vòng lặp agent (`src/agent/graph.ts`)

`GraphOrchestrator implements ChatAgent`, dựng một `StateGraph` của LangGraph. Hành vi phải trùng bản native ở mọi
nhánh mà `tests/orchestrator.test.ts` và `tests/orchestrator.stream.test.ts` kiểm.

Node và cạnh:

```
START → resolvePending ─┬─ (có/không cho pending) → END
                        └─ (không pending / câu khác) → retrieve → decide
decide ─┬─ reply / reply kèm đề nghị đọc cảm biến / reply hỏng cần sửa → END
        ├─ tool CONTROL → tạo pending, hỏi xác nhận → END
        ├─ tool READ → callTool ─┬─ lỗi route → END
        │                        └─ ok → decide (step + 1)
        └─ hết MAX_TOOL_STEPS → exhausted → END
```

- State: `userId`, `sessionId`, `question`, `messages`, `ragChunks`, `step`, `finalReply`, `pendingView`, `mode`
  (`buffered`/`stream`). Lịch sử và pending vẫn nằm trong `SessionStore` (đọc ở `resolvePending`/`retrieve`, ghi ở
  cuối lượt), **không** dùng checkpointer của LangGraph.
- Xác nhận lệnh điều khiển giữ cơ chế hiện tại (pending trong `SessionStore`, lượt sau "có"/"không" qua
  `detectConfirmation`), **không** dùng `interrupt()`. Lý do: `interrupt()` cần checkpointer giữ một bản sao trạng thái
  phiên thứ hai. Bản sao đó không lưu đĩa, không có TTL như `SessionStore`, và không khớp với OpenAI facade
  (`withSessions` gieo phiên từ `messages[]`). Ghi chú cách làm bằng `interrupt()` trong code (comment) để học, nhưng
  không chạy.
- Streaming: node gọi `engine.completeJsonStream` / `completeStream` và đẩy `ChatStreamEvent` ra bằng `config.writer`
  (`streamMode: 'custom'`). `handleChatStream` chạy `graph.stream(..., { streamMode: 'custom', signal })` và yield
  thẳng các event đó. `handleChat` chạy cùng graph ở `mode: 'buffered'` (gọi LLM không stream, như bản native) và lấy
  event `done`. Logic quét JSON (`JsonStringFieldStreamer`, cổng `type`, `reset`, `emitRemainder`) dùng chung với bản
  native.
- `MAX_TOOL_STEPS` là giới hạn vòng `decide ↔ callTool`, không dùng `recursionLimit` của LangGraph làm giới hạn nghiệp
  vụ (chỉ đặt nó đủ lớn để không cắt sớm).
- Lỗi và abort: lỗi lan ra ngoài như bản native (không có event lỗi từ agent), lượt lỗi/abort không được ghi vào lịch
  sử.

### Eval (`src/eval/run.ts`)

Eval hiện gọi thẳng `OpenAICompatEngine` và `retrieve`, không chạy orchestrator. Đổi để nó dựng engine và retriever
theo công tắc (`AI_IMPL_LLM`, `AI_IMPL_RAG`), và ghi tổ hợp công tắc vào báo cáo JSON + dòng tóm tắt. `AI_IMPL_AGENT`
và `AI_IMPL_MCP` không ảnh hưởng eval. Vòng lặp agent được so sánh bằng bộ test, không bằng eval.

### Test

- Test của orchestrator chạy cho cả hai bản bằng `describe.each(['native', 'langchain'])` qua một factory
  `createAgent(impl, deps)`. Một test chỉ đúng cho một bản thì ghi rõ lý do bằng comment.
- Test engine và MCP chạy cho cả hai bản như mô tả ở mỗi lớp.
- Retriever LangChain có test riêng (đổi `Document` → `RetrievedChunk`, hybrid bật/tắt, top-K, min score). Không đòi
  nó cho cùng kết quả với `retrieve` native.
- Test HTTP (`http.test.ts`, `http.stream.test.ts`, `openai.http.test.ts`) chạy ít nhất một lần với
  `GraphOrchestrator` để chứng minh hợp đồng HTTP/SSE không đổi.
- `npm test` và `npm run typecheck` phải xanh. Không cần dịch vụ ngoài.

### Thứ tự làm và tiêu chí merge

Làm theo thứ tự, mỗi bước là một hoặc vài commit trên nhánh `langchain`, test xanh sau mỗi bước:

0. `ChatAgent`, module dùng chung, công tắc (chưa có bản LangChain nào, mọi thứ vẫn `native`).
1. Lớp LLM → chạy eval `AI_IMPL_LLM=langchain`, so với `native`.
2. Lớp MCP.
3. Lớp retrieval → chạy eval `AI_IMPL_RAG=langchain`, so với `native`.
4. Lớp agent.
5. Cập nhật `CLAUDE.md` (mục công tắc, các lớp LangChain), và một ghi chú so sánh
   (`docs/langchain-comparison.md`): số eval từng tổ hợp, số dòng code từng bản, điều học được, đề xuất lớp nào nên
   giữ khi merge.

Eval live cần LM Studio đang chạy với model mặc định. Linh chạy (hoặc cho phép chạy) ở bước 1 và 3. Nếu không có LLM
live lúc làm, ghi lệnh cần chạy vào ghi chú so sánh và để trống số liệu.

Cách đo (Linh chọn): chỉ giá đỗ (`DEFAULT_PLANT=bean-sprout`), chỉ gemma-4-e4b, mỗi tổ hợp chạy eval **3 lần** và so
**trung bình**. Mỗi bước đo gồm 3 lần `native` và 3 lần `langchain` cho lớp đó (các lớp khác giữ `native`), tổng cộng
khoảng 12 lần chạy cho bước 1 và 3. Ghi chú so sánh có một bảng mỗi bước: từng lần chạy, trung bình, chênh lệch.

Tiêu chí để một lớp LangChain được đề xuất merge: test xanh; trung bình tool accuracy và grounding của bản LangChain
thấp hơn bản `native` **không quá 1 case** (tính trên số case của từng chỉ số); không vi phạm phản mục tiêu nào. Lớp không đạt vẫn ở lại nhánh, công tắc giữ `native` cho lớp
đó. Quyết định merge là của Linh.

## Các quyết định do Claude đưa ra (Linh chưa duyệt riêng)

- Công tắc theo từng lớp (`AI_IMPL_*`) thay vì một công tắc chung, để đo từng lớp riêng.
- Giữ cơ chế xác nhận bằng `SessionStore`, không dùng `interrupt()` + checkpointer của LangGraph.
- Cho phép cấu hình BM25/embedding của LangChain cho tiếng Việt; không cho viết lại logic retrieval riêng.
- `score` khi hybrid là cosine tính từ vector đã lưu.
- Nhánh `langchain` được tạo từ `main` (commit `fed83dd`) trong một thư mục worktree riêng, để hai file deck
  đang sửa dở trên `main` không bị đụng tới.

## Để lại cho người làm

- Tên file, tên hàm cụ thể ngoài những tên đã nêu.
- Cách chính xác để `ChatOpenAI` truyền `response_format` thô (call options, `withConfig`, hay `modelKwargs`), miễn là
  test request cho thấy `pattern` còn nguyên.
- Cách lấy JSON schema gốc của tool từ `@langchain/mcp-adapters`.
- Cách tổ chức test chạy cho hai bản (factory, `describe.each`, helper chung).
- Nếu một API LangChain nêu ở đây đã đổi tên hoặc chỗ import ở phiên bản ghim, dùng tên mới và ghi chú lại.
