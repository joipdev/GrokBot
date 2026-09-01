import { request } from 'undici'
import { log } from '../logger.js'

const XAI_BASE_URL = 'https://api.x.ai/v1'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatOptions {
  model: string
  temperature?: number
  maxTokens?: number
  /** Ask the API to constrain output to a JSON object. */
  jsonMode?: boolean
}

interface ChatCompletionResponse {
  choices: Array<{ message: { content: string }; finish_reason: string }>
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number }
}

/** Thin client over xAI's OpenAI-compatible chat-completions endpoint. */
export class GrokClient {
  private readonly apiKey: string
  private readonly timeoutMs: number

  constructor(apiKey: string, timeoutMs = 30_000) {
    this.apiKey = apiKey
    this.timeoutMs = timeoutMs
  }

  async chat(messages: ChatMessage[], opts: ChatOptions): Promise<string> {
    const body: Record<string, unknown> = {
      model: opts.model,
      messages,
      temperature: opts.temperature ?? 0.2,
      max_tokens: opts.maxTokens ?? 512,
      stream: false,
    }
    if (opts.jsonMode) body.response_format = { type: 'json_object' }

    const started = Date.now()
    const res = await request(`${XAI_BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      headersTimeout: this.timeoutMs,
      bodyTimeout: this.timeoutMs,
    })

    if (res.statusCode < 200 || res.statusCode >= 300) {
      const text = await res.body.text()
      throw new Error(`xAI ${res.statusCode}: ${text.slice(0, 300)}`)
    }

    const json = (await res.body.json()) as ChatCompletionResponse
    const content = json.choices[0]?.message?.content
    if (!content) throw new Error('xAI returned no content')

    log.debug(`grok ${opts.model} responded in ${Date.now() - started}ms`,
      json.usage ? `(${json.usage.total_tokens} tokens)` : '')
    return content
  }
}
