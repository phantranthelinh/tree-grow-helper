# Gộp hai deck thành một, chỉ dùng ví dụ giá đỗ

Trạng thái: Đã duyệt (2026-11-29).
Bổ sung cho `2026-11-20-rag-deck-restructure-design.md`. Ý định, giọng văn, mục "Tránh" và các ràng buộc kỹ thuật
của spec đó vẫn giữ. Spec này bỏ dòng "Không thay hay xoá `deck.html` cũ" trong
`2026-11-19-gia-do-presentation-design.md`.

## Ý định

Linh sẽ trình bày **một buổi chung cho cả dev lẫn non-dev, khoảng 30 phút**, nên chỉ cần một deck. Hiện có hai deck:

- `docs/presentation/gia-do-deck.html`: "RAG với bộ não AI", 21 slide, 33 phút. Linh thấy deck này "hơi thừa nhiều".
- `docs/presentation/deck.html`: "Bộ não quyết định", 16 slide, viết cho dev, ví dụ dâu tây, có chỗ đã cũ so với code.

Kết quả là một deck duy nhất: gia-do-deck rút gọn, nhận thêm phần "hệ thống quanh model" lấy ý từ deck dev nhưng viết
lại cho người không đọc code. **Không còn chữ dâu tây nào trong slide và ghi chú.** Ngoài ra, cây mặc định của server
chuyển sang giá đỗ.

## Mục tiêu

- Một file deck: `docs/presentation/gia-do-deck.html` (giữ tên để test, `scripts/record-deck-demo.ts` và bản ghi demo
  dùng tiếp). Xoá `docs/presentation/deck.html` (lịch sử vẫn trong git).
- Tổng `data-min` từ 31 đến 33 phút. Linh muốn khoảng 30 phút nhưng chọn **giữ đủ dàn ý dưới đây, chưa cắt gì**,
  và sẽ tự lược bớt sau. Phần RAG là trọng tâm, không cắt. Hai chỗ đã bàn nếu sau này cần cắt: bỏ slide "Tên và file
  model" (1,5 phút), hoặc gói phần Hệ thống còn một slide (khoảng 2 phút). Demo giữ 5 phút như hiện tại (`s19-demo`, đã giảm từ 6 trong lần sửa 26/11).
  `data-min` phải phản ánh thời gian nói thật: muốn giảm phút thì phải bớt nội dung, không chỉ hạ con số.
- Bỏ trùng ý ở hai cụm Linh thấy thừa (xem Dàn ý).
- Người nghe là dev mang về được cơ chế an toàn của agent: model chỉ chọn trả lời hay gọi tool; đọc thì chạy, điều
  khiển thì hỏi lại; tool lạ coi là điều khiển; lệnh chờ có hạn.
- `DEFAULT_PLANT` mặc định là `bean-sprout`.

## Không làm

- Không sửa logic server (`src/**`), trừ giá trị mặc định của cây ở `src/config.ts`.
- Không xoá profile, few-shot, eval hay tài liệu dâu tây trong code; `DEFAULT_PLANT=strawberry` vẫn chạy được.
- Không đổi logic demo, không ghi lại bản ghi demo.
- Không thêm thư viện; deck vẫn là một file HTML tự chứa.
- Không làm phụ lục slide cho dev (phương án B đã bị loại).

## Tránh

- Slide mới thành bảng chữ dày kiểu deck dev (tên hàm, regex, cờ cấu hình). Tên code chỉ để trong ghi chú.
- Mất ý "model chép theo ví dụ mẫu" khi bỏ cặp ví dụ dâu tây/giá đỗ ở slide "Ngoài RAG".
- Số liệu không truy được về repo (như spec 2026-11-20).

## Cách làm đã chọn

**Phương án A (Linh chọn):** lấy gia-do-deck làm xương sống, gộp các slide trùng, tách phần "Ngoài RAG" thành 2–3
slide có ý từ deck dev, xoá `deck.html`.

Phương án đã cân nhắc:
- **B:** như A, thêm 3–4 slide phụ lục cho dev sau "Hỏi đáp". Loại: tốn công, có thể không bao giờ chiếu.
- **Làm deck mới chia đôi RAG/hệ thống:** loại vì mất animation và bộ test đang có, trong khi gia-do-deck đã đúng
  thông điệp "chọn model theo việc".

## Dàn ý

Thứ tự dưới đây là đề xuất. Số phút từng slide do người làm chia, miễn tổng trong khoảng 31–33.

