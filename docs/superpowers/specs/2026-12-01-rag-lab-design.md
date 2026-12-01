# RAG Lab: trang demo chunking, retrieval/re-rank và trước/sau RAG

Trạng thái: Linh chọn phương án A và bảo "làm luôn" (2026-12-01), nên không có vòng duyệt thiết kế riêng.

## Ý định

Sau buổi thuyết trình RAG, Linh demo trực tiếp trên dữ liệu giá đỗ thật. Slide demo trong deck chỉ so sánh "bộ não trần"
và "bộ não đầy đủ" ở câu trả lời cuối. Người xem không thấy được:

- tài liệu bị chunking ra sao, và mỗi kỹ thuật chunking cho ra chunk khác nhau thế nào;
- retrieval tìm ra những chunk nào, re-rank (RRF, margin, MMR) giữ hay bỏ chunk nào và vì sao;
- cùng một LLM local trả lời khác nhau thế nào khi không có RAG và khi có RAG.

Trang `/lab` của ai-server cho thấy cả ba, chạy đúng code thật của server (chunker, `retrieve`, cách ghép prompt).

## Mục tiêu

- Chunking: chọn kỹ thuật (fixed-size, recursive, semantic, structure), chunk size và overlap. Cho phép so sánh hai kỹ
  thuật cạnh nhau (A | B) trên từng tài liệu: số chunk, độ dài, chunk nào cắt giữa câu, phần overlap được tô màu.
- Retrieval và re-rank: với một câu hỏi, bảng ứng viên gồm điểm dense (cosine), hạng BM25, hạng sau RRF, chunk bị loại ở
  bước nào (min score, margin, MMR, ngoài top-K) và 4 chunk được chọn. Có công tắc hybrid (BM25) và MMR.
- Trước/sau RAG: cùng model, cùng system prompt; chỉ khác có hay không có khối tri thức (chunk của A, và của B nếu
  bật so sánh). Câu trả lời stream ra, kèm nút xem prompt đã gửi.
- Đổi kỹ thuật chunking thì đổi luôn kết quả retrieval và câu trả lời: mỗi cấu hình chunking dựng một vector store riêng.
- Thuật ngữ kỹ thuật để tiếng Anh (chunking, embedding, retrieval, re-rank, prompt…), câu chữ còn lại tiếng Việt.

## Không làm

- Không thêm model re-rank riêng (phương án B bị loại: LM Studio không chạy reranker, hôm demo phải thêm một server).
- Không đổi hành vi chat: `retrieve` chỉ thêm callback `onTrace` tuỳ chọn; production không truyền nên kết quả giữ nguyên.
- Không sửa deck (checkout chính đang có thay đổi deck chưa commit).
- Không ghi vào embedding cache của production (`data/cache/embeddings.jsonl`): lab đọc nó, còn vector mới ghi vào
  `data/cache/lab-embeddings.jsonl`. Lý do: `saveEmbedCache` của production cắt cache theo những key bản build dùng.

## Các phương án đã cân nhắc

- **A (Linh chọn):** re-rank = đúng các bước đang có (RRF, margin, MMR), có công tắc. Không thêm hạ tầng, khớp slide 10.
- **B:** thêm model re-rank thật (`bge-reranker-v2-m3`). Loại vì cần thêm một server chạy lúc demo, và demo sẽ khác
  cách hệ thống đang chạy.
- Đặt demo trong deck: loại vì phải viết lại chunker/retrieval bằng JS trong file HTML (lệch với code thật). Deck chỉ
  cần một link tới `/lab` (làm sau, khi deck đã commit).

## Thiết kế

- `src/lab/chunkers.ts`: bốn kỹ thuật chunking.
  - fixed-size: cửa sổ N ký tự, bước N − overlap, không xét câu/từ.
  - recursive: `chunkDocument` của production (dòng → câu → từ, overlap theo câu).
  - structure: tách theo đoạn văn (dòng trống), heading ngắn không dấu câu cuối được gộp vào đoạn sau, đoạn dài hơn
    chunk size cắt tiếp bằng recursive.
  - semantic: tách câu, embedding từng câu, cắt ở chỗ cosine giữa hai câu liền nhau thuộc nhóm thấp nhất (mặc định 20%
    thấp nhất), và cắt khi chunk vượt chunk size. Không overlap.
  - Mọi kỹ thuật đều qua `dropShortChunks(minChunkLen)` như production. `annotateChunks` tính phần overlap với chunk
    trước, chunk cắt giữa câu ở đầu/cuối.
- `src/rag/retrieve.ts`: thêm `onTrace` vào `RetrieveOptions`. Trace liệt kê mọi ứng viên theo thứ tự sau RRF, kèm
  dense/BM25/RRF, kết quả (`picked` / `min_score` / `margin` / `mmr` / `outside_pool`), cờ "BM25 cứu" và với chunk bị MMR
  bỏ: chunk đã chọn giống nó nhất cùng độ giống.
- `src/lab/lab.ts` (`RagLab`): danh sách tài liệu đã duyệt của cây hiện tại; chunk theo cấu hình; dựng và nhớ vector
  store theo khoá (kỹ thuật, size, overlap, ngưỡng semantic, có gồm hồ sơ cây + bệnh, embedding model); chạy
  `retrieve` có trace; ghép prompt cho câu trả lời. Hồ sơ cây và bệnh luôn chunk như production; công tắc "gồm hồ sơ
  cây và bệnh" (mặc định bật, giống production) để tắt đi khi muốn thấy riêng ảnh hưởng của chunking tài liệu.
- Prompt trả lời: một system prompt ngắn chung cho mọi cột ("trợ lý nông nghiệp… nếu có khối tri thức thì dựa vào đó"),
  khối tri thức ghép bằng `assembleMessages` của production. Temperature 0.1, tối đa 400 token như slide demo.
- `src/http/routes.lab.ts`: `GET /lab`, `GET /api/lab/sources`, `POST /api/lab/chunks`, `POST /api/lab/search`,
  `POST /api/lab/answer` (SSE: `prompt`, `token`, `done`, `error`). Chưa cấu hình LLM thì 503 `not_configured`, trừ
  chunking không cần embedding (fixed, recursive, structure).
- `src/lab/page.ts`: một trang HTML tự chứa (CSS + JS thuần) như `/setup`, ba phần: Chunking, Retrieval & re-rank,
  Trước / sau RAG.

## Quyết định của Claude (Linh có thể sửa)

- Mặc định A = recursive (đang dùng), B = fixed-size, để vừa mở trang đã thấy khác biệt.
- Lab không dedupe chunk tài liệu như production (ngưỡng 0.95), để chunk hiển thị ở phần Chunking đúng là chunk được
  tìm ở phần Retrieval.
- Ngưỡng semantic mặc định 20% (cắt ở 20% chỗ chuyển ý mạnh nhất), chỉnh được trên trang.

## Kiểm tra

- Unit test cho bốn kỹ thuật chunking, `annotateChunks` và trace của `retrieve` (kết quả có trace và không trace phải
  giống nhau).
- Route test với LLM giả: trang HTML (script parse được), sources, chunks, search, answer SSE, 503 khi chưa cấu hình.
- Chạy thật với LM Studio (qwen2.5-3b-instruct + bge-m3) trên dữ liệu giá đỗ.
