# MMR: ví dụ tính tay

MMR (Maximal Marginal Relevance) là bước cuối của truy hồi RAG. Sau khi lọc theo `minScore` và `relMargin`, còn lại
tối đa 12 chunk (`topK × 3`); MMR chọn ra 4 chunk đưa vào prompt sao cho vừa liên quan tới câu hỏi, vừa không trùng ý
nhau. Không có MMR, 4 chỗ trong prompt có thể bị chiếm bởi 4 đoạn cùng một nội dung lấy từ nhiều nguồn.

Code: `mmrSelect` trong [src/rag/retrieve.ts](../src/rag/retrieve.ts) (công thức ở dòng 117), được gọi ở dòng 211-213.
λ lấy từ `RAG_MMR_LAMBDA`, mặc định 0.7.

## Công thức

```
điểm = λ × rel  −  (1 − λ) × sim
     = 0.7 × rel − 0.3 × sim
```

- `rel`: độ liên quan với câu hỏi. Càng cao càng được cộng điểm.
- `sim`: độ giống (cosine) với chunk **đã chọn** mà nó giống nhất. Càng cao càng bị trừ điểm.
- λ = 0.7 nghĩa là liên quan chiếm 70% trọng số, trùng lặp chiếm 30%.

Mỗi vòng, code tính điểm cho mọi chunk chưa chọn và lấy chunk có điểm cao nhất. Lặp lại cho đến khi đủ 4 chunk.

## Tính tay từng vòng

Câu hỏi: *"Giá đỗ tưới nước thế nào?"*

Dữ liệu (dùng cosine làm `rel` cho dễ hiểu; thực tế khi bật hybrid thì `rel` là điểm RRF chuẩn hóa về 0..1):

| Chunk | Nội dung | rel |
|---|---|---|
| A | Tưới 3–4 lần/ngày (profile) | 0.80 |
| B | Tưới 3–4 lần/ngày (web 1) | 0.79 |
| C | Tưới 3–4 lần/ngày (web 2) | 0.78 |
| D | Tưới 3–4 lần/ngày (web 3) | 0.77 |
| E | Nhiệt độ nước tưới | 0.72 |
| F | Thoát nước, thối rễ | 0.70 |

Độ giống giữa các chunk: B, C, D giống A khoảng 0.91–0.93. E giống A 0.60. F giống A 0.58 và giống E 0.50. B, C, D
giống E khoảng 0.57.

### Vòng 1: chưa chọn gì

Chưa có chunk nào để so độ giống, nên code dùng thẳng `rel` (`selected.length === 0 ? c.rel`). A có rel cao nhất
→ **chọn A**.

### Vòng 2: đã chọn [A]

`sim` = độ giống với A.

| Chunk | 0.7 × rel | 0.3 × sim | Điểm |
|---|---|---|---|
| B | 0.7×0.79 = 0.553 | 0.3×0.93 = 0.279 | 0.274 |
| C | 0.546 | 0.3×0.92 = 0.276 | 0.270 |
| D | 0.539 | 0.3×0.91 = 0.273 | 0.266 |
| E | 0.7×0.72 = 0.504 | 0.3×0.60 = 0.180 | **0.324** ← cao nhất |
| F | 0.490 | 0.3×0.58 = 0.174 | 0.316 |

→ **Chọn E.** E có rel thấp hơn B, nhưng B gần như trùng A nên bị trừ nặng.

### Vòng 3: đã chọn [A, E]

`sim` = max(giống A, giống E).

| Chunk | sim | Điểm |
|---|---|---|
| B | max(0.93, 0.58) = 0.93 | 0.274 |
| C | max(0.92, 0.57) = 0.92 | 0.270 |
| D | 0.91 | 0.266 |
| F | max(0.58, 0.50) = 0.58 | **0.316** ← cao nhất |

→ **Chọn F.**

### Vòng 4: đã chọn [A, E, F]

B, C, D vẫn bị trừ theo độ giống A. Trong ba chunk đó B có điểm cao nhất (0.274) → **chọn B**.

**Kết quả: A, E, F, B** (3 ý khác nhau). Top-K thường sẽ cho A, B, C, D (4 lần cùng một ý).

## Thay λ thì kết quả đổi thế nào

| λ | Công thức | Kết quả |
|---|---|---|
| 1 | 1×rel − 0×sim | Chỉ xét liên quan, ra A, B, C, D (code bỏ qua MMR khi λ ≥ 1) |
| 0.7 | 0.7×rel − 0.3×sim | Cân bằng, ra A, E, F, B |
| 0 | 0×rel − 1×sim | Chỉ xét khác biệt: chunk liên quan kém nhưng "lạ" nhất sẽ được chọn (không nên dùng) |

Muốn xem với dữ liệu thật: mở `/lab`, hỏi một câu; chunk bị MMR loại được đánh dấu `mmr`, kèm chunk đã chọn mà nó giống
nhất (`similarTo`).
