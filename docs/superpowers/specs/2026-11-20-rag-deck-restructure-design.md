# Tái cấu trúc deck: "Từ tài liệu đến câu trả lời: RAG với model nhỏ"

Trạng thái: Đã duyệt (2026-11-20).
Thay cho phần dàn ý của `2026-11-19-gia-do-presentation-design.md`; các ràng buộc kỹ thuật của deck trong spec đó vẫn giữ.

## Ý định

Buổi nói đi sâu vào **kỹ thuật RAG**: từ lúc nạp tài liệu đến lúc ra câu trả lời, mỗi bước là gì và dự án ai-server làm bước đó thế nào. Nghề ươm giá đỗ chỉ là dữ liệu ví dụ chạy qua pipeline và là nội dung của demo.

Thông điệp: **chọn model theo việc**. Nếu một model nhỏ, được RAG kỹ, đáp ứng đủ một bài toán hẹp thì dùng model lớn là lãng phí. "Đủ" phải đo được, và có những loại câu model nhỏ vẫn hụt. Không nói "không cần model mạnh" như một chân lý chung.

Người nghe: đồng nghiệp trong công ty. Tiếng Việt, khoảng 30 phút, ít code, chủ yếu "kỹ thuật nào, kỹ thuật đó là gì". Linh trình bày, có demo trực tiếp.

Nội dung tham khảo: hai infographic Linh gửi ("Nền tảng về RAG", "Document loading & chunking"). Chỉ lấy dàn ý khái niệm, không chép thiết kế hay câu chữ.

## Mục tiêu

- Mỗi khái niệm của hai infographic mà dự án có làm thì được minh hoạ bằng dữ liệu và code thật của dự án.
- Chỗ dự án không làm (reranker riêng, cắt theo nghĩa, RAG đa phương thức, vector DB) thì nói thẳng.
- Người nghe ra về hiểu đủ để tự dựng một RAG nhỏ cho lĩnh vực của mình, và biết cách đo xem model nhỏ đã đủ chưa.

## Không làm

- Không sửa code server (`src/**`), không đổi logic demo hay bản ghi demo.
- Không thêm thư viện. Deck vẫn là một file HTML tự chứa với GSAP 3.13.0 nội tuyến.

## Tránh

- Nói quá: "model nhỏ luôn đủ", "không cần model mạnh", số liệu chi phí hay tốc độ không đo.
- Số liệu bịa. Mọi con số trên slide phải truy được về file trong repo hoặc là minh hoạ có nhãn "minh hoạ".
- Câu chữ suồng sã ("chợ"). Giọng trình bày kỹ thuật, nghiêm túc, dễ hiểu.
- Quay lại các lỗi đã sửa ở lượt audit: chữ nội dung dưới 15px, nhãn nhỏ lặp tiêu đề, vỏ thẻ không mang nội dung, hàng ba thẻ lặp ý, biểu đồ không so sánh gì, phần tử làm mờ tới mức không đọc được.

## Ràng buộc

- Deck hiện tại: `docs/presentation/gia-do-deck.html`. 17 slide, mỗi slide có `data-part`, `data-steps`, ghi chú `<aside class="notes" data-min>`, builder GSAP `Deck.register(id, …)`; test ở `tests/presentation/giaDoDeck.test.ts`.
- Tổng `data-min` từ 27 đến 33 phút; demo 6 phút.
- Mọi chữ "slide N" trong slide và ghi chú phải trỏ đúng slide sau khi đánh số lại (test đã có, cập nhật bảng mong đợi).
- Từ ngữ đã chốt: "rào chắn" (không dùng "lan can"); "model" (không đổi thành "mô hình").
- Chạy được cả giao diện sáng và tối; bản online chỉ phát bản ghi.

## Các hướng đã cân nhắc

1. **Sửa trên deck hiện tại** (đã chọn): giữ animation, demo, test; lấy lại từ git ba slide đã bỏ (Cắt đoạn, Lọc + MMR, Ghi nguồn) ở commit `b328740`, viết lại theo khung mới; thêm slide mới.
2. Làm lại từ đầu theo khung infographic: mất demo và animation đã kiểm, không được thêm gì.
3. Giữ nguyên deck, thêm một phần RAG ở cuối: không đổi được trọng tâm bài.

Ba slide không thuộc RAG (Ví dụ mẫu, Điều khiển thiết bị, Rào chắn): Linh chọn **gộp thành một slide**, thay vì bỏ hẳn. Lý do: chúng là một phần của việc làm model nhỏ "đủ tốt", và câu tưới trong demo cần chỗ dựa.

