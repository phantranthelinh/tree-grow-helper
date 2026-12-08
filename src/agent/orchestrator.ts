import { type PlantProfile, plantDisplayName } from '../domain/profiles'
import type { ChatMessage, LlmEngine } from '../llm'
import { assembleMessages, buildSystemPrompt, knowledgeLabel } from '../llm/prompt'
import { sanitizeArgs } from '../mcp/args'
import type { McpGateway, McpTool } from '../mcp/client'
import { describeDeviceApiError, describeMcpError, isRouteErrorText } from '../mcp/errors'
import { classifyTool, confirmsBeforeRead } from '../mcp/policy'
import type { PendingAction, SessionStore } from '../memory/sessions'
import type { InMemoryVectorStore } from '../rag/store'
import { type RetrievedChunk, retrieve } from '../rag/retrieve'
import {
  AGENT_DECISION_JSON_SCHEMA,
  AGENT_DECISION_SCHEMA_NAME,
  AgentDecisionSchema,
  type AgentDecision,
} from './decision'
import { createPendingAction, detectConfirmation, executeAction } from './confirmation'
import { bigramDocFreq, withReplyNotes } from './replyNotes'
import { JsonStringFieldStreamer } from './streamParser'

export interface PendingActionView {
  id: string
  summary: string
  tool: string
  args: Record<string, unknown>
}

export interface ChatResult {
  reply: string
  pendingAction: PendingActionView | null
}

/** One chat turn as an incremental event stream (SSE-friendly). */
export type ChatStreamEvent =
  | { type: 'token'; text: string }
  | { type: 'tool_status'; tool: string; note: string }
  | { type: 'reset' }
  | { type: 'done'; reply: string; pendingAction: PendingActionView | null }

/** What a decision turn produced: the parsed decision plus the text already sent to the client. */
interface DecisionOutcome {
  decision: AgentDecision | null
  emittedText: string
}

export interface OrchestratorDeps {
  llm: LlmEngine
  mcp: McpGateway
  store: InMemoryVectorStore
  sessions: SessionStore
  profile: PlantProfile
  tools: McpTool[]
  fewshot?: string
  /**
   * Device ids on the MCP account. The few-shot examples name "esp32-01", so a user who names no device gets
   * that id back; with exactly one device on the account it can only mean that one. Unset = args go as decided.
   */
  listDeviceIds?: () => Promise<string[]>
  // init.ts passes every field below from config.ts, so the app runs on the config defaults (env var in
  // brackets). "Unset" is what the orchestrator falls back to when a caller omits the field, e.g. tests.
  /** Max agent turns per message. App default 3 (MAX_TOOL_STEPS). */
  maxToolSteps: number
  /** Take a control decision made without the retrieved knowledge (routeControl). App default on (AGENT_CONTROL_FIRST=0 turns it off); unset = off. */
  controlFirst?: boolean
  /** Chunks kept for the prompt. App default 4 (RAG_TOP_K). */
  ragTopK: number
  /** Drop retrieved chunks below this cosine score. App default 0 = off (RAG_MIN_SCORE); unset = 0. */
  ragMinScore?: number
  /** Drop retrieved chunks scoring below top1 - margin. App default 0.15 (RAG_REL_MARGIN); unset = off. */
  ragRelMargin?: number
  /** MMR relevance weight for the final top-K. App default 0.7 (RAG_MMR_LAMBDA); unset = 1 (plain top-K). */
  ragMmrLambda?: number
  /** Fuse BM25 with dense ranking. App default on (RAG_HYBRID=0 turns it off); unset = off. */
  ragHybrid?: boolean
  /** Temperature for the JSON decision call. App default 0.1 (LLM_DECISION_TEMP); unset = 0.1. */
  decisionTemp?: number
  /** Temperature for the free-text fallback answer. App default 0.3 (LLM_REPLY_TEMP); unset = 0.3. */
  replyTemp?: number
  /**
   * Token cap on each decision call. App default 400 (LLM_DECISION_MAX_TOKENS); unset or 0 = none. A message string
   * the model never closes otherwise runs to the context limit, and in stream mode every token of it reaches the
   * client before the parse fails.
   */
  decisionMaxTokens?: number
}

