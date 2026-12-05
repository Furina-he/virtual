import { evaluateFormula, formulaColumns } from '../../shared/formula.ts'
import type { DataTable, Project, Step } from '../../shared/schema/project.ts'
import type { FaultFlowState } from './fault-flow.ts'
import {
  type CapturedMeasurement,
  captureMeasurePoint,
  type MeasurementSnapshot,
  measurementUnit,
  tableValue,
} from './measurements.ts'
import { settingValueMatches } from './step-settings.ts'

export type TaskState = {
  completedSteps: string[]
  tables: Record<string, Record<string, number | null>[]>
  verifiedRows?: Record<string, number[]>
}
export type CompletionEvidence = {
  snapshot?: MeasurementSnapshot
  /** A fresh check report for the current graph; this can be supplied while the bench is powered off. */
  wiringCorrect?: boolean
  row?: number
  faultFlow?: FaultFlowState
  selectedMeters?: Readonly<Record<string, string>>
  /** Disable per-cell advancement when the renderer records a batch and completes its current step once. */
  advance?: boolean
  /** Real ngspice-captured readings recorded during this step (for multi-point sequential probing such as SD-01~08). */
  recordedCaptures?: Readonly<Record<string, CapturedMeasurement>>
}
export type RangeFailureInfo = {
  measurePoint: string
  title: string
  measuredSI: number
  unit: string
  min: number
  max: number
}
export type TaskUpdate = {
  ok: boolean
  state: TaskState
  message: string
  warnings: string[]
  measurement?: CapturedMeasurement
  rangeFailure?: RangeFailureInfo
}

export function createTaskState(project: Project): TaskState {
  return {
    completedSteps: [],
    tables: Object.fromEntries(
      project.dataTables.map((table) => [
        table.id,
        Array.from({ length: table.rows }, () => Object.fromEntries(table.columns.map((column) => [column.id, null]))),
      ]),
    ),
  }
}

export function columnPoint(column: DataTable['columns'][number], row: number) {
  return column.rowMeasurePoints?.[row] ?? column.measurePoint
}

export function currentTaskStep(project: Project, state: TaskState, row?: number): Step | undefined {
  const step = project.steps.find((entry) => !state.completedSteps.includes(entry.id))
  if (!step?.trials) return step
  const columns = project.dataTables
    .find((t) => t.id === step.dataTable)
    ?.columns.filter((c) => c.rowMeasurePoints && c.captureSteps?.includes(step.id))
  if (!columns?.length) return step
  const activeRow = row ?? (pendingTrial(step, state)?.row ?? step.trials.at(-1)?.row ?? 1) - 1
  const measurePoints = step.measurePoints?.map(
    (id) => columns.find((col) => col.measurePoint === id)?.rowMeasurePoints?.[activeRow] ?? id,
  )
  return {
    ...step,
    measurePoints,
    expect: step.expect && measurePoints?.includes(step.expect.measurePoint) ? step.expect : undefined,
    expects: step.expects?.filter((range) => measurePoints?.includes(range.measurePoint)),
  }
}

export function scopedReference(project: Project, step?: Step): Project['reference'] {
  const reference = step?.referenceNets ? { ...project.reference, nets: step.referenceNets } : project.reference
  if (step?.measurePoints === undefined && !step?.wiringMeasurePoints) {
    if (step || !project.steps.some((item) => item.measurePoints !== undefined)) return reference
    return { ...reference, measurePoints: [] }
  }
  const required = new Set([...requiredMeasurements(step), ...(step?.wiringMeasurePoints ?? [])])
  return {
    ...reference,
    measurePoints: reference.measurePoints.filter((point) => required.has(point.id)),
  }
}

export function rowColumns(table: DataTable, step?: Step, project?: Project, row?: number) {
  if (!step || table.rows === 1) return table.columns
  const req = requiredMeasurements(step)
  const excluded = new Set<string>()
  if (req.length > 0) {
    const active = new Set(req)
    for (const c of table.columns) {
      if (c.measurePoint && (c.captureSteps ? !c.captureSteps.includes(step.id) : !active.has(c.measurePoint))) {
        excluded.add(c.id)
      }
    }
  } else if (project && row !== undefined) {
    // 无测点的收尾/分析步骤复核多阶段多行表时，仅要求该行所属工况步骤（trials）对应的 captureSteps 列
    const rowOwners = new Set(
      project.steps
        .filter((s) => s.dataTable === table.id && s.trials?.some((t) => t.row === row + 1))
        .map((s) => s.id),
    )
    if (rowOwners.size > 0) {
      for (const c of table.columns) {
        if (c.captureSteps && !c.captureSteps.some((id) => rowOwners.has(id))) {
          excluded.add(c.id)
        }
      }
    }
  }
  if (excluded.size === 0) return table.columns
  // A derived column may itself feed another derived column.
  for (let size = -1; size !== excluded.size; ) {
    size = excluded.size
    for (const col of table.columns)
      if (col.computed && formulaColumns(col.computed).some((id) => excluded.has(id))) excluded.add(col.id)
  }
  return table.columns.filter((c) => !excluded.has(c.id))
}

