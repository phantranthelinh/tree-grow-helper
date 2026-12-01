# So sánh bản tự viết và bản LangChain

Nhánh `langchain` có hai bản cho mỗi lớp AI, chọn bằng công tắc `AI_IMPL_*` (xem `CLAUDE.md`, mục "LangChain
implementations"). Ghi chú này gom số đo, chi phí và điều học được, để quyết định lớp nào nên merge vào `main`.
Thiết kế: `docs/superpowers/specs/2026-12-01-langchain-branch-design.md`.

## Cách đo

- Cây giá đỗ, model gemma-4-e4b trên LM Studio, embed `text-embedding-bge-m3`.
- Mỗi tổ hợp chạy `npm run eval` 3 lần, so trung bình. Chỉ đổi một lớp mỗi lần, các lớp khác giữ `native`.
- Lớp LangChain đạt khi: `npm test` xanh, trung bình tool accuracy và grounding thấp hơn `native` không quá 1 case,
  và không vi phạm điều nào trong mục "Phản mục tiêu" của bản thiết kế.
- Lớp MCP và agent không ảnh hưởng eval (eval không gọi MCP, không chạy orchestrator). Hai lớp này được so bằng bộ
  test chạy cho cả hai bản.

Lệnh (PowerShell):

```powershell
$env:DEFAULT_PLANT='bean-sprout'
# Lớp LLM
$env:AI_IMPL_LLM='native';    npm run eval; npm run eval; npm run eval
$env:AI_IMPL_LLM='langchain'; npm run eval; npm run eval; npm run eval
Remove-Item Env:AI_IMPL_LLM
# Lớp retrieval
$env:AI_IMPL_RAG='native';    npm run eval; npm run eval; npm run eval
$env:AI_IMPL_RAG='langchain'; npm run eval; npm run eval; npm run eval
Remove-Item Env:AI_IMPL_RAG
```

Mỗi báo cáo trong `data/eval/` có trường `impl`, nên đọc lại được tổ hợp của từng lần chạy.

## Kết quả

Chưa chạy: cần LM Studio đang chạy. Điền bảng sau khi chạy 12 lần ở trên.

### Lớp LLM (`AI_IMPL_LLM`)

| | Lần 1 | Lần 2 | Lần 3 | Trung bình | Δ so với native |
|---|---|---|---|---|---|
| Tool accuracy, native | | | | | — |
| Tool accuracy, langchain | | | | | |
| Grounding, native | | | | | — |
| Grounding, langchain | | | | | |

Dự đoán: gần như bằng nhau. Bản LangChain gửi cùng request (cùng `response_format` có `pattern`, cùng nhiệt độ, cùng
giới hạn token), chỉ thêm `"stream": false` ở lời gọi không stream. Chênh lệch, nếu có, chủ yếu là nhiễu giữa các lần
chạy.

### Lớp retrieval (`AI_IMPL_RAG`)

| | Lần 1 | Lần 2 | Lần 3 | Trung bình | Δ so với native |
|---|---|---|---|---|---|
| Tool accuracy, native | | | | | — |
| Tool accuracy, langchain | | | | | |
| Grounding, native | | | | | — |
| Grounding, langchain | | | | | |
| Recall (ungated), native | | | | | — |
| Recall (ungated), langchain | | | | | |

Đây là lớp có khác biệt thật. Bản LangChain không có: cắt theo `RAG_REL_MARGIN`, "cứu" chunk theo BM25, truy vấn thêm
biến thể "câu trước + câu này", MMR sau RRF. `EnsembleRetriever` còn gộp các chunk trùng nội dung thành một.

## Chi phí

### Số dòng code

| Lớp | Tự viết | LangChain | Ghi chú |
|---|---|---|---|
| LLM | `src/llm/index.ts` 171 (gồm cả interface `LlmEngine`) | `src/llm/langchain.ts` 126 | |
| MCP | `src/mcp/client.ts` 71 (gồm cả interface) | `src/mcp/langchain.ts` 85 | |
| Retrieval | `src/rag/retrieve.ts` 276 (gồm trace cho `/lab`) | `src/rag/langchainRetriever.ts` 176 | bản LangChain thiếu margin, rescue, biến thể câu trước, trace |
| Agent | `src/agent/orchestrator.ts` 311 | `src/agent/graph.ts` 402 | cả hai dùng chung `src/agent/shared.ts` 343 |

LangChain không làm code ngắn đi đáng kể ở đây: phần lớn logic là quy tắc riêng cho model nhỏ, và quy tắc đó dù viết ở
bản nào cũng phải có.

### Dependency

- Thêm 5 gói, ghim đúng phiên bản: `@langchain/core` 1.5.1, `@langchain/openai` 1.8.5, `@langchain/langgraph` 1.7.5,
  `@langchain/mcp-adapters` 2.0.3, `@langchain/classic` 1.0.62.
- Không dùng `@langchain/community` (nơi có `BM25Retriever`). Bản 1.1.29 đã bị deprecate, và nó khai báo peer
  `@browserbasehq/stagehand` không tùy chọn, cần `openai@^4`, xung đột với `openai@6` của dự án. Ép bằng
  `legacy-peer-deps` thì npm gỡ luôn `vite`, nên Vitest không chạy được. BM25 phía LangChain vì vậy là một
  `BaseRetriever` tự viết, bọc `Bm25Index` của dự án.
- `@langchain/mcp-adapters` dùng một SDK MCP mới hơn (`@modelcontextprotocol/client`) bên cạnh SDK dự án đang dùng.

## Điều học được theo từng lớp

### LLM

- `withStructuredOutput` tiện nhưng tự chuyển đổi schema. Với model nhỏ cần `pattern` trong grammar, phải truyền
  `response_format` thô qua tham số gọi.
- Nhiệt độ, `maxTokens`, `logprobs` là tham số khởi tạo của `ChatOpenAI`, nên bản LangChain dựng một instance mỗi
  lời gọi.
- `OpenAIEmbeddings` mặc định thay xuống dòng bằng dấu cách (`stripNewLines`), làm vector lệch với cache. Phải tắt.

### MCP

- Tool của adapter (`StructuredTool`) làm mất `inputSchema` JSON gốc mà prompt và `sanitizeArgs` cần. Bản LangChain lấy
  danh sách tool từ client MCP bên dưới của adapter.
- Lỗi do tool báo về chỉ trả về dưới dạng `ToolMessage` có `status: 'error'` khi gọi tool kèm id của tool call. Gọi không
  kèm id thì adapter ném exception.
- Đường gọi tool của adapter không trả `structuredContent`.

### Retrieval

- `MemoryVectorStore` nhận vector có sẵn (`addVectors`), nên dùng lại được embed cache. Nhưng mọi đường tìm kiếm
  đều tự embed câu hỏi. Để mỗi lượt chỉ embed một lần, phải bọc store bằng một bản "embed giả" trả vector đã tính.
- `EnsembleRetriever` là RRF có trọng số, nhưng không trả điểm. Điểm cosine phải tính lại từ vector đã lưu.

### Agent

- Graph: `START → resolvePending → (END | retrieve) → decide → (END | callTool → decide …) → exhausted → END`. Biên dịch
  một lần, mọi dữ liệu của một lượt nằm trong state của lần gọi đó (có test hai phiên chạy song song).
- Streaming đi qua `config.writer` với `streamMode: 'custom'`: mỗi node tự đẩy `ChatStreamEvent`, nên hợp đồng SSE giữ
  nguyên. Lời gọi buffered chạy cùng graph và lấy event `done`.
- Không dùng `interrupt()` + checkpointer cho xác nhận lệnh điều khiển (lý do trong bản thiết kế và comment đầu
  `src/agent/graph.ts`). Đây là chỗ LangGraph có sẵn một công cụ hợp bài toán, nhưng cách lưu phiên hiện có đã làm tốt
  hơn ở bối cảnh này (lưu đĩa, TTL, OpenAI facade).
- `MAX_TOOL_STEPS` vẫn là bộ đếm riêng trong state. `recursionLimit` chỉ là chặn an toàn.
- Toàn bộ test orchestrator, SSE và OpenAI facade chạy cho cả hai bản và đều xanh.

## Đề xuất merge

Chưa đủ dữ liệu để đề xuất: cần 12 lần eval ở trên. Theo bộ test, cả 4 lớp LangChain đều giữ được hành vi và các quy
tắc an toàn. Khi có số, điền đề xuất cho từng lớp: merge (công tắc mặc định đổi sang `langchain`), giữ trên nhánh, hoặc
bỏ.