const FALLBACK_REPLY = 'Xin lỗi, mình chưa xử lý được yêu cầu. Bạn nói rõ hơn giúp mình nhé.'
const READ_SUMMARY_FALLBACK = 'Mình đã đọc số liệu nhưng chưa tóm tắt được, bạn thử lại giúp mình nhé.'
const EXHAUSTED_FALLBACK = 'Mình đã xem dữ liệu nhưng chưa thể kết luận, bạn hỏi cụ thể hơn nhé.'
const RETRY_NUDGE = 'Chỉ trả về đúng MỘT JSON hợp lệ theo schema, không thêm chữ nào khác.'
const PROSE_ANSWER_INSTRUCTION =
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
  return /[\u0400-\u04FF\u3000-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]/.test(text)
}

/**
 * Emit whatever part of the final reply the live stream didn't already cover.
 * The streamed text is normally a strict prefix of the reply (or empty in
 * buffered mode); anything else means the stream diverged, so tell the client
 * to start over with the authoritative text.
 */
function* emitRemainder(target: string, emitted: string): Generator<ChatStreamEvent> {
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

function parseDecision(raw: string): AgentDecision | null {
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

function toView(p: PendingAction): PendingActionView {
  return { id: p.id, summary: p.summary, tool: p.tool, args: p.args }
}

function readCallKey(tool: string, args: Record<string, unknown>): string {
  const sorted = Object.fromEntries(Object.entries(args).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  return `${tool}:${JSON.stringify(sorted)}`
}

export class Orchestrator {
  private docFreq?: Map<string, number>

  constructor(private readonly deps: OrchestratorDeps) {}

  /**
   * The reply plus its range statement and sources line (replyNotes), for a reply decided before any tool ran
   * this turn. A reply after a tool result reads device data, not the chunks retrieved for the question.
   */
  private withNotes(reply: string, step: number, question: string, chunks: readonly RetrievedChunk[]): string {
    if (step > 0) return reply
    // Built once per orchestrator; a RAG rebuild makes a new orchestrator (withRag), so it never goes stale.
    this.docFreq ??= bigramDocFreq(this.deps.store.all().map((r) => r.text))
    return withReplyNotes(reply, { question, chunks, docFreq: this.docFreq, profile: this.deps.profile })
  }

  /** Handle one chat turn (buffered: the full reply arrives at once). */
  async handleChat(userId: string, sessionId: string, message: string): Promise<ChatResult> {
    let result: ChatResult = { reply: FALLBACK_REPLY, pendingAction: null }
    for await (const event of this.chatEvents(userId, sessionId, message, 'buffered')) {
      if (event.type === 'done') result = { reply: event.reply, pendingAction: event.pendingAction }
    }
    return result
  }

  /** Handle one chat turn as an event stream (tokens as the LLM generates them). */
  handleChatStream(
    userId: string,
    sessionId: string,
    message: string,
    opts?: { signal?: AbortSignal },
  ): AsyncGenerator<ChatStreamEvent, void, unknown> {
    return this.chatEvents(userId, sessionId, message, 'stream', opts?.signal)
  }

  /** Confirm/cancel a pending action by id (no HTTP route calls this now; free-text yes/no goes through chatEvents). */
  async confirm(userId: string, sessionId: string, actionId: string, approved: boolean): Promise<ChatResult> {
    const { sessions, mcp } = this.deps
    const pending = sessions.getPending(userId, sessionId)
    if (!pending || pending.id !== actionId) {
      return { reply: 'Không tìm thấy hành động đang chờ xác nhận.', pendingAction: null }
    }
    sessions.clearPending(userId, sessionId)
    if (!approved) {
      const reply = `Đã hủy: ${pending.summary}.`
      this.remember(userId, sessionId, `[huỷ] ${pending.summary}`, reply)
      return { reply, pendingAction: null }
    }
    const text = await this.runConfirmedAction(userId, sessionId, pending)
    this.remember(userId, sessionId, `[xác nhận] ${pending.summary}`, text)
    return { reply: text, pendingAction: null }
  }

  /**
   * Return a clone that runs against a different SessionStore, sharing every
   * other dep. Lets a caller drive the unchanged agent core with a different
   * (e.g. ephemeral) store instead of the persistent one. No HTTP route uses it now.
   */
  withSessions(sessions: SessionStore): Orchestrator {
    return new Orchestrator({ ...this.deps, sessions })
  }

  /** LLM engine this orchestrator serves with — reused by a RAG rebuild (no new engine). */
  get engine(): LlmEngine {
    return this.deps.llm
  }

  /** The session store this orchestrator persists to — used by the OpenAI facade to seed/read server-side memory. */
  get sessions(): SessionStore {
    return this.deps.sessions
  }

  /**
   * Return a clone with a rebuilt knowledge base: new vector store + reloaded
   * profile, every other dep shared. Used by rebuildRag to hot-swap RAG without
   * touching MCP, the LLM engine, or sessions.
   */
  withRag(store: InMemoryVectorStore, profile: PlantProfile): Orchestrator {
    return new Orchestrator({ ...this.deps, store, profile })
  }

  /**
   * Run a confirmed pending action and return the Vietnamese reply. A control
   * action executes the device command; a user-facing read runs the sensor tool
   * then summarizes the result through one LLM turn.
   */
  private async runConfirmedAction(userId: string, sessionId: string, pending: PendingAction): Promise<string> {
    if (pending.kind === 'read') {
      return this.executeReadPending(userId, sessionId, pending)
    }
    const exec = await executeAction(this.deps.mcp, pending)
    return exec.text
  }

  /** Anchor a user-facing sensor read as a pending offer and build the (Có/Không) prompt. */
  private anchorReadOffer(
    userId: string,
    sessionId: string,
    tool: string,
    args: Record<string, unknown>,
    message?: string,
  ): { reply: string; view: PendingActionView } {
    const pending = createPendingAction(tool, args, 'read')
    this.deps.sessions.setPending(userId, sessionId, pending)
    const lead = message ? `${message}\n\n` : ''
    return { reply: `${lead}Bạn có muốn mình ${pending.summary} không? (Có/Không)`, view: toView(pending) }
  }

  /** Prompt for turning a raw sensor result into a Vietnamese answer (shared by both read paths). */
  private buildReadSummaryMessages(
    userId: string,
    sessionId: string,
    pending: PendingAction,
    resultText: string,
  ): ChatMessage[] {
    const { sessions, profile, tools, fewshot } = this.deps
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
  private async executeReadPending(userId: string, sessionId: string, pending: PendingAction): Promise<string> {
    const toolCall = await this.callReadTool(pending.tool, pending.args)
    if (toolCall.surface) return toolCall.text
    const messages = this.buildReadSummaryMessages(userId, sessionId, pending, toolCall.text)
    const text = await this.deps.llm.complete(messages, { temperature: this.deps.replyTemp })
    return text || READ_SUMMARY_FALLBACK
  }

  /** Streaming twin of executeReadPending: yields summary tokens, returns the final text. */
  private async *executeReadPendingEvents(
    userId: string,
    sessionId: string,
    pending: PendingAction,
    signal?: AbortSignal,
  ): AsyncGenerator<ChatStreamEvent, string, unknown> {
    const toolCall = await this.callReadTool(pending.tool, pending.args)
    if (toolCall.surface) {
      yield { type: 'token', text: toolCall.text }
      return toolCall.text
    }
    const messages = this.buildReadSummaryMessages(userId, sessionId, pending, toolCall.text)
    let text = ''
    for await (const delta of this.deps.llm.completeStream(messages, { temperature: this.deps.replyTemp, signal })) {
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
   * One chat turn as an event stream — the single core behind both public
   * paths. Buffered mode keeps the original non-streaming LLM calls so
   * the buffered path's behavior is unchanged at the provider level; only 'stream'
   * mode uses the streaming LLM methods. The last event on the success path
   * is always `done`; errors propagate to the caller (no error events, and
   * a failed/aborted turn is not remembered).
   */
  private async *chatEvents(
    userId: string,
    sessionId: string,
    message: string,
    mode: 'buffered' | 'stream',
    signal?: AbortSignal,
  ): AsyncGenerator<ChatStreamEvent, void, unknown> {
    const { llm, store, sessions, profile, tools, fewshot, maxToolSteps, ragTopK, ragMinScore, ragRelMargin, ragMmrLambda, ragHybrid } = this.deps

    // 1) Resolve any pending confirmation via free-text yes/no.
    const pending = sessions.getPending(userId, sessionId)
    if (pending) {
      const intent = detectConfirmation(message)
      if (intent === 'affirm') {
        let text: string
        if (mode === 'stream' && pending.kind === 'read') {
          yield { type: 'tool_status', tool: pending.tool, note: `Đang đọc cảm biến (${pending.tool})…` }
          text = yield* this.executeReadPendingEvents(userId, sessionId, pending, signal)
        } else {
          text = await this.runConfirmedAction(userId, sessionId, pending)
          yield { type: 'token', text }
        }
        sessions.clearPending(userId, sessionId)
        this.remember(userId, sessionId, message, text)
        yield { type: 'done', reply: text, pendingAction: null }
        return
      }
      if (intent === 'negate') {
        sessions.clearPending(userId, sessionId)
        const reply = `Đã hủy: ${pending.summary}.`
        this.remember(userId, sessionId, message, reply)
        yield { type: 'token', text: reply }
        yield { type: 'done', reply, pendingAction: null }
        return
      }
      // Unknown -> treat as a new request; drop the stale pending action.
      sessions.clearPending(userId, sessionId)
    }

    // 2) Normal agent loop.
    const system = buildSystemPrompt({ profile, tools, fewshot })
    const history = sessions.getHistory(userId, sessionId)
    const prevQuery = [...history].reverse().find((m) => m.role === 'user')?.content
    let ragContext = ''
    let ragChunks: RetrievedChunk[] = []
    try {
      const rag = await retrieve(store, llm, message, ragTopK, ragMinScore, {
        prevQuery: typeof prevQuery === 'string' ? prevQuery : undefined,
        relMargin: ragRelMargin,
        mmrLambda: ragMmrLambda,
        hybrid: ragHybrid,
      })
      ragContext = rag.contextText
      ragChunks = rag.chunks
    } catch (err) {
      console.warn(`[rag] truy hồi thất bại (${(err as Error).message}) — tiếp tục không có ngữ cảnh tri thức.`)
    }
    const messages: ChatMessage[] = assembleMessages({
      system,
      history,
      ragContext,
      knowledgeLabel: knowledgeLabel(profile),
      userMessage: message,
    })

    let finalReply: string | undefined
    let pendingView: PendingActionView | null = null
    // The reply branch below shadows `message` with the decision's text.
    const question = message
    const userText = history
      .filter((m) => m.role === 'user')
      .map((m) => (typeof m.content === 'string' ? m.content : ''))
      .concat(message)
      .join('\n')
      .toLowerCase()
    const readsRun = new Set<string>()
    const controlDecision =
      this.deps.controlFirst && ragContext
        ? await this.routeControl(assembleMessages({ system, history, userMessage: message }), signal)
        : null

    for (let step = 0; step < maxToolSteps; step++) {
      const { decision, emittedText } =
        step === 0 && controlDecision
          ? { decision: controlDecision, emittedText: '' }
          : mode === 'stream'
            ? yield* this.decideStreaming(messages, signal)
            : { decision: await this.decide(messages), emittedText: '' }
      if (!decision) {
        finalReply = FALLBACK_REPLY
        yield* emitRemainder(finalReply, emittedText)
        break
      }

      if (decision.type === 'reply' || !decision.tool) {
        // A reply may still carry a confirm-before-read tool as an OFFER to anchor
        // (symptom question → advice + an offer to check sensors), so a follow-up
        // "có" runs it deterministically. Only sensor reads are anchored this way —
        // a control tool named on a reply is ignored (never executed from a reply).
        if (decision.tool && confirmsBeforeRead(decision.tool)) {
          const args = await this.resolveToolArgs(decision.tool, decision.args ?? {}, userText)
          // A cut-off lead-in ("… gồm:") must not be followed by a sources line as if it were an answer.
          const advice =
            decision.message && !isTruncatedReply(decision.message)
              ? this.withNotes(decision.message, step, question, ragChunks)
              : decision.message
          const offer = this.anchorReadOffer(userId, sessionId, decision.tool, args, advice)
          finalReply = offer.reply
          pendingView = offer.view
          // The streamed message is a prefix of the offer reply; the notes and the
          // "(Có/Không)" question still need to go out.
          yield* emitRemainder(finalReply, emittedText)
          break
        }
        const message = decision.message ?? ''
        if (isTruncatedReply(message) || hasForeignScript(message)) {
          // The model abandoned its answer inside the JSON "message" string (empty or a dangling-colon
          // lead-in) or code-switched into another script. Regenerate it at replyTemp (0.3) instead of
          // shipping the fragment; decisionTemp (0.1) + the JSON constraint is what produced the stub.
          // The regeneration still carries the JSON-demanding system prompt, so its answer is unwrapped
          // with replyTextOf and, in stream mode, sent whole: a streamed decision object would leak JSON.
          // The fragment already went out in stream mode, so the client is reset before re-speaking.
          const proseMessages: ChatMessage[] = [...messages, { role: 'user', content: PROSE_ANSWER_INSTRUCTION }]
          let text: string
          if (mode === 'stream') {
            if (emittedText) yield { type: 'reset' }
            text = ''
            for await (const delta of llm.completeStream(proseMessages, { temperature: this.deps.replyTemp, signal })) {
              text += delta
            }
          } else {
            text = await llm.complete(proseMessages, { temperature: this.deps.replyTemp })
          }
          const repaired = replyTextOf(text)
          finalReply = repaired ? this.withNotes(repaired, step, question, ragChunks) : FALLBACK_REPLY
          yield { type: 'token', text: finalReply }
          break
        }
        // In stream mode the message already went out, so the notes leave as one more token frame.
        finalReply = message ? this.withNotes(message, step, question, ragChunks) : FALLBACK_REPLY
        yield* emitRemainder(finalReply, emittedText)
        break
      }

      const toolName = decision.tool
      const args = await this.resolveToolArgs(toolName, decision.args ?? {}, userText)

      if (classifyTool(toolName) === 'control') {
        const pending = createPendingAction(toolName, args, 'control')
        sessions.setPending(userId, sessionId, pending)
        const lead = decision.message && !hasForeignScript(decision.message) ? `${decision.message}\n\n` : ''
        finalReply = `${lead}Bạn xác nhận thực hiện: "${pending.summary}"? (Có/Không)`
        pendingView = toView(pending)
        yield { type: 'token', text: finalReply }
        break
      }

      // Read-only tool — internal (list_devices, get_*_rule…) OR a directly
      // requested sensor read: execute automatically and feed the result back
      // into the loop. Sensor reads are only OFFERED (Có/Không) when the model
      // attaches them to a reply decision (handled above); a direct request for
      // the data IS the user's consent, so we don't gate it behind a confirm.
      // After a tool result the 3B tends to copy its previous tool turn instead of answering, so the
      // same read comes back until maxToolSteps runs out. A repeat fetches nothing new: answer now.
      const readKey = readCallKey(toolName, args)
      if (readsRun.has(readKey)) break
      readsRun.add(readKey)
      yield { type: 'tool_status', tool: toolName, note: `Đang đọc dữ liệu (${toolName})…` }
      const toolCall = await this.callReadTool(toolName, args)
      if (toolCall.surface) {
        finalReply = toolCall.text
        yield { type: 'token', text: finalReply }
        break
      }
      messages.push({ role: 'assistant', content: JSON.stringify({ type: 'tool', tool: toolName, args }) })
      messages.push({
        role: 'user',
        content: `[Kết quả ${toolName}]\n${toolCall.text}\nHãy tiếp tục xử lý hoặc trả lời người dùng.`,
      })
    }

    if (finalReply === undefined) {
      // Ran out of tool steps, or the model repeated a read: force a final text answer. Nothing has been
      // emitted yet — live tokens only flow on reply decisions, and those
      // break the loop — so this streams onto a blank client turn.
      const promptMessages: ChatMessage[] = [
        ...messages,
        { role: 'user', content: 'Dựa trên dữ liệu ở trên, hãy trả lời người dùng bằng tiếng Việt, ngắn gọn.' },
      ]
      if (mode === 'stream') {
        let text = ''
        for await (const delta of llm.completeStream(promptMessages, { temperature: this.deps.replyTemp, signal })) {
          text += delta
          yield { type: 'token', text: delta }
        }
        finalReply = text || EXHAUSTED_FALLBACK
        if (!text) yield { type: 'token', text: finalReply }
      } else {
        const text = await llm.complete(promptMessages, { temperature: this.deps.replyTemp })
        finalReply = text || EXHAUSTED_FALLBACK
        yield { type: 'token', text: finalReply }
      }
    }

    this.remember(userId, sessionId, message, finalReply)
    yield { type: 'done', reply: finalReply, pendingAction: pendingView }
  }

  private async decide(messages: ChatMessage[]): Promise<AgentDecision | null> {
    const opts = { temperature: this.deps.decisionTemp, maxTokens: this.deps.decisionMaxTokens }
    const raw = await this.deps.llm.completeJson(messages, AGENT_DECISION_JSON_SCHEMA, AGENT_DECISION_SCHEMA_NAME, opts)
    const decision = parseDecision(raw)
    if (decision) return decision
    // one retry with a stricter nudge
    const raw2 = await this.deps.llm.completeJson(
      [...messages, { role: 'user', content: RETRY_NUDGE }],
      AGENT_DECISION_JSON_SCHEMA,
      AGENT_DECISION_SCHEMA_NAME,
      opts,
    )
    return parseDecision(raw2)
  }

  /**
   * Streaming twin of decide(): same two attempts and nudge, but tokens of the
   * decision's message field go out live. A failed attempt that already
   * emitted text is undone with a `reset` before the next attempt (or the
   * fallback) speaks.
   */
  private async *decideStreaming(
    messages: ChatMessage[],
    signal?: AbortSignal,
  ): AsyncGenerator<ChatStreamEvent, DecisionOutcome, unknown> {
    const first = yield* this.streamDecisionAttempt(messages, signal)
    if (first.decision) return first
    if (first.emittedText) yield { type: 'reset' }
    const second = yield* this.streamDecisionAttempt([...messages, { role: 'user', content: RETRY_NUDGE }], signal)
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
  private async *streamDecisionAttempt(
    messages: ChatMessage[],
    signal?: AbortSignal,
  ): AsyncGenerator<ChatStreamEvent, DecisionOutcome, unknown> {
    const scanner = new JsonStringFieldStreamer()
    let emittedText = ''
    let held = ''
    let gate: 'pending' | 'open' | 'closed' = 'pending'
    const stream = this.deps.llm.completeJsonStream(messages, AGENT_DECISION_JSON_SCHEMA, AGENT_DECISION_SCHEMA_NAME, {
      temperature: this.deps.decisionTemp,
      maxTokens: this.deps.decisionMaxTokens,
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

  /**
   * The turn's first decision, made without the retrieved knowledge. Chunks about watering turned "tưới nước"
   * into a sensor read in 5 of 7 phrasings; without them all 7 went to set_pump. Across the eval sets the
   * knowledge-free pass routed the same, except one knowledge question that went to a read. So only a control
   * decision is taken from here: a reply or a read stops the stream as soon as it shows and returns null, and
   * the caller decides again with the knowledge.
   */
  private async routeControl(messages: ChatMessage[], signal?: AbortSignal): Promise<AgentDecision | null> {
    const own = new AbortController()
    const forward = () => own.abort()
    signal?.addEventListener('abort', forward)
    const scanner = new JsonStringFieldStreamer()
    try {
      const stream = this.deps.llm.completeJsonStream(messages, AGENT_DECISION_JSON_SCHEMA, AGENT_DECISION_SCHEMA_NAME, {
        temperature: this.deps.decisionTemp,
        maxTokens: this.deps.decisionMaxTokens,
        signal: own.signal,
      })
      for await (const delta of stream) {
        for (const event of scanner.push(delta)) {
          if (event.kind !== 'field') continue
          const notControl = event.key === 'type' ? event.value !== 'tool' : classifyTool(event.value) !== 'control'
          if (notControl) {
            own.abort()
            return null
          }
        }
      }
    } finally {
      signal?.removeEventListener('abort', forward)
    }
    const decision = parseDecision(scanner.raw())
    return decision?.type === 'tool' && decision.tool && classifyTool(decision.tool) === 'control' ? decision : null
  }

  /** Drop model-hallucinated args not declared by the tool's schema before it reaches the MCP. */
  private sanitizeToolArgs(toolName: string, args: Record<string, unknown>): Record<string, unknown> {
    return sanitizeArgs(
      this.deps.tools.find((t) => t.name === toolName),
      args,
    )
  }

  /**
   * sanitizeToolArgs, then a device_id that is not on a one-device account becomes that device, unless the user
   * typed it (`userText`, lowercased): pointing a device the user named at another one would run a real device.
   */
  private async resolveToolArgs(
    toolName: string,
    args: Record<string, unknown>,
    userText: string,
  ): Promise<Record<string, unknown>> {
    const clean = this.sanitizeToolArgs(toolName, args)
    const deviceId = clean.device_id
    if (typeof deviceId !== 'string' || !this.deps.listDeviceIds || userText.includes(deviceId.toLowerCase())) {
      return clean
    }
    const ids = await this.deps.listDeviceIds()
    return ids.length === 1 && ids[0] !== deviceId ? { ...clean, device_id: ids[0] } : clean
  }

  /** `surface`: show `text` as the reply and stop, because the LLM would paraphrase the failure away. */
  private async callReadTool(
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<{ text: string; surface: boolean }> {
    try {
      const res = await this.deps.mcp.callTool(toolName, args)
      if (res.isError) {
        const detail = res.text || 'thiết bị báo lỗi'
        const deviceApi = describeDeviceApiError(detail)
        if (deviceApi) return { text: `⚠️ Không đọc được "${toolName}": ${deviceApi}`, surface: true }
        const routeError = isRouteErrorText(detail)
        return {
          text: routeError
            ? `⚠️ MCP không tìm thấy/route sai khi gọi "${toolName}": ${detail}`
            : `Lỗi: ${detail}`,
          surface: routeError,
        }
      }
      return { text: res.text || '(không có dữ liệu)', surface: false }
    } catch (err) {
      const info = describeMcpError(err)
      const hint = info.route ? ' — kiểm tra lại route/URL MCP hoặc tên tool.' : ''
      return { text: `⚠️ Không gọi được MCP tool "${toolName}": ${info.message}${hint}`, surface: info.route }
    }
  }

  private remember(userId: string, sessionId: string, userMessage: string, assistantReply: string): void {
    this.deps.sessions.append(
      userId,
      sessionId,
      { role: 'user', content: userMessage },
      { role: 'assistant', content: assistantReply },
    )
  }
}