export function tableRowComplete(project: Project, state: TaskState, tableId: string, row = 0, step?: Step): boolean {
  const table = project.dataTables.find((item) => item.id === tableId)
  const values = state.tables[tableId]?.[row]
  return Boolean(
    table &&
      Number.isInteger(row) &&
      row >= 0 &&
      row < table.rows &&
      values &&
      rowColumns(table, step, project, row).every(
        (column) => typeof values[column.id] === 'number' && Number.isFinite(values[column.id]),
      ),
  )
}

function failure(state: TaskState, message: string): TaskUpdate {
  return { ok: false, state, message, warnings: [] }
}

function recompute(
  table: Project['dataTables'][number],
  row: Record<string, number | null>,
): { values: Record<string, number | null>; warnings: string[] } {
  const values = { ...row }
  const warnings: string[] = []
  const pending = new Map(table.columns.filter((column) => column.computed).map((column) => [column.id, column]))
  while (pending.size) {
    let changed = false
    for (const [id, column] of pending) {
      const formula = column.computed as string
      if (formulaColumns(formula).some((reference) => pending.has(reference))) continue
      const result = evaluateFormula(formula, values)
      values[id] = result.value
      if (result.message) warnings.push(`${column.title}：${result.message}`)
      pending.delete(id)
      changed = true
    }
    if (!changed) break
  }
  return { values, warnings }
}

export function writeTableCell(
  project: Project,
  state: TaskState,
  tableId: string,
  row: number,
  columnId: string,
  value: number | null,
): TaskUpdate {
  const table = project.dataTables.find((item) => item.id === tableId)
  const column = table?.columns.find((item) => item.id === columnId)
  const values = state.tables[tableId]?.[row]
  if (!table || !column || !values || !Number.isInteger(row) || row < 0 || row >= table.rows)
    return failure(state, '数据表或单元格不存在，请选择配置中的行和列。')
  if (value !== null && (typeof value !== 'number' || !Number.isFinite(value)))
    return failure(state, '请输入有限的数字；留空表示未记录。')
  if (column.computed) return failure(state, '计算列不能手动填写，请填写测量数据。')
  const warnings = (table.sanity ?? [])
    .filter(
      (rule) =>
        rule.column === columnId &&
        value !== null &&
        ((rule.min !== undefined && value < rule.min) || (rule.max !== undefined && value > rule.max)),
    )
    .map((rule) => rule.message)
  if (Object.is(values[columnId], value)) return { ok: true, state, message: '数据未改变。', warnings }
  const rows = [...(state.tables[tableId] ?? [])]
  const calculated = recompute(table, { ...values, [columnId]: value })
  rows[row] = calculated.values
  return {
    ok: true,
    state: { ...state, tables: { ...state.tables, [tableId]: rows } },
    message: '数据已更新。',
    warnings: [...warnings, ...calculated.warnings],
  }
}

function expectations(step: Step) {
  return [...(step.expect ? [step.expect] : []), ...(step.expects ?? [])]
}

export function requiredMeasurements(step?: Step): string[] {
  return step
    ? [...new Set([...(step.measurePoints ?? []), ...expectations(step).map((range) => range.measurePoint)])]
    : []
}

export function measureColumn(
  project: Project,
  pointId: string,
  step?: Step,
  tableId = step?.dataTable ?? step?.recordTable,
) {
  const matches = (col: DataTable['columns'][number]) =>
    (col.measurePoint === pointId || col.rowMeasurePoints?.includes(pointId)) &&
    (!step || !col.captureSteps || col.captureSteps.includes(step.id))
  return (
    project.dataTables.find((table) => table.id === tableId)?.columns.find(matches) ??
    project.dataTables.flatMap((table) => table.columns).find(matches)
  )
}

export function pendingTrial(step: Step | undefined, state: TaskState) {
  return step?.trials?.find((trial) => !state.verifiedRows?.[step.id]?.includes(trial.row))
}

