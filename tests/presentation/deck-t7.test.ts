import { describe, expect, it } from 'vitest'
import { notes, section, text } from './deckHarness'

describe('task 7 slides', () => {
  it('places the project among the kinds of RAG', () => {
    for (const s of ['RAG cơ bản', 'RAG nâng cao', 'Hybrid', 'Đa phương thức', 'BM25', 'MMR', 'reranker', 'viết lại truy vấn', 'ảnh']) expect(text('s24-rag-types')).toContain(s)
    for (const s of ['imageOutput', 'src/rag/retrieve.ts', 'src/rag/ingestDocs.ts']) expect(notes('s24-rag-types')).toContain(s)
  })

  it('frames the eval as the decision and the errors as the boundary', () => {
    expect(text('s18-eval')).toContain('bộ câu hỏi của chính việc đó')
    expect(text('s20-still-wrong')).toContain('cân nhắc model lớn hơn')
    expect(text('s20-still-wrong')).not.toMatch(/model lớn (hơn )?(sẽ|chắc chắn)/)
  })

  it('ends on two lanes without numbers', () => {
    const labels = [...section('s21-recap').matchAll(/class="s21-st"[^>]*>([^<]+)/g)].map((m) => (m[1] as string).trim())
    expect(labels).toEqual([
      'Nạp tài liệu', 'Cắt đoạn', 'Embedding', 'Lưu',
      'Câu hỏi', 'Embedding câu hỏi', 'Tìm', 'Ghép đề', 'Model sinh câu trả lời', 'Ghi nguồn',
    ])
    expect(section('s21-recap')).not.toMatch(/<b>\d+<\/b>|<small>/)
    for (const s of ['Model nhỏ, dữ liệu tốt', 'Kiến thức hay đổi và cần nguồn thì dùng RAG', 'Đo, đừng đoán', 'Lĩnh vực nào cũng đi đúng các bước này']) expect(text('s21-recap')).toContain(s)
  })
})
