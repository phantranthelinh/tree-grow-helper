import { plantDisplayName } from '../domain/profiles'
import type { ChatMessage, LlmEngine } from '../llm'
import { buildSystemPrompt } from '../llm/prompt'
import { sanitizeArgs } from '../mcp/args'
import type { McpGateway, McpTool } from '../mcp/client'
import { describeMcpError, isRouteErrorText } from '../mcp/errors'
import type { PendingAction, SessionStore } from '../memory/sessions'
import {
  AGENT_DECISION_JSON_SCHEMA,
  AGENT_DECISION_SCHEMA_NAME,
  AgentDecisionSchema,
  type AgentDecision,
} from './decision'
import { createPendingAction, executeAction } from './confirmation'
import { JsonStringFieldStreamer } from './streamParser'
import type { ChatStreamEvent, OrchestratorDeps, PendingActionView } from './types'

/** What a decision turn produced: the parsed decision plus the text already sent to the client. */
export interface DecisionOutcome {
  decision: AgentDecision | null
  emittedText: string
}

export const FALLBACK_REPLY = 'Xin lỗi, mình chưa xử lý được yêu cầu. Bạn nói rõ hơn giúp mình nhé.'
export const READ_SUMMARY_FALLBACK = 'Mình đã đọc số liệu nhưng chưa tóm tắt được, bạn thử lại giúp mình nhé.'
export const EXHAUSTED_FALLBACK = 'Mình đã xem dữ liệu nhưng chưa thể kết luận, bạn hỏi cụ thể hơn nhé.'
export const RETRY_NUDGE = 'Chỉ trả về đúng MỘT JSON hợp lệ theo schema, không thêm chữ nào khác.'
export const PROSE_ANSWER_INSTRUCTION =
  'Lần này KHÔNG trả JSON. Hãy viết câu trả lời cho người dùng bằng tiếng Việt thành MỘT đoạn văn liền mạch, ' +
  'ngắn gọn (2-5 câu), KHÔNG dùng gạch đầu dòng hay danh sách, và KHÔNG kết thúc bằng dấu hai chấm.'

/**
 * True when a reply decision's `message` shows the documented small-model
 * failure: the model crammed the whole answer into the JSON string and
 * abandoned it — empty, or a dangling-colon lead-in ("… gồm:") with no body
 * (finish_reason=stop, not a token cutoff). The prompt's prose rule asks the
 * model not to do this; this is the structural net for when it does anyway, so
 * the fix does not depend on any one model honoring that rule. Such a reply is
 * regenerated as unconstrained prose instead of being shipped.
 */
export function isTruncatedReply(message: string): boolean {
  const t = message.trim()
  if (t === '') return true
  return t.endsWith(':') || t.endsWith('：')
}

/**
 * True when text contains Cyrillic, CJK, kana or Hangul. The 3B sometimes
 * code-switches mid-sentence (typically at an hour quantity); Vietnamese
 * diacritics and unit symbols (°, µ, –, ×, ²) sit outside these ranges.
 */
export function hasForeignScript(text: string): boolean {
  return /[Ѐ-ӿ　-ヿ㐀-䶿一-鿿가-힯]/.test(text)
}

/**
 * Emit whatever part of the final reply the live stream didn't already cover.
 * The streamed text is normally a strict prefix of the reply (or empty in
 * buffered mode); anything else means the stream diverged, so tell the client
 * to start over with the authoritative text.
 */
export function* emitRemainder(target: string, emitted: string): Generator<ChatStreamEvent> {
  if (emitted === target) return
  if (emitted && target.startsWith(emitted)) {
    yield { type: 'token', text: target.slice(emitted.length) }
    return
  }
  if (emitted) yield { type: 'reset' }
  yield { type: 'token', text: target }
}

function extractJson(raw: string): string {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  return start >= 0 && end > start ? raw.slice(start, end + 1) : raw
}