## Đã quyết

- Tiêu đề slide 1: **"Từ tài liệu đến câu trả lời: RAG với model nhỏ"**. Dòng phụ: "Nền tảng, cách làm, và khi nào một model nhỏ là đủ. Ví dụ: kỹ thuật ươm giá đỗ."
- `<title>` của trang: **"RAG với model nhỏ"** (quyết định của Claude: tên tab cần 2–4 từ).
- Dàn ý 19 slide dưới đây.

## Dàn ý

Các phần trên thanh đáy (`data-part`): Mở đầu · RAG là gì · Nạp & cắt · Tìm & ghép · Đo & demo · Kết.

| # | Slide | Phần | Phút | Nguồn gốc |
|---|---|---|---|---|
| 1 | Tiêu đề | Mở đầu | 0,5 | sửa s01 |
| 2 | Câu hỏi xuyên suốt: "Ủ giá đỗ cần nhiệt độ bao nhiêu?" | Mở đầu | 1 | giữ s02 |
| 3 | Chọn model theo việc | Mở đầu | 1,5 | sửa s03 |
| 4 | LLM là máy đoán chữ tiếp theo | RAG là gì | 1 | giữ s04 |
| 5 | Train hay cho đọc sách | RAG là gì | 1,5 | giữ s05 |
| 6 | RAG là thi mở sách, và so với LLM không có RAG | RAG là gì | 1,5 | sửa s06 |
| 7 | Bản đồ pipeline | RAG là gì | 1,5 | mới |
| 8 | Nạp tài liệu | Nạp & cắt | 1,5 | sửa s07 |
| 9 | Cắt đoạn | Nạp & cắt | 2 | khôi phục s08 |
| 10 | Embedding và lưu trữ | Nạp & cắt | 1,5 | sửa s09 |
| 11 | Tìm kiếm: theo nghĩa + từ khoá, lọc điểm, MMR | Tìm & ghép | 2 | gộp s10 + s11 cũ |
| 12 | Ghép đề bài, khi hai cuốn sách cãi nhau | Tìm & ghép | 1,5 | sửa s12 |
| 13 | Ghi nguồn | Tìm & ghép | 1 | khôi phục s13 |
| 14 | Ngoài RAG: giữ model nhỏ đi đúng đường | Tìm & ghép | 1,5 | gộp s14 + s16 + s17 |
| 15 | Các loại RAG, dự án đứng ở đâu | Tìm & ghép | 1 | mới |
| 16 | Chấm bài: "đủ tốt" là một con số | Đo & demo | 1,5 | sửa s18 |
| 17 | Demo trực tiếp | Đo & demo | 6 | giữ s19 |
| 18 | Ranh giới: chỗ model nhỏ vẫn sai | Đo & demo | 1,5 | sửa s20 |
| 19 | Kết | Kết | 1 | sửa s21 |

Tổng khoảng 30,5 phút.

### Nội dung từng slide sửa hoặc mới

**1 · Tiêu đề.** Như mục Đã quyết. Hình mầm giá và mạng lưới giữ nguyên.

**3 · Chọn model theo việc.** Giữ hình máy của mình và cloud. Đổi trọng tâm: model lớn trên cloud thì câu hỏi và tài liệu rời khỏi máy, trả phí theo lượt, mất mạng là dừng; model nhỏ chạy local thì ngược lại nhưng biết ít. Câu hỏi của cả bài: với một việc cụ thể, model nhỏ cộng RAG có đủ không, đo thế nào. Không đưa số tiền hay tốc độ.

**6 · RAG là thi mở sách.** Giữ ba bước Tìm, Ghép vào đề, Trả lời bằng lượt chạy thật (r3, case `bs-kb-temp`). Thêm phần so sánh cùng một câu hỏi, cùng model 3B: không có RAG thì trả lời "20–25°C", nhầm "ủ" với lên men; có RAG thì ra 27–30°C. Cả hai câu lấy từ bản ghi demo ngày 20/11 (`demo-recordings`, key `bs-kb-temp`).

**7 · Bản đồ pipeline (mới).** Hai dải:
- Chuẩn bị một lần: Nạp → Cắt đoạn → Embedding → Lưu.
- Mỗi câu hỏi: Câu hỏi → Embedding câu hỏi → Tìm → Ghép đề → Model sinh câu trả lời → Ghi nguồn.

Mỗi trạm ghi số slide sẽ nói về nó. Slide này là mục lục của phần giữa bài; slide 19 dùng lại đúng bản đồ này.

