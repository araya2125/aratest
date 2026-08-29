# Fair Liquidation Protocol — Build Plan

**Summary:** A GenLayer Intelligent Contract (Python/GenVM, Testnet Bradbury) that resolves perp-liquidation disputes by gathering multi-exchange evidence, applying a fixed rubric, reaching validator consensus via the Equivalence Principle, and enforcing an on-chain outcome — plus a trader-facing front-end (built here, mock data first, swappable to a real GenLayer RPC later).

**Scope note:** This studio builds and runs the **front-end** live. The **Python contract, evidence modules, and rubric** are delivered as a reviewed spec/plan (you implement them in GenLayer Studio/Simulator). The front-end is built to render against mock/simulated consensus data now, with a clean seam to swap in a real RPC endpoint.

---

## 1. Recommended Project / File Structure

### A. GenLayer Intelligent Contract (implemented in GenLayer Studio, not here)
```
contract/
  fair_liquidation.py          # Main Intelligent Contract (storage, @gl.public methods)
  evidence/
    oracle.py                  # Fetch DEX oracle price at liquidation block
    reference_prices.py        # Fetch 3–5 independent exchange prices at timestamp
    orderbook.py               # Fetch order book depth snapshot pre-liquidation
    fill.py                    # Normalize actual fill price/size from dispute payload
  rubric/
    thresholds.py              # All tunable constants (N std devs, X%, Y%) in ONE place
    classify.py                # Pure deterministic rubric logic (oracle_spike / abnormal_slippage / fair)
  consensus/
    principles.py              # Wrappers: strict-eq for numeric checks, non-comparative for judgment
  enforcement/
    pool.py                    # Dispute-pool accounting: uphold vs. compensate/reinstate
  tests/
    test_rubric.py             # Unit tests for classify() on synthetic evidence
    test_contract_sim.py       # Simulator integration tests
```

### B. Front-end (built HERE — Vite + Express + Tailwind)
```
frontend/src/
  App.tsx                      # Routes: File Dispute · Dispute Detail / Consensus Result
  components/
    DisputeForm.tsx            # Trader files a dispute with ONLY a liquidation tx hash
    EvidencePanel.tsx          # Oracle vs. reference prices, order-book depth, deviation bars
    ConsensusResult.tsx        # Validator votes, final verdict, appeal status
    VerdictBadge.tsx           # uphold / oracle_spike / abnormal_slippage
    ValidatorVotes.tsx         # Per-validator vote list + agreement summary
  lib/
    genlayer.ts                # Data-source seam: getDispute()/fileDispute() — mock now, RPC later
    types.ts                   # Shared TS types mirroring the contract's read model
backend/
  routes/disputes.js           # Mock API: serve seeded disputes + accept new filings
  db/schema.js                 # (optional) persist filed disputes for the demo
  mock/disputes.js             # Hard-coded dispute + fake validator votes fixtures
```

---

## 2. Phased Build Plan (build & test in this order)

### Phase 0 — Contract data model & rubric on paper (design lock)
- **Build:** Freeze the evidence schema (fields for oracle price, N reference prices, order-book depth, fill price/size, timestamps/block) and the rubric output enum. Write `thresholds.py` values as *proposals*.
- **Test:** Walk 3–4 hand-made scenarios (clean liquidation, oracle spike, thin-book slippage, ambiguous) through the rubric by hand; confirm each yields the intended label.
- **Gotchas:** Decide the rubric enum now — the front-end and contract must agree on exact string labels.

### Phase 1 — Minimal contract in the Simulator (deterministic only, no external data)
- **Build:** `fair_liquidation.py` with storage (disputes mapping, status, verdict) and `@gl.public.write` `file_dispute()` / `@gl.public.view` `get_dispute()`. Rubric runs on evidence **passed in as arguments** (no fetching yet).
- **Test:** Deploy in GenLayer Studio/Simulator; file a dispute with synthetic evidence; confirm rubric verdict is stored and readable.
- **Gotchas:** Storage vs. memory — read persistent storage *outside* non-deterministic blocks and pass plain values in; storage access inside `gl.nondet` blocks is unreliable. Keep money-affecting state writes in deterministic code paths.

