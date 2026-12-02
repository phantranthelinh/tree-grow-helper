# AI Server — trợ lý chăm cây & điều khiển thiết bị (LLM local)

AI Server đứng giữa **app chat** và **MCP điều khiển thiết bị** (`plant-tree-iot/mcp-server`).
Nhận câu chat tiếng Việt về cây/tình trạng → hiểu bằng **LLM local (LM Studio)** →
đọc trạng thái hoặc **điều khiển thiết bị qua MCP** (luôn xác nhận trước khi thực thi).

Giai đoạn 1 mặc định chạy **cây giá đỗ** (`DEFAULT_PLANT=bean-sprout`); dâu tây vẫn có sẵn (`DEFAULT_PLANT=strawberry`).
Thêm cây khác = thêm 1 file profile JSON.

```
Chat App ──HTTP──► AI Server ──► Orchestrator ─► LLM (LM Studio, qwen2.5-3b-instruct)
                                     │         ─► RAG (profile + tài liệu đã duyệt + KB bệnh; embeddings bge-m3)
                                     │         ─► Chẩn đoán bệnh theo triệu chứng (đối chiếu cảm biến)
                                     │         ─► Session memory (multi-turn)
                                     │         ─► Tool policy (đọc = tự chạy / điều khiển = xác nhận)
                                     └─────────► MCP client ─streamable-http→ plant-tree MCP
```

## Yêu cầu

1. **Node.js 18+** (đã test trên Node 22).
2. **Một LLM có API tương thích OpenAI**, đã load 1 model chat + 1 model embedding. Chọn provider ngay trong UI cấu hình (`/setup`):
   - **LM Studio** — `http://localhost:1234/v1` (không cần API key).
   - **Ollama** (≥ 0.5) — `http://localhost:11434/v1` (không cần API key).
   - **Google Gemini** — lớp tương thích OpenAI (`https://generativelanguage.googleapis.com/v1beta/openai/`, cần API key; embedding gợi ý `text-embedding-004`).
   - **OpenAI-compatible khác** (vLLM, LiteLLM, OpenAI…) — nhập Base URL + API key nếu có.
3. **plant-tree MCP** chạy ở chế độ **streamable-http** (xem bên dưới) tại `http://localhost:8100/mcp`.

### Bật MCP ở chế độ streamable-http

Repo `plant-tree-iot/mcp-server/server.py` mặc định chạy **stdio**. Sửa như sau:

```python
# Trước
mcp = FastMCP(MCP_SERVER_NAME)
if __name__ == "__main__":
    mcp.run()

# Sau
mcp = FastMCP(MCP_SERVER_NAME, host="0.0.0.0", port=8100)
if __name__ == "__main__":
    mcp.run(transport="streamable-http")
```

MCP này bridge tới REST API .NET (`http://localhost:5000`) → MQTT → ESP32, nên backend .NET
cũng cần chạy để tool điều khiển hoạt động thật.

## Cài đặt & chạy

```bash
npm install
cp .env.example .env      # tuỳ chọn — env chỉ prefill form cấu hình
npm start                 # chạy AI server (http://localhost:8787)
```

**Lần chạy đầu:** app tự mở trình duyệt vào **http://localhost:8787/setup** — chọn provider,
nhập Base URL/API key, chọn model chat + embedding, bấm **Kết nối**. App kiểm tra kết nối
(list model → 1 chat token → 1 embedding), rồi mới chạy MCP + nạp RAG (hiển thị tiến trình).
Cấu hình được lưu vào `data/llm-config.json`.

**Các lần sau:** app tự đọc `data/llm-config.json`, tự kiểm tra & kết nối lại — bỏ qua UI.
Nếu kết nối lỗi (đổi máy, tắt LLM…) → quay lại `/setup` để cấu hình lại.

- Trước khi cấu hình xong, các endpoint chat (`POST /v1/chat/completions`, `POST /chat/stream`) trả **503 `{ "error": "not_configured" }`**.
- MCP offline khi khởi tạo → dùng catalog tool tĩnh (KNOWN_TOOLS); lệnh điều khiển báo lỗi cho tới khi MCP lên.
- Embedding lỗi khi nạp RAG → chạy không có RAG (nhưng bước kiểm tra kết nối đã bắt lỗi embedding sớm).
- `SETUP_OPEN_BROWSER=0` để không tự mở trình duyệt (mặc định trong Docker).
- `SETUP_PROBE_TIMEOUT_MS` (mặc định 10000) — tăng lên nếu Ollama nạp model lần đầu chậm.

### Lệnh khác

```bash
npm run dev            # chạy watch mode
npm test               # unit + integration test (không cần service ngoài)
npm run typecheck      # kiểm tra kiểu TypeScript
npm run eval           # đo độ chính xác chọn tool của model (cần LM Studio)
npm run mcp:catalog    # in danh sách tool của MCP (cần MCP đang chạy)
npm run scrape         # cào tài liệu từ allowlist vào data/staging để review (xem "Databank")
```

## API

### Swagger UI — tự test chat trong trình duyệt

