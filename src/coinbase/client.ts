import { request } from 'undici'
import { randomUUID, createPrivateKey } from 'node:crypto'
import { SignJWT } from 'jose'
import type {
  Account, CoinbaseCandle, PlaceOrderRequest, PlaceOrderResponse, ProductTicker,
} from './types.js'
import type { Candle } from '../types.js'
import { log } from '../logger.js'

const HOST = 'api.coinbase.com'
const BASE = `https://${HOST}`

/**
 * Coinbase Advanced Trade REST client.
 *
 * Auth is a short-lived ES256 JWT per request, signed with the CDP EC private
 * key. The `uri` claim binds the token to one method+path, so a leaked token
 * is useless for any other endpoint and expires in two minutes regardless.
 */
export class CoinbaseClient {
  constructor(
    private readonly keyName: string,
    private readonly privateKeyPem: string,
  ) {}

  private async token(method: string, path: string): Promise<string> {
    const key = createPrivateKey(this.privateKeyPem)
    const now = Math.floor(Date.now() / 1000)
    return new SignJWT({ iss: 'cdp', sub: this.keyName, uri: `${method} ${HOST}${path}` })
      .setProtectedHeader({ alg: 'ES256', kid: this.keyName, nonce: randomUUID().replace(/-/g, '') })
      .setIssuedAt(now)
      .setNotBefore(now)
      .setExpirationTime(now + 120)
      .sign(key)
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const jwt = await this.token(method, path.split('?')[0] ?? path)
    const res = await request(`${BASE}${path}`, {
      method,
      headers: { authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const text = await res.body.text()
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(`coinbase ${method} ${path} -> ${res.statusCode}: ${text.slice(0, 300)}`)
    }
    return JSON.parse(text) as T
  }

  /** Unauthenticated GET for Coinbase's public market-data endpoints: no API key needed. */
  private async publicGet<T>(path: string): Promise<T> {
    const res = await request(`${BASE}${path}`, { method: 'GET' })
    const text = await res.body.text()
    if (res.statusCode < 200 || res.statusCode >= 300) {
      throw new Error(`coinbase GET ${path} -> ${res.statusCode}: ${text.slice(0, 300)}`)
    }
    return JSON.parse(text) as T
  }

  async listAccounts(): Promise<Account[]> {
    const r = await this.call<{ accounts: Account[] }>('GET', '/api/v3/brokerage/accounts')
    return r.accounts
  }

  // Market data comes from the public endpoints, so test mode needs no Coinbase key.
  // The product endpoint has no bid/ask, so those come from the ticker endpoint.
  async getTicker(productId: string): Promise<ProductTicker> {
    const [r, t] = await Promise.all([
      this.publicGet<{
        product_id: string; price: string; volume_24h: string; price_percentage_change_24h: string
      }>(`/api/v3/brokerage/market/products/${productId}`),
      this.publicGet<{ best_bid: string; best_ask: string }>(
        `/api/v3/brokerage/market/products/${productId}/ticker?limit=1`),
    ])
    return {
      productId: r.product_id,
      price: Number(r.price),
      bid: Number(t.best_bid),
      ask: Number(t.best_ask),
      volume24h: Number(r.volume_24h),
      pricePercentageChange24h: Number(r.price_percentage_change_24h),
    }
  }

  async getCandles(productId: string, granularity: string, limit: number): Promise<Candle[]> {
    const seconds = GRANULARITY_SECONDS[granularity] ?? 300
    const end = Math.floor(Date.now() / 1000)
    const start = end - seconds * limit
    const q = `start=${start}&end=${end}&granularity=${granularity}`
    const r = await this.publicGet<{ candles: CoinbaseCandle[] }>(
      `/api/v3/brokerage/market/products/${productId}/candles?${q}`)
    return r.candles
      .map((c) => ({
        start: Number(c.start),
        low: Number(c.low), high: Number(c.high),
        open: Number(c.open), close: Number(c.close),
        volume: Number(c.volume),
      }))
      .sort((a, b) => a.start - b.start)
  }

  async placeOrder(req: PlaceOrderRequest): Promise<PlaceOrderResponse> {
    const r = await this.call<PlaceOrderResponse>('POST', '/api/v3/brokerage/orders', req)
    if (!r.success) {
      const e = r.error_response
      throw new Error(`order rejected: ${e?.error ?? 'unknown'} — ${e?.message ?? ''}`)
    }
    log.debug('order accepted', r.success_response?.order_id)
    return r
  }
}

const GRANULARITY_SECONDS: Record<string, number> = {
  ONE_MINUTE: 60,
  FIVE_MINUTE: 300,
  FIFTEEN_MINUTE: 900,
  ONE_HOUR: 3600,
  SIX_HOUR: 21600,
  ONE_DAY: 86400,
}
