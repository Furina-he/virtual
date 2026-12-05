import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AssembleInput } from '../../domain/circuit/assemble.ts'
import { getInstrumentDefaults } from '../../domain/instruments/index.ts'
import { buildMeasurementPlan } from '../../domain/measurement/plan.ts'
import { type MeasurementSnapshot, scopedReference } from '../../domain/task/index.ts'
import { checkWiring } from '../../domain/wiring-check/index.ts'
import { Instrument, Module, Project, SAVE_SCHEMA_VERSION } from '../../shared/schema/index.ts'

const runtime = vi.hoisted(() => ({
  snapshot: vi.fn<() => MeasurementSnapshot | undefined>(),
  input: vi.fn<() => AssembleInput>(),
  powered: false,
}))

vi.mock('../lib/instrument-runtime', () => ({
  currentMeasurementSnapshot: runtime.snapshot,
  benchCircuitInput: runtime.input,
}))
vi.mock('../features/practice/wiring-state', () => ({
  circuitStore: { getState: () => ({ powered: runtime.powered }) },
}))

import {
  completeCurrentTaskStep,
  formatTaskCellValue,
  parseTaskCellDraft,
  recordTaskReadings,
  resetTask,
  restoreTaskFromSave,
  selectTaskRow,
  selectTaskSource,
  selectTaskTable,
  setTaskGuideMode,
  taskCellKey,
  taskStore,
  writeTaskCell,
} from './task'

const load = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const module = Module.parse(load('content/modules/mod-dc-circuit/module.json'))
const subckt = readFileSync('content/modules/mod-dc-circuit/module.cir', 'utf8')
const vm = Instrument.parse(load('content/instruments/ins-dc-voltmeter/instrument.json'))
const am = Instrument.parse(load('content/instruments/ins-dc-ammeter/instrument.json'))
const supply = Instrument.parse(load('content/instruments/ins-dc-power/instrument.json'))
const sourceWires: [string, string][] = [
  ['ins-dc-power.CH1P', 'dc1.KH_U1P'],
  ['ins-dc-power.CH1N', 'dc1.KH_U1N'],
  ['ins-dc-power.CH2P', 'dc1.KH_U2P'],
  ['ins-dc-power.CH2N', 'dc1.KH_U2N'],
]
const meterWires: [string, string][] = [
  ['vm.POS', 'dc1.KH_F'],
  ['vm.NEG', 'dc1.KH_A'],
  ['am.POS', 'dc1.KH_I1A'],
  ['am.NEG', 'dc1.KH_I1B'],
]
const allWires = [...sourceWires, ...meterWires]

const project = Project.parse({
  id: 'DG-05',
  group: 'dc',
  title: 'Task UI fixture',
  type: 'basic',
  modules: [{ instanceId: 'dc1', moduleId: module.id, slot: 'SLOT_BOX_L1' }],
  allowedInstruments: [],
  reference: {
    nets: sourceWires,
    measurePoints: [
      { id: 'i', kind: 'current', mode: 'dca', branch: ['dc1.KH_I1A', 'dc1.KH_I1B'] },
      { id: 'u', kind: 'voltage', mode: 'dcv', between: ['dc1.KH_F', 'dc1.KH_A'] },
    ],
  },
  steps: [
    { id: 'prepare', text: 'Prepare', measurePoints: [] },
    { id: 'wire', text: 'Wire', measurePoints: [], checkWiring: true },
    { id: 'i', text: 'Measure I', measurePoints: ['i'] },
    { id: 'u', text: 'Measure U', measurePoints: ['u'] },
    { id: 'analyse', text: 'Analyse', measurePoints: [], recordTable: 'readings' },
  ],
  dataTables: [
    {
      id: 'readings',
      title: 'Readings',
      rows: 2,
      columns: [
        { id: 'i', title: 'I', unit: 'mA', measurePoint: 'i' },
        { id: 'u', title: 'U', unit: 'V', measurePoint: 'u' },
      ],
      sanity: [
        { column: 'i', min: -20, max: 20, message: 'Check current units and range' },
        { column: 'u', min: -5, max: 5, message: 'Check voltage units and range' },
      ],
    },
  ],
  questions: [],
})

function input(pairs = allWires, extraVoltageMeter = false): AssembleInput {
  return {
    title: 'Task UI test',
    modules: [{ instanceId: 'dc1', module, subckt }],
    instruments: [
      { instanceId: 'ins-dc-power', instrument: supply, settings: getInstrumentDefaults(supply) },
      { instanceId: 'vm', instrument: vm, settings: { ...getInstrumentDefaults(vm), range: 'r2' } },
      { instanceId: 'am', instrument: am, settings: { ...getInstrumentDefaults(am), range: 'r20m' } },
      ...(extraVoltageMeter
        ? [{ instanceId: 'vm2', instrument: vm, settings: { ...getInstrumentDefaults(vm), range: 'r2' } }]
        : []),
    ],
    wires: pairs.map(([a, b]) => ({ a, b })),
    controlValues: {},
    analysis: [],
  }
}

function snapshot(pairs = allWires, voltage = 1.234, current = 0.0025, extraVoltageMeter = false): MeasurementSnapshot {
  return {
    current: true,
    plan: buildMeasurementPlan(input(pairs, extraVoltageMeter), true, 'task-ui'),
    readings: {
      vm: { status: 'ok', value: voltage },
      am: { status: 'ok', value: current },
      ...(extraVoltageMeter ? { vm2: { status: 'ok', value: 1.25 } } : {}),
    },
  }
}

function measuredProject(point = 'i'): Project {
  return Project.parse({
    ...project,
    steps: [{ id: 'measure', text: 'Measure', measurePoints: [point] }],
    dataTables: project.dataTables.map((table) => ({
      ...table,
      columns: table.columns.filter((column) => column.measurePoint === point),
      sanity: table.sanity?.filter((rule) => rule.column === point),
    })),
  })
}

beforeEach(() => {
  runtime.snapshot.mockReset()
  runtime.input.mockReset().mockReturnValue(input())
  runtime.powered = false
  resetTask(project)
})