export function trialSettingsMatch(trial: NonNullable<Step['trials']>[number], snapshot?: MeasurementSnapshot) {
  const instruments = snapshot?.plan.checkInput.instruments.map((entry) => entry.instrument)
  const modules = snapshot?.plan.checkInput.modules
  return Boolean(
    snapshot?.current &&
      Object.entries(trial.settings ?? {}).every(([key, value]) =>
        settingValueMatches(key, value, snapshot.settings?.[key], {
          instruments,
          modules,
          allActual: snapshot.settings,
        }),
      ) &&
      Object.entries(trial.levels ?? {}).every(([ref, high]) => {
        const led = snapshot.plan.leds.find((item) => `${item.instanceId}.${item.indicatorId}` === ref)
        const voltage = snapshot.indicatorVoltages?.[ref]
        return led && typeof voltage === 'number' && Number.isFinite(voltage) && voltage >= led.threshold === high
      }),
  )
}

export function verifyRecordedTrial(
  step: Step,
  state: TaskState,
  table: DataTable,
  row: number,
  captured: readonly string[],
  accepted: boolean,
): TaskState {
  const trial = step.trials?.find((item) => item.row === row + 1)
  if (!trial || step.dataTable !== table.id) return state
  const verified = (state.verifiedRows?.[step.id] ?? []).filter((n) => n !== trial.row)
  const values = state.tables[table.id]?.[row]
  const manualReady = rowColumns(table, step)
    .filter((c) => !c.measurePoint && !c.computed)
    .every((c) => typeof values?.[c.id] === 'number')
  if (accepted && manualReady && requiredMeasurements(step).every((id) => captured.includes(id)))
    verified.push(trial.row)
  return { ...state, verifiedRows: { ...state.verifiedRows, [step.id]: verified } }
}

export function measurementInRange(step: Step, capture: CapturedMeasurement, row: number) {
  if (!Number.isFinite(capture.referenceValueSI)) return false
  return (
    step.trials?.find((trial) => trial.row === row + 1)?.checkRange === false ||
    expectations(step).every(
      (range) =>
        range.measurePoint !== capture.measurePoint ||
        (capture.referenceValueSI >= range.min && capture.referenceValueSI <= range.max),
    )
  )
}

export function pendingFault(step: Step, fault?: FaultFlowState): string | undefined {
  if (!step.faultMilestone) return undefined
  if (!fault?.activeFaultId || fault.stage === 'idle') return '断电后在排故面板抽取故障题目。'
  if (step.faultMilestone === 'measured' && !fault.measurementCount) return '在排故面板观察故障现象并记录一次实测。'
  if (step.faultMilestone === 'verified' && fault.stage !== 'completed')
    return '在排故面板定位故障、断电修复并上电复测结项。'
  return undefined
}

/**
 * 判断某步骤是否属于“单表分时轮测”场景（零项目编号分支）：
 * - 不带 `checkWiring: true`（带接线检查的步骤要求全部测点同时接好）；
 * - 不含波形（示波器同步多通道）或功率测点（禁止将不同工况/频率的波形读数拼接成同一组增益/失真结论）；
 * - 同一标量测量类型与模式（如 `voltage|dcv` 或 `current|dca`）下存在 ≥ 2 个不同物理测点位置。
 */
export function allowsSequentialCapture(project: Project, step?: Step): boolean {
  if (!step || step.checkWiring) return false
  if (step.sequentialMeasurePoints?.length) return true
  const reqIds = requiredMeasurements(step)
  if (reqIds.length <= 1) return false
  const points = reqIds
    .map((id) => project.reference.measurePoints.find((item) => item.id === id))
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
  if (points.length !== reqIds.length) return false
  if (points.some((point) => point.kind === 'waveform' || point.kind === 'power' || point.indicator)) return false
  const buckets = new Map<string, Set<string>>()
  for (const point of points) {
    const bucketKey = `${point.kind}|${point.mode ?? ''}`
    const locationKey = `${(point.between ?? []).join(',')}|${(point.branch ?? []).join(',')}`
    const locations = buckets.get(bucketKey) ?? new Set<string>()
    locations.add(locationKey)
    buckets.set(bucketKey, locations)
  }
  return [...buckets.values()].some((locations) => locations.size >= 2)
}

