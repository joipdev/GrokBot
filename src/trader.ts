import { randomUUID } from 'node:crypto'
import type { CoinbaseClient } from './coinbase/client.js'
import type { OrderConfiguration } from './coinbase/types.js'
import type { Config } from './config.js'
import type { OrderIntent, Signal } from './types.js'
import { log } from './logger.js'

export class Trader {
  constructor(
    private readonly coinbase: CoinbaseClient,
    private readonly cfg: Config,
    private readonly dryRun: boolean,
  ) {}

  buildIntent(signal: Signal, notionalUsd: number, referencePrice: number): OrderIntent {
    const side = signal.direction === 'long' ? 'BUY' : 'SELL'
    // Price INTO the book, not across it: a buy sits slightly below the last
    // trade, a sell slightly above. Post-only then guarantees we never pay
    // the taker fee on an entry we were not in a hurry to make.
    const offset = this.cfg.limitOffsetBps / 10_000
    const limitPrice = side === 'BUY'
      ? referencePrice * (1 - offset)
      : referencePrice * (1 + offset)

    return {
      productId: signal.productId,
      side,
      notionalUsd,
      ...(this.cfg.orderType === 'limit' ? { limitPrice: round2(limitPrice) } : {}),
      clientOrderId: randomUUID(),
      signal,
    }
  }

  async execute(intent: OrderIntent): Promise<string | null> {
    const config = this.orderConfiguration(intent)

    if (this.dryRun) {
      log.info(`[DRY] ${intent.side} ${intent.productId} $${intent.notionalUsd}` +
        (intent.limitPrice ? ` @ ${intent.limitPrice}` : ' at market') +
        ` — conviction ${intent.signal.conviction.toFixed(2)} (${intent.signal.rationale})`)
      return null
    }

    const res = await this.coinbase.placeOrder({
      client_order_id: intent.clientOrderId,
      product_id: intent.productId,
      side: intent.side,
      order_configuration: config,
    })
    const id = res.success_response?.order_id ?? res.order_id ?? null
    log.info(`${intent.side} ${intent.productId} $${intent.notionalUsd} placed — order ${id}`)
    return id
  }

  private orderConfiguration(intent: OrderIntent): OrderConfiguration {
    if (this.cfg.orderType === 'market' || intent.limitPrice === undefined) {
      // Quote-denominated market buys let Coinbase size the base for us.
      return { market_market_ioc: { quote_size: intent.notionalUsd.toFixed(2) } }
    }
    const baseSize = intent.notionalUsd / intent.limitPrice
    return {
      limit_limit_gtc: {
        base_size: baseSize.toFixed(8),
        limit_price: intent.limitPrice.toFixed(2),
        post_only: true,
      },
    }
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100
