import type { Dispute } from '../lib/types'
import { usd, num, pct } from '../lib/format'

function Check({
  label,
  triggered,
  detail,
}: {
  label: string
  triggered: boolean
  detail: string
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-white/10 bg-black/20 px-3.5 py-3">
      <div>
        <div className="text-sm font-medium text-white">{label}</div>
        <div className="mt-0.5 text-xs text-white/45">{detail}</div>
      </div>
      <span
        className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
          triggered ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/10 text-emerald-300'
        }`}
      >
        {triggered ? 'flagged' : 'within bounds'}
      </span>
    </div>
  )
}

// Evidence the contract gathered: DEX oracle vs. independent references, fill,
// order-book depth — plus the rubric checks that produced the verdict.
export default function EvidencePanel({ dispute }: { dispute: Dispute }) {
  const e = dispute.evidence
  const t = e.thresholds
  const oracleTriggered = e.deviationSigma > t.SIGMA_THRESHOLD
  const slippageTriggered = e.slippagePct > t.SLIPPAGE_PCT && e.depthRatioPct < t.DEPTH_RATIO_PCT
  const priceMax = Math.max(...e.reference_prices.map((r) => r.price), e.dex_oracle_price, e.fill_price)
  const priceMin = Math.min(...e.reference_prices.map((r) => r.price), e.dex_oracle_price, e.fill_price)
  const span = priceMax - priceMin || 1
  const posOf = (p: number) => ((p - priceMin) / span) * 100

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-[#14171c] p-5">
        <h3 className="mb-1 text-sm font-semibold text-white">Reference prices at liquidation</h3>
        <p className="mb-4 text-xs text-white/45">
          Independent exchange prices at the liquidation
          {dispute.liquidation_block_or_slot != null ? ` (block/slot #${num(dispute.liquidation_block_or_slot, 0)})` : ''}, compared to the DEX oracle and the actual fill.
        </p>

        {/* Price scatter rail */}
        <div className="relative mb-5 h-16">
          <div className="absolute left-0 right-0 top-8 h-px bg-white/10" />
          {e.reference_prices.map((r) => (
            <div key={r.exchange} className="group absolute top-6" style={{ left: `${posOf(r.price)}%` }}>
              <div className="h-4 w-0.5 -translate-x-1/2 bg-white/30" />
              <div className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] text-white/40">
                {r.exchange}
              </div>
            </div>
          ))}
          <div className="absolute top-3.5 z-10" style={{ left: `${posOf(e.dex_oracle_price)}%` }}>
            <div className="h-9 w-0.5 -translate-x-1/2 bg-rose-400" />
            <div className="absolute top-9 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-medium text-rose-300">
              oracle
            </div>
          </div>
          <div className="absolute top-3.5 z-10" style={{ left: `${posOf(e.fill_price)}%` }}>
            <div className="h-9 w-0.5 -translate-x-1/2 bg-sky-400" />
            <div className="absolute top-9 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-medium text-sky-300">
              fill
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          <Stat label="Reference avg" value={usd(e.refAvg)} />
          <Stat label="DEX oracle" value={usd(e.dex_oracle_price)} accent="text-rose-300" />
          <Stat label="Fill price" value={usd(e.fill_price)} accent="text-sky-300" />
          <Stat label="Book depth" value={usd(e.orderbook_depth, 0)} />
        </dl>
      </div>

      <div className="space-y-2.5">
        <Check
          label="Oracle deviation"
          triggered={oracleTriggered}
          detail={`${num(e.deviationSigma, 1)}σ (${pct(e.deviationPct)}) from reference avg · threshold ${t.SIGMA_THRESHOLD}σ`}
        />
        <Check
          label="Fill slippage vs. book depth"
          triggered={slippageTriggered}
          detail={`${pct(e.slippagePct)} slippage · depth ${pct(e.depthRatioPct, 0)} of position · triggers > ${t.SLIPPAGE_PCT}% slippage & < ${t.DEPTH_RATIO_PCT}% depth`}
        />
      </div>
    </div>
  )
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div>
      <dt className="text-xs text-white/40">{label}</dt>
      <dd className={`mt-0.5 font-mono text-sm font-medium ${accent || 'text-white'}`}>{value}</dd>
    </div>
  )
}
