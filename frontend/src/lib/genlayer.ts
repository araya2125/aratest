// Data-source seam for the Fair Liquidation Protocol.
//
// TODAY: talks to our mock backend (/api/disputes), which runs a JS twin of the
// on-chain rubric + validator consensus.
//
// PHASE 6 (swap to real GenLayer): replace the fetch bodies below with GenLayer
// RPC reads/writes against the deployed Bradbury contract. The return shapes
// (Dispute / Rubric) must stay identical so no component code changes.
import { api } from './api'
import type { Dispute, FileDisputeInput, Rubric } from './types'

export interface DisputeList {
  rubric: Rubric
  disputes: Dispute[]
}

export interface Venue {
  id: string
  label: string
  kind: 'evm' | 'solana' | 'hyperliquid'
  identifierLabel: string
  placeholder: string
  requiresUser?: boolean
}

export interface DemoExample {
  identifier: string
  venue: string
  label: string
}

export interface FilingMeta {
  venues: Venue[]
  examples: DemoExample[]
}

export async function getFilingMeta(): Promise<FilingMeta> {
  try {
    const res = await fetch(api('disputes/meta/examples'))
    if (!res.ok) return { venues: [], examples: [] }
    const body = await res.json()
    return {
      venues: Array.isArray(body.venues) ? body.venues : [],
      examples: Array.isArray(body.examples) ? body.examples : [],
    }
  } catch {
    return { venues: [], examples: [] }
  }
}

export async function listDisputes(): Promise<DisputeList> {
  const res = await fetch(api('disputes'))
  if (!res.ok) throw new Error('Failed to load disputes. Try again.')
  return res.json()
}

export async function getDispute(id: string): Promise<Dispute> {
  const res = await fetch(api(`disputes/${id}`))
  if (!res.ok) throw new Error('Failed to load dispute. Try again.')
  return res.json()
}

export async function fileDispute(input: FileDisputeInput): Promise<Dispute> {
  const res = await fetch(api('disputes'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error || 'Failed to file dispute. Try again.')
  }
  return res.json()
}
