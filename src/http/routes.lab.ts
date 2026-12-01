import type { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import { CHUNK_STRATEGIES } from '../lab/chunkers'
import { LabNotReadyError, type RagLab } from '../lab/lab'
import { renderLabPage } from '../lab/page'
import { startSse, writeSseEvent } from './sse'

const ChunkBody = z.object({
  strategy: z.enum(CHUNK_STRATEGIES),
  size: z.number().int().min(100).max(4000),
  overlap: z.number().int().min(0).max(2000),
  breakPercentile: z.number().min(1).max(99).default(20),
})

const SearchBody = ChunkBody.extend({
  question: z.string().trim().min(1).max(500),
  hybrid: z.boolean().default(true),
  mmr: z.boolean().default(true),
  includeProfile: z.boolean().default(true),
})

const AnswerBody = SearchBody.extend({ mode: z.enum(['none', 'rag']) })

const NOT_CONFIGURED = { error: 'not_configured', message: new LabNotReadyError().message, setup: '/setup' }

function fail(reply: FastifyReply, err: unknown) {
  if (err instanceof LabNotReadyError) {
    reply.code(503)
    return NOT_CONFIGURED
  }
  // Every other failure here is an embedding or completion call to the LLM server.
  reply.code(502)
  return { error: 'llm_failed', message: `Gọi LLM thất bại: ${(err as Error).message}` }
}

/** The RAG Lab page and its JSON/SSE API (demo of chunking, retrieval/re-rank and answers with and without RAG). */
export function registerLabRoutes(app: FastifyInstance, lab: RagLab): void {
  app.get('/lab', { schema: { tags: ['lab'], summary: 'Trang RAG Lab (demo chunking, retrieval, trước/sau RAG)' } }, async (_req, reply) => {
    reply.type('text/html; charset=utf-8')
    return renderLabPage()
  })

  app.get('/api/lab/info', { schema: { tags: ['lab'], summary: 'Cây, embedding model, tài liệu và tham số retrieval' } }, async () =>
    lab.info(),
  )

  app.post('/api/lab/chunks', { schema: { tags: ['lab'], summary: 'Chunk các tài liệu theo một kỹ thuật' } }, async (req, reply) => {
    const parsed = ChunkBody.safeParse(req.body)
    if (!parsed.success) {
      reply.code(400)
      return { error: 'invalid_request', details: parsed.error.flatten() }
    }
    try {
      return await lab.chunk(parsed.data)
    } catch (err) {
      return fail(reply, err)
    }
  })

  app.post('/api/lab/search', { schema: { tags: ['lab'], summary: 'Retrieval có trace từng bước re-rank' } }, async (req, reply) => {
    const parsed = SearchBody.safeParse(req.body)
    if (!parsed.success) {
      reply.code(400)
      return { error: 'invalid_request', details: parsed.error.flatten() }
    }
    try {
      return await lab.search(parsed.data)
    } catch (err) {
      return fail(reply, err)
    }
  })

  app.post(
    '/api/lab/answer',
    {
      schema: {
        tags: ['lab'],
        summary: 'Câu trả lời của LLM, không RAG hoặc có RAG (SSE)',
        description:
          'Phản hồi `text/event-stream`: `prompt` `{messages, chunkIds}`, rồi các `token` `{text}`, kết thúc bằng ' +
          '`done` `{text, ms}` hoặc `error` `{message}`.',
      },
    },
    async (req, reply) => {
      const parsed = AnswerBody.safeParse(req.body)
      if (!parsed.success) {
        reply.code(400)
        return { error: 'invalid_request', details: parsed.error.flatten() }
      }
      if (!lab.ready()) {
        reply.code(503)
        return NOT_CONFIGURED
      }
      const { mode, ...cfg } = parsed.data

      const { raw, signal, finish } = startSse(reply)
      const t0 = Date.now()
      let text = ''
      try {
        for await (const ev of lab.answer(cfg, mode, signal)) {
          if (ev.type === 'prompt') {
            writeSseEvent(raw, 'prompt', { messages: ev.messages, chunkIds: ev.chunkIds })
          } else {
            text += ev.text
            writeSseEvent(raw, 'token', { text: ev.text })
          }
        }
        writeSseEvent(raw, 'done', { text, ms: Date.now() - t0 })
      } catch (err) {
        if (!signal.aborted) {
          req.log.error(err)
          writeSseEvent(raw, 'error', { message: `Gọi LLM thất bại: ${(err as Error).message}` })
        }
      } finally {
        finish()
      }
    },
  )
}
