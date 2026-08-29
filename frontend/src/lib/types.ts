// Read model shared across the UI — mirrors the mock consensus API shape so the
// swap to a real GenLayer RPC (Phase 6) is a lib/genlayer.ts change, not a UI one.
export type Verdict = 'fair' | 'oracle_spike' | 'abnormal_slippage'
export type Principle = 'strict_eq' | 'non_comparative'

export interface ReferencePrice {
  exchange: string
  price: number
}

export interface Evidence {
  reference_prices: ReferencePrice[]
  orderbook_depth: number
  dex_oracle_price: number
  fill_price: number
  refAvg: number
  refStd: number
  bestRef: number
  deviationSigma: number
  deviationPct: number
  slippagePct: number
  depthRatioPct: number
  thresholds: Rubric
}

export interface Validator {
  id: string
  vote: Verdict
  principle: Principle
  confidence: number
}

export interface Consensus {
  final_verdict: Verdict
  agreement: number
  principle: Principle
  unanimous: boolean
  appeal_available: boolean
}

export interface Dispute {
  id: string
  trader: string
  market: string
  position_size: number
  liquidation_block_or_slot: number | null
  liquidation_ts: string
  dex_oracle_price: number
  fill_price: number
  fill_size: number
  status: 'pending' | 'resolved'
  verdict: Verdict | null
  evidence: Evidence
  validators: Validator[]
  consensus: Consensus
  compensation: number
  created_at?: string
}

export interface Rubric {
  SIGMA_THRESHOLD: number
  SLIPPAGE_PCT: number
  DEPTH_RATIO_PCT: number
  VALIDATOR_COUNT: number
}

export interface FileDisputeInput {
  identifier: string
  venue: string
  user?: string
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  fair: 'Liquidation upheld',
  oracle_spike: 'Oracle spike',
  abnormal_slippage: 'Abnormal slippage',
}