**8 · Nạp tài liệu.** Giữ luồng khu chờ → người duyệt → thư viện (46.414 → 9.952 ký tự). Thêm:
- Ba loại nguồn: PDF đọc bằng opendataloader-pdf (`src/rag/scrape/pdf.ts`); trang web qua Crawl4AI, dự phòng bằng cheerio (`scrape/run.ts`); hồ sơ cây và danh mục bệnh là JSON soạn tay (`src/rag/ingest.ts`, `ingestDiseases.ts`).
- Một bản ghi tài liệu thật từ `data/docs/bean-sprout.jsonl`, rút gọn, có các trường `source_url`, `category`, `title`, `date`, `text`, `plant`. Metadata này đi theo từng đoạn và là chỗ dòng "Nguồn tham khảo" lấy tên.
- Làm sạch: sửa ký hiệu độ (`30oC` → `30°C`, lỗi PDF `300C`) trong `scrape/markdown.ts`.

**9 · Cắt đoạn.** Khôi phục slide s08 (ví dụ "Do đó", đoạn 2 và 3 tài liệu ĐH Cần Thơ, gối 79 ký tự). Thêm bảng bốn chiến lược: kích thước cố định, đệ quy, theo nghĩa, theo cấu trúc. Đánh dấu dự án dùng:
- Kiểu đệ quy: tách theo dòng, rồi theo câu (. ! ? ;), câu quá 600 ký tự thì tách theo từ (`src/rag/textChunk.ts`).
- Theo cấu trúc cho hồ sơ cây: mỗi mục (tưới nước, thu hoạch…) cắt riêng, mang nhãn ở đầu (`src/rag/ingest.ts`).
- Không dùng cắt theo nghĩa.

Tham số: 600 ký tự, gối 80, độ dài tính theo ký tự chứ không theo token; đoạn cuối ngắn hơn 1/3 thì gộp vào đoạn trước; bỏ đoạn dưới 40 ký tự.

**10 · Embedding và lưu trữ.** Giữ bản đồ ý nghĩa (minh hoạ). Thêm ba ý:
- bge-m3, vector 1024 chiều, có cache theo nội dung và tên model (`embedCache.ts`).
- Bỏ đoạn gần trùng: cosine > 0,95 (`dedupe.ts`).
- Lưu: không dùng vector DB; so từng đoạn trong RAM (`store.ts`), đủ cho vài trăm đoạn (kho giá đỗ có 30). Sửa tài liệu xong thì nạp lại bằng `POST /api/setup/rag/rebuild`, không cần khởi động lại.

**11 · Tìm kiếm.** Gộp s10 (theo nghĩa + từ khoá, câu hỏi nước kẹo, số thật r4 `bs-kb-banned`) với s11 cũ (lọc điểm 0,15 và MMR λ = 0,7), chia theo bước animation. Nhắc truy vấn được ghép thêm câu hỏi trước đó (`retrieve.ts`, `prevQuery`).

**12 · Ghép đề bài.** Mở bằng cấu trúc đề bài gửi model: luật trả lời, khoảng tối ưu từ hồ sơ cây, ví dụ mẫu, các đoạn tìm được (mỗi đoạn có nhãn và nguồn), câu hỏi. Lấy từ khối "Đề bài gửi model" của s14 hiện tại. Phần còn lại giữ s12: hai nguồn cãi nhau (27–30°C và 22–24°C), hồ sơ thắng, hồ sơ vẫn là bản nháp.

**13 · Ghi nguồn.** Khôi phục slide s13 (câu nước kẹo, số cặp hai chữ hiếm 23/22/5/3, quy tắc ≥ 3 cặp).

**14 · Ngoài RAG.** Một slide, ba ý, mỗi ý một ví dụ thật ngắn:
- Ví dụ mẫu: mỗi cây một bộ, giá đỗ "tắt đèn" thay vì "bật đèn".
- Rào chắn: chữ Nga, chữ Trung (`4 часов`), đổi "h" thành "giờ", bảng chữ cho phép.
- Điều khiển thiết bị có hỏi lại: đọc chạy ngay, điều khiển phải "Có/Không".

Không trình bày thành hàng ba thẻ giống nhau. Chi tiết của s14, s16, s17 cũ chuyển vào ghi chú.

