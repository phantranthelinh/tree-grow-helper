import { describe, expect, it } from 'vitest'
import { section, text } from './deckHarness'

describe('task 7 slides', () => {
  it('frames the eval as the decision and the errors as the boundary', () => {
    expect(text('s18-eval')).toContain('bộ câu hỏi của chính việc đó')
    expect(text('s20-still-wrong')).toContain('cân nhắc model lớn hơn')
    expect(text('s20-still-wrong')).not.toMatch(/model lớn (hơn )?(sẽ|chắc chắn)/)
  })

  it('ends on three takeaways and a next step', () => {
    expect(section('s21-recap').split('<aside')[0]?.match(/<li\b/g)?.length).toBe(3)
    for (const s of ['RAG: cho LLM đọc đúng tài liệu, rồi đo', 'Kiến thức đến từ tài liệu, không từ train lại.', 'Mỗi bước đều quyết định chất lượng.', 'Đo, đừng đoán.', 'Kiến thức hay đổi và cần nguồn thì dùng RAG', 'Bắt đầu:']) expect(text('s21-recap')).toContain(s)
    expect(text('s21-recap')).not.toMatch(/Cảm ơn/)
  })
})
