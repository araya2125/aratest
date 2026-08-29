import type { Dispute } from '../lib/types'
import { usd } from '../lib/format'
import VerdictBadge from './VerdictBadge'

// Final on-chain outcome: verdict, enforcement action, and appeal availability.
export default function ConsensusResult({ dispute }: { dispute: Dispute }) {
  const v = dispute.consensus.final_verdict
  const fault = v !== 'fair'

  return (
    <div className="rounded-xl border border-white/10 bg-[#14171c] p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-white">Enforced outcome</h3>
        <VerdictBadge verdict={v} />
      </div>

      <div className={`rounded-lg border p-4 ${fault ? 'border-emerald-500/25 bg-emerald-500/5' : 'border-white/10 bg-black/20'}`}>
        {fault ? (
          <>
            <div className="text-sm text-white/70">Compensation from dispute pool</div>
            <div className="mt-1 font-mono text-2xl font-semibold text-emerald-300">{usd(dispute.compensation)}</div>
            <p className="mt-2 text-xs leading-relaxed text-white/50">
              Validators found the liquidation was {v === 'oracle_spike' ? 'triggered by an anomalous oracle price' : 'filled at abnormal slippage against a thin order book'}.
              The position is reimbursed from the dispute pool.
            </p>
          </>
        ) : (
          <>
            <div className="text-sm text-white/70">Liquidation upheld</div>
            <p className="mt-2 text-xs leading-relaxed text-white/50">
              Evidence matched the reference market within the rubric bounds. No compensation is owed.
            </p>
          </>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-white/5 pt-4 text-xs">
        <span className="text-white/40">
          {dispute.consensus.unanimous ? 'Unanimous validator agreement' : 'Split decision — resolved by majority'}
        </span>
        {dispute.consensus.appeal_available ? (
          <span className="rounded-full bg-white/10 px-2.5 py-1 font-medium text-white/70">Appeal available</span>
        ) : (
          <span className="text-white/30">Final</span>
        )}
      </div>
    </div>
  )
}