**15 · Các loại RAG (mới).** Bốn loại: RAG cơ bản, RAG nâng cao (rerank, viết lại truy vấn, lọc theo metadata), Hybrid, đa phương thức. Đặt dự án lên đó:
- Có: hybrid (BM25 + RRF).
- Có một phần của RAG nâng cao: MMR (đa dạng hoá, không phải reranker), ghép câu hỏi trước vào truy vấn, lọc theo cây lúc nạp.
- Không có: reranker riêng, viết lại truy vấn bằng LLM, đa phương thức (PDF đọc chữ, ảnh bị bỏ: `imageOutput: 'off'`).

**16 · Chấm bài.** Giữ bảng số hiện tại. Đổi khung: đây là cách quyết định model nhỏ đã đủ cho việc chưa, tức là đo trên bộ câu hỏi của chính việc đó.

**17 · Demo.** Giữ nguyên. Chỉ cập nhật chữ "slide N" và ghi chú.

**18 · Ranh giới.** Giữ ba lỗi thật của vòng mới nhất. Đổi khung: đây là loại câu model nhỏ hụt (trộn hai quy trình, chép điều kiện sang chỗ không liên quan, ghi sai nguồn). Gặp loại này thì mới cân nhắc model lớn hơn và đo lại. Không khẳng định model lớn sẽ làm đúng.

**19 · Kết.** Dùng lại bản đồ pipeline của slide 7, các trạm sáng dần. Ba ý mang về:
- Chọn model theo việc: việc hẹp, có RAG tốt thì model nhỏ có thể đủ.
- Chất lượng RAG nằm ở dữ liệu: chọn nguồn, duyệt, cắt, ghi nguồn.
- Đo rồi mới quyết.

Câu cuối: giá đỗ chỉ là ví dụ, lĩnh vực khác đi đúng các bước này.

### Mỗi slide

- Ghi chú có "Mở", "Ý chính", "Nguồn" (file trong repo) và "Có thể bị hỏi" khi cần.
- Tổng phút theo bảng trên.

## Để người dựng tự quyết

- Bố cục và animation của slide 7, 14, 15 và phần thêm ở 3, 6, 8, 9, 10, 12. Theo hệ màu, font và quy tắc chiếu đã có.
- `id` của slide mới, tên lớp CSS, thứ tự bước animation.
- Câu chữ cụ thể trong khuôn khổ trên.
- Cách sắp xếp lại test: bảng slide, các fact được ghim, bảng tham chiếu "slide N".

## Sửa đổi 2026-11-25 (đã duyệt 2026-11-25)

**Mục đích bài:** RAG, và làm một model thông số thấp trả lời đúng hơn nhờ dữ liệu, có so sánh với fine-tuning. Giá đỗ chỉ là demo nhỏ, không có slide nào giới thiệu nó. Linh chọn giữ các ví dụ thật của dự án trên slide kỹ thuật, gọi chúng là "tài liệu mẫu" hay "câu hỏi mẫu", thay vì đổi sang ví dụ trung tính.

**Quy tắc:** tiêu đề, nhãn nhỏ, dòng phụ và câu kết của mọi slide, trừ slide demo, không nhắc "giá đỗ". Nội dung trích dẫn (đoạn tài liệu, câu trả lời thật) được giữ nguyên.

**Thay đổi:**

1. **Bỏ slide 2** ("Ủ giá đỗ cần nhiệt độ bao nhiêu?"). Câu hỏi này vẫn là câu soạn sẵn đầu tiên của demo.
2. **Slide 1:** giữ tiêu đề. Dòng phụ mới: "Làm một model thông số thấp trả lời đúng nhờ dữ liệu: RAG từ nền tảng đến cách làm, và so với fine-tuning."
3. **Slide mới "RAG và fine-tuning"**, đặt ngay sau slide "Train hay cho đọc sách" (phần RAG là gì, 2 phút). Bảng so sánh theo từng tiêu chí, không có con số:

   | Tiêu chí | Fine-tuning | RAG |
   |---|---|---|
   | Thay đổi gì | Trọng số model | Đề bài mỗi lượt hỏi |
   | Dữ liệu cần | Nhiều cặp hỏi–đáp mẫu soạn sẵn | Tài liệu gốc đã duyệt |
   | Chi phí | GPU và thời gian huấn luyện | Embedding và lưu trữ |
   | Cập nhật kiến thức | Huấn luyện lại | Sửa tài liệu rồi nạp lại |
   | Truy nguồn | Không chỉ ra được | Ghi nguồn từng đoạn |
   | Ảo giác với dữ liệu riêng | Vẫn có thể bịa | Giảm khi tìm đúng đoạn, vẫn sai khi tìm lệch |
   | Mạnh ở | Cách nói, định dạng, giọng điệu | Kiến thức cụ thể, hay thay đổi |

   Dòng cuối: kết hợp được: fine-tune cho cách nói, RAG cho kiến thức. Dự án chỉ dùng RAG và ví dụ mẫu. Ghi chú trích file của dự án ở những chỗ dự án có làm: nạp lại, ghi nguồn, ví dụ mẫu.
