// Solana (Drift Protocol) venue resolver.
//
// Resolves a Solana transaction *signature* (base58) via @solana/web3.js
// `connection.getTransaction(sig, { maxSupportedTransactionVersion: 0 })`, then
// decodes Drift's on-chain `LiquidationRecord` event from the transaction logs
// using Drift's own SDK parser (`LogParser` + `CustomBorshCoder` over Drift's
// IDL). Anchor program logs are base64-encoded and version-sensitive, so we let
// Drift's SDK decode its own events rather than hand-parsing bytes.
//
// Heavy SDKs (@solana/web3.js, @drift-labs/sdk) are lazy-required inside the
// resolver so a missing/broken install degrades to a typed error instead of
// crashing the whole backend at boot.
const { ResolveError } = require('./errors')
const { validateIdentifier } = require('./identifiers')

const SOLANA_RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'

// Drift fixed-point precisions (confirmed from the installed SDK constants).
const PRICE_PRECISION = 1e6 // oracle & derived prices
const BASE_PRECISION = 1e9 // base asset amount
const QUOTE_PRECISION = 1e6 // quote asset amount (USD notional)

let _cached = null
// Build (once) the minimal Drift program object the LogParser needs: a coder
// over Drift's IDL plus the program id. Avoids spinning up a full DriftClient
// (which needs a wallet + account subscriptions).
function driftParser() {
  if (_cached) return _cached
  let sdk, IDL
  try {
    sdk = require('@drift-labs/sdk')
    IDL = require('@drift-labs/sdk/lib/node/idl/drift.json')
  } catch (err) {
    throw new ResolveError('RESOLVER_UNAVAILABLE', `Drift resolver unavailable (SDK not installed): ${err.message}`)
  }
  const coder = new sdk.CustomBorshCoder(IDL)
  const program = { programId: sdk.DRIFT_PROGRAM_ID, coder }
  const parser = new sdk.LogParser(program)
  const markets = sdk.MainnetPerpMarkets || []
  _cached = { parser, markets }
  return _cached
}

function marketSymbol(markets, marketIndex) {
  const m = markets.find((x) => x.marketIndex === marketIndex)
  return (m && m.symbol) || `PERP-${marketIndex}`
}

// A decoded Anchor field may be a BN, bigint, or number — normalize to Number.
function toNum(v) {
  if (v == null) return 0
  if (typeof v === 'number') return v
  if (typeof v === 'bigint') return Number(v)
  if (typeof v.toString === 'function') return Number(v.toString())
  return Number(v)
}

async function resolveSolana(identifier) {
  const signature = validateIdentifier('solana', identifier)

  let Connection
  try {
    ;({ Connection } = require('@solana/web3.js'))
  } catch (err) {
    throw new ResolveError('RESOLVER_UNAVAILABLE', `Solana resolver unavailable (web3.js not installed): ${err.message}`)
  }

  const connection = new Connection(SOLANA_RPC, 'confirmed')
  let tx
  try {
    tx = await connection.getTransaction(signature, {
      commitment: 'confirmed',
      maxSupportedTransactionVersion: 0,
    })
  } catch (err) {
    throw new ResolveError('RPC_ERROR', `Couldn\u2019t reach Solana: ${err.message}`)
  }
  if (!tx) throw new ResolveError('TX_NOT_FOUND', 'This signature wasn\u2019t found on Solana.')

  const { parser, markets } = driftParser()
  let events
  try {
    events = parser.parseEventsFromTransaction(tx)
  } catch (err) {
    throw new ResolveError('NOT_A_LIQUIDATION', `Couldn\u2019t decode Drift events from this transaction: ${err.message}`)
  }

  const rec = (events || []).find((e) => e && e.eventType === 'LiquidationRecord' && e.liquidatePerp)
  if (!rec) throw new ResolveError('NOT_A_LIQUIDATION', 'This transaction isn\u2019t a Drift perp liquidation.')

  const lp = rec.liquidatePerp
  const marketIndex = toNum(lp.marketIndex)
  const oraclePrice = toNum(lp.oraclePrice) / PRICE_PRECISION
  const baseAmount = Math.abs(toNum(lp.baseAssetAmount)) / BASE_PRECISION
  const quoteAmount = Math.abs(toNum(lp.quoteAssetAmount)) / QUOTE_PRECISION
  const fillPrice = baseAmount > 0 ? quoteAmount / baseAmount : oraclePrice
  const tsSec = toNum(rec.ts)

  return {
    market: marketSymbol(markets, marketIndex),
    position_size: quoteAmount, // USD notional
    dex_oracle_price: oraclePrice,
    fill_price: fillPrice,
    fill_size: baseAmount,
    liquidation_block_or_slot: toNum(tx.slot),
    liquidation_ts: new Date((tsSec || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
    trader: rec.user ? rec.user.toString() : 'unknown',
    venue: 'solana',
    source: 'onchain',
  }
}

module.exports = { resolveSolana }