export function checkStepMeasurements(
  project: Project,
  state: TaskState,
  step: Step,
  evidence: CompletionEvidence = {},
): TaskUpdate {
  if (step.checkWiring && evidence.wiringCorrect !== true)
    return failure(state, '请检查当前接线，确认电路和本步骤测量点连接正确后再继续。')
  const reqIds = requiredMeasurements(step)
  const allowSequentialCapture = allowsSequentialCapture(project, step)
  for (const id of reqIds) {
    const point = project.reference.measurePoints.find((item) => item.id === id)
    if (!point) return failure(state, `当前步骤引用的测量点 ${id} 不存在。`)
    const title = measureColumn(project, id, step)?.title ?? '当前测点'
    const capture = captureMeasurePoint(evidence.snapshot, point, evidence.selectedMeters?.[id], title)
    let measurement: CapturedMeasurement | undefined
    if (capture.ok) {
      measurement = capture.measurement
    } else if (
      allowSequentialCapture &&
      (!step.sequentialMeasurePoints || step.sequentialMeasurePoints.includes(id)) &&
      (capture.reason === 'not-connected' || capture.reason === 'not-current') &&
      evidence.recordedCaptures?.[id]?.measurePoint === id &&
      Number.isFinite(evidence.recordedCaptures[id].referenceValueSI)
    ) {
      measurement = evidence.recordedCaptures[id]
    } else {
      return failure(state, capture.message)
    }
    if (!measurementInRange(step, measurement, evidence.row ?? 0)) {
      const failedExpect = expectations(step).find(
        (range) =>
          range.measurePoint === measurement.measurePoint &&
          (measurement.referenceValueSI < range.min || measurement.referenceValueSI > range.max),
      )
      return {
        ok: false,
        state,
        message: `「${title}」的当前实测读数尚未满足步骤范围，请核对设置并重新记录。`,
        warnings: [],
        ...(failedExpect
          ? {
              rangeFailure: {
                measurePoint: measurement.measurePoint,
                title,
                measuredSI: measurement.referenceValueSI,
                unit: measurementUnit(point),
                min: failedExpect.min,
                max: failedExpect.max,
              },
            }
          : {}),
      }
    }
  }
  return { ok: true, state, message: '', warnings: [] }
}

export function completeTaskStep(
  project: Project,
  state: TaskState,
  stepId: string,
  evidence: CompletionEvidence = {},
): TaskUpdate {
  const step = currentTaskStep(project, state, evidence.row)
  if (!step || step.id !== stepId) return failure(state, '请先完成当前步骤，不能跳过或重复完成步骤。')
  const fault = pendingFault(step, evidence.faultFlow)
  if (fault) return failure(state, fault)
  const pending = pendingTrial(step, state)
  if (pending) return failure(state, `请记录第 ${pending.row} 行：${pending.label}。`)
  if (!step.trials) {
    const check = checkStepMeasurements(project, state, step, evidence)
    if (!check.ok) return check
  }
  if (step.recordTable && !tableRowComplete(project, state, step.recordTable, evidence.row ?? 0, step))
    return failure(state, '请先填写本步骤要求的数据表行，保留真实测量结果。')
  return {
    ok: true,
    state: { ...state, completedSteps: [...state.completedSteps, step.id] },
    message: '当前步骤已完成。',
    warnings: [],
  }
}

export function recordCurrentReading(
  project: Project,
  state: TaskState,
  tableId: string,
  row: number,
  columnId: string,
  evidence: CompletionEvidence = {},
): TaskUpdate {
  const column = project.dataTables.find((table) => table.id === tableId)?.columns.find((item) => item.id === columnId)
  const activeStep = currentTaskStep(project, state)
  if (column?.captureSteps && (!activeStep || !column.captureSteps.includes(activeStep.id)))
    return failure(state, '该列不属于当前测量阶段，保留已记录的数据。')
  const point = column && project.reference.measurePoints.find((item) => item.id === columnPoint(column, row))
  if (!column || !point) return failure(state, '该列未绑定可记录的测量点，请手动填写或选择其他列。')
  const capture = captureMeasurePoint(evidence.snapshot, point, evidence.selectedMeters?.[point.id], column.title)
  if (!capture.ok) return failure(state, capture.message)
  const value = tableValue(point, capture.measurement, column.unit)
  if (value === undefined) return failure(state, '数据列的单位与测量点不符，不能自动记录。')
  const updated = writeTableCell(project, state, tableId, row, columnId, value)
  if (!updated.ok) return updated
  const step = currentTaskStep(project, updated.state)
  const completion =
    evidence.advance !== false && step && requiredMeasurements(step).includes(point.id)
      ? completeTaskStep(project, updated.state, step.id, { ...evidence, row })
      : undefined
  return {
    ...updated,
    state: completion?.ok ? completion.state : updated.state,
    message: `已记录 ${column.title} 的当前读数。${capture.measurement.reversed ? capture.message : ''}${completion ? completion.message : ''}`,
    measurement: capture.measurement,
  }
}