### Phase 2 — Evidence gathering (real Surf historical data + strict-eq consensus)
- **Data source (implemented here):** Reference prices and order-book/liquidity depth now come from **Surf's historical market-data API** (`asksurf.ai`) instead of synthetic exchange simulation. `backend/lib/surf.js` exposes `getReferencePrices(market, timestamp)` and `getOrderbookDepth(market, timestamp)`:
  - Reference prices = `exchange-klines` **1-minute candle close** at the floored-to-minute liquidation timestamp, queried across 5 independent venues (Binance, Coinbase, OKX, Bybit, Kraken). Only candles whose returned `timestamp` matches the requested minute are accepted — sparse venues that return a *nearest* candle are dropped (need ≥3 to adjudicate).
  - Depth = a reproducible **historical liquidity proxy**: benchmark-venue quote volume (`volume_base × close`) traded in that 1-minute window. Surf has **no historical order-book endpoint** (`exchange-depth` is live-only), so traded quote volume is the point-in-time signal that stays reproducible.
  - Manual overrides (`referencePrices`, `true_price`, `orderbook_depth`) bypass Surf entirely — used by demo/seed fixtures and to test without spending credits. Surf failures surface as a clear `SurfError` → route returns 502/503 (never a silent fake fallback).
- **Build (GenLayer contract):** `reference_prices.py`, `oracle.py`, `orderbook.py` should call Surf **the same way** — inside a non-deterministic block via `gl.nondet.web.request()` (GET the same Surf historical klines endpoint), wrapped in `gl.eq_principle_strict_eq` for the computable numeric checks.
- **Test:** File a dispute for a real past liquidation (real market + timestamp) and confirm the reference prices/depth are real Surf values, not the old jitter pattern; confirm the rubric still classifies correctly.
- **Gotchas:**
  - **Use historical/point-in-time Surf endpoints only.** Independent validators each call Surf separately — a live/real-time endpoint would return different values per validator and never converge. The 1-minute-klines-at-fixed-timestamp approach is deterministic for the same `(market, minute)`.
  - **Reject nearest-candle fallbacks.** Always verify the returned candle `timestamp == requested minute`; a sparse market silently returns a different candle (observed on Kraken BTC/USDT).
  - Mandatory signature for `gl.nondet.web.request()` / `gl.get_webpage` — confirm exact params in the installed SDK before wiring; don't guess.
  - Non-determinism must be *bounded*: round/normalize prices to fixed precision before strict-eq comparison or consensus will never converge.
  - `exchange-klines` history retention varies per venue (e.g. Binance ~30 days) — for older liquidations, confirm the venue still serves that timestamp.

### Phase 3 — Interpretive judgment via non-comparative Equivalence Principle
- **Build:** `consensus/principles.py` — for the genuinely interpretive edge cases (e.g. "was this fill reasonable given book depth?"), use the non-comparative principle with a **narrow, fixed rubric prompt**, not an open-ended question.
- **Test:** Feed borderline scenarios; confirm validators converge and that the prompt resists prompt-injection from attacker-supplied dispute text.
- **Gotchas:** Keep the LLM's job to classification against fixed criteria; never let it invent thresholds. Sanitize any trader-supplied free text before it reaches the prompt.

### Phase 4 — Enforcement & dispute pool
- **Build:** `enforcement/pool.py` — on `uphold` do nothing; on a fault verdict, pay compensation / reinstate from the dispute pool. Wire GenLayer's appeal mechanism.
- **Test:** Simulate pool balance before/after; test insufficient-pool and double-claim guards; trigger an appeal and confirm re-adjudication.
- **Gotchas:** Guard against replay/double-payout; make payout idempotent per dispute id.

### Phase 5 — Front-end against real evidence (built here)
- **Trustless, multi-venue filing (identifier only):** A trader files a dispute by submitting **only a liquidation identifier + venue** (never position/oracle/fill numbers, which would be forgeable). Evidence is derived from each venue's own on-chain data / API through an **adapter architecture** in `backend/lib/resolvers/`:
  - `resolvers/index.js` — top-level `resolveLiquidation(identifier, venue?, opts?)` dispatcher. Routes by explicit `venue` (primary, safer) or auto-detects when omitted (`detectVenue` is only decisive for Solana base58; EVM-hash-shaped IDs are ambiguous across bsc/eth/hyperliquid, so an explicit venue is required).
  - `resolvers/identifiers.js` — per-venue format validation + `detectVenue`. EVM = `0x`+64 hex; Solana = base58 (~88 chars, charset match not fixed length); Hyperliquid = `0x`+hex (shape verified against docs, not assumed).
  - `resolvers/evm.js` — BNB Chain / Ethereum, driven by a **venue-config registry** (`EVM_VENUES`) rather than a hardcoded DEX. Each config carries chain, contract address, liquidation event topic, decimals, and a `decode(log)`; adding a second EVM perp DEX = registering a new entry, not duplicating the resolver. Contract/topic are env placeholders (`HERTZFLOW_CONTRACT`, etc.) pre-mainnet; demo hashes resolve to canned evidence.
  - `resolvers/solana.js` — Drift Protocol. Fetches the tx via `@solana/web3.js` `connection.getTransaction(sig, { maxSupportedTransactionVersion: 0 })`, then decodes the on-chain `LiquidationRecord` (with its `liquidatePerp` sub-record) using Drift's own SDK (`LogParser` + `CustomBorshCoder` over the Drift IDL) — never hand-parsing Anchor base64 logs. Market symbol via `MainnetPerpMarkets`; precisions 1e6/1e9/1e6.
  - `resolvers/hyperliquid.js` — Hyperliquid's info API has **no hash-lookup**; fills are keyed by user. The adapter needs `{ hash, user }`: it POSTs `{ type: 'userFills', user }` to `api.hyperliquid.xyz/info` and filters for the matching `hash`, requiring a `liquidation` object on the fill.
  - Every adapter returns the SAME normalized shape: `{ market, position_size, dex_oracle_price, fill_price, fill_size, liquidation_block_or_slot, liquidation_ts, trader, venue, source }`. `liquidation_block` was renamed to **`liquidation_block_or_slot`** (Solana uses slots) across `db/schema.js`, the route, seed fixtures, and the frontend types/labels ("block/slot").
  - Typed failures map to specific responses: `INVALID_IDENTIFIER`/`UNSUPPORTED_VENUE`/`MISSING_USER` → 400, `TX_NOT_FOUND` → 404, `NOT_A_LIQUIDATION`/`WRONG_CONTRACT` → 422, RPC issues → 502, missing SDK → 503. Each adapter throws venue-appropriate copy ("This signature wasn't found on Solana", "No fill found for this hash under that trader on Hyperliquid").