| # | Slide | Thay đổi |
|---|---|---|
| 1 | s01 Tiêu đề | giữ |
| 2 | s03 Chọn model theo việc | giữ |
| 3 | **Tên và file model** | gộp s26 + s27 (xem dưới) |
| 4 | s04 LLM là máy đoán chữ | giữ |
| 5 | **Train hay cho đọc sách** | gộp s05 + s25 (xem dưới) |
| 6 | s06 RAG là thi mở sách | giữ (đây là cơ chế chạy trên dữ liệu thật, không trùng) |
| 7 | s22 Bản đồ pipeline | giữ |
| 8–10 | s07 Nạp, s08 Cắt, s09 Embedding | giữ |
| 11–14 | s10 Tìm, s12 Ghép đề, s13 Ghi nguồn, s24 Các loại RAG | giữ |
| 15 | s23 Ví dụ mẫu và rào chắn | viết lại, bỏ phần MCP (chuyển sang 16) và bỏ dâu tây |
| 16 | **Mới: Model chỉ chọn một trong hai** | từ deck dev: "Hợp đồng duy nhất", "Vòng lặp" |
| 17 | **Mới: Các lớp an toàn khi điều khiển thiết bị** | từ deck dev: "Bốn lớp lưới an toàn" |
| 18 | s18 Chấm bài | bỏ thẻ "Dâu tây 52/52" |
| 19 | s19 Demo | bỏ bước đổi `DEFAULT_PLANT` trong ghi chú |
| 20 | s20 Chỗ model nhỏ vẫn sai | giữ |
| 21 | s21 Tổng kết | giữ; có thể thêm một ý "điều khiển luôn hỏi lại" nếu vừa |

Một số slide "giữ" vẫn có thể phải bớt bước animation hoặc rút ghi chú cho gọn; đó là việc của người làm.

**Thanh phần (bottom bar):** thêm phần mới "Hệ thống" giữa "Tìm & ghép" và "Đo & demo", chứa slide 15–17. Thanh thành:
Mở đầu · RAG là gì · Nạp & cắt · Tìm & ghép · Hệ thống · Đo & demo · Kết; cập nhật `PART_ORDER` và test thanh phần.
*(Quyết định của Claude: ví dụ mẫu, rào chắn và quyền điều khiển không phải bước tìm/ghép của RAG; để chung làm sai bản
đồ.)*

### Gộp s26 + s27: "Tên và file model"
Giữ: tách tên `Qwen2.5-3B-Instruct` thành các phần (họ, phiên bản, cỡ, Instruct); đường dẫn file GGUF; ba mức nén
BF16 / Q8_0 / Q4_K_M; công thức "GB ≈ tỷ tham số × số bit ÷ 8"; dòng "Dự án dùng: bge-m3 để embedding, Qwen2.5-3B để
trả lời". Chuyển vào ghi chú: tên gemma-4-E2B-it và Qwen3-30B-A3B (E = hiệu dụng, A = kích hoạt, MoE) và biểu đồ kích
thước 5 file. Câu "Tên cho biết cỡ và kiểu model. Hợp việc hay không thì phải đo." giữ trên slide.
*(Quyết định của Claude: một ví dụ tên là đủ cho người nghe chung; hai tên còn lại hay cho người hỏi sâu.)*

### Gộp s05 + s25: "Train hay cho đọc sách"
Giữ câu hỏi và hai đường (fine-tune sửa trọng số / RAG đưa tài liệu lúc hỏi) của s05, rồi bảng so sánh của s25 rút còn
khoảng 4 hàng: Thay đổi gì, Cập nhật kiến thức, Truy nguồn, Mạnh ở. Giữ kết luận "fine-tune cho cách nói, RAG cho kiến
thức" và "Dự án chỉ dùng RAG và ví dụ mẫu". Các hàng còn lại sang ghi chú.
*(Quyết định của Claude: số hàng cụ thể người làm chốt khi nhìn bố cục.)*

