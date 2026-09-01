import type { Config } from '../config.js'
import type { Fill, OrderIntent, Signal } from '../types.js'
import { log } from '../logger.js'

export interface RiskState {
  realizedPnlUsdToday: number
  openPositions: Map<string, number>
  lastTradeAt: Map<string, number>
  dayStamp: string
  killed: boolean
}

export type RiskDecision =
  | { ok: true; notionalUsd: number }
  | { ok: false; reason: string }

/**
 * Every "no" in the system lives here.
 *
 * The model produces a direction and a conviction; this class is the only
 * place that turns those into money. Keeping sizing deterministic means a
 * prompt injection, a hallucinated field, or a bad day for the model can
 * change WHETHER we trade but never HOW MUCH.
 */
export class RiskEngine {
  private state: RiskState = {
    realizedPnlUsdToday: 0,
    openPositions: new Map(),
    lastTradeAt: new Map(),
    dayStamp: utcDay(),
    killed: false,
  }

  constructor(private readonly cfg: Config) {}

  evaluate(signal: Signal): RiskDecision {
    this.rollDay()

    if (this.state.killed) return { ok: false, reason: 'kill switch engaged' }
    if (signal.direction === 'flat') return { ok: false, reason: 'analyst is flat' }

    if (signal.conviction < this.cfg.minConviction) {
      return { ok: false, reason: `conviction ${signal.conviction.toFixed(2)} below floor ${this.cfg.minConviction}` }
    }

    if (this.state.realizedPnlUsdToday <= -this.cfg.dailyLossCapUsd) {
      return { ok: false, reason: `daily loss cap reached (${this.state.realizedPnlUsdToday.toFixed(2)} USD)` }
    }

    const last = this.state.lastTradeAt.get(signal.productId) ?? 0
    const since = Date.now() - last
    if (since < this.cfg.cooldownMsPerProduct) {
      return { ok: false, reason: `cooling down for ${Math.ceil((this.cfg.cooldownMsPerProduct - since) / 1000)}s` }
    }

    if (!this.state.openPositions.has(signal.productId)
        && this.state.openPositions.size >= this.cfg.maxOpenPositions) {
      return { ok: false, reason: `already holding ${this.cfg.maxOpenPositions} positions` }
    }

    // Conviction maps linearly from the floor to the cap. A signal that only
    // just clears the floor gets a token position, not a full one.
    const span = Math.max(1e-9, 1 - this.cfg.minConviction)
    const scale = (signal.conviction - this.cfg.minConviction) / span
    const notionalUsd = round2(this.cfg.maxNotionalUsd * clamp(scale, 0.2, 1))

    // Never let rounding produce an order below the point of being worth its fee.
    if (notionalUsd < 5) return { ok: false, reason: 'sized below the minimum useful notional' }

    return { ok: true, notionalUsd }
  }

  recordIntent(intent: OrderIntent): void {
    this.state.lastTradeAt.set(intent.productId, Date.now())
  }

  recordFill(fill: Fill, realizedUsd: number): void {
    this.rollDay()
    this.state.realizedPnlUsdToday += realizedUsd
    const prev = this.state.openPositions.get(fill.productId) ?? 0
    const next = prev + (fill.side === 'BUY' ? fill.size : -fill.size)
    if (Math.abs(next) < 1e-9) this.state.openPositions.delete(fill.productId)
    else this.state.openPositions.set(fill.productId, next)

    if (this.state.realizedPnlUsdToday <= -this.cfg.dailyLossCapUsd) {
      log.error(`daily loss cap hit (${this.state.realizedPnlUsdToday.toFixed(2)} USD) — no further entries today`)
    }
  }

  kill(reason: string): void {
    this.state.killed = true
    log.error(`kill switch engaged: ${reason}`)
  }

  snapshot(): Readonly<RiskState> { return this.state }

  /** Loss caps are per UTC day; roll the counter when the day turns over. */
  private rollDay(): void {
    const today = utcDay()
    if (today !== this.state.dayStamp) {
      this.state.dayStamp = today
      this.state.realizedPnlUsdToday = 0
      log.info(`new UTC day (${today}) — daily loss counter reset`)
    }
  }
}

const utcDay = () => new Date().toISOString().slice(0, 10)
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const round2 = (n: number) => Math.round(n * 100) / 100