Mở **http://localhost:8787/docs** sau khi `npm start`. Đây là Swagger UI tương tác:
bấm **Try it out** ở `POST /v1/chat/completions`, sửa body mẫu (đã điền sẵn `model`/`messages`)
rồi **Execute** để gọi thật. Khi cần xác nhận hành động điều khiển, giữ nguyên object assistant
(kèm `tool_calls`) trong `messages[]` rồi gửi tiếp "có"/"không".

Spec OpenAPI thô ở **http://localhost:8787/docs/json**.

> Cần cấu hình LLM xong (qua `/setup`) để chat trả lời được; MCP chỉ cần khi thực thi lệnh điều khiển.

### `GET /health` → `{ "status": "ok", "phase": "ready" }`

`phase`: `waiting_config` (chưa cấu hình) → `connecting` → `initializing` → `ready`.

### `POST /v1/chat/completions` — endpoint chính (tương thích OpenAI)

Endpoint **stateless** kiểu OpenAI: gửi cả `messages[]` mỗi lần, chạy qua toàn bộ agent (RAG +
điều khiển IoT + xác nhận). `model` nhận mọi giá trị (server echo lại); `/v1/models` liệt kê
`plant-assistant`.

```jsonc
// request
{ "model": "plant-assistant", "messages": [{ "role": "user", "content": "Tưới nước cho esp32-01 10 giây" }] }

// response — khi cần điều khiển, content là câu hỏi "(Có/Không)" kèm tool_calls mã hoá hành động
{
  "object": "chat.completion",
  "choices": [{
    "message": {
      "role": "assistant",
      "content": "Bạn xác nhận thực hiện: \"Bật bơm nước thiết bị esp32-01\"? (Có/Không)",
      "tool_calls": [{ "type": "function", "function": { "name": "set_pump", "arguments": "{\"device_id\":\"esp32-01\",\"on\":true}" } }]
    }
  }]
}
```

**Xác nhận (turnkey):** ở lượt sau, **giữ nguyên object assistant (kèm `tool_calls`)** trong
`messages[]` rồi thêm câu trả lời của người dùng ("có"/"không") — server tái dựng và thực thi
hoặc huỷ. Không giữ `tool_calls` thì "có" bị coi là yêu cầu mới (an toàn: không thực thi nhầm).

**Streaming:** đặt `stream: true` để nhận `chat.completion.chunk` (SSE, kết `data: [DONE]`).

### `POST /chat/stream` — bản streaming (SSE)

Endpoint chat dạng streaming (body `userId`/`sessionId`/`message`, multi-turn theo `sessionId`):
câu trả lời về theo thời gian thực dưới dạng `text/event-stream`. Swagger UI không hiển thị được —
dùng `curl -N` hoặc `fetch` + `ReadableStream`. Mỗi frame là `event: <tên>` với `data` là JSON một dòng:

- `token` `{ text }` — nối thêm vào câu trả lời đang hiện.
- `tool_status` `{ tool, note }` — trạng thái tạm khi đọc dữ liệu (không thuộc câu trả lời).
- `reset` `{}` — xóa phần đã hiện của lượt này (model thử lại).
- `done` `{ reply, pendingAction }` — kết thúc; `reply` là câu trả lời hoàn chỉnh, `pendingAction` khác null nếu cần xác nhận điều khiển (gửi tiếp "có"/"không" ở lượt sau).
- `error` `{ message }` — kết thúc do lỗi.

Chỉ phần `message` của câu trả lời được stream ra — `reasoning` và lời gọi tool không lên wire.
Lỗi trước khi stream (400/503) vẫn trả JSON thường.

```bash
curl -N -X POST localhost:8787/chat/stream \
  -H 'content-type: application/json' \
  -d '{"userId":"u1","sessionId":"s1","message":"Độ ẩm đất bao nhiêu?"}'
```

## Cơ chế chính

- **Agent có giới hạn** (`MAX_TOOL_STEPS`, mặc định 3): mỗi lượt LLM trả JSON quyết định
  `reply` hoặc `tool`. Tool **ĐỌC** tự chạy và nạp kết quả lại; tool **ĐIỀU KHIỂN** không chạy
  ngay mà tạo `pendingAction` chờ xác nhận.
- **An toàn**: phân loại tool ở `src/mcp/policy.ts`. Tool lạ mặc định coi là ĐIỀU KHIỂN (cần xác nhận).
- **Tư vấn trước, đo sau**: câu hỏi kiến thức/triệu chứng ("lá vàng", "bị bệnh gì", "bón phân gì")
  được trả lời trực tiếp từ RAG — **không** tự gọi tool cảm biến, chỉ mời kiểm tra số liệu như một
  gợi ý tùy chọn. Người dùng hỏi số liệu thì mới đọc cảm biến.
- **Profile lái ngưỡng**: dâu cần độ ẩm đất **75–80%** (không dùng default 30% của MCP). Xem
  `src/domain/profiles.ts` (`deriveControlThresholds`).
