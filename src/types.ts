export type Side = 'BUY' | 'SELL'
export type Direction = 'long' | 'short' | 'flat'

export interface Candle {
  start: number
  low: number
  high: number
  open: number
  close: number
  volume: number
}

/** A compact, numeric view of one product — everything the model gets. */
export interface MarketSnapshot {
  productId: string
  price: number
  change1h: number
  change24h: number
  volume24h: number
  spreadBps: number
  candles: Candle[]
}

/** The analyst's output. Deliberately free of any notion of size. */
export interface Signal {
  productId: string
  direction: Direction
  /** 0..1 — how strongly the model holds the view. */
  conviction: number
  horizonMinutes: number
  rationale: string
  createdAt: number
}

export interface OrderIntent {
  productId: string
  side: Side
  notionalUsd: number
  limitPrice?: number
  clientOrderId: string
  signal: Signal
}

export interface Fill {
  orderId: string
  productId: string
  side: Side
  size: number
  price: number
  feeUsd: number
  filledAt: number
}
