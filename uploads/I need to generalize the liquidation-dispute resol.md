I need to generalize the liquidation-dispute resolver so it's no longer hardcoded to a single perp DEX (HertzFlow on BNB Chain). It must support disputes from multiple venues: Hyperliquid, Solana perp DEXs (Drift Protocol), Ethereum, and BNB Chain — each identified differently and resolved differently.

CURRENT STATE:
- `backend/lib/resolveLiquidation.js` only knows EVM chains (bsc/eth) and a single hardcoded HertzFlow contract address + event topic.
- The hash format check is EVM-only: `/^0x[0-9a-fA-F]{64}$/`.
- Output shape everything downstream expects: `{ market, position_size, dex_oracle_price, fill_price, fill_size, liquidation_block, liquidation_ts, trader, chain, source }`.

WHAT TO BUILD — an adapter architecture, not more hardcoding:

1. **Restructure into `backend/lib/resolvers/`**:
   - `backend/lib/resolvers/index.js` — top-level `resolveLiquidation(identifier, venue)` that dispatches to the right adapter based on `venue` (explicit) or by trying to auto-detect format if `venue` isn't given (EVM hash vs. Solana base58 signature vs. Hyperliquid hash).
   - `backend/lib/resolvers/evm.js` — the existing BSC/ETH + HertzFlow logic, refactored to accept a **venue config** (contract address, event topic, decimals, decoder function) instead of hardcoding HertzFlow. Structure it so a second EVM perp DEX can be added later by registering a new venue config, not by duplicating the resolver.
   - `backend/lib/resolvers/solana.js` — new. Resolves a Solana transaction signature (base58, NOT 0x-prefixed) via `@solana/web3.js` `connection.getTransaction(signature, { maxSupportedTransactionVersion: 0 })`, then extracts the Drift Protocol liquidation event from the transaction's logs. Use Drift's official SDK (`@drift-labs/sdk`) event parser/types for this instead of hand-parsing raw program log bytes — Anchor program logs are base64-encoded and version-sensitive, and Drift's SDK already knows how to decode its own events reliably.
   - `backend/lib/resolvers/hyperliquid.js` — new. Resolves via Hyperliquid's info API (`https://api.hyperliquid.xyz/info`). Note: confirm against Hyperliquid's current official docs (hyperliquid.gitbook.io) the exact request type for looking up a single fill/liquidation BY HASH (as opposed to by user address) — don't guess the payload shape. If no direct hash-lookup endpoint exists, the adapter may need to accept `{ hash, user }` (both the fill hash and the trader's address) since several Hyperliquid endpoints are keyed by user, not by hash alone.
   - Each adapter returns the SAME normalized shape: `{ market, position_size, dex_oracle_price, fill_price, fill_size, liquidation_block_or_slot, liquidation_ts, trader, venue, source }`. `liquidation_block` becomes `liquidation_block_or_slot` since Solana uses slots, not blocks — update all downstream consumers (consensus.js, db/schema.js, frontend types) to use this renamed field.

2. **Identifier validation per venue** (`backend/lib/resolvers/identifiers.js`):
   - EVM (bsc/eth): `/^0x[0-9a-fA-F]{64}$/`
   - Solana: base58, typically 87-88 characters, no `0x` prefix — use a base58 charset regex, not a fixed length (signatures can vary slightly).
   - Hyperliquid: confirm the exact format from docs/examples (appears to be `0x` + hex based on their fill data, but verify — don't assume it's identical length to an EVM hash).
   - Export a `detectVenue(identifier)` helper for auto-detection when the user doesn't explicitly pick a venue, plus keep explicit venue selection as the primary path (safer than guessing).

3. **Update `backend/routes/disputes.js`**:
   - POST `/` now takes `{ identifier, venue }` (rename from `tx_hash`/`chain` — "identifier" because Solana calls it a signature, not a hash).
   - Route to `resolvers/index.js`'s dispatcher.
   - Error handling stays the same pattern (typed errors → specific 4xx), but each adapter should throw its own venue-appropriate error messages (e.g. Solana: "This signature wasn't found on Solana" / Hyperliquid: "No liquidation fill found for this hash").

4. **Update `frontend/src/components/DisputeForm.tsx`**:
   - Replace the chain dropdown (bsc/eth) with a venue selector: BNB Chain (HertzFlow), Ethereum, Solana (Drift), Hyperliquid.
   - Update the input label and placeholder per venue (e.g. "Transaction hash (0x...)" for EVM venues, "Transaction signature" for Solana).
   - Update `frontend/src/lib/types.ts`'s `FileDisputeInput` to `{ identifier: string; venue: string }` and rename `liquidation_block` to `liquidation_block_or_slot` in `Dispute`/`Evidence` types, updating any component that renders it (`App.tsx`, `EvidencePanel.tsx`) to a venue-neutral label like "Block/slot".
   - Update demo/example transactions: keep the existing 3 HertzFlow/BSC ones, and add 1 example each for Solana and Hyperliquid ONLY if you have real, verifiable example identifiers — otherwise leave clearly-labeled placeholder comments instead of inventing fake-looking ones.

5. **`backend/lib/surf.js` stays venue-agnostic** — it already just takes `(market, timestamp)`, which every adapter produces, so no changes needed there.

6. **Update `plan.md`**: document the adapter pattern, note that the real GenLayer Intelligent Contract needs the equivalent per-venue resolution logic inside non-deterministic blocks (EVM via `gl.nondet.web.request()` against RPC, Solana via a Solana RPC endpoint, Hyperliquid via its info API), and flag that Hyperliquid's and Solana's exact request/response shapes must be verified against their current official docs at implementation time, not assumed from this spec.

Do not touch the rubric logic, Equivalence Principle assignment, or validator-simulation logic in `consensus.js` — only how evidence gets resolved, now per-venue instead of hardcoded to HertzFlow/EVM.