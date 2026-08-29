// EVM venue resolver (BNB Chain / Ethereum), driven by a VENUE CONFIG registry
// rather than hardcoding a single perp DEX. Adding a second EVM perp DEX later
// means registering another entry in EVM_VENUES — the resolution logic below is
// shared and never duplicated.
//
// Each config supplies: which chain, the DEX contract address, the liquidation
// event topic, price/size fixed-point decimals, and a `decode(log)` function for
// that DEX's event layout. Contract/topic are ENV placeholders because the perp
// DEXs aren't on mainnet yet.
const { ResolveError } = require('./errors')
const { validateIdentifier } = require('./identifiers')

// ---- Chain registry -----------------------------------------------------------
const CHAINS = {
  bsc: {
    id: 56,
    name: 'BNB Chain',
    rpc: process.env.BSC_RPC_URL || 'https://bsc-dataseed.binance.org',
    explorer: 'https://bscscan.com',
  },
  eth: {
    id: 1,
    name: 'Ethereum',
    rpc: process.env.ETH_RPC_URL || 'https://eth.llamarpc.com',
    explorer: 'https://etherscan.io',
  },
}

// ---- Generic HertzFlow-style Liquidation event decoder ------------------------
// Assumed signature (finalize against each DEX's real ABI at integration time):
//   Liquidation(
//     address indexed trader,   // topics[1]
//     bytes32 indexed market,   // topics[2]
//     uint256 oraclePrice,      // data word 0 · priceDecimals
//     uint256 fillPrice,        // data word 1 · priceDecimals
//     uint256 fillSize,         // data word 2 · sizeDecimals (base units)
//     uint256 positionSize      // data word 3 · priceDecimals (USD notional)
//   )
function decodeHertzFlowLog(log, cfg) {
  const trader = '0x' + log.topics[1].slice(-40)
  const market = bytes32ToString(log.topics[2]) || 'UNKNOWN-PERP'
  const data = log.data.replace(/^0x/, '')
  const word = (i) => '0x' + data.slice(i * 64, i * 64 + 64)
  const oraclePrice = scale(BigInt(word(0)), cfg.priceDecimals)
  const fillPrice = scale(BigInt(word(1)), cfg.priceDecimals)
  const fillSize = scale(BigInt(word(2)), cfg.sizeDecimals)
  const positionSize = scale(BigInt(word(3)), cfg.priceDecimals)
  return { trader, market, oraclePrice, fillPrice, fillSize, positionSize }
}

// ---- Venue config registry (one entry per EVM perp DEX) -----------------------
const EVM_VENUES = {
  // BNB Chain → HertzFlow.
  bsc: {
    chain: 'bsc',
    dexName: 'HertzFlow',
    contract: process.env.HERTZFLOW_CONTRACT || null,
    liquidationTopic: process.env.HERTZFLOW_LIQUIDATION_TOPIC || null,
    priceDecimals: Number(process.env.HERTZFLOW_PRICE_DECIMALS || 8),
    sizeDecimals: Number(process.env.HERTZFLOW_SIZE_DECIMALS || 18),
    decode: decodeHertzFlowLog,
  },
  // Ethereum → placeholder for a future EVM perp DEX (env-configurable).
  eth: {
    chain: 'eth',
    dexName: process.env.ETH_PERP_NAME || 'Ethereum perp DEX',
    contract: process.env.ETH_PERP_CONTRACT || null,
    liquidationTopic: process.env.ETH_PERP_LIQUIDATION_TOPIC || null,
    priceDecimals: Number(process.env.ETH_PERP_PRICE_DECIMALS || 8),
    sizeDecimals: Number(process.env.ETH_PERP_SIZE_DECIMALS || 18),
    decode: decodeHertzFlowLog,
  },
}

// ---- DEMO transactions (sandbox — DEXs not yet on mainnet) --------------------
// Realistic 0x+64hex hashes → canned liquidation evidence. Reference prices +
// depth are still fetched LIVE from Surf at each timestamp, so the verdict comes
// from real market data; only the position/oracle/fill numbers are fixtures.
const DEMO_FIXTURES = {
  '0x8f2a4c7e9b1d3068a5f2c9e07b4d18a6f3c50e9b7d2a48c1f6e309b5a7c2d40e': {
    venue: 'bsc',
    market: 'BTC-PERP',
    trader: '0x9f2c4a7e1b8d3065f2a9c7e04b1d68a3f5c90e7b',
    position_size: 84000,
    dex_oracle_price: 71200,
    fill_price: 71450,
    liquidation_block_or_slot: 42109887,
    liquidation_ts: '2026-08-27T14:30:00.000Z',
  },
  '0x3c7f1e9a2b8d40651c7a9e03f5b2d86a4e0c91b7d3f8a205c6e419b7a2d0f83c': {
    venue: 'bsc',
    market: 'BTC-PERP',
    trader: '0x4e0c91b7d3f8a205c6e419b7a2d0f83c7f1e9a2b',
    position_size: 52000,
    dex_oracle_price: 79600,
    fill_price: 79540,
    liquidation_block_or_slot: 42110145,
    liquidation_ts: '2026-08-27T14:30:00.000Z',
  },
  '0xa1d5b8e3f0c72946a8b1d4e7f2059c63b7e0a9d4c1f83625e9b0a7d3c6f21e08': {
    venue: 'bsc',
    market: 'SOL-PERP',
    trader: '0xb7e0a9d4c1f83625e9b0a7d3c6f21e08a1d5b8e3',
    position_size: 41000,
    dex_oracle_price: 118.4,
    fill_price: 118.9,
    liquidation_block_or_slot: 42110402,
    liquidation_ts: '2026-08-27T14:30:00.000Z',
  },
}

