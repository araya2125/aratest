I need to change the dispute-filing flow in this workspace so the user only provides a liquidation transaction hash — not manually-typed numbers. The whole point is trustlessness: if the trader could type in dex_oracle_price/fill_price/position_size by hand, they could fake the numbers to bias the verdict in their favor. All of that data must be derived from the actual on-chain transaction instead.

CURRENT STATE (for reference):
- `frontend/src/components/DisputeForm.tsx` currently has manual number inputs: market, position_size, dex_oracle_price, fill_price, orderbook_depth, true_price.
- `backend/routes/disputes.js` POST handler takes these as direct JSON fields and passes them into `adjudicate()` in `backend/lib/consensus.js`.
- `backend/lib/surf.js` (or wherever the Surf integration lives — check if it already exists from a prior task) is meant to fetch reference prices / order book depth from Surf (asksurf.ai crypto data API).
- This is for a perp DEX (HertzFlow, on BNB Chain).

WHAT TO BUILD:

1. **New resolver module**: `backend/lib/resolveLiquidation.js` — given a `txHash` (and optionally a `chain` param, default to BNB Chain / bsc), this should:
   - Look up the transaction on-chain (via a BNB Chain RPC call or block explorer API — check what's already available in this workspace's dependencies, or use a public BscScan-style API) to get: the block number, timestamp, the perp market/asset involved, the position size, and the actual liquidation fill price emitted in the transaction's logs/events.
   - Separately fetch the DEX's own oracle price AT that exact block/timestamp — this might come from the HertzFlow contract's oracle read at that block, or from Surf's on-chain data if it indexes HertzFlow.
   - Return a normalized object: `{ market, position_size, dex_oracle_price, fill_price, fill_size, liquidation_block, liquidation_ts, trader }` — the exact same shape the current `adjudicate()` function already expects, so nothing downstream needs to change.
   - If the tx hash is invalid, not found, not a liquidation event, or not from the expected contract, throw a clear typed error (e.g. `INVALID_TX`, `NOT_A_LIQUIDATION`, `TX_NOT_FOUND`) that the route can map to a specific 4xx response.

2. **Update `backend/routes/disputes.js`**:
   - Change the POST `/` handler to accept `{ tx_hash, chain? }` instead of the manual numeric fields.
   - Call `resolveLiquidation(tx_hash, chain)` to get the evidence object, then pass it into the existing `row()` / `adjudicate()` pipeline unchanged.
   - Keep the reference-price and order-book-depth fetching (Surf) exactly as already wired — only the *initial* liquidation evidence (market/prices/size) now comes from the tx hash instead of user input.
   - Return a clear error response if resolution fails, with the specific reason (invalid hash format, tx not found, not a liquidation, wrong contract).

3. **Update `frontend/src/components/DisputeForm.tsx`**:
   - Replace ALL the manual numeric inputs with a single text field: "Liquidation transaction hash" (placeholder like `0x...`), plus an optional chain selector if multiple chains are supported (default BNB Chain).
   - Keep basic client-side validation: must look like a valid hex tx hash (`0x` + 64 hex chars) before allowing submit.
   - Update `fileDispute()` in `frontend/src/lib/genlayer.ts` and the shared types in `frontend/src/lib/types.ts` (`FileDisputeInput`) to reflect the new `{ tx_hash, chain? }` shape instead of the old numeric fields.
   - Remove the old presets ("Oracle spike", "Thin-book slippage", "Clean liquidation") since they relied on fake manual numbers — replace them with 2-3 example REAL tx hashes I can click to test (leave these as placeholders/comments for me to fill in with actual hashes, don't invent fake-looking ones).
   - Show a clear loading state ("Resolving transaction…" → "Gathering evidence…" → "Running consensus…") since this now involves real on-chain + Surf lookups instead of an instant mock calculation.

4. **Error UX**: if `resolveLiquidation` fails, show the specific reason in the form (e.g. "This transaction wasn't found on BNB Chain", "This transaction isn't a liquidation event") rather than a generic error.

5. **Update `plan.md`**: note that dispute filing now takes a transaction hash as the sole user input, with all evidence (market, sizes, prices, timestamps) resolved from on-chain data + Surf rather than user-supplied numbers — and that the real GenLayer Intelligent Contract (implemented separately) should follow the same pattern: `gl.nondet.web.request()` calls to resolve the tx hash and fetch evidence, not raw numeric inputs from the caller.

Do not change the rubric logic, the Equivalence Principle assignment, or the validator-simulation logic in `consensus.js` — only how the initial evidence (market, position_size, dex_oracle_price, fill_price) gets populated, from a tx hash instead of manual entry.

After this is done, I'll test it by pasting a real HertzFlow liquidation transaction hash and checking whether it correctly resolves the evidence and produces a sensible verdict.