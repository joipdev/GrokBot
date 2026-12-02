import 'dotenv/config'
import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

export interface Config {
  pollIntervalMs: number
  candleGranularity: string
  candleLookback: number
  minConviction: number
  maxNotionalUsd: number
  maxOpenPositions: number
  dailyLossCapUsd: number
  cooldownMsPerProduct: number
  orderType: 'market' | 'limit'
  limitOffsetBps: number
}

export interface Secrets {
  xaiApiKey: string
  xaiModel: string
  coinbaseKeyName: string
  coinbasePrivateKey: string
  dryRun: boolean
  products: string[]
  logLevel: string
}

const DEFAULTS: Config = {
  pollIntervalMs: 60_000,
  candleGranularity: 'FIVE_MINUTE',
  candleLookback: 96,
  minConviction: 0.62,
  maxNotionalUsd: 250,
  maxOpenPositions: 3,
  dailyLossCapUsd: 150,
  cooldownMsPerProduct: 900_000,
  orderType: 'limit',
  limitOffsetBps: 5,
}

export function loadConfig(): Config {
  const path = resolve(process.cwd(), 'config.json')
  if (!existsSync(path)) return { ...DEFAULTS }
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<Config>
  const merged = { ...DEFAULTS, ...raw }
  validate(merged)
  return merged
}

function validate(c: Config): void {
  if (c.minConviction < 0 || c.minConviction > 1) throw new Error('minConviction must be within 0..1')
  if (c.maxNotionalUsd <= 0) throw new Error('maxNotionalUsd must be > 0')
  if (c.dailyLossCapUsd <= 0) throw new Error('dailyLossCapUsd must be > 0')
}

export function loadSecrets(): Secrets {
  const xaiApiKey = (process.env.XAI_API_KEY ?? '').trim()
  if (!xaiApiKey) throw new Error('XAI_API_KEY is required')

  const dryRun = (process.env.DRY_RUN ?? 'true').trim().toLowerCase() !== 'false'
  const coinbaseKeyName = (process.env.COINBASE_API_KEY_NAME ?? '').trim()
  // A PEM pasted on one line arrives with literal "\n" sequences; turn them into real line breaks.
  const coinbasePrivateKey = (process.env.COINBASE_API_PRIVATE_KEY ?? '').replace(/\\n/g, '\n').trim()
  if (!dryRun && (!coinbaseKeyName || !coinbasePrivateKey)) {
    throw new Error('Coinbase credentials are required when DRY_RUN=false')
  }

  return {
    xaiApiKey,
    xaiModel: (process.env.XAI_MODEL ?? 'grok-2-latest').trim(),
    coinbaseKeyName,
    coinbasePrivateKey,
    dryRun,
    products: (process.env.PRODUCTS ?? 'BTC-USD').split(',').map((p) => p.trim()).filter(Boolean),
    logLevel: (process.env.LOG_LEVEL ?? 'info').trim(),
  }
}
