I want to build "Fair Liquidation Protocol" — a dispute-resolution Intelligent Contract on GenLayer (Testnet Bradbury) for perpetual DEXs. Please create a detailed, step-by-step build plan (no code yet, just the plan) before we start implementation.

CONTEXT:
GenLayer contracts are written in Python using the `genlayer` SDK, running on GenVM. Non-deterministic operations (LLM calls, web/API fetches) must be wrapped in non-deterministic blocks and invoked via GenLayer's Equivalence Principle functions (`gl.eq_principle_strict_eq` for exact-match consensus on computable checks, and non-comparative equivalence for cases requiring genuine LLM judgment). Development happens in GenLayer Studio / local Simulator before deploying to Testnet Bradbury.

PROJECT SUMMARY:
A trader who believes their perp position was liquidated unfairly (oracle price spike, abnormal slippage, or an unreasonable fill) files a dispute on-chain. The Intelligent Contract:
1. Gathers evidence: the DEX's oracle price at the liquidation block, reference prices from 3–5 independent exchanges at the same timestamp, order book depth just before liquidation, and the actual fill price/size.
2. Applies a fixed, narrow rubric (not an open-ended prompt) to classify the liquidation — e.g., flag `oracle_spike` if the liquidation price deviates more than N standard deviations from the multi-exchange reference average; flag `abnormal_slippage` if fill price deviates more than X% from the best reference price while order book depth was below Y% of position size.
3. Reaches multi-validator consensus using the appropriate Equivalence Principle for each check (strict-eq for computable numeric checks, non-comparative for genuinely interpretive judgment calls).
4. Enforces the outcome on-chain: uphold the liquidation, or trigger compensation/reinstatement from a dispute pool, with GenLayer's built-in appeal mechanism available for edge cases.

A lightweight front-end lets a trader file a dispute and view the validator consensus result.

WHAT I NEED FROM YOU:
1. A recommended project/file structure for the Intelligent Contract, evidence-gathering modules, rubric logic, and front-end.
2. A phased build plan (in the order things should actually be built and tested), broken into concrete milestones — starting from a minimal working contract in the Simulator, through to a working Testnet Bradbury deployment with a demo-ready front-end.
3. For each phase: what to build, what to test before moving on, and any GenLayer-specific gotchas to watch for (e.g., storage vs. memory access inside non-deterministic blocks, mandatory function signatures for `gl.get_webpage`, etc.).
4. Flag any open design decisions I'll need to make along the way (e.g., exact deviation thresholds, how the dispute pool is funded, what data sources to hard-code vs. fetch dynamically).

Please don't write implementation code yet — just the plan, structured so I can review and approve each phase before we start building.