4. **Slide "Train hay cho đọc sách"** rút còn 1 phút. Chi tiết chuyển sang slide so sánh.
5. **Slide Chấm bài:** tiêu đề bỏ "giá đỗ", thành "Chấm bài: model nhỏ đã đủ chưa". Bảng số giữ nguyên, ghi "12 câu hỏi mẫu".
6. **Slide Ghép đề bài:** băng rôn đỏ thành câu chung: "Khi nguồn mâu thuẫn, chọn số nào là việc của người duyệt, không phải của AI."
7. **Slide Kết:**
   - Ba ý mang về:
     - (1) "Model nhỏ, dữ liệu tốt: với một việc hẹp, RAG kỹ giúp model nhỏ trả lời đúng; khi đó dùng model lớn là lãng phí."
     - (2) "Kiến thức hay đổi và cần nguồn thì dùng RAG; cần đổi cách nói thì mới nghĩ tới fine-tune."
     - (3) "Đo, đừng đoán", giữ như cũ.
   - Câu cuối: "Lĩnh vực nào cũng đi đúng các bước này: thay bộ tài liệu và ví dụ mẫu."
8. **Thời lượng:** "Chọn model theo việc" từ 1,5 xuống 1 phút; tổng vẫn 30,5 phút.
9. **Thứ tự mới, 19 slide:** Tiêu đề, Chọn model theo việc, LLM đoán chữ, Train hay cho đọc sách, **RAG và fine-tuning**, RAG là thi mở sách, Bản đồ pipeline, Nạp tài liệu, Cắt đoạn, Embedding, Tìm kiếm, Ghép đề bài, Ghi nguồn, Ngoài RAG, Các loại RAG, Chấm bài, Demo, Ranh giới, Kết.

## Sửa đổi 2026-11-26 (đã duyệt 2026-11-26)

**Lý do:** người nghe cần biết "model nhỏ" là cỡ nào và đọc được tên model trên Hugging Face trước khi vào RAG.

**Thay đổi:**

1. **Hai slide mới ngay sau "Chọn model theo việc"** (phần Mở đầu):
   - "Ý nghĩa tên model" (2 phút): tách từng phần của `Qwen2.5-3B-Instruct`, `gemma-4-E2B-it`, `Qwen3-30B-A3B-Instruct-2507` (họ và phiên bản, B = tỷ tham số, Instruct/it và Base, E = hiệu dụng, A = kích hoạt (MoE), ngày phát hành). Số của Gemma và Qwen3 lấy từ model card.
   - "Định dạng và mức nén" (1,5 phút): tách đường dẫn tải về, các mức BF16/Q8_0/Q4_K_M, và dung lượng thật của các file model trên máy demo (thanh dài theo số byte), kèm phép nhẩm GB ≈ tỷ tham số × số bit ÷ 8 ghi rõ là ước lượng.
2. **Demo** từ 6 xuống 5 phút; **tổng 33 phút**, 21 slide.
3. Mọi "slide N" và số trên bản đồ pipeline dời theo thứ tự mới.
4. **Slide 1:** dòng thứ hai của tiêu đề và tên tab đổi từ "RAG với model nhỏ" thành "RAG với bộ não AI".
5. **Slide 1:** tiêu đề chính đổi từ "Từ tài liệu đến câu trả lời" thành "Cho AI đọc trước khi trả lời", vì câu này nói được RAG làm gì. Tên tab giữ "RAG với bộ não AI".

## Sửa đổi 2026-11-27: bảng màu kem, đen, hồng lan

- Nền sáng: nền #ECE6DC, chữ #050505. Hồng lan #E65BC4 chỉ dùng cho hình minh hoạ slide 1 (token `--bloom`), vì trên nền kem nó chỉ đạt 2,5:1. Chữ và nút màu nhấn dùng hồng đậm #AD2C88 (4,8:1).
- Nền tối: nền #050505, chữ #ECE6DC, màu nhấn #E65BC4 (6,5:1).
- Các màu mang nghĩa (xanh, cam cảnh báo, đỏ lỗi, vàng) giữ vai trò, đậm hơn ở nền sáng để mọi màu chữ đạt 4,5:1 trên nền ở cả hai theme.
