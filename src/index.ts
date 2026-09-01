import { loadConfig, loadSecrets } from './config.js'
import { setLogLevel, log } from './logger.js'
import { GrokClient } from './grok/client.js'
import { GrokAnalyst } from './strategy/analyzer.js'
import { RiskEngine } from './strategy/risk.js'
import { CoinbaseClient } from './coinbase/client.js'
import { Trader } from './trader.js'
import type { MarketSnapshot } from './types.js'

async function main(): Promise<void> {
  const cfg = loadConfig()
  const secrets = loadSecrets()
  setLogLevel(secrets.logLevel)

  log.info('─'.repeat(58))
  log.info('GrokBot starting')
  log.info(`mode: ${secrets.dryRun ? 'DRY RUN (no orders sent)' : 'LIVE'}`)
  log.info(`products: ${secrets.products.join(', ')}`)
  log.info(`model: ${secrets.xaiModel} | conviction floor: ${cfg.minConviction}`)
  log.info(`max notional: $${cfg.maxNotionalUsd} | daily loss cap: $${cfg.dailyLossCapUsd}`)

  const coinbase = new CoinbaseClient(secrets.coinbaseKeyName, secrets.coinbasePrivateKey)
  const analyst = new GrokAnalyst(new GrokClient(secrets.xaiApiKey), secrets.xaiModel)
  const risk = new RiskEngine(cfg)
  const trader = new Trader(coinbase, cfg, secrets.dryRun)

  let stopping = false
  const shutdown = (sig: string) => {
    if (stopping) return
    stopping = true
    log.info(`${sig} — finishing the current cycle, then exiting`)
  }
  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))

  while (!stopping) {
    const started = Date.now()
    for (const productId of secrets.products) {
      if (stopping) break
      try {
        await runProduct(productId)
      } catch (err) {
        log.error(`cycle failed for ${productId}:`, (err as Error).message)
      }
    }
    const elapsed = Date.now() - started
    const wait = Math.max(0, cfg.pollIntervalMs - elapsed)
    if (!stopping && wait > 0) await sleep(wait)
  }

  log.info('stopped cleanly')

  async function runProduct(productId: string): Promise<void> {
    const snapshot = await buildSnapshot(productId)
    const signal = await analyst.analyse(snapshot)
    log.info(`${productId}: ${signal.direction} @ ${signal.conviction.toFixed(2)} — ${signal.rationale}`)

    const decision = risk.evaluate(signal)
    if (!decision.ok) {
      log.info(`  ↳ no trade: ${decision.reason}`)
      return
    }

    const intent = trader.buildIntent(signal, decision.notionalUsd, snapshot.price)
    risk.recordIntent(intent)
    await trader.execute(intent)
  }

  async function buildSnapshot(productId: string): Promise<MarketSnapshot> {
    const [ticker, candles] = await Promise.all([
      coinbase.getTicker(productId),
      coinbase.getCandles(productId, cfg.candleGranularity, cfg.candleLookback),
    ])

    const last = candles.at(-1)
    const hourAgo = candles.at(-13) ?? candles[0]
    const change1h = last && hourAgo && hourAgo.close !== 0
      ? (last.close / hourAgo.close - 1) * 100
      : 0
    const spreadBps = ticker.price > 0
      ? ((ticker.ask - ticker.bid) / ticker.price) * 10_000
      : 0

    return {
      productId,
      price: ticker.price,
      change1h,
      change24h: ticker.pricePercentageChange24h,
      volume24h: ticker.volume24h,
      spreadBps,
      candles,
    }
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

main().catch((err) => {
  log.error('fatal:', (err as Error).stack ?? String(err))
  process.exit(1)
})
