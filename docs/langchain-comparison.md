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

Chạy ngày 2026-12-02 (gemma-4-e4b, bge-m3, giá đỗ). Hai lần `llm-native-1` và `llm-native-2` hỏng giữa chừng vì LM Studio
gỡ model ("Model unloaded") khi đang bật server test song song, nên đã chạy lại. Báo cáo nằm trong `data/eval/` theo
nhãn `llm-*` và `rag-*`. Bảng ghi số case đạt trong vòng 0: tool trên 12 case, grounding trên 6 case.

### Lớp LLM (`AI_IMPL_LLM`)

| | Lần 1 | Lần 2 | Lần 3 | Trung bình | Δ so với native |
|---|---|---|---|---|---|
| Tool accuracy, native | 12 | 12 | 12 | 12 | — |
| Tool accuracy, langchain | 12 | 12 | 12 | 12 | 0 |
| Grounding, native | 6 | 6 | 6 | 6 | — |
| Grounding, langchain | 6 | 6 | 6 | 6 | 0 |

Đạt. Hai bản cho kết quả như nhau ở cả 6 lần, kể cả 4 case vòng 1 (4/4 tool, 1/1 grounding). Dự đoán trước khi chạy là gần
như bằng nhau. Bản LangChain gửi cùng request (cùng `response_format` có `pattern`, cùng nhiệt độ, cùng
giới hạn token), chỉ thêm `"stream": false` ở lời gọi không stream. Chênh lệch, nếu có, chủ yếu là nhiễu giữa các lần
chạy.

### Lớp retrieval (`AI_IMPL_RAG`)

| | Lần 1 | Lần 2 | Lần 3 | Trung bình | Δ so với native |
|---|---|---|---|---|---|
| Tool accuracy, native | 12 | 12 | 12 | 12 | — |
| Tool accuracy, langchain | 12 | 12 | 12 | 12 | 0 |
| Grounding, native | 6 | 6 | 5 | 5,67 | — |
| Grounding, langchain | 5 | 5 | 5 | 5 | −0,67 |
| Recall@4 (ungated), native | 0,857 | 0,857 | 0,857 | 0,857 | — |
| Recall@4 (ungated), langchain | 0,857 | 0,857 | 0,857 | 0,857 | 0 |
| Recall@4 (gated), native | 1,000 | 1,000 | 1,000 | 1,000 | — |
| Recall@4 (gated), langchain | 0,857 | 0,857 | 0,857 | 0,857 | −0,143 |

Đạt theo tiêu chí (grounding kém 0,67 case, dưới ngưỡng 1 case), nhưng kém đều chứ không phải nhiễu:

- `bs-kb-temp`: bản tự viết lấy được chunk ĐH Cần Thơ (`ctujsvn…#3`) nhờ MMR chọn lại sau RRF. Bản LangChain không có
  bước này, nên lấy thêm một chunk cùng bài VAAS và `planting`, và mất chunk mong đợi ở cả 3 lần.
- `bs-kb-banned`: cả hai bản lấy cùng 4 chunk, chỉ khác thứ tự (bản LangChain đặt `toxicity` thứ hai, bản tự viết đặt
  thứ tư). Với thứ tự của LangChain, model trả `message` rỗng ở cả 3 lần. Trên production, câu rỗng được sinh lại
  (`isTruncatedReply`), còn eval tính là trượt. Bản tự viết trượt case này 1/3 lần, do câu trả lời không nêu tên chất.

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

## Kiểm tra trên server thật

Ngày 2026-12-02, hai server chạy song song (cổng 8799 bật cả 4 lớp LangChain, cổng 8798 bản tự viết), nối LM Studio và một
MCP giả có phiên (stateful), trả 404 "Session not found" với phiên lạ như FastMCP. Kịch bản gồm 19 kiểm tra: hỏi kiến
thức, đọc cảm biến, bật bơm rồi "có", chuyển chế độ rồi "không", tool báo lỗi, liệt kê thiết bị, chào, ngắt stream giữa
chừng rồi hỏi tiếp, OpenAI facade (thường và stream, xác nhận qua `session_id`). Cả hai bản đạt 19/19. Thêm vào đó:
`/api/setup/mcp/test` (đúng và sai URL), `/api/setup/rag/rebuild`, MCP tắt (trả lời lỗi rõ ràng, không treo), MCP khởi
động lại.

MCP khởi động lại làm lộ một lỗi ở cả hai bản. Phiên MCP cũ chết, và:

- Bản tự viết kẹt vĩnh viễn ở 404 cho tới khi khởi động lại server AI.
- Bản LangChain trượt một lần rồi mới nối lại.

Cả hai giờ bỏ phiên hỏng và gửi lại đúng một lần khi gặp 404 (server từ chối trước khi chạy tool, nên lệnh điều khiển
không bị chạy hai lần). Kiểm lại trên server: đề xuất bật bơm, khởi động lại MCP, nói "có", thì bơm chạy đúng một lần ở
mỗi bản. Phần sửa cho bản tự viết nằm ở nhánh `fix/native-mcp-abort` (tách từ `fed83dd`, đã merge vào nhánh này), cùng
với hai lỗi tìm thấy trước đó: hai lời gọi MCP đầu tiên cùng lúc, và lượt bị ngắt trong lúc gọi tool đọc vẫn được ghi vào
lịch sử. Bộ test vòng đời kết nối (`tests/mcp-gateway.lifecycle.test.ts`) chạy cho cả hai gateway.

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
- Adapter không tự mở phiên mới khi MCP khởi động lại. Lỗi 404 nằm sâu trong `cause` của `MCPClientError`
  (`SdkHttpError.status`), khác SDK cũ (`StreamableHTTPError.code`).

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

Cả 4 lớp đều đạt tiêu chí (test xanh, eval không kém quá 1 case, không phạm "Phản mục tiêu"). Đạt tiêu chí chưa đủ để đổi
mặc định: không lớp nào cho kết quả tốt hơn, còn chi phí là 5 gói mới.

| Lớp | Đề xuất | Lý do |
|---|---|---|
| LLM | Giữ trên nhánh | Kết quả y hệt; LangChain chỉ thêm một lớp bọc quanh cùng request. |
| MCP | Giữ trên nhánh | Sau khi sửa thì hành vi như nhau; bản LangChain kéo thêm SDK MCP thứ hai. |
| Retrieval | Giữ bản tự viết | Kém đều ở recall có cổng và grounding vì thiếu MMR sau RRF. Muốn ngang bằng thì phải tự viết lại MMR, margin, rescue bên ngoài LangChain. |
| Agent | Giữ trên nhánh | Test như nhau; `graph.ts` dài hơn (402 so với 311 dòng). Đáng học, chưa đáng đổi. |

Nên merge vào `main`: nhánh `fix/native-mcp-abort` (3 lỗi của bản tự viết, độc lập với LangChain).