### Slide 15: Ví dụ mẫu và rào chắn (viết lại s23)
- Ví dụ mẫu: giữ ý "mỗi loại cây một bộ ví dụ riêng, model chép theo cả lời khuyên lẫn hành động". Thay dòng dâu tây
  bằng ví dụ trung tính: "Ví dụ của cây ưa sáng: 'Bật đèn cho cây.' → `set_light · on: true` ✗ với giá đỗ" cạnh dòng
  giá đỗ "Tắt đèn khu ươm giá" ✓. Ghi chú cũng bỏ chữ dâu tây (câu "lấy tên bệnh trong một ví dụ dâu tây" thành "trong
  một ví dụ của cây khác").
- Rào chắn chữ Nga/Trung: giữ nguyên.
- Phần MCP "Điều khiển thiết bị có hỏi lại" chuyển sang slide 16.

### Slide 16 (mới): Model chỉ chọn một trong hai
Mỗi lượt model chỉ trả về một quyết định: **trả lời**, hoặc **gọi một tool**. Nếu là tool đọc (đọc cảm biến) thì hệ
thống chạy ngay rồi đưa kết quả lại cho model; nếu là tool điều khiển (bật bơm, đèn) thì dừng lại hỏi "Có/Không", chỉ
chạy khi người dùng trả lời "có". Tối đa 3 bước mỗi lượt. Ví dụ dùng câu giá đỗ hiện có ở s23: "Tưới khay giá esp32-01
trong 30 giây." Hình: sơ đồ rẽ nhánh reply / đọc / điều khiển, có animation theo bước. Ghi chú nêu cho dev: JSON schema
ép lúc sinh, Zod kiểm lúc nhận, `src/agent/orchestrator.ts`, `src/agent/decision.ts`; chỉ field `message` được stream
ra ngoài (`src/agent/streamParser.ts`).

### Slide 17 (mới): Các lớp an toàn khi điều khiển
Bốn ý, nói bằng lời thường:
1. Tool lạ mặc định là điều khiển, phải hỏi lại. Thà hỏi thừa hơn chạy nhầm.
2. Lệnh chờ xác nhận hết hạn sau 30 phút.
3. Chỉ "có / ừ / ok / đồng ý…" mới chạy; "không / huỷ…" thì huỷ; câu khác coi là yêu cầu mới.
4. Tham số model tự bịa bị bỏ trước khi gửi tới thiết bị.

Ghi chú dẫn file: `src/mcp/policy.ts`, `src/agent/confirmation.ts`, `PENDING_TTL_MS`. Mọi con số (30 phút, 3 bước) đã
có trong `.env.example`/code; người làm kiểm lại trước khi đưa lên slide.

Slide 16 và 17 có thể gộp làm một nếu cần thời gian; ý "đọc chạy, điều khiển hỏi lại" phải còn trên màn hình.

## Đổi cây mặc định sang giá đỗ

- `src/config.ts:83`: `?? 'strawberry'` → `?? 'bean-sprout'`.
- `docker-compose.yml:38`: `${DEFAULT_PLANT:-strawberry}` → `${DEFAULT_PLANT:-bean-sprout}`.
- `.env.example`: `DEFAULT_PLANT=bean-sprout`.
- `CLAUDE.md`: câu "Phase 1 supports **strawberry only**" và các chỗ nói dâu tây là mặc định thì sửa cho khớp (dâu
  tây vẫn là một profile có sẵn). Những đoạn giải thích quirk của prompt dâu tây giữ nguyên vì vẫn đúng.
- Test nào giả định mặc định là dâu tây thì sửa test hoặc đặt cây tường minh; `npm test` và `npm run typecheck` phải qua.

## Test

- `tests/presentation/giaDoDeck.test.ts` và `deck-t*.test.ts` cập nhật theo slide đã gộp/thêm: bảng
  `[id, part, steps, min]`, các khẳng định cho s26/s27/s25/s05/s23, tham chiếu "slide N".
- Thêm khẳng định: toàn file deck (slide, ghi chú, cả tên code và đường dẫn) không khớp `/dâu|strawberry/i`. Ghi chú
  slide 15 dẫn tới `src/domain/fewshot.ts` mà không gọi tên bộ ví dụ; bỏ nguồn `data/eval/r4-strawberry-*.json` cùng
  thẻ dâu tây ở s18. *(Quyết định của Claude: cấm tuyệt đối thì dễ kiểm, và người trình bày cũng không đọc trúng chữ
  dâu tây trong ghi chú.)*
- Thêm khẳng định: slide 16 có câu "có"/"Có/Không" và phân biệt đọc với điều khiển; tổng `data-min` 31–33.
- Test "keeps bean sprouts to the demo" giữ nguyên tinh thần: tiêu đề và lead của slide ngoài demo nói về RAG/hệ thống,
  không lấy giá đỗ làm chủ đề; ví dụ trong thân slide 15–17 dùng giá đỗ là được.

## Để người làm quyết

Bố cục và animation của slide 3, 5, 15, 16, 17; chia phút từng slide; số hàng bảng ở slide 5; có gộp 16 + 17 hay không.
