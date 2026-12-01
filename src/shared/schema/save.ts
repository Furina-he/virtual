import { z } from 'zod'
import { CircuitState } from './circuit.ts'
import { ProjectId } from './project.ts'

export const SAVE_SCHEMA_VERSION = 1

const ScalarCapture = z.object({
  measurePoint: z.string(),
  instanceId: z.string(),
  displayValueSI: z.number(),
  referenceValueSI: z.number(),
  reversed: z.boolean(),
})
const CellCapture = ScalarCapture.extend({
  channelId: z.string().optional(),
  requestedWindowSec: z.number().positive().optional(),
  statistics: z
    .object({
      max: z.number(),
      min: z.number(),
      vpp: z.number(),
      mean: z.number(),
      frequency: z.number().nullable(),
      period: z.number().nullable(),
      completeCycles: z.number().int().nonnegative().optional(),
    })
    .optional(),
  window: z
    .object({
      start: z.number(),
      end: z.number(),
      rawStep: z.number().positive(),
      completeCycles: z.number().int().nonnegative(),
      source: z.enum(['raw', 'stream']),
      revision: z.number().int(),
      frozen: z.boolean(),
    })
    .optional(),
})

const faultMode = z.enum(['preset', 'random', 'teacher'])
const faultKind = z.enum(['open', 'short', 'drift', 'dead'])
const count = z.number().int().nonnegative()
const FaultSession = z.object({
  stage: z.enum(['idle', 'observe', 'measure', 'repair', 'verify', 'completed']),
  mode: faultMode,
  activeFaultId: z.string().optional(),
  injectedFaultId: z.string().optional(),
  startedAtMs: z.number().optional(),
  completedAtMs: z.number().optional(),
  elapsedMs: z.number().nonnegative(),
  measurementCount: count,
  wrongAttempts: count,
  measurements: z.array(
    z.object({
      index: count,
      timestampMs: z.number(),
      pointId: z.string().optional(),
      instanceId: z.string(),
      valueSI: z.number(),
      unit: z.string(),
      summary: z.string(),
    }),
  ),
  lastVerdict: z
    .object({
      correct: z.boolean(),
      submittedTarget: z.string(),
      submittedKind: faultKind,
      message: z.string(),
      hint: z.string().optional(),
      timestampMs: z.number(),
    })
    .optional(),
  resolvedFaultIds: z.array(z.string()),
  history: z.array(
    z.object({
      faultId: z.string(),
      target: z.string(),
      kind: faultKind,
      mode: faultMode,
      measurementCount: count,
      wrongAttempts: count,
      elapsedMs: z.number().nonnegative(),
      completedAtMs: z.number(),
    }),
  ),
})

// 技术设计 §9：userData/saves/<projectId>.json
export const SaveFile = z.object({
  schemaVersion: z.literal(SAVE_SCHEMA_VERSION),
  projectId: ProjectId,
  updatedAt: z.iso.datetime(),
  // 不存上电状态，恢复后一律断电
  circuit: CircuitState.omit({ powered: true }),
  completedSteps: z.array(z.string()),
  verifiedRows: z.record(z.string(), z.array(z.number().int().positive())).optional(),
  // Only scalar readings are retained between sequential probe moves. Waveform windows belong to the live job.
  sequentialReadings: z.record(z.string(), z.record(z.string(), ScalarCapture)).optional(),
  cellCaptures: z.record(z.string(), CellCapture).optional(),
  faultSession: FaultSession.optional(),
  // 数据表 id → 行 → 列 id → 值，未填为 null
  tables: z.record(z.string(), z.array(z.record(z.string(), z.number().nullable()))),
  answers: z.record(z.string(), z.string()).default({}),
  guideMode: z.enum(['guided', 'free']).optional(),
  // 排故过程记录（FLT-05）
  faultLog: z
    .object({
      measurements: z.number().int().nonnegative(),
      wrongGuesses: z.number().int().nonnegative(),
      seconds: z.number().nonnegative(),
    })
    .optional(),
})

export type SaveFile = z.infer<typeof SaveFile>
