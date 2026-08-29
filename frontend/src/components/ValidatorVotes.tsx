import type { Dispute } from '../lib/types'
import { VERDICT_LABEL } from '../lib/types'
import { VERDICT_COLORS, num } from '../lib/format'

// Per-validator votes with the equivalence principle applied to each check.
export default function ValidatorVotes({ dispute }: { dispute: Dispute }) {
  const { validators, consensus } = dispute
  const principleLabel =
    consensus.principle === 'strict_eq'
      ? 'Strict equality — exact-match consensus on the numeric checks'
      : 'Non-comparative — validators judge against the fixed rubric'

  return (
    <div className="rounded-xl border border-white/10 bg-[#14171c] p-5">
      <div className="mb-4 flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-white">Validator consensus</h3>
        <span className="text-xs text-white/40">{validators.length} validators</span>
      </div>

      <div className="mb-4 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/5">
          <div
            className={`h-full rounded-full ${consensus.final_verdict === 'fair' ? 'bg-emerald-400' : consensus.final_verdict === 'oracle_spike' ? 'bg-rose-400' : 'bg-amber-400'}`}
            style={{ width: `${consensus.agreement}%` }}
          />
        </div>
        <span className="text-sm font-semibold text-white">{consensus.agreement}% agree</span>
      </div>

      <ul className="divide-y divide-white/5">
        {validators.map((v) => {
          const c = VERDICT_COLORS[v.vote]
          return (
            <li key={v.id} className="flex items-center justify-between py-2.5">
              <div className="flex items-center gap-2.5">
                <span className={`h-2 w-2 rounded-full ${c.dot}`} />
                <span className="font-mono text-xs text-white/60">{v.id}</span>
              </div>
              <div className="flex items-center gap-4">
                <span className={`text-xs font-medium ${c.text}`}>{VERDICT_LABEL[v.vote]}</span>
                <span className="w-14 text-right font-mono text-xs text-white/40">
                  {v.confidence >= 1 ? 'exact' : `${num(v.confidence * 100, 0)}%`}
                </span>
              </div>
            </li>
          )
        })}
      </ul>

      <p className="mt-4 border-t border-white/5 pt-3 text-xs leading-relaxed text-white/40">
        {principleLabel}.
      </p>
    </div>
  )
}
