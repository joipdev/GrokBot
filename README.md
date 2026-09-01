# GrokBot

An AI-assisted trading agent: **Grok** (xAI) reads the market context and produces a
structured view, **Coinbase Advanced Trade** executes against it, and a risk layer
sits between the two so the model can never place an order the account can't afford.

> **Unofficial demo project.** Not affiliated with, endorsed by, or connected to
> xAI or Coinbase. It is a reference implementation against their public APIs.

---

## How it works

```
market data ──> GrokAnalyst ──> Signal ──> RiskEngine ──> CoinbaseTrader ──> order
   (candles)     (xAI chat)    (typed)     (guards)       (Advanced Trade)
```

1. **Collect.** Pull recent candles and the order book for each configured product.
2. **Analyse.** Hand Grok a compact, numeric snapshot and a strict output contract.
   The model returns JSON only: direction, conviction, horizon, and a rationale.
3. **Gate.** The risk engine converts conviction into notional size, then applies
   hard limits — max position, daily loss cap, cooldowns, kill switch.
4. **Execute.** Place the order through Coinbase Advanced Trade and record the fill.

The model never sees balances and never chooses an order size. It emits a *view*;
sizing is deterministic and lives in `src/strategy/risk.ts`.

## Quick start

```bash
npm install
cp .env.example .env     # add XAI_API_KEY + Coinbase CDP key
npm run typecheck
npm run dev              # DRY_RUN=true by default — logs orders, sends nothing
```

## Configuration

| Variable | Purpose |
|---|---|
| `XAI_API_KEY` | xAI API key for Grok |
| `COINBASE_API_KEY_NAME` | CDP key name (`organizations/.../apiKeys/...`) |
| `COINBASE_API_PRIVATE_KEY` | EC private key, PEM |
| `DRY_RUN` | `true` (default) logs intended orders without sending |
| `PRODUCTS` | comma-separated, e.g. `BTC-USD,ETH-USD` |

Strategy knobs live in `config.json` — poll interval, conviction floor, max
notional per trade, daily loss cap.

## Layout

| Path | Role |
|---|---|
| `src/index.ts` | wiring and the main loop |
| `src/grok/client.ts` | xAI chat-completions client |
| `src/grok/prompts.ts` | the analyst system prompt + output contract |
| `src/strategy/analyzer.ts` | snapshot -> `Signal` |
| `src/strategy/risk.ts` | sizing and every hard guard |
| `src/coinbase/client.ts` | Advanced Trade REST client (JWT auth) |
| `src/trader.ts` | order placement and fill accounting |

## Safety

`DRY_RUN=true` is the default and must be set to `false` explicitly. The risk
engine is the only component that decides size, and it refuses any order that
would breach the daily loss cap or the per-product position limit.

## License

MIT