const DEMO_EXAMPLES = Object.entries(DEMO_FIXTURES).map(([hash, f]) => ({
  identifier: hash,
  venue: f.venue,
  label: `${f.market} · demo`,
}))

// ---- Helpers ------------------------------------------------------------------
const scale = (big, decimals) => Number(big) / 10 ** decimals
const hexToNum = (h) => Number(BigInt(h))

function bytes32ToString(word) {
  const hex = word.replace(/^0x/, '')
  let out = ''
  for (let i = 0; i < hex.length; i += 2) {
    const code = parseInt(hex.slice(i, i + 2), 16)
    if (code === 0) break
    out += String.fromCharCode(code)
  }
  return out
}

async function rpc(chainCfg, method, params) {
  let res
  try {
    res = await fetch(chainCfg.rpc, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
  } catch (err) {
    throw new ResolveError('RPC_ERROR', `Couldn\u2019t reach ${chainCfg.name}: ${err.message}`)
  }
  if (!res.ok) throw new ResolveError('RPC_ERROR', `${chainCfg.name} RPC returned HTTP ${res.status}.`)
  const json = await res.json().catch(() => null)
  if (!json) throw new ResolveError('RPC_ERROR', `${chainCfg.name} RPC returned an unreadable response.`)
  if (json.error) throw new ResolveError('RPC_ERROR', `${chainCfg.name} RPC error: ${json.error.message}`)
  return json.result
}

// ---- Public entry -------------------------------------------------------------
async function resolveEvm(identifier, venue) {
  const hash = validateIdentifier(venue, identifier)
  const cfg = EVM_VENUES[venue]
  if (!cfg) throw new ResolveError('UNSUPPORTED_VENUE', `No EVM venue config for "${venue}".`)
  const chainCfg = CHAINS[cfg.chain]

  // 1. Demo transactions → canned evidence.
  const demo = DEMO_FIXTURES[hash.toLowerCase()]
  if (demo) {
    return {
      market: demo.market,
      position_size: demo.position_size,
      dex_oracle_price: demo.dex_oracle_price,
      fill_price: demo.fill_price,
      fill_size: demo.fill_size ?? demo.position_size / demo.fill_price,
      liquidation_block_or_slot: demo.liquidation_block_or_slot,
      liquidation_ts: demo.liquidation_ts,
      trader: demo.trader,
      venue,
      source: 'demo',
    }
  }

  // 2. Real on-chain resolution (needs this DEX's contract + event topic).
  if (!cfg.contract || !cfg.liquidationTopic) {
    throw new ResolveError(
      'NOT_A_LIQUIDATION',
      `Couldn\u2019t verify this as a ${cfg.dexName} liquidation on ${chainCfg.name}. Try one of the demo transactions while ${cfg.dexName}'s mainnet contract is being finalized.`
    )
  }

  const tx = await rpc(chainCfg, 'eth_getTransactionByHash', [hash])
  if (!tx) throw new ResolveError('TX_NOT_FOUND', `This transaction wasn\u2019t found on ${chainCfg.name}.`)

  const receipt = await rpc(chainCfg, 'eth_getTransactionReceipt', [hash])
  if (!receipt) throw new ResolveError('TX_NOT_FOUND', `This transaction is still pending on ${chainCfg.name}; no receipt yet.`)

  const contract = cfg.contract.toLowerCase()
  const touches =
    (receipt.to && receipt.to.toLowerCase() === contract) ||
    (receipt.logs || []).some((l) => l.address && l.address.toLowerCase() === contract)
  if (!touches) {
    throw new ResolveError('WRONG_CONTRACT', `This transaction doesn\u2019t interact with the ${cfg.dexName} contract on ${chainCfg.name}.`)
  }

  const topic = cfg.liquidationTopic.toLowerCase()
  const log = (receipt.logs || []).find(
    (l) => l.address && l.address.toLowerCase() === contract && l.topics && l.topics[0] && l.topics[0].toLowerCase() === topic
  )
  if (!log) throw new ResolveError('NOT_A_LIQUIDATION', 'This transaction isn\u2019t a liquidation event.')

  const decoded = cfg.decode(log, cfg)
  const block = await rpc(chainCfg, 'eth_getBlockByNumber', [receipt.blockNumber, false])
  const liquidation_ts = block && block.timestamp
    ? new Date(hexToNum(block.timestamp) * 1000).toISOString()
    : new Date().toISOString()

  return {
    market: decoded.market,
    position_size: decoded.positionSize,
    dex_oracle_price: decoded.oraclePrice,
    fill_price: decoded.fillPrice,
    fill_size: decoded.fillSize || decoded.positionSize / decoded.fillPrice,
    liquidation_block_or_slot: hexToNum(receipt.blockNumber),
    liquidation_ts,
    trader: decoded.trader,
    venue,
    source: 'onchain',
  }
}

module.exports = { resolveEvm, EVM_VENUES, CHAINS, DEMO_FIXTURES, DEMO_EXAMPLES }