export function parseDecision(raw: string): AgentDecision | null {
  try {
    const parsed = AgentDecisionSchema.safeParse(JSON.parse(extractJson(raw)))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * The user-facing text of a regenerated answer. The repair call shares the decision system prompt, which
 * demands JSON, so the model sometimes answers with a decision object anyway; ship its message, never the JSON.
 * Anything that looks like JSON but does not parse (concatenated objects, a truncated one) yields its first
 * "message" string or '' — the caller then ships the fallback. A tool decision yields '' because no action
 * is pending, so its lead-in ("Mình sẽ bật bơm.") would promise something that will not happen.
 */
export function replyTextOf(raw: string): string {
  const decision = parseDecision(raw)
  if (decision) return decision.type === 'reply' ? decision.message.trim() : ''
  if (!raw.includes('{"')) return raw.trim()
  const scanner = new JsonStringFieldStreamer()
  let message = ''
  for (const event of scanner.push(raw)) {
    if (event.kind === 'message') message += event.text
  }
  return message.trim()
}

export function toView(p: PendingAction): PendingActionView {
  return { id: p.id, summary: p.summary, tool: p.tool, args: p.args }
}

/** Drop model-hallucinated args not declared by the tool's schema before it reaches the MCP. */
export function sanitizeToolArgs(
  tools: McpTool[],
  toolName: string,
  args: Record<string, unknown>,
): Record<string, unknown> {
  return sanitizeArgs(
    tools.find((t) => t.name === toolName),
    args,
  )
}

/**
 * Run a read tool and turn any failure into text for the model. An aborted turn is the exception: it throws, so
 * the loop stops instead of deciding again on a "could not call" result and remembering a turn nobody received.
 */
export async function callReadTool(
  mcp: McpGateway,
  toolName: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<{ text: string; routeError: boolean }> {
  try {
    const res = await mcp.callTool(toolName, args)
    signal?.throwIfAborted()
    if (res.isError) {
      const detail = res.text || 'thiết bị báo lỗi'
      const routeError = isRouteErrorText(detail)
      return {
        text: routeError
          ? `⚠️ MCP không tìm thấy/route sai khi gọi "${toolName}": ${detail}`
          : `Lỗi: ${detail}`,
        routeError,
      }
    }
    return { text: res.text || '(không có dữ liệu)', routeError: false }
  } catch (err) {
    signal?.throwIfAborted()
    const info = describeMcpError(err)
    const hint = info.route ? ' — kiểm tra lại route/URL MCP hoặc tên tool.' : ''
    return { text: `⚠️ Không gọi được MCP tool "${toolName}": ${info.message}${hint}`, routeError: info.route }
  }
}

export function remember(
  sessions: SessionStore,
  userId: string,
  sessionId: string,
  userMessage: string,
  assistantReply: string,
): void {
  sessions.append(
    userId,
    sessionId,
    { role: 'user', content: userMessage },
    { role: 'assistant', content: assistantReply },
  )
}

/** The slice of deps the decision calls need. */
export interface DecideDeps {
  llm: LlmEngine
  decisionTemp?: number
  decisionMaxTokens?: number
}

export async function decideBuffered(deps: DecideDeps, messages: ChatMessage[]): Promise<AgentDecision | null> {
  const opts = { temperature: deps.decisionTemp, maxTokens: deps.decisionMaxTokens }
  const raw = await deps.llm.completeJson(messages, AGENT_DECISION_JSON_SCHEMA, AGENT_DECISION_SCHEMA_NAME, opts)
  const decision = parseDecision(raw)
  if (decision) return decision
  // one retry with a stricter nudge
  const raw2 = await deps.llm.completeJson(
    [...messages, { role: 'user', content: RETRY_NUDGE }],
    AGENT_DECISION_JSON_SCHEMA,
    AGENT_DECISION_SCHEMA_NAME,
    opts,
  )
  return parseDecision(raw2)
}

/**
 * Streaming twin of decideBuffered(): same two attempts and nudge, but tokens of the
 * decision's message field go out live. A failed attempt that already
 * emitted text is undone with a `reset` before the next attempt (or the
 * fallback) speaks.
 */
export async function* decideStreaming(
  deps: DecideDeps,
  messages: ChatMessage[],
  signal?: AbortSignal,
): AsyncGenerator<ChatStreamEvent, DecisionOutcome, unknown> {
  const first = yield* streamDecisionAttempt(deps, messages, signal)
  if (first.decision) return first
  if (first.emittedText) yield { type: 'reset' }
  const second = yield* streamDecisionAttempt(deps, [...messages, { role: 'user', content: RETRY_NUDGE }], signal)
  if (second.decision) return second
  if (second.emittedText) yield { type: 'reset' }
  return { decision: null, emittedText: '' }
}

/**
 * One streamed decision attempt. Message text is held back until the
 * scanner reports the decision's `type`: a reply streams live, anything
 * else stays off the wire (the parsed decision still carries it). If the
 * scanner never sees `type` (e.g. the provider buffers the whole JSON into
 * one delta), nothing is emitted here and emitRemainder sends the full
 * reply afterwards.
 */
async function* streamDecisionAttempt(
  deps: DecideDeps,
  messages: ChatMessage[],
  signal?: AbortSignal,
): AsyncGenerator<ChatStreamEvent, DecisionOutcome, unknown> {
  const scanner = new JsonStringFieldStreamer()
  let emittedText = ''
  let held = ''
  let gate: 'pending' | 'open' | 'closed' = 'pending'
  const stream = deps.llm.completeJsonStream(messages, AGENT_DECISION_JSON_SCHEMA, AGENT_DECISION_SCHEMA_NAME, {
    temperature: deps.decisionTemp,
    maxTokens: deps.decisionMaxTokens,
    signal,
  })
  for await (const delta of stream) {
    for (const event of scanner.push(delta)) {
      if (event.kind === 'message') {
        if (gate === 'open') {
          emittedText += event.text
          yield { type: 'token', text: event.text }
        } else if (gate === 'pending') {
          held += event.text
        }
      } else if (event.kind === 'field' && event.key === 'type' && gate === 'pending') {
        if (event.value === 'reply') {
          gate = 'open'
          if (held) {
            emittedText += held
            yield { type: 'token', text: held }
            held = ''
          }
        } else {
          gate = 'closed'
          held = ''
        }
      }
    }
  }
  return { decision: parseDecision(scanner.raw()), emittedText }
}

/** Anchor a user-facing sensor read as a pending offer and build the (Có/Không) prompt. */
export function anchorReadOffer(
  sessions: SessionStore,
  userId: string,
  sessionId: string,
  tool: string,
  args: Record<string, unknown>,
  message?: string,
): { reply: string; view: PendingActionView } {
  const pending = createPendingAction(tool, args, 'read')
  sessions.setPending(userId, sessionId, pending)
  const lead = message ? `${message}\n\n` : ''
  return { reply: `${lead}Bạn có muốn mình ${pending.summary} không? (Có/Không)`, view: toView(pending) }
}

/** Prompt for turning a raw sensor result into a Vietnamese answer (shared by both read paths). */
export function buildReadSummaryMessages(
  deps: OrchestratorDeps,
  userId: string,
  sessionId: string,
  pending: PendingAction,
  resultText: string,
): ChatMessage[] {
  const { sessions, profile, tools, fewshot } = deps
  const system = buildSystemPrompt({ profile, tools, fewshot })
  const history = sessions.getHistory(userId, sessionId)
  return [
    { role: 'system', content: system },
    ...history,
    {
      role: 'user',
      content: `[Kết quả ${pending.tool}]\n${resultText}\nHãy tóm tắt và trả lời người dùng bằng tiếng Việt, ngắn gọn, so với khoảng tối ưu của ${plantDisplayName(profile)} nếu phù hợp.`,
    },
  ]
}

/** Execute a confirmed sensor read and turn the raw result into a Vietnamese answer. */
export async function executeReadPending(
  deps: OrchestratorDeps,
  userId: string,
  sessionId: string,
  pending: PendingAction,
): Promise<string> {
  const toolCall = await callReadTool(deps.mcp, pending.tool, pending.args)
  if (toolCall.routeError) return toolCall.text
  const messages = buildReadSummaryMessages(deps, userId, sessionId, pending, toolCall.text)
  const text = await deps.llm.complete(messages, { temperature: deps.replyTemp })
  return text || READ_SUMMARY_FALLBACK
}

/** Streaming twin of executeReadPending: yields summary tokens, returns the final text. */
export async function* executeReadPendingEvents(
  deps: OrchestratorDeps,
  userId: string,
  sessionId: string,
  pending: PendingAction,
  signal?: AbortSignal,
): AsyncGenerator<ChatStreamEvent, string, unknown> {
  const toolCall = await callReadTool(deps.mcp, pending.tool, pending.args, signal)
  if (toolCall.routeError) {
    // Route/URL MCP sai hoặc tool không tồn tại: báo thẳng, đừng nhờ LLM tóm tắt.
    yield { type: 'token', text: toolCall.text }
    return toolCall.text
  }
  const messages = buildReadSummaryMessages(deps, userId, sessionId, pending, toolCall.text)
  let text = ''
  for await (const delta of deps.llm.completeStream(messages, { temperature: deps.replyTemp, signal })) {
    text += delta
    yield { type: 'token', text: delta }
  }
  if (!text) {
    text = READ_SUMMARY_FALLBACK
    yield { type: 'token', text }
  }
  return text
}

/**
 * Run a confirmed pending action and return the Vietnamese reply. A control action executes the device
 * command; a user-facing read runs the sensor tool then summarizes the result through one LLM turn.
 */
export async function runConfirmedAction(
  deps: OrchestratorDeps,
  userId: string,
  sessionId: string,
  pending: PendingAction,
): Promise<string> {
  if (pending.kind === 'read') return executeReadPending(deps, userId, sessionId, pending)
  const exec = await executeAction(deps.mcp, pending)
  return exec.text
}
