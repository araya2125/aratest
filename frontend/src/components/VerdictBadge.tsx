import type { Verdict } from '../lib/types'
import { VERDICT_LABEL } from '../lib/types'
import { VERDICT_COLORS } from '../lib/format'

export default function VerdictBadge({ verdict, size = 'md' }: { verdict: Verdict; size?: 'sm' | 'md' }) {
  const c = VERDICT_COLORS[verdict]
  const pad = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm'
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${pad} ${c.bg} ${c.border} ${c.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${c.dot}`} />
      {VERDICT_LABEL[verdict]}
    </span>
  )
}
