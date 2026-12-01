import { ChatOpenAI, OpenAIEmbeddings } from '@langchain/openai'
import type {
  ChatMessage,
  CompleteOptions,
  EngineOptions,
  JsonCompleteOptions,
  LlmEngine,
  StreamOptions,
  TokenLogprob,
} from './index'

const TOP_LOGPROBS = 5

interface RawLogprobs {
  content?: Array<{
    token: string
    logprob: number
    top_logprobs?: Array<{ token: string; logprob: number }>
  }>
}

const jsonFormat = (jsonSchema: Record<string, unknown>, schemaName: string) => ({
  type: 'json_schema' as const,
  json_schema: { name: schemaName, strict: false, schema: jsonSchema },
})

const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((p) => (typeof p === 'string' ? p : ((p as { text?: string }).text ?? '')))
    .join('')
}

/**
 * LlmEngine backed by LangChain's ChatOpenAI/OpenAIEmbeddings. The request body must match the native engine's,
 * since LM Studio's grammar sampling depends on `response_format` (with its `pattern`) arriving untouched.
 */
export class LangChainEngine implements LlmEngine {
  private readonly embeddings: OpenAIEmbeddings

  constructor(private readonly opts: EngineOptions) {
    // Without encodingFormat the SDK asks for base64, which LM Studio ignores (float arrays decode to zeros);
    // no newline stripping, so the input goes out as the plain strings given.
    this.embeddings = new OpenAIEmbeddings({
      model: opts.embedModel,
      apiKey: opts.apiKey,
      configuration: { baseURL: opts.baseURL },
      stripNewLines: false,
      encodingFormat: 'float',
      maxRetries: 2,
    })
  }

  /** One model object per call: temperature, token cap and logprobs are constructor fields in LangChain. */
  private model(temperature: number, opts?: CompleteOptions, logprobs = false): ChatOpenAI {
    return new ChatOpenAI({
      model: this.opts.model,
      apiKey: this.opts.apiKey,
      configuration: { baseURL: this.opts.baseURL },
      useResponsesApi: false,
      temperature,
      maxRetries: 2, // the OpenAI SDK default the native engine uses
      ...(opts?.maxTokens && opts.maxTokens > 0 ? { maxTokens: opts.maxTokens } : {}),
      ...(logprobs ? { logprobs: true, topLogprobs: TOP_LOGPROBS } : {}),
    })
  }

  async complete(messages: ChatMessage[], opts?: CompleteOptions): Promise<string> {
    const res = await this.model(opts?.temperature ?? 0.3, opts).invoke(messages as never)
    return textOf(res.content)
  }

  async completeJson(
    messages: ChatMessage[],
    jsonSchema: Record<string, unknown>,
    schemaName: string,
    opts?: JsonCompleteOptions,
  ): Promise<string> {
    const res = await this.model(opts?.temperature ?? 0.1, opts, !!opts?.onLogprobs).invoke(messages as never, {
      response_format: jsonFormat(jsonSchema, schemaName),
    })
    if (opts?.onLogprobs) {
      const raw = (res.response_metadata?.logprobs ?? {}) as RawLogprobs
      const tokens: TokenLogprob[] = (raw.content ?? []).map((t) => ({
        token: t.token,
        logprob: t.logprob,
        top: (t.top_logprobs ?? []).map((a) => ({ token: a.token, logprob: a.logprob })),
      }))
      opts.onLogprobs(tokens)
    }
    return textOf(res.content)
  }

  async *completeStream(messages: ChatMessage[], opts?: StreamOptions): AsyncGenerator<string, void, unknown> {
    const stream = await this.model(opts?.temperature ?? 0.3, opts).stream(messages as never, { signal: opts?.signal })
    for await (const chunk of stream) {
      const delta = textOf(chunk.content)
      if (delta) yield delta
    }
  }

  async *completeJsonStream(
    messages: ChatMessage[],
    jsonSchema: Record<string, unknown>,
    schemaName: string,
    opts?: StreamOptions,
  ): AsyncGenerator<string, void, unknown> {
    const stream = await this.model(opts?.temperature ?? 0.1, opts).stream(messages as never, {
      signal: opts?.signal,
      response_format: jsonFormat(jsonSchema, schemaName),
    })
    for await (const chunk of stream) {
      const delta = textOf(chunk.content)
      if (delta) yield delta
    }
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return []
    const vectors = await this.embeddings.embedDocuments(texts)
    if (vectors.some((v) => v.length === 0 || v.every((x) => x === 0))) {
      throw new Error(`embed model "${this.opts.embedModel}" trả về vector rỗng hoặc toàn số 0`)
    }
    return vectors
  }
}
