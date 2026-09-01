import { z } from 'zod'
import { GrokClient } from '../grok/client.js'
import { ANALYST_SYSTEM_PROMPT, buildAnalystUserMessage } from '../grok/prompts.js'
import type { MarketSnapshot, Signal } from '../types.js'
import { log } from '../logger.js'

/**
 * The model is untrusted input. Everything it returns is parsed and clamped
 * before it reaches the risk engine — a malformed or out-of-range field
 * becomes a `flat` signal rather than an exception that stops the loop.
 */
const AnalystOutput = z.object({
  direction: z.enum(['long', 'short', 'flat']),
  conviction: z.number().min(0).max(1),
  horizonMinutes: z.number().int().positive().max(1440),
  rationale: z.string().max(400),
})

export class GrokAnalyst {
  constructor(private readonly grok: GrokClient, private readonly model: string) {}

  async analyse(snapshot: MarketSnapshot): Promise<Signal> {
    const payload = compact(snapshot)
    let raw: string
    try {
      raw = await this.grok.chat(
        [
          { role: 'system', content: ANALYST_SYSTEM_PROMPT },
          { role: 'user', content: buildAnalystUserMessage(JSON.stringify(payload)) },
        ],
        { model: this.model, temperature: 0.2, jsonMode: true },
      )
    } catch (err) {
      log.warn(`analyst call failed for ${snapshot.productId}:`, (err as Error).message)
      return flat(snapshot.productId, 'analyst unavailable')
    }

    const parsed = AnalystOutput.safeParse(safeJson(raw))
    if (!parsed.success) {
      log.warn(`analyst returned unusable output for ${snapshot.productId}:`, parsed.error.message)
      return flat(snapshot.productId, 'unparseable analyst output')
    }

    return { productId: snapshot.productId, createdAt: Date.now(), ...parsed.data }
  }
}

/** Round hard before sending: fewer tokens, and no spurious precision. */
function compact(s: MarketSnapshot) {
  return {
    product: s.productId,
    price: round(s.price, 2),
    change1h: round(s.change1h, 4),
    change24h: round(s.change24h, 4),
    volume24h: round(s.volume24h, 2),
    spreadBps: round(s.spreadBps, 2),
    candles: s.candles.map((c) => [c.start, round(c.open, 2), round(c.high, 2), round(c.low, 2), round(c.close, 2), round(c.volume, 2)]),
  }
}

function round(n: number, dp: number): number {
  const f = 10 ** dp
  return Math.round(n * f) / f
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // Models occasionally wrap JSON in a fence despite instructions.
    const match = text.match(/\{[\s\S]*\}/)
    if (!match) return null
    try { return JSON.parse(match[0]) } catch { return null }
  }
}

function flat(productId: string, rationale: string): Signal {
  return { productId, direction: 'flat', conviction: 0, horizonMinutes: 15, rationale, createdAt: Date.now() }
}
