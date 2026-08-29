I need to replace the mock reference-price generator in this workspace with real data from Surf (asksurf.ai), a crypto data API/skill (GitHub: asksurf-ai/surf-skills, platform: agents.asksurf.ai). No API key is required to start — 30 free credits/day.

CURRENT STATE:
- `backend/lib/consensus.js` has a `buildReferencePrices(truePrice, seed)` function that FAKES 5 exchange reference prices by adding random jitter around a "true price" (either a manually-entered `true_price` or the fill price).
- It also fakes `orderbookDepth` when the user doesn't provide one, using a seeded pseudo-random formula.
- `backend/routes/disputes.js` calls `adjudicate()` from consensus.js, which calls `classify()` using these reference prices and depth.
- The rubric in `classify()` (deviation sigma vs. reference average → oracle_spike; slippage % + thin depth → abnormal_slippage) should NOT change — only the DATA SOURCE feeding it should change, from fake/random to real Surf data.

WHAT TO BUILD:

1. **New module**: `backend/lib/surf.js` — a thin client for Surf's crypto data API/skill. It should expose:
   - `getReferencePrices(market, timestamp)` → returns an array of `{ exchange, price }` for that asset at that timestamp, from multiple independent exchanges (replaces `buildReferencePrices`'s fake jitter).
   - `getOrderbookDepth(market, timestamp)` → returns real order book depth/liquidity near that price at that time (replaces the fake `orderbookDepth` fallback).
   - Use Surf's HISTORICAL/point-in-time endpoints, not live/real-time ones — the data must be reproducible for the same `(market, timestamp)` input every time it's queried, since this will later need to produce consistent results across independent validator calls on GenLayer. Check Surf's docs (agents.asksurf.ai/docs) for the exact historical price and order-book endpoint names and parameters.
   - Handle errors gracefully (Surf API down, asset not found, rate limit hit) by throwing a clear error the route handler can catch and turn into a 502/503 response — do NOT silently fall back to fake data without logging it clearly as a fallback.

2. **Wire it into `backend/routes/disputes.js`**:
   - In the `row()` function (or `adjudicate()` in consensus.js — your call which is cleaner), replace the calls to the fake `buildReferencePrices` / fake depth fallback with calls to `surf.getReferencePrices()` / `surf.getOrderbookDepth()`, using `input.market` and `input.liquidation_ts` (or `liquidation_block` if Surf supports block-based lookups better than timestamps — check which is more precise for on-chain data).
   - Keep the manual override fields (`referencePrices`, `orderbookDepth`, `true_price`) working as they are now — if the user explicitly supplies them, use those instead of calling Surf (useful for testing/demo without burning API credits).

3. **Update `frontend/src/components/DisputeForm.tsx`**:
   - Keep the existing fields as-is (they still work as manual overrides), but update the field hints/placeholder text to make clear that "Book depth" and "Reference price" are now optional overrides — real data is fetched automatically from Surf if left blank.

4. **Update `plan.md`**:
   - In the "Phase 2 — Evidence gathering" section, note that reference prices and order book depth now come from Surf's historical data API instead of synthetic exchange simulation, and that the actual GenLayer Intelligent Contract (Phase 2, implemented separately in GenLayer Studio) should call Surf the same way, using `gl.nondet.web.request()` inside a non-deterministic block wrapped in the appropriate Equivalence Principle — and that historical/point-in-time Surf endpoints must be used there too, so independent validators calling Surf separately still converge on the same values.

5. **Testing**: after wiring, file a dispute in the running app for a real, known past liquidation event (real market, real timestamp) and confirm the reference prices/depth returned are real Surf data, not the old fake jitter pattern — then confirm the rubric still classifies correctly against that real data.

Do not touch the rubric thresholds or the validator-voting simulation logic in `consensus.js` — only the data source feeding it.