// Hyperliquid venue resolver.
//
// Hyperliquid's official info API has NO "get fill/liquidation by hash" request
// type — fills are queried by USER address (`userFills`) and each fill carries a
// `hash` field. So this adapter needs BOTH the fill hash and the trader address:
// it fetches the user's fills and filters locally for the matching hash.
// (Verify request/response shapes against the current docs at
// hyperliquid.gitbook.io — field names can change.)
//
//   POST https://api.hyperliquid.xyz/info
//   { "type": "userFills", "user": "0x..." }
//   → [{ hash, coin, px, sz, time, dir, startPosition, closedPnl,
//        liquidation?: { markPx, method, liquidatedUser }, ... }, ...]
const { ResolveError } = require('./errors')
const { validateIdentifier } = require('./identifiers')

const HL_INFO_URL = process.env.HYPERLIQUID_INFO_URL || 'https://api.hyperliquid.xyz/info'

async function hlInfo(body) {
  let res
  try {
    res = await fetch(HL_INFO_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch (err) {
    throw new ResolveError('RPC_ERROR', `Couldn\u2019t reach Hyperliquid: ${err.message}`)
  }
  if (!res.ok) throw new ResolveError('RPC_ERROR', `Hyperliquid info API returned HTTP ${res.status}.`)
  const json = await res.json().catch(() => null)
  if (json == null) throw new ResolveError('RPC_ERROR', 'Hyperliquid info API returned an unreadable response.')
  return json
}

// opts.user — the trader's Hyperliquid address (required, since fills are keyed
// by user, not by hash).
async function resolveHyperliquid(identifier, opts = {}) {
  const hash = validateIdentifier('hyperliquid', identifier)
  const user = String(opts.user || '').trim()
  if (!/^0x[0-9a-fA-F]{40}$/.test(user)) {
    throw new ResolveError(
      'MISSING_USER',
      'Hyperliquid fills are keyed by trader address. Provide the trader\u2019s wallet (0x + 40 hex) alongside the fill hash.'
    )
  }

  const fills = await hlInfo({ type: 'userFills', user })
  if (!Array.isArray(fills)) {
    throw new ResolveError('RPC_ERROR', 'Unexpected Hyperliquid userFills response.')
  }

  const fill = fills.find((f) => f && String(f.hash || '').toLowerCase() === hash.toLowerCase())
  if (!fill) {
    throw new ResolveError('NOT_A_LIQUIDATION', 'No fill found for this hash under that trader on Hyperliquid.')
  }
  // A liquidation fill carries a `liquidation` object (markPx/method/liquidatedUser).
  const liq = fill.liquidation
  if (!liq) {
    throw new ResolveError('NOT_A_LIQUIDATION', 'This fill isn\u2019t a liquidation on Hyperliquid.')
  }

  const px = Number(fill.px)
  const sz = Math.abs(Number(fill.sz))
  const oracle = Number(liq.markPx != null ? liq.markPx : fill.px)
  const coin = String(fill.coin || '').toUpperCase()

  return {
    market: coin ? `${coin}-PERP` : 'UNKNOWN-PERP',
    position_size: px * sz, // USD notional of the liquidated fill
    dex_oracle_price: oracle,
    fill_price: px,
    fill_size: sz,
    // Hyperliquid fills don't expose an L1 block/slot; time (ms) is the anchor.
    liquidation_block_or_slot: null,
    liquidation_ts: new Date(Number(fill.time) || Date.now()).toISOString(),
    trader: (liq.liquidatedUser || user),
    venue: 'hyperliquid',
    source: 'onchain',
  }
}

module.exports = { resolveHyperliquid }
