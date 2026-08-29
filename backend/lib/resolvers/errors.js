// Shared typed error for every venue resolver. The route maps `.status` to a
// specific HTTP response and surfaces `.message` verbatim to the trader.
const STATUS = {
  INVALID_IDENTIFIER: 400,
  UNSUPPORTED_VENUE: 400,
  MISSING_USER: 400,
  TX_NOT_FOUND: 404,
  NOT_A_LIQUIDATION: 422,
  WRONG_CONTRACT: 422,
  RPC_ERROR: 502,
  RESOLVER_UNAVAILABLE: 503,
}

class ResolveError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ResolveError'
    this.code = code
    this.status = STATUS[code] || 502
  }
}

module.exports = { ResolveError, STATUS }
