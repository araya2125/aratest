import { useEffect, useMemo, useState } from 'react'
import type { Dispute, FileDisputeInput } from '../lib/types'
import { fileDispute, getFilingMeta, type DemoExample, type Venue } from '../lib/genlayer'

const EVM_HASH_RE = /^0x[0-9a-fA-F]{64}$/
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{80,96}$/
const HL_HASH_RE = /^0x[0-9a-fA-F]{16,128}$/
const ADDR_RE = /^0x[0-9a-fA-F]{40}$/

// Staged status text: resolve the tx → gather Surf evidence → run consensus.
const STAGES = ['Resolving transaction…', 'Gathering market evidence…', 'Running consensus…']

const inputCls =
  'w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white placeholder-white/25 outline-none focus:border-white/30 font-mono'

function validFor(venue: Venue | undefined, id: string) {
  if (!venue) return false
  const v = id.trim()
  if (venue.kind === 'evm') return EVM_HASH_RE.test(v)
  if (venue.kind === 'solana') return BASE58_RE.test(v)
  if (venue.kind === 'hyperliquid') return HL_HASH_RE.test(v)
  return false
}

export default function DisputeForm({ onFiled }: { onFiled: (d: Dispute) => void }) {
  const [venues, setVenues] = useState<Venue[]>([])
  const [examples, setExamples] = useState<DemoExample[]>([])
  const [venueId, setVenueId] = useState('bsc')
  const [identifier, setIdentifier] = useState('')
  const [user, setUser] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [stage, setStage] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getFilingMeta().then((m) => {
      setVenues(m.venues)
      setExamples(m.examples)
      if (m.venues.length && !m.venues.some((v) => v.id === 'bsc')) setVenueId(m.venues[0].id)
    })
  }, [])

  const venue = useMemo(() => venues.find((v) => v.id === venueId), [venues, venueId])

  useEffect(() => {
    if (!submitting) return
    setStage(0)
    const t = setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), 1200)
    return () => clearInterval(t)
  }, [submitting])

  const idValid = validFor(venue, identifier)
  const userNeeded = !!venue?.requiresUser
  const userValid = !userNeeded || ADDR_RE.test(user.trim())
  const canSubmit = idValid && userValid

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!idValid) {
      setError(`Enter a valid ${venue?.identifierLabel.toLowerCase() || 'identifier'} for ${venue?.label || 'this venue'}.`)
      return
    }
    if (!userValid) {
      setError('Enter the trader\u2019s wallet address (0x + 40 hex) — Hyperliquid fills are keyed by trader.')
      return
    }
    setSubmitting(true)
    try {
      const payload: FileDisputeInput = { identifier: identifier.trim(), venue: venueId }
      if (userNeeded) payload.user = user.trim()
      const d = await fileDispute(payload)
      onFiled(d)
      setIdentifier('')
      setUser('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to file dispute. Try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const venueExamples = examples.filter((ex) => ex.venue === venueId)

  return (
    <form onSubmit={submit} className="rounded-xl border border-white/10 bg-[#14171c] p-5">
      <h2 className="text-base font-semibold text-white">File a liquidation dispute</h2>
      <p className="mt-1 text-xs text-white/45">
        Pick the venue and paste the liquidation's identifier. Every piece of evidence — market, position size,
        oracle price, fill price — is read straight from that venue's chain/API, so numbers can't be faked.
        Reference prices and book depth come from Surf's historical market data at the liquidation minute.
      </p>

      <div className="mt-4 space-y-3">
        <label className="block">
          <span className="mb-1 block text-xs text-white/60">Venue</span>
          <select
            className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-white/30"
            value={venueId}
            onChange={(e) => {
              setVenueId(e.target.value)
              setError(null)
            }}
          >
            {venues.map((v) => (
              <option key={v.id} value={v.id} className="bg-[#14171c]">
                {v.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs text-white/60">{venue?.identifierLabel || 'Identifier'}</span>
          <input
            className={inputCls}
            spellCheck={false}
            autoCapitalize="off"
            placeholder={venue?.placeholder || '0x…'}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
          />
        </label>

        {userNeeded && (
          <label className="block">
            <span className="mb-1 block text-xs text-white/60">Trader address <span className="text-white/30">· required on Hyperliquid</span></span>
            <input
              className={inputCls}
              spellCheck={false}
              autoCapitalize="off"
              placeholder="0x… (40 hex)"
              value={user}
              onChange={(e) => setUser(e.target.value)}
            />
          </label>
        )}
      </div>

      {identifier && !idValid && (
        <p className="mt-2 text-xs text-amber-300/80">
          {venue?.kind === 'solana'
            ? 'Expected a base58 signature (~88 chars, no 0x).'
            : 'Expected 0x followed by hex characters.'}
        </p>
      )}

      {venueExamples.length > 0 && (
        <div className="mt-4">
          <p className="text-xs text-white/40">Not on mainnet yet — try a sandbox liquidation:</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {venueExamples.map((ex) => (
              <button
                key={ex.identifier}
                type="button"
                onClick={() => {
                  setIdentifier(ex.identifier)
                  setVenueId(ex.venue)
                  setError(null)
                }}
                className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white/70 transition hover:border-white/30 hover:text-white"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && <p className="mt-3 text-xs text-rose-300">{error}</p>}

      <button
        type="submit"
        disabled={submitting || !canSubmit}
        className="mt-4 w-full rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-white/90 disabled:opacity-50"
      >
        {submitting ? STAGES[stage] : 'Resolve & run consensus'}
      </button>
    </form>
  )
}
