// Per-venue identifier validation + best-effort auto-detection.
//
// A liquidation is referenced differently on each venue:
//   - EVM (BNB Chain / Ethereum): a 32-byte transaction hash, 0x + 64 hex.
//   - Solana (Drift): a transaction *signature* — base58, NOT 0x-prefixed,
//     typically ~87-88 chars (length varies slightly, so match the charset,
//     not a fixed length).
//   - Hyperliquid: fills carry a `hash` field that is 0x + hex (verify against
//     current docs at hyperliquid.gitbook.io — shape can drift). Because it
//     looks like an EVM hash, auto-detection CANNOT distinguish Hyperliquid from
//     an EVM chain — explicit venue selection is the primary, safer path.
const { ResolveError } = require('./errors')

const EVM_HASH_RE = /^0x[0-9a-fA-F]{64}$/
// base58 alphabet (Bitcoin/Solana): no 0, O, I, l.
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]+$/
// Hyperliquid fill hash: 0x + hex, length not assumed identical to an EVM hash.
const HL_HASH_RE = /^0x[0-9a-fA-F]{16,128}$/

const VENUE_KINDS = {
  bsc: 'evm',
  eth: 'evm',
  solana: 'solana',
  hyperliquid: 'hyperliquid',
}

function looksLikeEvmHash(id) {
  return EVM_HASH_RE.test(id)
}

function looksLikeSolanaSignature(id) {
  return !id.startsWith('0x') && BASE58_RE.test(id) && id.length >= 80 && id.length <= 96
}

// Validate an identifier for a KNOWN venue. Throws ResolveError('INVALID_IDENTIFIER').
function validateIdentifier(venue, identifier) {
  const id = String(identifier || '').trim()
  const kind = VENUE_KINDS[venue]
  if (kind === 'evm') {
    if (!EVM_HASH_RE.test(id)) {
      throw new ResolveError('INVALID_IDENTIFIER', 'That doesn\u2019t look like a transaction hash. Expected 0x followed by 64 hex characters.')
    }
  } else if (kind === 'solana') {
    if (!looksLikeSolanaSignature(id)) {
      throw new ResolveError('INVALID_IDENTIFIER', 'That doesn\u2019t look like a Solana transaction signature (base58, ~88 characters, no 0x prefix).')
    }
  } else if (kind === 'hyperliquid') {
    if (!HL_HASH_RE.test(id)) {
      throw new ResolveError('INVALID_IDENTIFIER', 'That doesn\u2019t look like a Hyperliquid fill hash (0x-prefixed hex).')
    }
  } else {
    throw new ResolveError('UNSUPPORTED_VENUE', `Unsupported venue "${venue}".`)
  }
  return id
}

// Best-effort venue guess when the caller didn't pick one. Only decisive for
// Solana (base58). EVM-hash-shaped identifiers are ambiguous across bsc / eth /
// hyperliquid, so we return null and force an explicit choice.
function detectVenue(identifier) {
  const id = String(identifier || '').trim()
  if (looksLikeSolanaSignature(id)) return 'solana'
  return null // ambiguous EVM-hash shape → require explicit venue
}

module.exports = {
  EVM_HASH_RE,
  BASE58_RE,
  HL_HASH_RE,
  VENUE_KINDS,
  looksLikeEvmHash,
  looksLikeSolanaSignature,
  validateIdentifier,
  detectVenue,
}