- **`backend/lib/surf.js` stays venue-agnostic** — it takes `(market, timestamp)`, which every adapter produces, so reference-price/depth logic is unchanged.
- **Build:** `lib/genlayer.ts` seam + `backend/routes/disputes.js` (POST takes `{ identifier, venue, user? }`; `GET /meta/examples` returns venues + demo examples). `DisputeForm` (venue selector, per-venue label/placeholder, conditional trader-address field for Hyperliquid, staged "Resolving → Gathering evidence → Running consensus" status). `EvidencePanel`, `ConsensusResult`, `ValidatorVotes`, `VerdictBadge`.
- **Test:** Prod build green; `curl` the routes; file a demo tx and see real Surf evidence + consensus render; confirm each venue's error code renders its specific message; confirm the Solana adapter reaches mainnet RPC and Drift SDK decodes.
- **Gotchas:** Keep all contract-shaped types in `lib/types.ts`. No `basename` on the router. **Verify Hyperliquid and Solana/Drift request/response shapes against their current official docs at implementation time** — they are not assumed from this plan. The real GenLayer contract must mirror per-venue resolution inside non-deterministic blocks (EVM via `gl.nondet.web.request()` against RPC, Solana via a Solana RPC endpoint, Hyperliquid via its info API) — never trust disputant-supplied numbers.

### Phase 6 — Testnet Bradbury deploy + wire front-end to real RPC
- **Build:** Deploy the contract to Bradbury; implement the RPC path inside `lib/genlayer.ts` (read `get_dispute`, submit `file_dispute`); feature-flag mock vs. live.
- **Test:** End-to-end: file a real dispute from the UI → contract adjudicates → UI shows on-chain verdict + appeal state.
- **Gotchas:** Address/ABI config via env, not hard-coded; handle testnet latency and pending-tx states in the UI.

---

## 3. Open Design Decisions (need your input as we go)

1. **Thresholds:** exact `N` (std-dev for `oracle_spike`), `X%` (fill vs. best reference), `Y%` (book depth vs. position size). Start conservative and calibrate?
2. **Reference exchanges:** which 3–5, and hard-coded vs. dynamically chosen per asset? How to handle an asset not listed on some venues.
3. **Timestamp/block alignment:** tolerance window for "same timestamp" across venues.
4. **Dispute pool funding:** protocol fees, insurance fund, or DEX-posted bond? Who tops it up, and the filing-fee / anti-spam bond for disputes.
5. **Data sources:** ~~which price/order-book APIs~~ — **resolved:** Surf historical `exchange-klines` (1m candles) for reference prices and quote-volume depth proxy. Open sub-question: for older liquidations beyond a venue's kline retention, do we snapshot evidence at file-time or require a fallback venue? Also: is quote-volume an acceptable depth proxy, or do we need a true historical order-book source later?
6. **Appeal policy:** when is an appeal auto-eligible vs. requires a bond.
7. **Front-end auth/identity:** ~~how a trader proves ownership of the disputed position~~ — **resolved:** filing takes only a liquidation **tx hash**; evidence (incl. the trader address) is derived on-chain, so disputants can't fabricate numbers. A wallet-signature check that the filer *is* the liquidated trader can be layered on in Phase 6.

---

## 4. What gets built in THIS studio
Phases **5** (front-end on mock data) and **6** (RPC wiring) run here. Phases 0–4 are the reviewed spec you implement in GenLayer Studio. I'll keep this file updated as decisions land.
