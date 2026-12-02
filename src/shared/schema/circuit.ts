import { z } from 'zod'
import { ContentId, InstanceId, JackRef } from './common.ts'

// 导线颜色按电气惯例（PRD 15.2）
export const WireColor = z.enum(['red', 'black', 'yellow', 'green', 'blue', 'lightBlue', 'yellowGreen', 'white'])

const BendOffsetComponent = z.number().finite().min(-0.35).max(0.35)
export const WireBendOffset = z.tuple([BendOffsetComponent, BendOffsetComponent, BendOffsetComponent])

const DesktopOffsetX = z.number().finite().min(-1.5).max(1.5)
const DesktopOffsetZ = z.number().finite().min(-0.5).max(0.5)
export const DesktopOffsetXZ = z.tuple([DesktopOffsetX, DesktopOffsetZ])
const SlotId = z.string().regex(/^SLOT_[A-Z0-9_]+$/)

export const Wire = z
  .object({
    id: z.string().min(1),
    a: JackRef,
    b: JackRef,
    color: WireColor,
    label: z.string().optional(),
    // Visual midpoint sag below the endpoint chord, in meters (not extra cable length).
    slack: z.number().min(0.02).max(0.4).optional(),
    // Optional learner-adjusted midpoint bend offset in world meters for manual cord dressing (WIR-04).
    bendOffset: WireBendOffset.optional(),
  })
  .refine((w) => w.a !== w.b, { message: '导线两端不能是同一插孔', path: ['b'] })

export const PlacedInstrument = z.object({
  instanceId: InstanceId,
  instrumentId: ContentId,
  slot: SlotId,
  // Optional learner-adjusted worktop XZ offset in meters relative to `slot` (T3.5-UX).
  offsetXZ: DesktopOffsetXZ.optional(),
  settings: z.record(z.string(), z.unknown()),
})

// 技术设计 §3.4。只有 wires、placedInstruments、controlValues、moduleSlots 进入撤销栈
export const CircuitState = z.object({
  placedInstruments: z.array(PlacedInstrument),
  wires: z.array(Wire),
  controlValues: z.record(z.string(), z.number()),
  // Optional learner-adjusted module rack slot overrides (`instanceId -> SLOT_BOX_*`, T3.5-UX).
  moduleSlots: z.record(InstanceId, SlotId).optional(),
  powered: z.boolean(),
  activeFault: z.string().optional(),
})

export type WireColor = z.infer<typeof WireColor>
export type Wire = z.infer<typeof Wire>
export type DesktopOffsetXZ = z.infer<typeof DesktopOffsetXZ>
export type CircuitState = z.infer<typeof CircuitState>
