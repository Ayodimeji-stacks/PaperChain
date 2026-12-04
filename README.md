# PaperChain

Paper trading for on-chain tokens: live prices, simulated funds. Solana, Ethereum, Base and BNB Chain.

## Features

- Email/password accounts, each starting with $10,000 of simulated funds
- **Discover**: trending tokens per chain with price, 5m/1h/6h/24h change, market cap, liquidity, volume and age. Sortable, with a minimum-liquidity filter
- **Search**: by name, or paste a contract address to jump straight to the token
- **Token page**: candle chart (TradingView Lightweight Charts) with SMA/EMA and entry/SL/TP lines, live stats, a buy/sell panel (market and limit orders, presets, stop loss and take profit), plus your position, orders and trades, and live market trades on Solana
- **Realistic fills**: a trading fee, price impact simulated from pool liquidity, and a slippage tolerance (trades with more impact are rejected)
- **Portfolio**: balance, equity, realized and unrealized P&L, win rate, profit factor, payoff ratio, max drawdown, P&L curve, hold-time buckets, open positions and trade history
- **Currency**: show your money (balance, P&L, buy amounts) in USD, GBP, EUR or the chain's native coin. Market data always stays in USD
- **Worker**: a background process that fires stop losses, take profits and limit orders, even when nobody has the site open

## Setup

Requires Node 20+.

1. **Database**: create a free Postgres database at [neon.tech](https://neon.tech) and copy its connection string.
2. **Environment**: copy `.env.example` to `.env` and fill in `DATABASE_URL`, `AUTH_SECRET` and `SOLANA_TRACKER_API_KEY`.
3. **Install and create the tables**:
   ```
   npm install
   npm run db:push
   ```
4. **Run** (two terminals):
   ```
   npm run dev       # web app at http://localhost:3000
   npm run worker    # stop loss / take profit / limit order engine
   ```

`npm test` runs the trade-math unit tests. `npm run db:studio` opens a database browser.

## Project layout

```
prisma/schema.prisma        users, positions, fills, limit orders, price ticks
src/lib/pricing/            data providers behind one interface (index.js)
  solanatracker.js          Solana: tokens, prices, candles, trending, trades
  dexscreener.js            all chains: token lookups, address search
  geckoterminal.js          EVM chains: trending lists, candles
src/lib/trading/
  math.js                   pure functions: fees, price impact, P&L, stats
  engine.js                 buy / sell / limit orders / reset (DB transactions)
  portfolio.js              marks positions to market, builds stats
src/lib/currency.js         fiat rates and native-coin conversion
src/app/api/                REST routes (auth, tokens, trade, positions, orders, portfolio, settings)
src/app/                    pages: Discover, token/[chain]/[address], portfolio, settings, login
src/components/             chart, trade panel, tables, header
worker/index.js             price-watching loop
legacy/python/              the original FastAPI prototype (not used)
```

## How trades work

- Prices are always fetched on the server at execution time. A price older than 15 seconds is rejected.
- Buy: the fee is taken first, then the swap is simulated against a constant-product pool whose USD side is half the reported liquidity. Price impact is the fill price compared with the quoted price.
- Sell: the same pool math in reverse, so big positions in thin tokens are worth less than `quantity × price`.
- Everything is stored in USD as exact decimals. Each fill also records the native coin's price at that moment, so P&L in SOL or ETH is accurate.
- Stop losses and take profits fill at the price the worker sees, which can be past the trigger, as in a real fast move.

## API usage and limits

The Solana Tracker free plan allows about 10,000 requests a month, which is not enough for a running worker. Each worker loop makes one `/price/multi` call per 100 open Solana tokens, and the Discover list is cached for 90 seconds. For real use, upgrade the plan or raise `WORKER_INTERVAL_MS`. Requests are spaced by `SOLANA_TRACKER_MIN_INTERVAL_MS` (default 1100 ms) to avoid bursts being rejected.

## Deploying

The web app deploys to Vercel as-is. The worker is a long-running process, so run it on Railway, Render or Fly.io with the same `.env`.
