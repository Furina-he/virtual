import { useEffect, useState } from 'react'
import type { SchematicWiredPair } from './wiring-reference'

export const SCHEMATIC_STATE_SYNC_KEY = 'schematic:state'
export const SCHEMATIC_ACTION_SYNC_KEY = 'schematic:action'

export type SchematicSyncPayload = {
  projectId: string | null
  projectTitle: string
  hideReferenceWiring?: boolean
  availableJackRefs: string[]
  wiredJacks: string[]
  wiredPairs?: SchematicWiredPair[]
  activeJack: string | null
  pendingJack: string | null
  pendingJackLabel?: string | null
  pendingRewire: boolean
  guideHighlightedJacks: string[]
  guidePair: [string, string] | null
  guideTone: 'primary' | 'warning' | 'destructive'
}

export type SchematicRemoteAction = {
  seq: number
  kind: 'hover' | 'click' | 'cancel'
  jackRef: string | null
  shiftKey?: boolean
}

let actionSeq = 0

export function publishSchematicAction(action: Omit<SchematicRemoteAction, 'seq'>): void {
  if (typeof window === 'undefined' || !window.api?.sync) return
  actionSeq += 1
  window.api.sync.publish(SCHEMATIC_ACTION_SYNC_KEY, {
    ...action,
    seq: actionSeq,
  } satisfies SchematicRemoteAction)
}

export function useSchematicHostSync(
  payload: SchematicSyncPayload,
  onRemoteAction: (action: SchematicRemoteAction) => void,
): void {
  useEffect(() => {
    if (typeof window === 'undefined' || !window.api?.sync) return
    window.api.sync.publish(SCHEMATIC_STATE_SYNC_KEY, payload)
  }, [payload])

  useEffect(() => {
    if (typeof window === 'undefined' || !window.api?.sync) return
    return window.api.sync.onUpdate((msg) => {
      if (msg.key !== SCHEMATIC_ACTION_SYNC_KEY || typeof msg.state !== 'object' || msg.state === null) return
      onRemoteAction(msg.state as SchematicRemoteAction)
    })
  }, [onRemoteAction])
}

export function useSchematicPopoutState(): SchematicSyncPayload | null {
  const [payload, setPayload] = useState<SchematicSyncPayload | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.api?.sync) return
    let active = true
    void window.api.sync.get(SCHEMATIC_STATE_SYNC_KEY).then((cached) => {
      if (active && cached && typeof cached === 'object') {
        setPayload(cached as SchematicSyncPayload)
      }
    })
    const off = window.api.sync.onUpdate((msg) => {
      if (msg.key === SCHEMATIC_STATE_SYNC_KEY && msg.state && typeof msg.state === 'object') {
        setPayload(msg.state as SchematicSyncPayload)
      }
    })
    return () => {
      active = false
      off()
    }
  }, [])

  return payload
}
