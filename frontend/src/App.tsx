import { useEffect, useState } from 'react'
import type { Dispute, Rubric } from './lib/types'
import { listDisputes, getDispute } from './lib/genlayer'
import { usd, num, timeAgo, fmtDate, VERDICT_COLORS } from './lib/format'
import { VERDICT_LABEL } from './lib/types'
import DisputeForm from './components/DisputeForm'
import EvidencePanel from './components/EvidencePanel'
import ValidatorVotes from './components/ValidatorVotes'
import ConsensusResult from './components/ConsensusResult'
import VerdictBadge from './components/VerdictBadge'

export default function App() {
  const [disputes, setDisputes] = useState<Dispute[]>([])
  const [rubric, setRubric] = useState<Rubric | null>(null)
  const [selected, setSelected] = useState<Dispute | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function refresh() {
    try {
      const { disputes, rubric } = await listDisputes()
      setDisputes(disputes)
      setRubric(rubric)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load. Try again.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
  }, [])

  async function open(id: string) {
    const d = await getDispute(id)
    setSelected(d)
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 })
  }

  return (
    <div className="min-h-screen bg-[#0b0d10] text-white">
      <header className="border-b border-white/10">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <button onClick={() => setSelected(null)} className="flex items-center gap-2.5 text-left">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-white text-sm font-black text-black">F</div>
            <div>
              <div className="text-sm font-semibold leading-tight">Fair Liquidation Protocol</div>
              <div className="text-[11px] leading-tight text-white/40">GenLayer · Testnet Bradbury (mock)</div>
            </div>
          </button>
          <a
            className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/60"
            href="https://docs.genlayer.com"
            target="_blank"
            rel="noreferrer"
          >
            Dispute pool · demo
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-6">
        {error && (
          <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}{' '}
            <button onClick={refresh} className="underline">
              Retry
            </button>
          </div>
        )}

        {selected ? (
          <DetailView dispute={selected} onBack={() => setSelected(null)} />
        ) : (
          <ListView
            disputes={disputes}
            rubric={rubric}
            loading={loading}
            onOpen={open}
            onFiled={async (d) => {
              await refresh()
              setSelected(d)
            }}
          />
        )}
      </main>
    </div>
  )
}

function ListView({
  disputes,
  rubric,
  loading,
  onOpen,
  onFiled,
}: {
  disputes: Dispute[]
  rubric: Rubric | null
  loading: boolean
  onOpen: (id: string) => void
  onFiled: (d: Dispute) => void
}) {
  const upheld = disputes.filter((d) => d.consensus.final_verdict === 'fair').length
  const faults = disputes.length - upheld
  const paid = disputes.reduce((s, d) => s + (d.compensation || 0), 0)

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div>
        <div className="mb-4">
          <h1 className="text-xl font-semibold">Disputes</h1>
          <p className="mt-0.5 text-sm text-white/45">
            Traders contest unfair liquidations; validators adjudicate on-chain against a fixed rubric.
          </p>
        </div>

        <div className="mb-5 grid grid-cols-3 gap-3">
          <Metric label="Disputes filed" value={num(disputes.length, 0)} />
          <Metric label="Overturned" value={num(faults, 0)} sub={`${upheld} upheld`} />
          <Metric label="Pool paid out" value={usd(paid, 0)} />
        </div>

        {loading ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl border border-white/10 bg-white/5" />
            ))}
          </div>
        ) : disputes.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#14171c] p-8 text-center text-sm text-white/40">
            No disputes yet. File one to see validator consensus.
          </div>
        ) : (
          <ul className="space-y-3">
            {disputes.map((d) => (
              <DisputeCard key={d.id} dispute={d} onOpen={() => onOpen(d.id)} />
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-4">
        <DisputeForm onFiled={onFiled} />
        {rubric && <RubricCard rubric={rubric} />}
      </div>
    </div>
  )
}

function DisputeCard({ dispute, onOpen }: { dispute: Dispute; onOpen: () => void }) {
  const c = VERDICT_COLORS[dispute.consensus.final_verdict]
  return (
    <li>
      <button
        onClick={onOpen}
        className={`w-full rounded-xl border bg-[#14171c] p-4 text-left transition hover:border-white/25 ${c.border}`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs text-white/40">{dispute.id}</span>
            <span className="text-sm font-semibold">{dispute.market}</span>
          </div>
          <VerdictBadge verdict={dispute.consensus.final_verdict} size="sm" />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-white/50">
          <span>Position {usd(dispute.position_size, 0)}</span>
          <span>Oracle {usd(dispute.dex_oracle_price)}</span>
          <span>Fill {usd(dispute.fill_price)}</span>
          <span className="text-white/30">·</span>
          <span>{dispute.consensus.agreement}% consensus</span>
          {dispute.compensation > 0 && <span className="text-emerald-300">+{usd(dispute.compensation)} reimbursed</span>}
          {dispute.created_at && <span className="ml-auto text-white/30">{timeAgo(dispute.created_at)}</span>}
        </div>
      </button>
    </li>
  )
}

function DetailView({ dispute, onBack }: { dispute: Dispute; onBack: () => void }) {
  return (
    <div>
      <button onClick={onBack} className="mb-4 text-sm text-white/50 transition hover:text-white">
        ← All disputes
      </button>

      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold">{dispute.market} liquidation</h1>
            <VerdictBadge verdict={dispute.consensus.final_verdict} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-white/45">
            <span className="font-mono">{dispute.id}</span>
            <span>·</span>
            <span className="font-mono">{dispute.trader}</span>
            <span>·</span>
            <span>{fmtDate(dispute.liquidation_ts)}</span>
            {dispute.liquidation_block_or_slot != null && (
              <>
                <span>·</span>
                <span>block/slot #{num(dispute.liquidation_block_or_slot, 0)}</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <EvidencePanel dispute={dispute} />
        </div>
        <div className="space-y-4">
          <ConsensusResult dispute={dispute} />
          <ValidatorVotes dispute={dispute} />
        </div>
      </div>
    </div>
  )
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-[#14171c] px-4 py-3">
      <div className="text-xs text-white/40">{label}</div>
      <div className="mt-1 font-mono text-lg font-semibold">{value}</div>
      {sub && <div className="text-[11px] text-white/35">{sub}</div>}
    </div>
  )
}

function RubricCard({ rubric }: { rubric: Rubric }) {
  const rows: [string, string][] = [
    ['Oracle spike', `> ${rubric.SIGMA_THRESHOLD}σ from reference avg`],
    ['Abnormal slippage', `> ${rubric.SLIPPAGE_PCT}% fill slippage`],
    ['…with thin book', `depth < ${rubric.DEPTH_RATIO_PCT}% of position`],
    ['Validators', `${rubric.VALIDATOR_COUNT}-node consensus`],
  ]
  return (
    <div className="rounded-xl border border-white/10 bg-[#14171c] p-5">
      <h3 className="text-sm font-semibold text-white">Adjudication rubric</h3>
      <p className="mt-1 text-xs text-white/45">Fixed thresholds — the same values map onto the on-chain contract.</p>
      <dl className="mt-3 space-y-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between border-t border-white/5 pt-2 text-xs">
            <dt className="text-white/55">{k}</dt>
            <dd className="font-mono text-white/80">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {(Object.keys(VERDICT_LABEL) as (keyof typeof VERDICT_LABEL)[]).map((v) => (
          <span key={v} className={`rounded-full px-2 py-0.5 text-[11px] ${VERDICT_COLORS[v].bg} ${VERDICT_COLORS[v].text}`}>
            {VERDICT_LABEL[v]}
          </span>
        ))}
      </div>
    </div>
  )
}
