// /api/disputes — mock GenLayer read/write API for the Fair Liquidation Protocol.
// Swapping to a real GenLayer RPC later means replacing this handler while keeping
// the same JSON shape the frontend reads via lib/genlayer.ts.
const express = require('express')
const { dbQuery } = require('@surf-ai/sdk/db')
const { adjudicate, buildReferencePrices, RUBRIC } = require('../lib/consensus')
const surf = require('../lib/surf')
const { resolveLiquidation, ResolveError, DEMO_EXAMPLES, VENUES } = require('../lib/resolvers')
const { seedInputs } = require('../lib/seed-disputes')

const router = express.Router()

// Resolve the evidence feeding the rubric. Precedence for each signal:
//   1. explicit manual override (skips Surf — used by demo/test fixtures)
//   2. real Surf historical data at the liquidation timestamp
// referencePrices also accepts a `true_price` override, which synthesizes a
// self-consistent cluster without spending Surf credits.
async function resolveEvidence(input) {
  const refOverride = Array.isArray(input.referencePrices) && input.referencePrices.length
    ? input.referencePrices
    : input.true_price != null
      ? buildReferencePrices(Number(input.true_price))
      : null
  const depthOverride = input.orderbookDepth != null ? input.orderbookDepth : null

  // Both signals need Surf → one concurrent batch (reuses benchmark candle for depth).
  if (refOverride == null && depthOverride == null) {
    return surf.gatherEvidence(input.market, input.liquidation_ts)
  }
  // Otherwise fetch only what isn't overridden.
  const referencePrices = refOverride ?? (await surf.getReferencePrices(input.market, input.liquidation_ts))
  const orderbookDepth = depthOverride ?? (await surf.getOrderbookDepth(input.market, input.liquidation_ts))
  return { referencePrices, orderbookDepth }
}

async function row(input) {
  const { referencePrices, orderbookDepth } = await resolveEvidence(input)
  const result = adjudicate({
    dexOraclePrice: input.dex_oracle_price,
    fillPrice: input.fill_price,
    positionSize: input.position_size,
    referencePrices,
    orderbookDepth,
  })
  return {
    id: input.id,
    trader: input.trader,
    market: input.market,
    position_size: input.position_size,
    liquidation_block_or_slot: input.liquidation_block_or_slot,
    liquidation_ts: new Date(input.liquidation_ts),
    dex_oracle_price: input.dex_oracle_price,
    fill_price: input.fill_price,
    fill_size: input.fill_size,
    status: 'resolved',
    verdict: result.verdict,
    evidence: result.evidence,
    validators: result.validators,
    consensus: result.consensus,
    compensation: result.compensation,
  }
}

async function insert(r) {
  await dbQuery(
    `INSERT INTO disputes
       (id, trader, market, position_size, liquidation_block_or_slot, liquidation_ts,
        dex_oracle_price, fill_price, fill_size, status, verdict, evidence,
        validators, consensus, compensation)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     ON CONFLICT (id) DO NOTHING`,
    [
      r.id, r.trader, r.market, r.position_size, r.liquidation_block_or_slot, r.liquidation_ts,
      r.dex_oracle_price, r.fill_price, r.fill_size, r.status, r.verdict,
      JSON.stringify(r.evidence), JSON.stringify(r.validators),
      JSON.stringify(r.consensus), r.compensation,
    ]
  )
}

// ⚡ Bolt: Cache one-time initialization to prevent redundant `COUNT(*)` DB calls on every request
let seedPromise = null
async function ensureSeed() {
  if (!seedPromise) {
    seedPromise = (async () => {
      const { rows } = await dbQuery('SELECT COUNT(*)::int AS n FROM disputes')
      if (rows[0].n === 0) {
        for (const s of seedInputs) await insert(await row(s))
      }
    })()
  }
  return seedPromise
}

// List all disputes (newest first).
router.get('/', async (_req, res) => {
  try {
    await ensureSeed()
    const { rows } = await dbQuery('SELECT * FROM disputes ORDER BY created_at DESC, liquidation_block_or_slot DESC')
    res.json({ rubric: RUBRIC, disputes: rows })
  } catch (err) {
    console.error('[disputes] list failed', err)
    res.status(500).json({ error: 'Failed to load disputes. Try again.' })
  }
})

// Single dispute detail.
router.get('/:id', async (req, res) => {
  try {
    await ensureSeed()
    const { rows } = await dbQuery('SELECT * FROM disputes WHERE id = $1', [req.params.id])
    if (!rows.length) return res.status(404).json({ error: 'Dispute not found.' })
    res.json(rows[0])
  } catch (err) {
    console.error('[disputes] detail failed', err)
    res.status(500).json({ error: 'Failed to load dispute. Try again.' })
  }
})

// File a new dispute → resolves evidence from the on-chain liquidation via the
// per-venue resolver, runs the consensus pipeline, and stores the outcome. The
// trader supplies ONLY an identifier (+ venue, + trader address for Hyperliquid);
// every rubric input is derived on-chain (trustless).
router.post('/', async (req, res) => {
  try {
    const b = req.body || {}
    const identifier = (b.identifier || b.tx_hash || b.txHash || '').trim()
    if (!identifier) return res.status(400).json({ error: 'A liquidation identifier is required.' })

    // Derive the evidence from the actual on-chain transaction. Throws a typed
    // ResolveError (INVALID_IDENTIFIER / TX_NOT_FOUND / NOT_A_LIQUIDATION / …).
    const resolved = await resolveLiquidation(identifier, b.venue, { user: b.user })

    // Next id = one above the highest existing FLP-#### (robust to gaps/deletes).
    const { rows: ids } = await dbQuery(
      "SELECT COALESCE(MAX(CAST(SUBSTRING(id FROM 'FLP-([0-9]+)') AS INT)), 1041) AS max FROM disputes"
    )
    const id = `FLP-${ids[0].max + 1}`
    const input = {
      id,
      trader: resolved.trader,
      market: resolved.market,
      liquidation_block_or_slot: resolved.liquidation_block_or_slot,
      liquidation_ts: resolved.liquidation_ts,
      position_size: resolved.position_size,
      dex_oracle_price: resolved.dex_oracle_price,
      fill_price: resolved.fill_price,
      fill_size: resolved.fill_size ?? resolved.position_size / resolved.fill_price,
    }
    const r = await row(input)
    await insert(r)
    const { rows } = await dbQuery('SELECT * FROM disputes WHERE id = $1', [id])
    res.status(201).json(rows[0])
  } catch (err) {
    if (err instanceof ResolveError) {
      console.warn('[disputes] resolve failed:', err.code, err.message)
      return res.status(err.status || 422).json({ error: err.message, code: err.code })
    }
    if (err instanceof surf.SurfError) {
      console.warn('[disputes] Surf evidence unavailable:', err.message)
      return res.status(err.status || 502).json({ error: `Couldn't fetch market evidence: ${err.message}` })
    }
    console.error('[disputes] file failed', err)
    res.status(500).json({ error: 'Failed to file dispute. Try again.' })
  }
})

// Supported venues + example demo transactions surfaced by the filing form.
router.get('/meta/examples', (_req, res) => {
  res.json({ venues: VENUES, examples: DEMO_EXAMPLES })
})

module.exports = router
