// Mock GenLayer consensus engine for the Fair Liquidation Protocol.
//
// This mirrors, in JS, what the on-chain Intelligent Contract would compute:
//   1. Gather reference prices from independent exchanges at the liq timestamp.
//   2. Apply the fixed rubric (strict-eq numeric checks + one interpretive call).
//   3. Simulate multi-validator consensus votes.
//
// Thresholds live in ONE place so they map cleanly onto contract/rubric/thresholds.py.
const RUBRIC = {
  SIGMA_THRESHOLD: 3.0, // oracle_spike if |oracle - refAvg| exceeds this many std devs
  SLIPPAGE_PCT: 1.5, // abnormal_slippage if fill deviates > X% from best reference
  DEPTH_RATIO_PCT: 40, // ...AND book depth was below Y% of position size
  VALIDATOR_COUNT: 5,
}

const REFERENCE_EXCHANGES = ['Binance', 'Coinbase', 'OKX', 'Kraken', 'Bybit']

function mean(xs) {
  return xs.reduce((a, b) => a + b, 0) / xs.length
}
function stddev(xs) {
  const m = mean(xs)
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)))
}
function round(x, d = 2) {
  const f = 10 ** d
  return Math.round(x * f) / f
}

// Synthetic reference prices around a supplied `true_price`. This is NO LONGER the
// default data source — real reference prices come from Surf (see backend/lib/surf.js).
// It remains only for the manual `true_price` override, so demos/tests can craft a
// self-consistent scenario without spending Surf credits. Deterministic given inputs.
function buildReferencePrices(truePrice, seed = Math.floor(Math.abs(truePrice) * 100) % 233280) {
  let s = seed || 7
  const rand = () => {
    s = (s * 9301 + 49297) % 233280
    return s / 233280
  }
  return REFERENCE_EXCHANGES.map((exchange) => {
    const jitter = (rand() - 0.5) * 0.003 * truePrice // ±0.15% independent spread
    return { exchange, price: round(truePrice + jitter) }
  })
}

// Core rubric — pure and deterministic, exactly like the contract's classify().
function classify({ dexOraclePrice, fillPrice, positionSize, referencePrices, orderbookDepth }) {
  const refPrices = referencePrices.map((r) => r.price)
  const refAvg = mean(refPrices)
  const refStd = stddev(refPrices)
  const bestRef = refPrices.reduce((a, b) => (Math.abs(b - fillPrice) < Math.abs(a - fillPrice) ? b : a))

  const deviationSigma = refStd > 0 ? Math.abs(dexOraclePrice - refAvg) / refStd : 0
  const deviationPct = (Math.abs(dexOraclePrice - refAvg) / refAvg) * 100
  const slippagePct = (Math.abs(fillPrice - bestRef) / bestRef) * 100
  const depthRatioPct = (orderbookDepth / positionSize) * 100

  let verdict = 'fair'
  if (deviationSigma > RUBRIC.SIGMA_THRESHOLD) {
    verdict = 'oracle_spike'
  } else if (slippagePct > RUBRIC.SLIPPAGE_PCT && depthRatioPct < RUBRIC.DEPTH_RATIO_PCT) {
    verdict = 'abnormal_slippage'
  }

  return {
    verdict,
    metrics: {
      refAvg: round(refAvg),
      refStd: round(refStd, 3),
      bestRef: round(bestRef),
      deviationSigma: round(deviationSigma, 2),
      deviationPct: round(deviationPct, 3),
      slippagePct: round(slippagePct, 3),
      depthRatioPct: round(depthRatioPct, 1),
    },
  }
}

// Simulate N validators voting. Strict-eq numeric checks converge exactly;
// the interpretive check adds mild confidence spread + a possible lone dissent
// on borderline cases, which is exactly where GenLayer's appeal path matters.
function simulateValidators(verdict, metrics) {
  const borderline =
    Math.abs(metrics.deviationSigma - RUBRIC.SIGMA_THRESHOLD) < 0.4 ||
    (Math.abs(metrics.slippagePct - RUBRIC.SLIPPAGE_PCT) < 0.3 && metrics.depthRatioPct < RUBRIC.DEPTH_RATIO_PCT + 8)

  const principle = verdict === 'abnormal_slippage' ? 'non_comparative' : 'strict_eq'

  const validators = Array.from({ length: RUBRIC.VALIDATOR_COUNT }, (_, i) => {
    let vote = verdict
    // On borderline interpretive calls, let one validator dissent toward "fair".
    if (borderline && principle === 'non_comparative' && i === RUBRIC.VALIDATOR_COUNT - 1) {
      vote = 'fair'
    }
    const confidence =
      principle === 'strict_eq' ? 1.0 : round(0.82 + (i % 3) * 0.05 - (borderline ? 0.06 : 0), 2)
    return { id: `validator-${i + 1}`, vote, principle, confidence }
  })

  const tally = validators.reduce((acc, v) => ({ ...acc, [v.vote]: (acc[v.vote] || 0) + 1 }), {})
  const finalVerdict = Object.entries(tally).sort((a, b) => b[1] - a[1])[0][0]
  const agree = validators.filter((v) => v.vote === finalVerdict).length
  const agreement = round((agree / validators.length) * 100, 0)

  return {
    validators,
    consensus: {
      final_verdict: finalVerdict,
      agreement,
      principle,
      unanimous: agree === validators.length,
      appeal_available: !(agree === validators.length) || finalVerdict !== 'fair',
    },
  }
}

// Full pipeline for a filed dispute → evidence + votes + outcome.
//
// Evidence (referencePrices + orderbookDepth) is RESOLVED BY THE CALLER — either
// from real Surf historical data or from an explicit manual override — and passed
// in here. adjudicate() no longer fabricates data; it only runs the rubric and the
// validator-consensus simulation over whatever evidence it is given.
function adjudicate(input) {
  const referencePrices = input.referencePrices
  const orderbookDepth = input.orderbookDepth
  if (!Array.isArray(referencePrices) || referencePrices.length === 0) {
    throw new Error('adjudicate() requires resolved referencePrices')
  }
  if (!(orderbookDepth >= 0)) {
    throw new Error('adjudicate() requires a resolved orderbookDepth')
  }

  const { verdict, metrics } = classify({
    dexOraclePrice: input.dexOraclePrice,
    fillPrice: input.fillPrice,
    positionSize: input.positionSize,
    referencePrices,
    orderbookDepth,
  })
  const { validators, consensus } = simulateValidators(verdict, metrics)

  // Enforcement: fault verdicts draw compensation from the dispute pool, sized to
  // the trader's realized harm (price deviation for spikes, slippage for fills).
  const finalVerdict = consensus.final_verdict
  let compensation = 0
  if (finalVerdict === 'oracle_spike') {
    compensation = round(input.positionSize * Math.min(0.5, metrics.deviationPct / 100))
  } else if (finalVerdict === 'abnormal_slippage') {
    compensation = round(input.positionSize * Math.min(0.5, metrics.slippagePct / 100))
  }

  return {
    verdict: finalVerdict,
    evidence: {
      reference_prices: referencePrices,
      orderbook_depth: round(orderbookDepth),
      dex_oracle_price: input.dexOraclePrice,
      fill_price: input.fillPrice,
      ...metrics,
      thresholds: RUBRIC,
    },
    validators,
    consensus,
    compensation,
  }
}

module.exports = { adjudicate, buildReferencePrices, RUBRIC, REFERENCE_EXCHANGES }