describe('manual task cell draft parsing', () => {
  it.each([
    ['0', 0],
    ['-1.25', -1.25],
    ['\u22120.00595', -0.00595],
    [' +.5 ', 0.5],
    ['1.', 1],
    ['1e3', 1000],
    ['\t-2.5E+2\n', -250],
    ['1e-3', 0.001],
    ['\u22122.5e\u22123', -0.0025],
  ] as const)('accepts finite decimal/scientific draft %j without changing task state', (draft, value) => {
    const state = taskStore.getState()
    const copy = structuredClone(state)
    expect(parseTaskCellDraft(draft)).toEqual({ ok: true, value })
    expect(taskStore.getState()).toBe(state)
    expect(taskStore.getState()).toEqual(copy)
    expect(runtime.snapshot).not.toHaveBeenCalled()
  })

  it.each(['', ' \t\n '])('treats empty draft %j as null without writing a cell', (draft) => {
    const state = taskStore.getState()
    const copy = structuredClone(state)
    expect(parseTaskCellDraft(draft)).toEqual({ ok: true, value: null })
    expect(taskStore.getState()).toBe(state)
    expect(taskStore.getState()).toEqual(copy)
  })

  it.each(['-', '\u2212', '+', '.', '-.', '1e', '1e-', '0x10', '1,2', 'NaN', 'Infinity', '1e309', '--1'])(
    'rejects partial or invalid draft %j without changing task state',
    (draft) => {
      const state = taskStore.getState()
      const copy = structuredClone(state)
      const parsed = parseTaskCellDraft(draft)
      expect(parsed.ok).toBe(false)
      if (!parsed.ok) expect(parsed.message.trim()).not.toBe('')
      expect(taskStore.getState()).toBe(state)
      expect(taskStore.getState()).toEqual(copy)
    },
  )
})

describe('task UI state', () => {
  it('resets tables, progress, UI selections and provenance outside the circuit history', () => {
    const version = taskStore.getState().resetVersion
    selectTaskRow(project, 1)
    selectTaskSource('vm')
    writeTaskCell(project, 'readings', 1, 'u', 8)
    taskStore.setState({ leftTab: 'guide', bottomTab: 'data', notice: 'old notice' })
    resetTask(project)
    expect(taskStore.getState()).toMatchObject({
      projectId: project.id,
      task: {
        completedSteps: [],
        tables: {
          readings: [
            { i: null, u: null },
            { i: null, u: null },
          ],
        },
      },
      selectedTable: 'readings',
      selectedRow: 0,
      selectedSource: 'auto',
      leftTab: 'steps',
      bottomTab: 'instruments',
      notice: null,
      warnings: [],
      captures: {},
    })
    resetTask(project, 'free')
    expect(taskStore.getState()).toMatchObject({
      guideMode: 'free',
      leftTab: 'guide',
    })
    expect(taskStore.getState().resetVersion).toBeGreaterThan(version)
    expect(taskStore).not.toHaveProperty('temporal')
    resetTask()
    expect(taskStore.getState()).toMatchObject({
      projectId: undefined,
      task: { completedSteps: [], tables: {} },
      selectedTable: '',
      leftTab: 'guide',
      captures: {},
    })
  })

  it('validates row/table choices and resets the selected row when changing tables', () => {
    const multiple = Project.parse({
      ...project,
      dataTables: [...project.dataTables, { id: 'other', title: 'Other', rows: 1, columns: [{ id: 'x', title: 'X' }] }],
    })
    resetTask(multiple)
    expect(selectTaskTable(multiple, 'missing')).toBe(false)
    expect(taskStore.getState().selectedTable).toBe('readings')
    for (const row of [-1, 2, 0.5]) expect(selectTaskRow(multiple, row)).toBe(false)
    expect(selectTaskRow(multiple, 1)).toBe(true)
    expect(selectTaskTable(multiple, 'other')).toBe(true)
    expect(taskStore.getState()).toMatchObject({ selectedTable: 'other', selectedRow: 0 })
    expect(selectTaskRow(multiple, 1)).toBe(false)
  })

  it('retains finite manual values, aggregates sanity warnings and permits clearing cells', () => {
    expect(writeTaskCell(project, 'readings', 0, 'i', 30)).toBe(true)
    expect(writeTaskCell(project, 'readings', 0, 'u', 10)).toBe(true)
    expect(taskStore.getState().task.tables.readings?.[0]).toEqual({ i: 30, u: 10 })
    const warnings = taskStore.getState().warnings
    expect(warnings).toHaveLength(2)
    expect(warnings.some((message) => message.includes('Check current units and range'))).toBe(true)
    expect(warnings.some((message) => message.includes('Check voltage units and range'))).toBe(true)
    expect(writeTaskCell(project, 'readings', 0, 'i', null)).toBe(true)
    expect(taskStore.getState().warnings).toHaveLength(1)
    expect(taskStore.getState().warnings[0]).toContain('Check voltage units and range')
    expect(taskStore.getState().task.completedSteps).toEqual([])
    for (const value of [NaN, Infinity, -Infinity])
      expect(writeTaskCell(project, 'readings', 0, 'u', value)).toBe(false)
    expect(taskStore.getState().task.tables.readings?.[0]?.u).toBe(10)
  })

  it('clears capture provenance even for a same-valued committed manual edit', () => {
    const measured = measuredProject()
    resetTask(measured)
    runtime.snapshot.mockReturnValue(snapshot())
    expect(recordTaskReadings(measured)).toBe(true)
    const key = taskCellKey('readings', 0, 'i')
    expect(taskStore.getState().captures[key]?.instanceId).toBe('am')
    expect(writeTaskCell(measured, 'readings', 0, 'i', Infinity)).toBe(false)
    expect(taskStore.getState().captures[key]?.instanceId).toBe('am')
    expect(writeTaskCell(measured, 'readings', 0, 'i', 2.5)).toBe(true)
    expect(taskStore.getState().captures[key]).toBeUndefined()
    expect(taskStore.getState().task.tables.readings?.[0]?.i).toBe(2.5)
  })
})