- **RAG (3 nguồn)** gộp vào một vector store cosine trong bộ nhớ (`src/rag/store.ts`), embed bằng
  `bge-m3` với cache trên đĩa (`data/cache/embeddings.jsonl`) để khởi động lại nhanh:
  1. **Profile** `src/domain/knowledge/strawberry.json` → tách ngưỡng số (vào prompt) + field text (embed).
  2. **Tài liệu đã duyệt** `data/docs/*.jsonl` → chunk + khử trùng lặp (xem "Databank" bên dưới).
  3. **KB bệnh** `src/domain/knowledge/strawberry-diseases.json` → index theo triệu chứng.
  Cross-lingual: hỏi tiếng Việt, tài liệu tiếng Anh vẫn tìm được nhờ `bge-m3`.
- **Chẩn đoán bệnh**: KB bệnh (`src/domain/diseases.ts`) index theo triệu chứng, mỗi bệnh kèm
  `favorable_conditions` để đối chiếu với cảm biến. Model nêu 1–2 bệnh nghi ngờ + cách xử lý/phòng ngừa;
  triệu chứng chưa đủ thì hỏi thêm; bệnh nặng thì khuyên gặp chuyên gia. Chưa hỗ trợ chẩn đoán qua ảnh.

## Databank — cào tài liệu vào RAG

Pipeline có cổng review của con người, không nạp thẳng dữ liệu web vào bot:

1. Thêm nguồn tin cậy (khuyến nông, `.edu.vn`, `.gov.vn`, viện nghiên cứu) vào `src/rag/scrape/sources.ts`
   kèm `plant` — chỉ host trong allowlist mới được cào. Nguồn PDF khai báo thêm `pdf: "<tên-file>.pdf"`.
2. Bật Crawl4AI (render JS, lọc menu/quảng cáo): đặt `CRAWL4AI_API_TOKEN` trong `.env` rồi
   `docker compose --profile scrape up -d crawl4ai`. Không bật thì scrape tự lùi về cheerio (chỉ HTML tĩnh).
3. `npm run scrape` (hoặc `npm run scrape -- bean-sprout` cho một cây) → ghi bản thô ra
   `data/staging/<plant>-docs.raw.jsonl` (không đụng vào vector store). PDF được tải một lần về
   `data/pdf/<plant>/` (commit vào repo) và đọc bằng opendataloader-pdf — **cần Java 11+**.
4. **Review/cắt rác** trong file staging, rồi copy các bản ghi tốt sang `data/docs/*.jsonl`.
5. Lần khởi động sau (hoặc `POST /api/setup/rag/rebuild`), `ingestDocs` nạp các bản ghi có `plant`
   trùng `DEFAULT_PLANT`.

Mỗi bản ghi `.jsonl`: `{ "source_url", "plant", "category": "grow|uses|disease|safety", "title", "date", "scraped_at", "local_path?", "text" }`.
Dữ liệu này **chỉ để tư vấn**, không bao giờ đặt ngưỡng điều khiển thiết bị.

## Thêm cây mới

1. Tạo `src/domain/knowledge/<plant>.json` theo schema trong `src/domain/profiles.ts`.
2. (Tùy chọn) Tạo `src/domain/knowledge/<plant>-diseases.json` cho luồng chẩn đoán (schema ở `src/domain/diseases.ts`).
3. Đặt `DEFAULT_PLANT=<plant>` trong `.env`. Chạy được ngay mà không cần đổi code, nhưng model chỉ có
   bộ ví dụ mẫu trung tính (log sẽ cảnh báo).
4. Nên thêm bộ ví dụ mẫu riêng cho cây vào `BY_PLANT` trong `src/domain/fewshot.ts`: model nhỏ bắt chước
   lời khuyên và hành động trong ví dụ, nên dùng ví dụ của cây khác sẽ tư vấn sai. Hiện có `strawberry`
   và `bean-sprout`.

## Trạng thái & giới hạn

- Tri thức dâu đã viết lại theo **nguồn tiếng Việt chính thống** (Khuyến nông Lâm Đồng/Quốc gia,
  VAAS, VISTA, Chi cục Trồng trọt & BVTV Lâm Đồng…); các field chính (`scientific_name`, `care_notes`,
  `toxicity`…) đã điền. KB bệnh (`strawberry-diseases.json`) hiện là **dữ liệu mồi** — mở rộng bằng
  đầu ra scraper đã duyệt.
- Session memory được ghi ra `data/sessions.json` (sống sót qua restart; `SESSIONS_PATH` để đổi chỗ).
  pendingAction quá `PENDING_TTL_MS` (mặc định 30 phút) thì bỏ qua. Đủ cho 1–5 user; không hỗ trợ đa-instance.
- Chất lượng chọn tool phụ thuộc model nhỏ — chạy `npm run eval` để đo và cân nhắc 3b vs 7b.

## Triển khai

Xem [DEPLOY.md](DEPLOY.md). Có sẵn `Dockerfile` và `docker-compose.yml` (đã đặt `SETUP_OPEN_BROWSER=0`).
