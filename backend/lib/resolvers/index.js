// Top-level liquidation resolver — dispatches a dispute identifier to the right
// venue adapter and returns ONE normalized evidence shape for every venue:
//   { market, position_size, dex_oracle_price, fill_price, fill_size,
//     liquidation_block_or_slot, liquidation_ts, trader, venue, source }
//
// This is the trustless boundary: the trader supplies only an identifier (+ venue,
// + trader address for Hyperliquid); every rubric input is derived from the
// venue's own on-chain / API data, never typed by the disputant.
//
// The real GenLayer Intelligent Contract will mirror this per-venue resolution
// inside non-deterministic blocks: EVM via `gl.nondet.web.request()` against an
// RPC, Solana via a Solana RPC endpoint, Hyperliquid via its info API.
const { ResolveError } = require('./errors')
const { detectVenue, VENUE_KINDS } = require('./identifiers')
const { resolveEvm, DEMO_EXAMPLES } = require('./evm')
const { resolveSolana } = require('./solana')
const { resolveHyperliquid } = require('./hyperliquid')

// Venue metadata surfaced to the frontend selector.
const VENUES = [
  { id: 'bsc', label: 'BNB Chain (HertzFlow)', kind: 'evm', identifierLabel: 'Transaction hash', placeholder: '0x\u2026' },
  { id: 'eth', label: 'Ethereum', kind: 'evm', identifierLabel: 'Transaction hash', placeholder: '0x\u2026' },
  { id: 'solana', label: 'Solana (Drift)', kind: 'solana', identifierLabel: 'Transaction signature', placeholder: 'base58 signature\u2026' },
  { id: 'hyperliquid', label: 'Hyperliquid', kind: 'hyperliquid', identifierLabel: 'Fill hash', placeholder: '0x\u2026', requiresUser: true },
]

// resolveLiquidation(identifier, venue?, opts?)
//   - venue: explicit venue key (primary, safer path). If omitted, auto-detect.
//   - opts.user: required for Hyperliquid (fills are keyed by trader address).
async function resolveLiquidation(identifier, venue, opts = {}) {
  const id = String(identifier || '').trim()
  if (!id) throw new ResolveError('INVALID_IDENTIFIER', 'A liquidation identifier is required.')

  const v = venue ? String(venue).toLowerCase() : detectVenue(id)
  if (!v) {
    throw new ResolveError('UNSUPPORTED_VENUE', 'Couldn\u2019t determine the venue from this identifier. Please pick a venue.')
  }
  if (!VENUE_KINDS[v]) {
    throw new ResolveError('UNSUPPORTED_VENUE', `Unsupported venue "${venue}". Supported: ${Object.keys(VENUE_KINDS).join(', ')}.`)
  }

  switch (VENUE_KINDS[v]) {
    case 'evm':
      return resolveEvm(id, v)
    case 'solana':
      return resolveSolana(id, opts)
    case 'hyperliquid':
      return resolveHyperliquid(id, opts)
    default:
      throw new ResolveError('UNSUPPORTED_VENUE', `Unsupported venue "${v}".`)
  }
}

module.exports = {
  resolveLiquidation,
  ResolveError,
  VENUES,
  DEMO_EXAMPLES,
  detectVenue,
}
