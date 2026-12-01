import type { ServerResponse } from 'node:http'
import type { FastifyReply } from 'fastify'

/**
 * Minimal Server-Sent Events plumbing for the hijacked /chat/stream response.
 * `no-transform` and `X-Accel-Buffering: no` keep reverse proxies (nginx…)
 * from buffering the stream.
 */
export function writeSseHead(raw: ServerResponse, extraHeaders?: Record<string, string>): void {
  raw.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
    ...extraHeaders,
  })
  // light-my-request's mock response has no flushHeaders.
  if (typeof raw.flushHeaders === 'function') raw.flushHeaders()
}

export interface SseStream {
  raw: ServerResponse
  /** Aborts when the client disconnects. */
  signal: AbortSignal
  /** Ends the response; a disconnect after this no longer aborts. */
  finish: () => void
}

/**
 * Take over `reply` as a raw SSE stream. Two things a bare `reply.hijack()` gets wrong are handled here:
 * - Headers that hooks already set on the reply (the CORS headers) are written too; hijacking skips Fastify's own
 *   header flush, and a browser page on another origin could not read the stream without them.
 * - The disconnect signal listens on the response. The request emits 'close' as soon as its body has been read
 *   (Node 18+), so listening there aborted every stream before its first token.
 */
export function startSse(reply: FastifyReply, extraHeaders?: Record<string, string>): SseStream {
  const inherited: Record<string, string> = {}
  for (const [name, value] of Object.entries(reply.getHeaders())) {
    if (value !== undefined) inherited[name] = Array.isArray(value) ? value.join(', ') : String(value)
  }
  reply.hijack()
  const raw = reply.raw
  writeSseHead(raw, { ...inherited, ...extraHeaders })
  const abort = new AbortController()
  let finished = false
  const onGone = () => {
    if (!finished) abort.abort()
  }
  raw.on('close', onGone)
  // A socket reset mid-write would otherwise surface as an unhandled 'error' and crash the process.
  raw.on('error', onGone)
  return {
    raw,
    signal: abort.signal,
    finish: () => {
      finished = true
      if (!raw.writableEnded) raw.end()
    },
  }
}

/** One `event: <name>` + single-line JSON `data:` frame. */
export function writeSseEvent(raw: ServerResponse, event: string, data: unknown): void {
  raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

/** Comment-line heartbeat so idle connections stay open; returns a stop function. */
export function startHeartbeat(raw: ServerResponse, intervalMs: number): () => void {
  const timer = setInterval(() => {
    raw.write(': ping\n\n')
  }, intervalMs)
  timer.unref?.()
  return () => clearInterval(timer)
}
