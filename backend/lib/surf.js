// Surf historical market-data client for the Fair Liquidation Protocol.
//
// Replaces the synthetic reference-price / order-book generators with REAL data
// from Surf (asksurf.ai). Everything here uses POINT-IN-TIME historical endpoints
// (1-minute klines at a fixed timestamp) so the same (market, timestamp) query is
// reproducible — which is what lets independent GenLayer validators converge on
// identical values when the real contract calls Surf via gl.nondet.web.request().
const { dataApi } = require('@surf-ai/sdk/server')

// Independent spot venues used as the reference set. For an `en`/global benchmark
// USDT is the quote. Sparse venues (e.g. Kraken on some pairs) are dropped
// automatically by the timestamp guard below rather than trusted blindly.
const REFERENCE_EXCHANGES = ['binance', 'coinbase', 'okx', 'bybit', 'kraken']
const BENCHMARK_EXCHANGE = 'binance' // used for the liquidity/depth proxy
const MIN_REFERENCES = 3 // need at least this many independent venues to adjudicate

const DISPLAY = {
  binance: 'Binance', coinbase: 'Coinbase', okx: 'OKX',
  bybit: 'Bybit', kraken: 'Kraken', bitget: 'Bitget', gate: 'Gate',
}

// Error the route handler turns into a 502/503 instead of a silent fake fallback.
class SurfError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.name = 'SurfError'
    this.status = status
  }
}

const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d

// "BTC-PERP" / "ETHUSDT" / "SOL" → "BTC/USDT"
function marketToPair(market) {
  const base = String(market || '')
    .replace(/[-_/]?perp$/i, '')
    .replace(/[-_/]?usdt?$/i, '')
    .replace(/[-_/]$/, '')
    .trim()
    .toUpperCase()
  if (!base) throw new SurfError(`Unrecognized market "${market}".`, 400)
  return `${base}/USDT`
}

function floorToMinute(timestamp) {
  const ms = new Date(timestamp).getTime()
  if (Number.isNaN(ms)) throw new SurfError(`Invalid timestamp "${timestamp}".`, 400)
  const sec = Math.floor(ms / 1000)
  return sec - (sec % 60)
}

// Detect Surf rate-limit errors so the route can return 503 (retryable).
function isRateLimit(err) {
  return /429|rate limit/i.test(err && err.message ? err.message : '')
}

// Fetch the single 1m candle that OPENS at exactly `fromSec` for one exchange.
// Returns null when the venue has no candle at that precise minute (sparse market)
// — Surf returns the nearest candle in that case, which we must reject to stay
// reproducible and correct. Throws (rejected) only on a transport/API error.
async function klineAt(pair, exchange, fromSec) {
  const res = await dataApi.exchange.klines({
    pair,
    exchange,
    interval: '1m',
    from: String(fromSec),
    limit: 1,
    type: 'spot',
  })
  const candle = res?.data?.[0]?.candles?.[0]
  if (!candle) return null
  if (candle.timestamp !== fromSec) return null // nearest-candle fallback → reject
  if (!(candle.close > 0)) return null // stale/no-trade row
  return candle
}

// Fetch validated candles for a set of exchanges at one minute, concurrently.
// Returns { candles: {exchange: candle}, failures: n }. Never throws for a single
// venue failing; the caller decides whether the survivors are enough.
async function fetchCandles(pair, exchanges, fromSec) {
  const settled = await Promise.allSettled(
    exchanges.map(async (ex) => ({ ex, candle: await klineAt(pair, ex, fromSec) }))
  )
  const candles = {}
  let failures = 0
  let lastError = null
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value.candle) candles[r.value.ex] = r.value.candle
    else if (r.status === 'rejected') {
      failures += 1
      lastError = r.reason
    }
  }
  return { candles, failures, lastError, total: exchanges.length }
}

function pricesFrom(candles) {
  return Object.entries(candles).map(([ex, c]) => ({ exchange: DISPLAY[ex] || ex, price: round(c.close) }))
}

// Historical liquidity proxy near the liquidation: quote volume traded in the 1m
// window on the benchmark venue (volume_base × close). Surf has no historical
// order-book endpoint (exchange-depth is live-only); traded quote volume is the
// reproducible point-in-time liquidity signal for the same (market, minute).
function depthFrom(candle) {
  return round(candle.volume * candle.close)
}

function assertEnough(prices, pair, fromSec, failures, total, lastError) {
  if (prices.length >= MIN_REFERENCES) return
  const isoMin = new Date(fromSec * 1000).toISOString()
  const allFailed = failures === total
  const status = allFailed && isRateLimit(lastError) ? 503 : allFailed ? 503 : 502
  const why = allFailed && lastError ? ` (${lastError.message})` : ''
  throw new SurfError(
    `Only ${prices.length} independent reference price(s) available for ${pair} at ${isoMin}; need at least ${MIN_REFERENCES}${why}.`,
    status
  )
}

// Wrap any unexpected error as a SurfError so the route never leaks a 500 for a
// data-source problem (rate limits, transport errors, etc.).
function asSurfError(err) {
  if (err instanceof SurfError) return err
  return new SurfError(`Surf request failed: ${err && err.message ? err.message : err}`, isRateLimit(err) ? 503 : 502)
}

// One-batch evidence gather (used by the route): fetch all reference venues once,
// derive reference prices from every survivor AND the depth proxy from the
// benchmark candle — so the common path costs one concurrent batch, not two.
async function gatherEvidence(market, timestamp) {
  const pair = marketToPair(market)
  const fromSec = floorToMinute(timestamp)
  try {
    const { candles, failures, total, lastError } = await fetchCandles(pair, REFERENCE_EXCHANGES, fromSec)
    const prices = pricesFrom(candles)
    assertEnough(prices, pair, fromSec, failures, total, lastError)
    const benchmark = candles[BENCHMARK_EXCHANGE] || candles[Object.keys(candles)[0]]
    return { referencePrices: prices, orderbookDepth: depthFrom(benchmark) }
  } catch (err) {
    throw asSurfError(err)
  }
}

// Standalone: real reference prices from multiple independent exchanges.
async function getReferencePrices(market, timestamp) {
  const pair = marketToPair(market)
  const fromSec = floorToMinute(timestamp)
  try {
    const { candles, failures, total, lastError } = await fetchCandles(pair, REFERENCE_EXCHANGES, fromSec)
    const prices = pricesFrom(candles)
    assertEnough(prices, pair, fromSec, failures, total, lastError)
    return prices
  } catch (err) {
    throw asSurfError(err)
  }
}

// Standalone: real historical liquidity/depth proxy at the liquidation minute.
async function getOrderbookDepth(market, timestamp) {
  const pair = marketToPair(market)
  const fromSec = floorToMinute(timestamp)
  try {
    const candle = await klineAt(pair, BENCHMARK_EXCHANGE, fromSec)
    if (!candle) {
      const isoMin = new Date(fromSec * 1000).toISOString()
      throw new SurfError(`No ${BENCHMARK_EXCHANGE} liquidity data for ${pair} at ${isoMin}.`)
    }
    return depthFrom(candle)
  } catch (err) {
    throw asSurfError(err)
  }
}

module.exports = {
  gatherEvidence,
  getReferencePrices,
  getOrderbookDepth,
  marketToPair,
  SurfError,
  REFERENCE_EXCHANGES,
  MIN_REFERENCES,
}
