# TODO trước buổi trình bày

Deck: [docs/presentation/rag-deck.html](docs/presentation/rag-deck.html) · Sổ tay demo RAG Lab: [docs/presentation/rag-lab-demo.html](docs/presentation/rag-lab-demo.html)

## Chuẩn bị máy (làm trước, khi còn thời gian sửa)

- [ ] Kiểm tra `.env` không đặt `DEFAULT_PLANT` sang cây khác (mặc định là giá đỗ).
- [ ] Mở LM Studio, nạp **qwen2.5-3b-instruct** và embedding model **bge-m3**.
- [ ] Trong LM Studio bật **Enable CORS** (Developer → Server).
- [ ] Chạy server: `npm start`.
- [ ] Mở `http://localhost:8787/setup`, chờ trạng thái sẵn sàng.
- [ ] Mở `http://localhost:8787/lab`, kiểm tra chấm xanh "LLM sẵn sàng".
- [ ] Ghi lại bản ghi dự phòng cho slide demo: `npm run deck:record` (khi server và LM Studio đang chạy). Bản ghi hiện tại là ngày 02/12.

## Thử deck và demo một lượt

- [ ] Mở deck qua Live Server: `http://127.0.0.1:5500/docs/presentation/rag-deck.html`.
- [ ] Bấm **P** để mở cửa sổ người nói. Nếu Chrome chặn popup: bấm biểu tượng chặn trên thanh địa chỉ → "Luôn cho phép" cho `127.0.0.1:5500`.
- [ ] Kiểm tra cửa sổ người nói đổi theo khi bấm → / ← (slide, bước, ghi chú, slide tiếp theo, đồng hồ).
- [ ] Slide 17 (demo): hai đèn xanh, chạy thử đủ 4 câu soạn sẵn.
- [ ] Nút "Phát bản ghi" chạy được (phương án khi demo hỏng).
- [ ] RAG Lab chạy đủ 3 phần theo sổ tay: Chunking → "6-BAP là gì?" → trước/sau RAG ("Ủ giá đỗ cần nhiệt độ bao nhiêu?").

## Teams

- [ ] Share → **Window** → chọn cửa sổ trình duyệt có deck (không share cả màn hình).
- [ ] Mở RAG Lab ở **tab mới trong cùng cửa sổ trình duyệt** để Teams vẫn share đúng cửa sổ.
- [ ] Đặt cửa sổ người nói ở màn hình khác, hoặc cạnh cửa sổ deck, không chồng lên.
- [ ] Phím tắt: → / Space bước tiếp · ← lùi · **P** cửa sổ người nói · **F** toàn màn hình · Esc thoát ô nhập ở slide demo.

## Thứ tự bài (17 slide, khoảng 34 phút)

1. Tiêu đề · 2. Local model · 3. Đọc tên model · 4. Mức nén và bộ nhớ · 5. Model chỉ biết những gì có lúc train · 6. Hai cách đưa kiến thức mới cho model · 7. Fine-tuning tổng quan · 8. Fine-tune hay RAG · 9. Toàn cảnh RAG · 10. Chunking · 11. Embedding · 12. Hybrid search · 13. Augmentation · 14. Eval · 15. Những lỗi eval chưa bắt được · 16. Tóm tắt · 17. Demo (slide này + RAG Lab)