describe('recording current task measurements', () => {
  it('records and advances at most one expects-only step from a single current snapshot', () => {
    const measured = Project.parse({
      ...measuredProject('u'),
      steps: [
        { id: 'first', text: 'First', expects: [{ measurePoint: 'u', min: 1, max: 1.5 }] },
        { id: 'second', text: 'Second', expects: [{ measurePoint: 'u', min: 1, max: 1.5 }] },
      ],
    })
    resetTask(measured)
    runtime.snapshot.mockReturnValue(snapshot())
    expect(recordTaskReadings(measured)).toBe(true)
    expect(runtime.snapshot).toHaveBeenCalledTimes(1)
    expect(taskStore.getState().task.tables.readings?.[0]?.u).toBe(1.234)
    expect(taskStore.getState().task.completedSteps).toEqual(['first'])
    expect(taskStore.getState().captures[taskCellKey('readings', 0, 'u')]?.referenceValueSI).toBe(1.234)
  })

  it('keeps genuine zero records and manual edits when an expects-only phase is not yet in range', () => {
    const measured = Project.parse({
      ...measuredProject('u'),
      steps: [{ id: 'measure', text: 'Measure', expects: [{ measurePoint: 'u', min: 1, max: 1.5 }] }],
      dataTables: [
        {
          id: 'readings',
          title: 'Readings',
          rows: 1,
          columns: [{ id: 'u', title: 'U', unit: 'V', measurePoint: 'u' }],
          sanity: [{ column: 'u', min: 1, max: 1.5, message: 'Check measured voltage' }],
        },
      ],
    })
    resetTask(measured)
    runtime.snapshot.mockReturnValue(snapshot(allWires, 0))
    expect(recordTaskReadings(measured)).toBe(true)
    expect(taskStore.getState().task.tables.readings?.[0]?.u).toBe(0)
    expect(taskStore.getState().task.completedSteps).toEqual([])
    expect(taskStore.getState().notice).toContain('低于本步期望范围')
    expect(taskStore.getState().notice).toContain('0 V')
    expect(taskStore.getState().diagnostic?.kind).toBe('out-of-range')
    expect(taskStore.getState().warnings.join(' ')).toContain('Check measured voltage')
    expect(writeTaskCell(measured, 'readings', 0, 'u', 1.234)).toBe(true)
    expect(completeCurrentTaskStep(measured)).toBe(false)
    expect(taskStore.getState().task.tables.readings?.[0]?.u).toBe(1.234)
    expect(taskStore.getState().task.completedSteps).toEqual([])
  })

  it('reports an unavailable expects-only measurement without overwriting prior data', () => {
    const measured = Project.parse({
      ...measuredProject('u'),
      steps: [{ id: 'measure', text: 'Measure', expects: [{ measurePoint: 'u', min: 1, max: 1.5 }] }],
    })
    resetTask(measured)
    writeTaskCell(measured, 'readings', 0, 'u', 1.234)
    const current = snapshot()
    runtime.snapshot.mockReturnValue({
      ...current,
      readings: { ...current.readings, vm: { status: 'overload', value: null } },
    })
    expect(recordTaskReadings(measured)).toBe(false)
    expect(taskStore.getState().task.tables.readings?.[0]?.u).toBe(1.234)
    expect(taskStore.getState().task.completedSteps).toEqual([])
    expect(taskStore.getState().notice).toContain('有效读数')
  })

  it('uses stage-selected tables without overwriting another phase at the same measurement point', () => {
    const phased = Project.parse({
      ...project,
      steps: [
        { id: 'open', text: '空载', measurePoints: ['u'], dataTable: 'phases' },
        { id: 'loaded', text: '带载', measurePoints: ['u'], dataTable: 'phases' },
      ],
      dataTables: [
        { id: 'unused', title: 'Other', rows: 2, columns: [{ id: 'value', title: 'Value' }] },
        {
          id: 'phases',
          title: 'Ro',
          rows: 1,
          columns: [
            { id: 'open', title: '空载', unit: 'V', measurePoint: 'u', captureSteps: ['open'] },
            { id: 'loaded', title: '带载', unit: 'V', measurePoint: 'u', captureSteps: ['loaded'] },
            { id: 'ro', title: 'Ro', unit: 'Ω', computed: '2400*(open/loaded-1)' },
          ],
        },
      ],
    })
    resetTask(phased)
    selectTaskRow(phased, 1)
    runtime.snapshot.mockReturnValue(snapshot(allWires, 2))
    expect(recordTaskReadings(phased)).toBe(true)
    expect(taskStore.getState().task.tables.phases?.[0]).toEqual({ open: 2, loaded: null, ro: null })
    expect(taskStore.getState().selectedTable).toBe('phases')
    expect(taskStore.getState().selectedRow).toBe(0)
    runtime.snapshot.mockReturnValue(snapshot(allWires, 1))
    expect(recordTaskReadings(phased)).toBe(true)
    expect(taskStore.getState().task.tables.phases?.[0]).toEqual({ open: 2, loaded: 1, ro: 2400 })
    expect(taskStore.getState().task.completedSteps).toEqual(['open', 'loaded'])
  })

  it('uses one snapshot and advances at most one original matching step across duplicate bound columns', () => {
    const repeated = Project.parse({
      ...project,
      steps: [
        { id: 'first', text: 'First', measurePoints: ['i'] },
        { id: 'second', text: 'Second', measurePoints: ['i'] },
      ],
      dataTables: project.dataTables.map((table) => ({
        ...table,
        columns: [...table.columns, { id: 'i-copy', title: 'I copy', unit: 'mA', measurePoint: 'i' }],
      })),
    })
    resetTask(repeated)
    const current = snapshot()
    runtime.snapshot.mockReturnValueOnce(current).mockReturnValueOnce({ ...current, current: false })
    expect(recordTaskReadings(repeated)).toBe(true)
    expect(runtime.snapshot).toHaveBeenCalledTimes(1)
    expect(taskStore.getState().task.tables.readings?.[0]).toEqual({ i: 2.5, u: 1.234, 'i-copy': 2.5 })
    expect(taskStore.getState().task.completedSteps).toEqual(['first'])
    expect(taskStore.getState()).toMatchObject({ bottomTab: 'data', leftTab: 'steps' })
  })

  it('records valid cells without auto-completing unconditional preparation', () => {
    runtime.snapshot.mockReturnValue(snapshot())
    expect(recordTaskReadings(project)).toBe(true)
    expect(taskStore.getState().task.tables.readings?.[0]).toEqual({ i: 2.5, u: 1.234 })
    expect(taskStore.getState().task.completedSteps).toEqual([])
    expect(completeCurrentTaskStep(project)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare'])
  })

  it('keeps a valid record when the matching measured step fails its fresh wiring prerequisite', () => {
    const measured = Project.parse({
      ...measuredProject(),
      steps: [{ id: 'measure', text: 'Measure', measurePoints: ['i'], checkWiring: true }],
    })
    resetTask(measured)
    const wrong: [string, string][] = [...allWires, ['dc1.KH_D', 'dc1.KH_C']]
    runtime.snapshot.mockReturnValue(snapshot(wrong))
    runtime.input.mockReturnValue(input(wrong))
    expect(recordTaskReadings(measured)).toBe(true)
    expect(taskStore.getState().task.tables.readings?.[0]?.i).toBe(2.5)
    expect(taskStore.getState().captures[taskCellKey('readings', 0, 'i')]?.instanceId).toBe('am')
    expect(taskStore.getState().task.completedSteps).toEqual([])
    expect(taskStore.getState().notice).toContain('检查当前接线')
  })

  it('does not mutate another project task when actions receive an uninitialized project', () => {
    writeTaskCell(project, 'readings', 0, 'u', 1.234)
    const previous = taskStore.getState().task
    const other = Project.parse({ ...project, id: 'DG-06' })
    runtime.snapshot.mockReturnValue(snapshot())
    expect(recordTaskReadings(other)).toBe(false)
    expect(taskStore.getState().task).toBe(previous)
    expect(taskStore.getState().projectId).toBe(project.id)
    expect(taskStore.getState()).toMatchObject({ bottomTab: 'data', leftTab: 'steps' })
    expect(runtime.snapshot).not.toHaveBeenCalled()
  })

  it('retains partial successes without skipping an unmatched current measured step', () => {
    const measured = Project.parse({ ...project, steps: [{ id: 'i', text: 'I', measurePoints: ['i'] }] })
    resetTask(measured)
    runtime.snapshot.mockReturnValue(snapshot([...sourceWires, ...meterWires.slice(0, 2)]))
    expect(recordTaskReadings(measured)).toBe(true)
    expect(taskStore.getState().task.tables.readings?.[0]).toEqual({ i: null, u: 1.234 })
    expect(taskStore.getState().task.completedSteps).toEqual([])
    expect(taskStore.getState().captures[taskCellKey('readings', 0, 'u')]?.instanceId).toBe('vm')
  })

  it('does not overwrite manual data or advance on stale, unavailable or wrong-mode readings', () => {
    const measured = measuredProject()
    resetTask(measured)
    writeTaskCell(measured, 'readings', 0, 'i', 7)
    const current = snapshot()
    for (const invalid of [
      { ...current, current: false },
      { ...current, readings: { ...current.readings, am: { status: 'overload', value: 0.0025 } } },
    ]) {
      runtime.snapshot.mockReturnValue(invalid)
      expect(recordTaskReadings(measured)).toBe(false)
      expect(taskStore.getState().task.tables.readings?.[0]?.i).toBe(7)
      expect(taskStore.getState().task.completedSteps).toEqual([])
      expect(taskStore.getState()).toMatchObject({ bottomTab: 'data', leftTab: 'steps' })
    }
    const wrongMode = Project.parse({
      ...measured,
      reference: {
        ...measured.reference,
        measurePoints: measured.reference.measurePoints.map((point) =>
          point.id === 'i' ? { ...point, mode: 'aca' } : point,
        ),
      },
    })
    resetTask(wrongMode)
    runtime.snapshot.mockReturnValue(current)
    expect(recordTaskReadings(wrongMode)).toBe(false)
    expect(taskStore.getState().task.tables.readings?.[0]?.i).toBeNull()
  })

  it('requires a source choice for ambiguous voltage meters and uses the chosen reading', () => {
    const measured = measuredProject('u')
    resetTask(measured)
    runtime.snapshot.mockReturnValue(
      snapshot([...allWires, ['vm2.POS', 'dc1.KH_F'], ['vm2.NEG', 'dc1.KH_A']], 1.234, 0.0025, true),
    )
    expect(recordTaskReadings(measured)).toBe(false)
    expect(taskStore.getState().task.tables.readings?.[0]?.u).toBeNull()
    expect(taskStore.getState().notice).toMatch(/选择.*仪表/)
    selectTaskSource('vm2')
    expect(recordTaskReadings(measured)).toBe(true)
    expect(taskStore.getState().task.tables.readings?.[0]?.u).toBe(1.25)
    expect(taskStore.getState().captures[taskCellKey('readings', 0, 'u')]?.instanceId).toBe('vm2')
  })

  it('records reference-oriented values while retaining reversed display polarity and SI feedback', () => {
    const measured = measuredProject()
    resetTask(measured)
    runtime.snapshot.mockReturnValue(
      snapshot(
        [...sourceWires, ...meterWires.slice(0, 2), ['am.POS', 'dc1.KH_I1B'], ['am.NEG', 'dc1.KH_I1A']],
        1.234,
        -0.0025,
      ),
    )
    expect(recordTaskReadings(measured)).toBe(true)
    expect(taskStore.getState().task.tables.readings?.[0]?.i).toBe(2.5)
    expect(taskStore.getState().captures[taskCellKey('readings', 0, 'i')]).toMatchObject({
      displayValueSI: -0.0025,
      referenceValueSI: 0.0025,
      reversed: true,
    })
    expect(taskStore.getState().notice).toMatch(/接反|反接/)
    expect(taskStore.getState().notice).toMatch(/显示|表屏/)
    expect(taskStore.getState().notice).toContain('参考')
  })
})

describe('current task step completion', () => {
  it('does not allow manually typed expected data to replace fresh capture evidence', () => {
    const measured = Project.parse({
      ...measuredProject(),
      steps: [{ id: 'measure', text: 'Measure', expect: { measurePoint: 'i', min: 0.002, max: 0.003 } }],
    })
    resetTask(measured)
    writeTaskCell(measured, 'readings', 0, 'i', 2.5)
    expect(completeCurrentTaskStep(measured)).toBe(false)
    runtime.snapshot.mockReturnValue({ ...snapshot(), current: false })
    expect(completeCurrentTaskStep(measured)).toBe(false)
    expect(taskStore.getState().task.completedSteps).toEqual([])
    runtime.snapshot.mockReturnValue(snapshot())
    expect(completeCurrentTaskStep(measured)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['measure'])
  })

  it('checks the current powered-off graph instead of an old published measurement plan', () => {
    const wired = Project.parse({
      ...project,
      steps: [{ id: 'wire', text: 'Wire', checkWiring: true, measurePoints: [] }],
    })
    resetTask(wired)
    runtime.powered = false
    runtime.snapshot.mockReturnValue(snapshot())
    runtime.input.mockReturnValue(input(allWires.filter(([a]) => a !== 'ins-dc-power.CH2N')))
    expect(completeCurrentTaskStep(wired)).toBe(false)
    expect(taskStore.getState().task.completedSteps).toEqual([])
    runtime.input.mockReturnValue(input())
    expect(completeCurrentTaskStep(wired)).toBe(true)
    expect(runtime.input).toHaveBeenCalledTimes(2)
  })

  it('rejects a source short while powered off even when unsafe reference topology matches it', () => {
    const unsafe = Project.parse({
      ...project,
      reference: {
        ...project.reference,
        nets: [['ins-dc-power.CH1P', 'ins-dc-power.CH1N', 'dc1.KH_U1P', 'dc1.KH_U1N'], sourceWires[2], sourceWires[3]],
      },
      steps: [{ id: 'wire', text: 'Wire', checkWiring: true, measurePoints: [] }],
    })
    const unsafeInput = input([...allWires, ['ins-dc-power.CH1P', 'ins-dc-power.CH1N']])
    const plan = buildMeasurementPlan(unsafeInput, false, 'unsafe-test')
    expect(checkWiring(plan.checkInput, scopedReference(unsafe, unsafe.steps[0])).circuitOk).toBe(true)
    resetTask(unsafe)
    runtime.powered = false
    runtime.input.mockReturnValue(unsafeInput)
    expect(completeCurrentTaskStep(unsafe)).toBe(false)
    expect(taskStore.getState().task.completedSteps).toEqual([])
  })

  it('requires the selected table row to be complete before explicit analysis completion', () => {
    const analysis = Project.parse({
      ...project,
      steps: [{ id: 'analyse', text: 'Analyse', measurePoints: [], recordTable: 'readings' }],
    })
    resetTask(analysis)
    writeTaskCell(analysis, 'readings', 0, 'i', 2.5)
    writeTaskCell(analysis, 'readings', 0, 'u', 1.234)
    selectTaskRow(analysis, 1)
    expect(completeCurrentTaskStep(analysis)).toBe(false)
    expect(taskStore.getState().task.completedSteps).toEqual([])
    selectTaskRow(analysis, 0)
    expect(completeCurrentTaskStep(analysis)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['analyse'])
  })

  it('supports sequential multi-point probing via real captures while still rejecting hand-typed overrides', () => {
    const multi = Project.parse({
      ...project,
      reference: {
        nets: sourceWires,
        measurePoints: [
          { id: 'u1', kind: 'voltage', mode: 'dcv', between: ['dc1.KH_F', 'dc1.KH_A'] },
          { id: 'u2', kind: 'voltage', mode: 'dcv', between: ['dc1.KH_A', 'dc1.KH_D'] },
        ],
      },
      steps: [{ id: 'seq', text: 'Sequential two points', measurePoints: ['u1', 'u2'], dataTable: 'seq_tbl' }],
      dataTables: [
        {
          id: 'seq_tbl',
          title: 'Sequential Table',
          rows: 1,
          columns: [
            { id: 'u1', title: 'U1', unit: 'V', measurePoint: 'u1' },
            { id: 'u2', title: 'U2', unit: 'V', measurePoint: 'u2' },
          ],
        },
      ],
    })
    resetTask(multi)
    runtime.powered = true
    const wiresU1: [string, string][] = [...sourceWires, ['vm.POS', 'dc1.KH_F'], ['vm.NEG', 'dc1.KH_A']]
    const wiresU2: [string, string][] = [...sourceWires, ['vm.POS', 'dc1.KH_A'], ['vm.NEG', 'dc1.KH_D']]

    // 只测完 u1 时不能提前完成步骤
    runtime.input.mockReturnValue(input(wiresU1))
    runtime.snapshot.mockReturnValue(snapshot(wiresU1, 1.15, 0))
    expect(recordTaskReadings(multi)).toBe(true)
    expect(completeCurrentTaskStep(multi)).toBe(false)

    // 若手填覆盖 u1，必须撤销 u1 的真实采数证据；即使随后真实测完 u2 也不能完成步骤（防作弊）
    writeTaskCell(multi, 'seq_tbl', 0, 'u1', 9.99)
    runtime.input.mockReturnValue(input(wiresU2))
    runtime.snapshot.mockReturnValue(snapshot(wiresU2, 3.85, 0))
    expect(recordTaskReadings(multi)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual([])
    expect(completeCurrentTaskStep(multi)).toBe(false)

    // 重新接回 u1 真实采数后，u1/u2 均有真实仿真证据，自动推进完成步骤
    runtime.input.mockReturnValue(input(wiresU1))
    runtime.snapshot.mockReturnValue(snapshot(wiresU1, 1.15, 0))
    expect(recordTaskReadings(multi)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['seq'])
  })
})

describe('compact task-cell display', () => {
  it.each([
    [null, ''],
    [0, '0'],
    [-0, '0'],
    [191 * 1e-5, '0.00191'],
    [784 * 1e-5, '0.00784'],
    [-0.005950000000000001, '-0.00595'],
    [1e-20, '1e-20'],
    [1.23456789012, '1.23456789012'],
    [0.0019100000004, '0.0019100000004'],
    [0.0078400000001, '0.0078400000001'],
  ] as const)('formats %s as %s without tightening meaningful precision', (value, expected) => {
    expect(formatTaskCellValue(value)).toBe(expected)
  })

  it('does not change stored numbers, captures or progress while formatting a display draft', () => {
    runtime.snapshot.mockReturnValue(snapshot())
    expect(recordTaskReadings(project)).toBe(true)
    const precise = 1.2345678901234567
    writeTaskCell(project, 'readings', 0, 'u', precise)
    const before = taskStore.getState()
    const copy = structuredClone(before)
    expect(formatTaskCellValue(before.task.tables.readings?.[0]?.u ?? null)).toBe('1.23456789012')
    expect(taskStore.getState()).toBe(before)
    expect(taskStore.getState()).toEqual(copy)
    expect(taskStore.getState().task.tables.readings?.[0]?.u).toBe(precise)
    expect(taskStore.getState().captures[taskCellKey('readings', 0, 'i')]).toBeDefined()
  })
})

describe('正式项目配置真实任务入口回归测试（MD-05 / MD-03 / SD-01 / DG-05）', () => {
  const scope = Instrument.parse(load('content/instruments/ins-oscilloscope/instrument.json'))
  const funcGen = Instrument.parse(load('content/instruments/ins-func-gen/instrument.json'))

  it('MD-05 static_check：同一块直流电压表逐项采集 MIC/C1/C2 真实读数并推进，不卡死且不跳过空行（P1-02）', () => {
    const md05 = Project.parse(load('content/projects/MD-05/project.json'))
    const haMod = Module.parse(load('content/modules/mod-app-hearing-aid/module.json'))
    const haSubckt = readFileSync('content/modules/mod-app-hearing-aid/module.cir', 'utf8')
    resetTask(md05)
    expect(taskStore.getState().selectedRow).toBe(0)

    // 1. 完成 prepare（保持第 1 行）
    expect(completeCurrentTaskStep(md05)).toBe(true)
    expect(taskStore.getState().selectedRow).toBe(0)

    // 2. 完成 wire（供电 + 示波器耳机输出，表尚为空 -> 保持第 1 行）
    const baseWires: [string, string][] = [
      ['ins-dc-power.V5P', 'ha1.HA_VCC'],
      ['ins-dc-power.V5N', 'ha1.HA_GND1'],
      ['scope1.CH2', 'ha1.HA_SPK_P'],
      ['scope1.GND', 'ha1.HA_GND2'],
    ]
    const makeMd05Input = (extraWires: [string, string][] = []): AssembleInput => ({
      title: 'MD-05 real-entry test',
      modules: [{ instanceId: 'ha1', module: haMod, subckt: haSubckt }],
      instruments: [
        { instanceId: 'ins-dc-power', instrument: supply, settings: getInstrumentDefaults(supply) },
        { instanceId: 'ins-dc-voltmeter', instrument: vm, settings: { ...getInstrumentDefaults(vm), range: 'r20' } },
        { instanceId: 'scope1', instrument: scope, settings: getInstrumentDefaults(scope) },
      ],
      wires: [...baseWires, ...extraWires].map(([a, b]) => ({ a, b })),
      controlValues: {},
      analysis: [],
    })
    const wireInput = makeMd05Input()
    runtime.powered = true
    runtime.input.mockReturnValue(wireInput)
    runtime.snapshot.mockReturnValue({
      current: true,
      plan: buildMeasurementPlan(wireInput, true, 'md05-wire'),
      readings: {},
      waveforms: [
        {
          instanceId: 'scope1',
          channelId: 'CH2',
          positiveRef: 'scope1.CH2',
          negativeRef: 'scope1.GND',
          coupling: 'dc',
          current: true,
          measurement: { max: 0.5, min: -0.5, vpp: 1.0, mean: 0, frequency: 1000, period: 0.001, completeCycles: 4 },
        },
      ],
    })
    expect(completeCurrentTaskStep(md05)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire'])
    expect(taskStore.getState().selectedRow).toBe(0)

    // 3. static_check：关联表 hearing_aid_debug 仅在 mic_vol_debug 记录 u_ear_vpp，
    //    仍必须允许用固定直流电压表依次采集 v_mic、v_c1、v_c2 并推进到 mic_vol_debug
    const probePoint = (jack: string, value: number) => {
      const inp = makeMd05Input([
        ['ins-dc-voltmeter.POS', jack],
        ['ins-dc-voltmeter.NEG', 'ha1.HA_GND1'],
      ])
      runtime.input.mockReturnValue(inp)
      runtime.snapshot.mockReturnValue({
        current: true,
        plan: buildMeasurementPlan(inp, true, `md05-${jack}`),
        readings: { 'ins-dc-voltmeter': { status: 'ok', value } },
      })
    }

    probePoint('ha1.HA_MIC', 2.5)
    expect(recordTaskReadings(md05)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire'])

    probePoint('ha1.HA_Q1C', 2.4)
    expect(recordTaskReadings(md05)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire'])

    probePoint('ha1.HA_Q2C', 2.5)
    expect(recordTaskReadings(md05)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire', 'static_check'])
    expect(taskStore.getState().selectedRow).toBe(0)
  })

  it('MD-03 gain：禁止拼接不同频率/不同工况的历史输入与新输出，仅同一工况同步采样才能放行（P1-03）', () => {
    const md03 = Project.parse(load('content/projects/MD-03/project.json'))
    const ampMod = Module.parse(load('content/modules/mod-analog-amp/module.json'))
    const ampSubckt = readFileSync('content/modules/mod-analog-amp/module.cir', 'utf8')
    resetTask(md03)
    // 推进到 gain 步骤
    taskStore.setState((state) => ({
      task: {
        ...state.task,
        completedSteps: ['prepare', 'wire', 'static-vcc', 'static-b', 'static-c', 'static-e'],
      },
      selectedTable: 'gain',
      selectedRow: 0,
    }))
    const mainWires: [string, string][] = [
      ['ins-dc-power.CH1P', 'amp1.AMP_VCC'],
      ['ins-dc-power.CH1N', 'amp1.AMP_GND1'],
      ['fg1.GND', 'amp1.AMP_GND2'],
      ['fg1.CH1', 'amp1.AMP_US'],
      ['amp1.AMP_UO', 'amp1.AMP_RL'],
      ['scope1.GND', 'amp1.AMP_GND2'],
    ]
    const makeMd03Input = (probeWires: [string, string][]): AssembleInput => ({
      title: 'MD-03 gain sync test',
      modules: [{ instanceId: 'amp1', module: ampMod, subckt: ampSubckt }],
      instruments: [
        { instanceId: 'ins-dc-power', instrument: supply, settings: getInstrumentDefaults(supply) },
        { instanceId: 'fg1', instrument: funcGen, settings: getInstrumentDefaults(funcGen) },
        { instanceId: 'scope1', instrument: scope, settings: getInstrumentDefaults(scope) },
      ],
      wires: [...mainWires, ...probeWires].map(([a, b]) => ({ a, b })),
      controlValues: {},
      analysis: [],
    })
    runtime.powered = true

    // 快照 1（1 kHz）：仅接输入 Ui
    const inputUiOnly = makeMd03Input([['scope1.CH1', 'amp1.AMP_UI']])
    runtime.input.mockReturnValue(inputUiOnly)
    runtime.snapshot.mockReturnValue({
      current: true,
      plan: buildMeasurementPlan(inputUiOnly, true, 'md03-1k'),
      readings: {},
      waveforms: [
        {
          instanceId: 'scope1',
          channelId: 'CH1',
          positiveRef: 'scope1.CH1',
          negativeRef: 'scope1.GND',
          coupling: 'dc',
          current: true,
          measurement: { max: 0.05, min: -0.05, vpp: 0.1, mean: 0, frequency: 1000, period: 0.001, completeCycles: 5 },
        },
      ],
    })
    expect(recordTaskReadings(md03)).toBe(true)
    expect(taskStore.getState().task.completedSteps).not.toContain('gain')

    // 快照 2（5 kHz）：移走输入探头、改测输出 Uo -> 即使表格已凑齐 ui_vpp/uo_vpp/freq，也不能把两套不同工况拼成通过！
    const inputUoOnly = makeMd03Input([['scope1.CH2', 'amp1.AMP_UO']])
    runtime.input.mockReturnValue(inputUoOnly)
    runtime.snapshot.mockReturnValue({
      current: true,
      plan: buildMeasurementPlan(inputUoOnly, true, 'md03-5k'),
      readings: {},
      waveforms: [
        {
          instanceId: 'scope1',
          channelId: 'CH2',
          positiveRef: 'scope1.CH2',
          negativeRef: 'scope1.GND',
          coupling: 'dc',
          current: true,
          measurement: { max: 1.0, min: -1.0, vpp: 2.0, mean: 0, frequency: 5000, period: 0.0002, completeCycles: 5 },
        },
      ],
    })
    expect(recordTaskReadings(md03)).toBe(true)
    expect(taskStore.getState().task.completedSteps).not.toContain('gain')
    expect(completeCurrentTaskStep(md03)).toBe(false)
    expect(taskStore.getState().task.completedSteps).not.toContain('gain')

    // 快照 3（同一 1 kHz 工况双通道同步采样 Ui 与 Uo）-> 通过并推进
    const inputBoth = makeMd03Input([
      ['scope1.CH1', 'amp1.AMP_UI'],
      ['scope1.CH2', 'amp1.AMP_UO'],
    ])
    runtime.input.mockReturnValue(inputBoth)
    runtime.snapshot.mockReturnValue({
      current: true,
      plan: buildMeasurementPlan(inputBoth, true, 'md03-sync'),
      readings: {},
      waveforms: [
        {
          instanceId: 'scope1',
          channelId: 'CH1',
          positiveRef: 'scope1.CH1',
          negativeRef: 'scope1.GND',
          coupling: 'dc',
          current: true,
          measurement: { max: 0.05, min: -0.05, vpp: 0.1, mean: 0, frequency: 1000, period: 0.001, completeCycles: 5 },
        },
        {
          instanceId: 'scope1',
          channelId: 'CH2',
          positiveRef: 'scope1.CH2',
          negativeRef: 'scope1.GND',
          coupling: 'dc',
          current: true,
          measurement: { max: 1.0, min: -1.0, vpp: 2.0, mean: 0, frequency: 1000, period: 0.001, completeCycles: 5 },
        },
      ],
    })
    expect(recordTaskReadings(md03)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toContain('gain')
  })

  it('SD-01：完成准备和接线不跳过前两行空记录，且严禁跨行拼凑 6 项测点完成步骤（P2-01 / P2-04）', () => {
    const sd01 = Project.parse(load('content/projects/SD-01/project.json'))
    const dgMod = Module.parse(load('content/modules/mod-dig-gates/module.json'))
    const dgSubckt = readFileSync('content/modules/mod-dig-gates/module.cir', 'utf8')
    resetTask(sd01)
    expect(taskStore.getState().selectedRow).toBe(0)

    // P2-04：完成 prepare 后保持第 1 行（row 0）
    expect(completeCurrentTaskStep(sd01)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare'])
    expect(taskStore.getState().selectedRow).toBe(0)

    const mainWires: [string, string][] = [
      ['ins-dc-power.V5P', 'dg1.VCC'],
      ['ins-dc-power.V5N', 'dg1.GND'],
      ['dg1.K0', 'dg1.G_A'],
      ['dg1.K1', 'dg1.G_B'],
      ['dg1.Y_NAND', 'dg1.LED0'],
      ['dg1.Y_XOR', 'dg1.LED1'],
    ]
    const makeSd01Input = (probeJack?: string): AssembleInput => ({
      title: 'SD-01 real-entry test',
      modules: [{ instanceId: 'dg1', module: dgMod, subckt: dgSubckt }],
      instruments: [
        { instanceId: 'ins-dc-power', instrument: supply, settings: getInstrumentDefaults(supply) },
        { instanceId: 'ins-dc-voltmeter', instrument: vm, settings: { ...getInstrumentDefaults(vm), range: 'r20' } },
      ],
      wires: [
        ...mainWires,
        ...(probeJack
          ? ([
              ['ins-dc-voltmeter.POS', probeJack],
              ['ins-dc-voltmeter.NEG', 'dg1.GND'],
            ] as [string, string][])
          : []),
      ].map(([a, b]) => ({ a, b })),
      controlValues: {},
      analysis: [],
    })

    // P2-04：完成 wire 后仍保持第 1 行（row 0），不跳过前两行空记录
    runtime.powered = false
    runtime.input.mockReturnValue(makeSd01Input())
    expect(completeCurrentTaskStep(sd01)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire'])
    expect(taskStore.getState().selectedRow).toBe(0)

    const recordGate = (jack: string, value: number) => {
      const inp = makeSd01Input(jack)
      runtime.powered = true
      runtime.input.mockReturnValue(inp)
      runtime.snapshot.mockReturnValue({
        current: true,
        plan: buildMeasurementPlan(inp, true, `sd01-${jack}`),
        settings: { 'dg1.SW_K0': 0, 'dg1.SW_K1': 0 },
        readings: { 'ins-dc-voltmeter': { status: 'ok', value } },
      })
      return recordTaskReadings(sd01)
    }

    // 越界的真实电压留在表中，轮测必须回到该测点重新记录。
    expect(recordGate('dg1.Y_NAND', 0)).toBe(true)
    expect(taskStore.getState().selectedRow).toBe(0)
    expect(taskStore.getState().task.tables.gate_truth?.[0]?.u_nand).toBe(0)

    expect(selectTaskRow(sd01, 1)).toBe(true)
    expect(recordGate('dg1.Y_NOR', 3.4)).toBe(false)
    for (const [jack, val] of [
      ['dg1.Y_NOR', 3.4],
      ['dg1.Y_NOT', 3.4],
      ['dg1.Y_AND', 0.1],
      ['dg1.Y_OR', 0.1],
      ['dg1.Y_XOR', 0.1],
    ] as const) {
      expect(recordGate(jack, val)).toBe(true)
      expect(taskStore.getState().selectedRow).toBe(0)
    }
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire'])
    expect(completeCurrentTaskStep(sd01)).toBe(false)

    // 在原行重测合格的 NAND 电压后才进入下一工况。
    expect(recordGate('dg1.Y_NAND', 3.4)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire', 'state_00'])
    expect(taskStore.getState().task.tables.gate_truth?.[0]).toEqual({
      u_nand: 3.4,
      u_nor: 3.4,
      u_not: 3.4,
      u_and: 0.1,
      u_or: 0.1,
      u_xor: 0.1,
    })
    expect(taskStore.getState().selectedRow).toBe(1)
  })

  it('DG-05：正式配置通过 recordTaskReadings 写入当前选中的基尔霍夫表并推进步骤（P2-03）', () => {
    const dg05 = Project.parse(load('content/projects/DG-05/project.json'))
    resetTask(dg05)
    expect(taskStore.getState().selectedTable).toBe('kirchhoff')
    expect(completeCurrentTaskStep(dg05)).toBe(true)
    runtime.powered = false
    runtime.input.mockReturnValue(input(sourceWires))
    expect(completeCurrentTaskStep(dg05)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire'])

    const i1Input: AssembleInput = {
      title: 'DG-05 i1 real-entry test',
      modules: [{ instanceId: 'dc1', module, subckt }],
      instruments: [
        { instanceId: 'ins-dc-power', instrument: supply, settings: getInstrumentDefaults(supply) },
        { instanceId: 'ins-dc-ammeter', instrument: am, settings: { ...getInstrumentDefaults(am), range: 'r20m' } },
        { instanceId: 'ins-dc-voltmeter', instrument: vm, settings: { ...getInstrumentDefaults(vm), range: 'r20' } },
      ],
      wires: (
        [...sourceWires, ['ins-dc-ammeter.POS', 'dc1.KH_I1A'], ['ins-dc-ammeter.NEG', 'dc1.KH_I1B']] as [
          string,
          string,
        ][]
      ).map(([a, b]) => ({ a, b })),
      controlValues: {},
      analysis: [],
    }
    runtime.powered = true
    runtime.input.mockReturnValue(i1Input)
    runtime.snapshot.mockReturnValue({
      current: true,
      plan: buildMeasurementPlan(i1Input, true, 'dg05-i1'),
      readings: { 'ins-dc-ammeter': { status: 'ok', value: 0.00191 } },
    })
    expect(recordTaskReadings(dg05)).toBe(true)
    expect(taskStore.getState().task.tables.kirchhoff?.[0]?.i1).toBe(0.00191)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire', 'i1'])
  })

  it('校验不达标时在引导模式精准定位偏离参数并提供跳转目标，在自主模式严格不泄露目标参数与期望上下限（WIR-08）', () => {
    const fg = Instrument.parse(load('content/instruments/ins-func-gen/instrument.json'))
    const diagnosed = Project.parse({
      ...measuredProject('u'),
      allowedInstruments: ['ins-func-gen'],
      steps: [
        {
          id: 'measure',
          text: '积分验证',
          expects: [{ measurePoint: 'u', min: 3.6, max: 5.4 }],
          settings: {
            'ins-dc-power.ch1_v': 12,
            'ins-func-gen.ch1_wave': 'square',
            'ins-func-gen.ch1_freq': 1000,
            'ins-func-gen.ch1_amp': 4,
          },
        },
      ],
    })
    resetTask(diagnosed)
    const wrongInput: AssembleInput = {
      ...input(allWires),
      instruments: [
        ...input(allWires).instruments,
        { instanceId: 'generator1', instrument: fg, settings: getInstrumentDefaults(fg) },
      ],
    }
    runtime.powered = true
    runtime.input.mockReturnValue(wrongInput)
    runtime.snapshot.mockReturnValue(snapshot(allWires, 1.44))

    // 1. 引导模式：参数不符时优先精准指出直流电源与信号发生器偏差项，并带可跳转 settingGroups
    expect(recordTaskReadings(diagnosed)).toBe(true)
    expect(taskStore.getState().diagnostic?.kind).toBe('setting-mismatch')
    expect(taskStore.getState().diagnostic?.settingGroups?.map((g) => g.key)).toEqual([
      'instrument:ins-dc-power',
      'instrument:generator1:CH1',
    ])
    expect(taskStore.getState().notice).toContain('1.44 V')
    expect(taskStore.getState().notice).toContain('方波')
    expect(taskStore.getState().notice).toContain('4 Vpp')

    // 2. 自主模式（WIR-08）：同一读数不达标，严禁泄露目标参数（方波/4 Vpp/12 V）与期望范围（3.6 V ~ 5.4 V）
    setTaskGuideMode('free')
    expect(recordTaskReadings(diagnosed)).toBe(true)
    expect(taskStore.getState().diagnostic).toBeNull()
    expect(taskStore.getState().notice).toContain('1.44 V')
    expect(taskStore.getState().notice).not.toContain('方波')
    expect(taskStore.getState().notice).not.toContain('4 Vpp')
    expect(taskStore.getState().notice).not.toContain('3.6 V')
    expect(taskStore.getState().notice).not.toContain('5.4 V')
  })

  it('SD-20：完成第 1 行并保存恢复存档后，第二阶段 mr_check 锁定写入第 2 行且绝不覆盖第 1 行', () => {
    const sd20 = Project.parse(load('content/projects/SD-20/project.json'))
    const secModuleId = sd20.modules[0]?.moduleId ?? ''
    const modSec = Module.parse(load(`content/modules/${secModuleId}/module.json`))
    const cirSec = readFileSync(`content/modules/${secModuleId}/module.cir`, 'utf8')
    const scope = Instrument.parse(load('content/instruments/ins-oscilloscope/instrument.json'))
    const scopeSettings = { ...getInstrumentDefaults(scope), tdiv: 0.5 }
    const baseWires = sd20.reference.nets.flatMap((net, netIdx) =>
      net.slice(1).map((target, idx) => ({ id: `n${netIdx}_${idx}`, a: net[0] as string, b: target, color: 'black' })),
    )
    const makeInput = (ch1Target: string): AssembleInput => ({
      title: 'sd20-save-restore',
      modules: [{ instanceId: 'sec1', module: modSec, subckt: cirSec }],
      instruments: [
        { instanceId: 'ins-dc-power', instrument: supply, settings: getInstrumentDefaults(supply) },
        { instanceId: 'scope1', instrument: scope, settings: scopeSettings },
      ],
      wires: [
        ...baseWires,
        { id: 'sc1', a: 'scope1.CH1', b: ch1Target, color: 'red' },
        { id: 'sc2', a: 'scope1.CH2', b: 'sec1.FF_Q', color: 'blue' },
        { id: 'scg', a: 'scope1.GND', b: 'sec1.GND', color: 'black' },
      ],
      controlValues: { 'sec1.SW_MR': 0 },
      analysis: [],
    })
    const wf = (channelId: string, positiveRef: string, frequency: number) => ({
      instanceId: 'scope1',
      channelId,
      positiveRef,
      negativeRef: 'scope1.GND',
      coupling: 'dc' as const,
      current: true,
      measurement: { min: 0, max: 5, vpp: 5, mean: 2.5, period: 1 / frequency, frequency, completeCycles: 4 },
    })

    resetTask(sd20)
    expect(completeCurrentTaskStep(sd20)).toBe(true) // prepare
    const stage1Input = makeInput('sec1.C4060_Q14')
    runtime.powered = false
    runtime.input.mockReturnValue(stage1Input)
    expect(completeCurrentTaskStep(sd20)).toBe(true) // wire

    // 阶段 1：记录 Q14 (2 Hz) 与 1 Hz 至第 1 行
    runtime.powered = true
    runtime.snapshot.mockReturnValue({
      current: true,
      plan: buildMeasurementPlan(stage1Input, true, 'sd20-s1'),
      readings: {},
      waveforms: [wf('CH1', 'scope1.CH1', 2.0), wf('CH2', 'scope1.CH2', 1.0)],
    })
    expect(recordTaskReadings(sd20)).toBe(true)
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire', 'verify_chain'])
    expect(taskStore.getState().task.tables.sec_test?.[0]).toEqual({ f_q12: null, f_q14: 2, f_1hz: 1 })
    expect(taskStore.getState().task.tables.sec_test?.[1]).toEqual({ f_q12: null, f_q14: null, f_1hz: null })

    // 模拟保存并恢复存档
    const savedState = taskStore.getState()
    restoreTaskFromSave(sd20, {
      schemaVersion: SAVE_SCHEMA_VERSION,
      projectId: sd20.id,
      updatedAt: '2026-12-05T00:00:00.000Z',
      circuit: { placedInstruments: [], wires: [], controlValues: { 'sec1.SW_MR': 0 } },
      completedSteps: [...savedState.task.completedSteps],
      verifiedRows: structuredClone(savedState.task.verifiedRows),
      cellCaptures: structuredClone(savedState.captures),
      sequentialReadings: {},
      tables: structuredClone(savedState.task.tables),
      answers: {},
      guideMode: 'guided',
    })
    // 恢复后应自动定位到第 2 行（索引 1）
    expect(taskStore.getState().selectedRow).toBe(1)

    const stage2Input = makeInput('sec1.C4060_Q12')
    runtime.input.mockReturnValue(stage2Input)
    runtime.snapshot.mockReturnValue({
      current: true,
      plan: buildMeasurementPlan(stage2Input, true, 'sd20-s2'),
      readings: {},
      waveforms: [wf('CH1', 'scope1.CH1', 8.0), wf('CH2', 'scope1.CH2', 1.01)],
    })

    // 即使手动切回第 1 行再点“记录当前读数”，也不允许覆写第 1 行或提前完成步骤
    selectTaskRow(sd20, 0)
    expect(recordTaskReadings(sd20)).toBe(false)
    expect(taskStore.getState().selectedRow).toBe(1)
    expect(taskStore.getState().task.tables.sec_test?.[0]).toEqual({ f_q12: null, f_q14: 2, f_1hz: 1 })
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire', 'verify_chain'])

    // 正确写入第 2 行并完成 mr_check，第 1 行读数完整保留
    expect(recordTaskReadings(sd20)).toBe(true)
    expect(taskStore.getState().task.tables.sec_test?.[0]).toEqual({ f_q12: null, f_q14: 2, f_1hz: 1 })
    expect(taskStore.getState().task.tables.sec_test?.[1]).toEqual({ f_q12: 8, f_q14: null, f_1hz: 1.01 })
    expect(taskStore.getState().task.completedSteps).toEqual(['prepare', 'wire', 'verify_chain', 'mr_check'])
  })
})
