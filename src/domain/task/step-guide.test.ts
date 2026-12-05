import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Instrument, Module, Project } from '../../shared/schema/index.ts'
import {
  activeInstrumentDefinition,
  getInstrumentDefaults,
  isMeasurementInstrument,
  resolveInstrument,
} from '../instruments/index.ts'
import { type CheckInput, checkMeasurePoints, checkTopology, checkWiring, detectDanger } from '../wiring-check/index.ts'
import { createTaskState, currentTaskStep, requiredMeasurements, scopedReference } from './progress.ts'
import {
  buildDiagnosticHighlight,
  deriveQuickTargetHints,
  deriveStepGuide,
  measurePointLabelMap,
  scopedManualCheckReference,
} from './step-guide.ts'

function loadJson(path: string) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

const instrumentCatalog: Instrument[] = readdirSync('content/instruments')
  .sort()
  .flatMap((dir) => {
    const file = join('content/instruments', dir, 'instrument.json')
    try {
      return [Instrument.parse(loadJson(file))]
    } catch {
      return []
    }
  })

const moduleCatalog = new Map<string, Module>(
  readdirSync('content/modules')
    .sort()
    .flatMap((dir) => {
      const file = join('content/modules', dir, 'module.json')
      try {
        const parsed = Module.parse(loadJson(file))
        return [[parsed.id, parsed] as const]
      } catch {
        return []
      }
    }),
)

const allProjects: Project[] = readdirSync('content/projects')
  .sort()
  .flatMap((dir) => {
    const file = join('content/projects', dir, 'project.json')
    try {
      return [Project.parse(loadJson(file))]
    } catch {
      return []
    }
  })

const fixedInstruments = instrumentCatalog
  .filter((ins) => ins.mounting === 'fixed')
  .map((instrument) => ({ instanceId: instrument.id, instrument }))

const DESKTOP_PREFIX: Record<string, string> = {
  'ins-func-gen': 'generator',
  'ins-oscilloscope': 'scope',
  'ins-multimeter': 'multimeter',
  'ins-ac-millivoltmeter': 'millivolt',
  'ins-galvanometer': 'galv',
}

function makeCheckInput(
  project: Project,
  placedDesktopIds: readonly string[],
  wires: { id?: string; a: string; b: string }[],
): CheckInput {
  const desktop = placedDesktopIds.flatMap((id) => {
    const instrument = instrumentCatalog.find((entry) => entry.id === id)
    if (!instrument) return []
    const prefix = DESKTOP_PREFIX[id] ?? id
    return [{ instanceId: `${prefix}1`, instrument }]
  })
  return {
    modules: project.modules.map(({ instanceId, moduleId }) => {
      const module = moduleCatalog.get(moduleId)
      if (!module) throw new Error(`Missing module ${moduleId}`)
      return { instanceId, module }
    }),
    instruments: [...fixedInstruments, ...desktop],
    wires,
  }
}

describe('step-guide 语义化引导与真机实测 Bug 回归', () => {
  const findProject = (id: string) => {
    const found = allProjects.find((p) => p.id === id)
    if (!found) throw new Error(`Missing project ${id}`)
    return found
  }

  it('DG-14：测量点不画成导线虚线，放上函数信号发生器后 4 根主线全部出现，短接电容两端给出专属拆线提示', () => {
    const project = findProject('DG-14')
    const state = { ...createTaskState(project), completedSteps: ['prepare'] }

    // 1. 未放任何台式表时：应明确提示待上台的信号发生器与交流毫伏表，并给出 2 根已上台导线 + 2 根阻塞导线
    const emptyInput = makeCheckInput(project, [], [])
    const guideBefore = deriveStepGuide({
      project,
      taskState: state,
      checkInput: emptyInput,
      instrumentCatalog,
      powered: false,
    })
    expect(guideBefore.instruments.map((i) => i.instrumentId)).toEqual(
      expect.arrayContaining(['ins-func-gen', 'ins-ac-millivoltmeter']),
    )
    expect(guideBefore.wires.total).toBe(4)
    expect(guideBefore.wires.missing.length).toBe(2)
    expect(guideBefore.wires.blocked.length).toBe(2)
    const ucBefore = guideBefore.measurements.find((m) => m.measurePointIds.includes('u_c'))
    expect(ucBefore).toBeDefined()
    expect(ucBefore?.status).toBe('need-instrument')
    // 绝不在电容两端画导线虚线
    expect(ucBefore?.highlight.guidePair).toBeUndefined()
    expect(ucBefore?.highlight.kind).toBe('measure-voltage')
    expect(ucBefore?.probeGuides).toEqual([])
    expect(ucBefore?.endpointBadges.map((b) => b.jackRef)).toEqual(['rlc1.CS_1', 'rlc1.CS_2'])

    // 2. 放上函数信号发生器 + 交流毫伏表后：4 根主电路线全部映射到 generator1，测点给出从毫伏表出发的两条独立接表点线
    const placedInput = makeCheckInput(project, ['ins-func-gen', 'ins-ac-millivoltmeter'], [])
    const guidePlaced = deriveStepGuide({
      project,
      taskState: state,
      checkInput: placedInput,
      instrumentCatalog,
      powered: false,
    })
    expect(guidePlaced.wires.total).toBe(4)
    expect(guidePlaced.wires.missing.length).toBe(4)
    expect(guidePlaced.wires.blocked.length).toBe(0)
    expect(guidePlaced.wires.missing.some((w) => w.a === 'generator1.CH1' || w.b === 'generator1.CH1')).toBe(true)

    const ucPlaced = guidePlaced.measurements.find((m) => m.measurePointIds.includes('u_c'))
    expect(ucPlaced).toBeDefined()
    if (!ucPlaced) return
    expect(ucPlaced.highlight.guidePair).toBeUndefined()
    expect(ucPlaced.probeGuides).toEqual([
      expect.objectContaining({ meterJack: 'millivolt1.CH1', targetJack: 'rlc1.CS_1' }),
      expect.objectContaining({ meterJack: 'millivolt1.GND', targetJack: 'rlc1.CS_2' }),
    ])

    // 3. 照着误操作用普通导线短接电容两端 CS_1–CS_2：识别为 shorted-by-wire 并给出明确拆线改表文案
    const circuitWires = guidePlaced.wires.missing.map((w) => ({ a: w.a, b: w.b }))
    const shortedInput = makeCheckInput(
      project,
      ['ins-func-gen', 'ins-ac-millivoltmeter'],
      [...circuitWires, { a: 'rlc1.CS_1', b: 'rlc1.CS_2' }],
    )
    const guideShorted = deriveStepGuide({
      project,
      taskState: state,
      checkInput: shortedInput,
      instrumentCatalog,
      powered: false,
    })
    expect(guideShorted.measurements[0]?.status).toBe('shorted-by-wire')
    expect(guideShorted.measurements[0]?.highlight.kind).toBe('wire-remove')
    expect(guideShorted.wires.extra[0]?.isMeasureShort).toBe(true)

    const report = checkWiring(shortedInput, scopedReference(project, project.steps[1]), {
      measurePointLabels: measurePointLabelMap(project, shortedInput),
    })
    expect(report.issues.some((i) => i.code === 'extra-connection' && i.message.includes('电容电压 U_C'))).toBe(true)
    expect(report.issues.some((i) => i.code === 'measure-missing' && i.message.includes('拆除短接导线'))).toBe(true)
    for (const issue of report.issues) {
      expect(issue.message).not.toContain('u_c')
      const hl = buildDiagnosticHighlight(issue, guideShorted)
      expect(hl.guidePair).toBeUndefined()
    }

    // 4. 快捷落点提示：点 CS_1 时推荐毫伏表 CH1，并把 CS_2 标为避坑短接提示
    const quick = deriveQuickTargetHints(guidePlaced, 'rlc1.CS_1', placedInput)
    expect(quick.recommended).toEqual(
      expect.arrayContaining([expect.objectContaining({ jackRef: 'millivolt1.CH1', kind: 'measure' })]),
    )
    expect(quick.avoid).toEqual(expect.arrayContaining([expect.objectContaining({ jackRef: 'rlc1.CS_2' })]))

    // 5. 谐振峰值步（peak，expect max = 2.35 V）：交流毫伏表留在默认 1 V 档时必须预警调大至 3 V，切至 3 V 后解除
    const peakState = { ...createTaskState(project), completedSteps: ['prepare', 'wire'] }
    const mv = instrumentCatalog.find((entry) => entry.id === 'ins-ac-millivoltmeter')
    if (!mv) throw new Error('Missing ins-ac-millivoltmeter')
    const peakWires = [
      ...circuitWires,
      { id: 'mv1', a: 'millivolt1.CH1', b: 'rlc1.CS_1' },
      { id: 'mv2', a: 'millivolt1.GND', b: 'rlc1.CS_2' },
    ]
    const peakInput = makeCheckInput(project, ['ins-func-gen', 'ins-ac-millivoltmeter'], peakWires)
    const peakDefaultGuide = deriveStepGuide({
      project,
      taskState: peakState,
      checkInput: peakInput,
      instrumentCatalog,
      powered: false,
      instrumentSettings: { millivolt1: getInstrumentDefaults(mv) },
    })
    expect(peakDefaultGuide.action.kind).toBe('adjust-instrument')
    expect(peakDefaultGuide.settingIssues[0]?.message).toContain('3 V')

    const fg = instrumentCatalog.find((entry) => entry.id === 'ins-func-gen')
    if (!fg) throw new Error('Missing ins-func-gen')
    const peak3VGuide = deriveStepGuide({
      project,
      taskState: peakState,
      checkInput: peakInput,
      instrumentCatalog,
      powered: false,
      instrumentSettings: {
        millivolt1: { ...getInstrumentDefaults(mv), range: 'r3v' },
        generator1: getInstrumentDefaults(fg),
      },
    })
    expect(peak3VGuide.settingIssues).toEqual([])
    // 量程就绪后，继续引导将函数信号发生器频率从默认 1 kHz 调至谐振点 5033 Hz
    expect(peak3VGuide.action.kind).toBe('adjust-instrument')
    expect(peak3VGuide.action.settingGroup?.instanceId).toBe('generator1')
    expect(peak3VGuide.action.settingGroup?.diffs.map((d) => d.key)).toEqual(['ch1_freq'])

    const peakReadyGuide = deriveStepGuide({
      project,
      taskState: peakState,
      checkInput: peakInput,
      instrumentCatalog,
      powered: false,
      instrumentSettings: {
        millivolt1: { ...getInstrumentDefaults(mv), range: 'r3v' },
        generator1: { ...getInstrumentDefaults(fg), ch1_wave: 0, ch1_freq: 5033, ch1_amp: 2, ch1_offset: 0 },
      },
    })
    expect(peakReadyGuide.targetSettingIssues).toEqual([])
    expect(peakReadyGuide.action.kind).toBe('power-on')
  })

  it('MD-14：引导模式在接线并上电后逐步提示调节 ±12 V 电源与信号发生器参数（不断电热调），第 3 步摘要完整无截断', () => {
    const project = findProject('MD-14')
    const dcIns = instrumentCatalog.find((e) => e.id === 'ins-dc-power')
    const fgIns = instrumentCatalog.find((e) => e.id === 'ins-func-gen')
    const scopeIns = instrumentCatalog.find((e) => e.id === 'ins-oscilloscope')
    if (!dcIns || !fgIns || !scopeIns) throw new Error('Missing instruments for MD-14')

    // 1. 第 2 步（integrator）：接好主电路与示波器 CH1/CH2 并已上电，但电源 CH1 仍在默认 6 V、信号源仍在默认正弦 1 kHz 2 Vpp
    const s2State = { ...createTaskState(project), completedSteps: ['prepare'] }
    const s2Wires = [
      { id: 'w1', a: 'ins-dc-power.CH1P', b: 'oa1.OA_VP' },
      { id: 'w2', a: 'ins-dc-power.CH1N', b: 'ins-dc-power.CH2P' },
      { id: 'w3', a: 'ins-dc-power.CH1N', b: 'oa1.OA_GND1' },
      { id: 'w4', a: 'oa1.OA_GND1', b: 'oa1.OA_GND2' },
      { id: 'w5', a: 'oa1.OA_GND2', b: 'oa1.OA1_PIN' },
      { id: 'w6', a: 'oa1.OA_GND2', b: 'generator1.GND' },
      { id: 'w7', a: 'ins-dc-power.CH2N', b: 'oa1.OA_VM' },
      { id: 'w8', a: 'generator1.CH1', b: 'oa1.OA1_IN1' },
      { id: 'w9', a: 'oa1.OA1_SUM', b: 'oa1.OA1_C1' },
      { id: 'w10', a: 'oa1.OA1_C2', b: 'oa1.OA1_OUT' },
      { id: 'w11', a: 'scope1.CH1', b: 'generator1.CH1' },
      { id: 'w12', a: 'scope1.CH2', b: 'oa1.OA1_OUT' },
      { id: 'w13', a: 'scope1.GND', b: 'oa1.OA_GND1' },
    ]
    const s2Input = makeCheckInput(project, ['ins-func-gen', 'ins-oscilloscope'], s2Wires)

    const g1 = deriveStepGuide({
      project,
      taskState: s2State,
      checkInput: s2Input,
      instrumentCatalog,
      powered: true,
      instrumentSettings: {
        'ins-dc-power': getInstrumentDefaults(dcIns),
        generator1: getInstrumentDefaults(fgIns),
        scope1: getInstrumentDefaults(scopeIns),
      },
    })
    // 已上电调参数绝不要求先断电
    expect(g1.action.kind).toBe('adjust-instrument')
    expect(g1.action.settingGroup?.instanceId).toBe('ins-dc-power')
    expect(g1.action.settingGroup?.diffs.map((d) => [d.key, d.currentText, d.targetText])).toEqual([
      ['ch1_v', '6 V', '12 V'],
    ])

    // 调好 CH1 = 12 V 后，下一步直接指向信号发生器 CH1：方波、4 Vpp
    const g2 = deriveStepGuide({
      project,
      taskState: s2State,
      checkInput: s2Input,
      instrumentCatalog,
      powered: true,
      instrumentSettings: {
        'ins-dc-power': { ...getInstrumentDefaults(dcIns), ch1_v: 12, ch2_v: 12 },
        generator1: getInstrumentDefaults(fgIns),
        scope1: getInstrumentDefaults(scopeIns),
      },
    })
    expect(g2.action.kind).toBe('adjust-instrument')
    expect(g2.action.settingGroup?.instanceId).toBe('generator1')
    expect(g2.action.settingGroup?.channelIndex).toBe(0)
    expect(g2.action.settingGroup?.diffs.map((d) => [d.key, d.currentText, d.targetText])).toEqual([
      ['ch1_wave', '正弦波', '方波'],
      ['ch1_amp', '2 Vpp', '4 Vpp'],
    ])

    // 调准信号源为 1 kHz 4 Vpp 方波后，立即进入记录读数
    const g3 = deriveStepGuide({
      project,
      taskState: s2State,
      checkInput: s2Input,
      instrumentCatalog,
      powered: true,
      instrumentSettings: {
        'ins-dc-power': { ...getInstrumentDefaults(dcIns), ch1_v: 12, ch2_v: 12 },
        generator1: { ...getInstrumentDefaults(fgIns), ch1_wave: 1, ch1_freq: 1000, ch1_amp: 4, ch1_offset: 0 },
        scope1: getInstrumentDefaults(scopeIns),
      },
    })
    expect(g3.action.kind).toBe('record-reading')

    // 2. 第 3 步（differentiator）：摘要完整展示 500 Hz 4 Vpp 三角波且绝无残缺括号，上电后引导从方波 1 kHz 切换为三角波 500 Hz
    const s3State = { ...createTaskState(project), completedSteps: ['prepare', 'integrator'] }
    const s3Wires = [
      { id: 'w1', a: 'ins-dc-power.CH1P', b: 'oa1.OA_VP' },
      { id: 'w2', a: 'ins-dc-power.CH1N', b: 'ins-dc-power.CH2P' },
      { id: 'w3', a: 'ins-dc-power.CH1N', b: 'oa1.OA_GND1' },
      { id: 'w4', a: 'oa1.OA_GND1', b: 'oa1.OA_GND2' },
      { id: 'w5', a: 'oa1.OA_GND2', b: 'oa1.OA1_PIN' },
      { id: 'w6', a: 'oa1.OA_GND2', b: 'generator1.GND' },
      { id: 'w7', a: 'ins-dc-power.CH2N', b: 'oa1.OA_VM' },
      { id: 'w8', a: 'generator1.CH1', b: 'oa1.OA1_C1' },
      { id: 'w9', a: 'oa1.OA1_C2', b: 'oa1.OA1_SUM' },
      { id: 'w10', a: 'oa1.OA1_FB', b: 'oa1.OA1_OUT' },
      { id: 'w11', a: 'scope1.CH1', b: 'generator1.CH1' },
      { id: 'w12', a: 'scope1.CH2', b: 'oa1.OA1_OUT' },
      { id: 'w13', a: 'scope1.GND', b: 'oa1.OA_GND1' },
    ]
    const s3Input = makeCheckInput(project, ['ins-func-gen', 'ins-oscilloscope'], s3Wires)
    const g4 = deriveStepGuide({
      project,
      taskState: s3State,
      checkInput: s3Input,
      instrumentCatalog,
      powered: true,
      instrumentSettings: {
        'ins-dc-power': { ...getInstrumentDefaults(dcIns), ch1_v: 12, ch2_v: 12 },
        generator1: { ...getInstrumentDefaults(fgIns), ch1_wave: 1, ch1_freq: 1000, ch1_amp: 4, ch1_offset: 0 },
        scope1: getInstrumentDefaults(scopeIns),
      },
    })
    expect(g4.paramReminder).toContain('三角波')
    expect(g4.paramReminder).toContain('500 Hz')
    expect(g4.paramReminder).toContain('4 Vpp')
    expect(g4.paramReminder).not.toContain('）：')
    expect(g4.action.kind).toBe('adjust-instrument')
    expect(g4.action.settingGroup?.diffs.map((d) => [d.key, d.currentText, d.targetText])).toEqual([
      ['ch1_wave', '方波', '三角波'],
      ['ch1_freq', '1 kHz', '500 Hz'],
    ])
  })

  it('DG-05：电流插座 I1 提示串入毫安表，换步至 I2 / U_FA 时自动识别旧表线并先拆再接', () => {
    const project = findProject('DG-05')
    const state = { ...createTaskState(project), completedSteps: ['prepare', 'wire'] }
    const supplyWires = [
      { id: 's1', a: 'ins-dc-power.CH1P', b: 'dc1.KH_U1P' },
      { id: 's2', a: 'ins-dc-power.CH1N', b: 'dc1.KH_U1N' },
      { id: 's3', a: 'ins-dc-power.CH2P', b: 'dc1.KH_U2P' },
      { id: 's4', a: 'ins-dc-power.CH2N', b: 'dc1.KH_U2N' },
    ]
    const input = makeCheckInput(project, [], supplyWires)
    const guide = deriveStepGuide({ project, taskState: state, checkInput: input, instrumentCatalog, powered: false })
    const i1 = guide.measurements[0]
    expect(i1).toBeDefined()
    if (!i1) return
    expect(i1.kind).toBe('current')
    expect(i1.highlight.kind).toBe('measure-current')
    expect(i1.highlight.guidePair).toBeUndefined()
    expect(i1.probeGuides).toEqual([
      expect.objectContaining({ meterJack: 'ins-dc-ammeter.POS', targetJack: 'dc1.KH_I1A' }),
      expect.objectContaining({ meterJack: 'ins-dc-ammeter.NEG', targetJack: 'dc1.KH_I1B' }),
    ])

    // 误用导线短接 KH_I1A ↔ KH_I1B
    const shortedInput = makeCheckInput(project, [], [...supplyWires, { id: 'bad', a: 'dc1.KH_I1A', b: 'dc1.KH_I1B' }])
    const shortedGuide = deriveStepGuide({
      project,
      taskState: state,
      checkInput: shortedInput,
      instrumentCatalog,
      powered: false,
    })
    expect(shortedGuide.measurements[0]?.status).toBe('shorted-by-wire')
    const report = checkWiring(shortedInput, scopedReference(project, project.steps[2]), {
      measurePointLabels: measurePointLabelMap(project, shortedInput),
    })
    expect(report.issues.some((i) => i.code === 'measure-missing' && i.message.includes('拆除短接导线'))).toBe(true)

    // 按 probeGuides 正确串入毫安表 -> connected 且检查通过
    const i1Wires = [
      ...supplyWires,
      { id: 'am1', a: 'ins-dc-ammeter.POS', b: 'dc1.KH_I1A' },
      { id: 'am2', a: 'ins-dc-ammeter.NEG', b: 'dc1.KH_I1B' },
    ]
    const okInput = makeCheckInput(project, [], i1Wires)
    const okGuide = deriveStepGuide({
      project,
      taskState: state,
      checkInput: okInput,
      instrumentCatalog,
      powered: false,
    })
    expect(okGuide.measurements[0]?.status).toBe('connected')
    expect(checkWiring(okInput, scopedReference(project, project.steps[2])).issues).toEqual([])

    // 推进到 i2 且旧表线仍插在 I1 上：必须先引导拆除 am1/am2，绝不直接叠加短接
    const i2State = { ...createTaskState(project), completedSteps: ['prepare', 'wire', 'i1'] }
    const i2Guide = deriveStepGuide({
      project,
      taskState: i2State,
      checkInput: okInput,
      instrumentCatalog,
      powered: false,
    })
    expect(i2Guide.action.kind).toBe('remove-wire')
    expect(i2Guide.action.wireId).toBe('am1')
    expect(i2Guide.wires.extra.filter((e) => e.isStaleMeterLead)).toHaveLength(2)

    // 推进到 u-fa（电压步）且电流表仍插在 I3 上：自动提示拆除旧电流表线以恢复常闭插座
    const ufaState = { ...createTaskState(project), completedSteps: ['prepare', 'wire', 'i1', 'i2', 'i3'] }
    const i3Input = makeCheckInput(
      project,
      [],
      [
        ...supplyWires,
        { id: 'am3a', a: 'ins-dc-ammeter.POS', b: 'dc1.KH_I3A' },
        { id: 'am3b', a: 'ins-dc-ammeter.NEG', b: 'dc1.KH_I3B' },
      ],
    )
    const ufaGuide = deriveStepGuide({
      project,
      taskState: ufaState,
      checkInput: i3Input,
      instrumentCatalog,
      powered: false,
    })
    expect(ufaGuide.action.kind).toBe('remove-wire')
    expect(ufaGuide.action.wireId).toBe('am3a')
  })

  it('SD-01：单步多测点分时轮测绝不将多个逻辑门输出短接到同一电压表正端，记录后自动移交下一测点', () => {
    const project = findProject('SD-01')
    const state = { ...createTaskState(project), completedSteps: ['prepare', 'wire'] }
    const baseWires = project.reference.nets.flatMap((net, ni) =>
      net.slice(1).map((b, bi) => ({ id: `b${ni}_${bi}`, a: net[0] as string, b })),
    )
    const guide0 = deriveStepGuide({
      project,
      taskState: state,
      checkInput: makeCheckInput(project, [], baseWires),
      instrumentCatalog,
      powered: false,
    })
    // 只有第 1 个测点处于 active（todo），其余 5 个处于分时轮测排队（queued），绝不共用电压表正端
    const active0 = guide0.measurements.filter((m) => !m.deferred)
    const queued0 = guide0.measurements.filter((m) => m.deferred)
    expect(active0).toHaveLength(1)
    expect(queued0).toHaveLength(5)
    expect(guide0.action.kind).toBe('connect-probe')

    // 接通第 1 项并标记已真实采数：立即移交电压表给第 2 项并提示先拔旧正端表线
    const firstActive = active0[0]
    if (!firstActive) throw new Error('Expected active measurement')
    const firstProbeWires = firstActive.probeGuides.map((p, idx) => ({
      id: `p${idx}`,
      a: p.meterJack,
      b: p.targetJack,
    }))
    const guide1 = deriveStepGuide({
      project,
      taskState: state,
      checkInput: makeCheckInput(project, [], [...baseWires, ...firstProbeWires]),
      instrumentCatalog,
      powered: false,
      capturedMeasurePoints: new Set(firstActive.measurePointIds),
    })
    expect(guide1.measurements[0]?.status).toBe('captured')
    expect(guide1.measurements[1]?.deferred).toBe(false)
    expect(guide1.action.kind).toBe('remove-wire')
    expect(guide1.action.wireId).toBe('p0')
  })

  it('DG-12：功率表 P/Q/cosφ 三个测点合并为一条四端接表指引，包含完整电压端与电流端', () => {
    const project = findProject('DG-12')
    const state = { ...createTaskState(project), completedSteps: ['prepare', 'wire'] }
    const input = makeCheckInput(project, [], [])
    const guide = deriveStepGuide({ project, taskState: state, checkInput: input, instrumentCatalog, powered: false })
    const powerItems = guide.measurements.filter((m) => m.kind === 'power')
    expect(powerItems).toHaveLength(1)
    expect(powerItems[0]?.measurePointIds).toEqual(['p_active', 'q_reactive', 'pf'])
    expect(powerItems[0]?.probeGuides).toHaveLength(4)
    expect(powerItems[0]?.targetJacks).toEqual(['ac1.LOAD_IN', 'ac1.AC_N', 'ac1.I_TOT_A', 'ac1.I_TOT_B'])
    expect(powerItems[0]?.highlight.guidePair).toBeUndefined()
  })

  it('MD-03：commonNets 不产生多余地线提示；失真步 VCE 差分测点分配 CH1/CH2 且不把发射极 E 接示波器 GND', () => {
    const project = findProject('MD-03')
    const wireState = { ...createTaskState(project), completedSteps: ['prepare'] }
    const wireInput = makeCheckInput(project, ['ins-func-gen', 'ins-oscilloscope'], [])
    const wireGuide = deriveStepGuide({
      project,
      taskState: wireState,
      checkInput: wireInput,
      instrumentCatalog,
      powered: false,
    })
    // AMP_GND1 与 AMP_GND2 为板内公共地，不应提示 AMP_GND1 -> AMP_GND2
    expect(wireGuide.wires.missing.some((w) => w.a.includes('AMP_GND') && w.b.includes('AMP_GND'))).toBe(false)

    // 推进到 cutoff 步骤：VCE = C - E 应识别为差分探头，绝不建议把 scope1.GND 接到 amp1.AMP_UE
    const cutoffIdx = project.steps.findIndex((s) => s.id === 'cutoff')
    const cutoffState = {
      ...createTaskState(project),
      completedSteps: project.steps.slice(0, cutoffIdx).map((s) => s.id),
    }
    const cutoffGuide = deriveStepGuide({
      project,
      taskState: cutoffState,
      checkInput: wireInput,
      instrumentCatalog,
      powered: false,
    })
    const vceItem = cutoffGuide.measurements.find((m) => m.measurePointIds.includes('vce_min'))
    expect(vceItem).toBeDefined()
    if (!vceItem) return
    expect(vceItem.differential).toBe(true)
    expect(vceItem.probeGuides.some((p) => p.meterJack === 'scope1.GND' && p.targetJack === 'amp1.AMP_UE')).toBe(false)
    expect(vceItem.probeGuides).toEqual([
      expect.objectContaining({ meterJack: 'scope1.CH1', targetJack: 'amp1.AMP_UC' }),
      expect.objectContaining({ meterJack: 'scope1.CH2', targetJack: 'amp1.AMP_UE' }),
    ])
  })

  it('全量 61 项目 × 324 步骤一致性门禁：按引导接线 100% 通过拓扑与测点检查，零测点画导线，零内部 ID 裸露', () => {
    expect(allProjects).toHaveLength(61)
    let checkedSteps = 0
    let checkedMeasureGroups = 0

    for (const project of allProjects) {
      const completed: string[] = []
      for (const step of project.steps) {
        checkedSteps++
        // 步骤文案不应直接露出 ins-* / SLOT_* / mod-* 等内部标识
        expect(step.text, `${project.id}:${step.id} step.text raw ID`).not.toMatch(/ins-[a-z-]+|SLOT_|mod-[a-z-]+/)

        const taskState = { ...createTaskState(project), completedSteps: [...completed] }
        const ref = scopedReference(project, step)

        // 先以仅固定表的状态跑一次，拿到本步推荐的台式表，再把它们全部上台
        const initialInput = makeCheckInput(project, [], [])
        const initialGuide = deriveStepGuide({
          project,
          taskState,
          checkInput: initialInput,
          instrumentCatalog,
          powered: false,
        })
        const desktopToPlace = [
          ...new Set([...initialGuide.instruments.map((i) => i.instrumentId), ...project.allowedInstruments]),
        ]

        // 迭代按导引连接主电路导线
        const circuitWires: { a: string; b: string }[] = []
        let safetyIter = 0
        while (safetyIter++ < 60) {
          const curInput = makeCheckInput(project, desktopToPlace, circuitWires)
          const g = deriveStepGuide({
            project,
            taskState,
            checkInput: curInput,
            instrumentCatalog,
            powered: false,
          })
          // 无论哪一步，任何测点条目绝不能带 guidePair（防止 3D 画成导线虚线）
          for (const m of g.measurements) {
            expect(m.highlight.guidePair, `${project.id}:${step.id}:${m.key} must not set guidePair`).toBeUndefined()
            expect(m.title, `${project.id}:${step.id}:${m.key} title leak`).not.toMatch(/ins-[a-z-]+|SLOT_|mod-/)
          }
          const next = g.wires.missing[0]
          if (!g.wires.show || !next) break
          circuitWires.push({ a: next.a, b: next.b })
        }

        // 若本步展示主电路接线，则按引导接完后绝不能有 extra-connection；若无外部串入支路，checkTopology 直接 0 报错
        const afterCircuitInput = makeCheckInput(project, desktopToPlace, circuitWires)
        const afterCircuitGuide = deriveStepGuide({
          project,
          taskState,
          checkInput: afterCircuitInput,
          instrumentCatalog,
          powered: false,
        })
        if (afterCircuitGuide.wires.show) {
          expect(afterCircuitGuide.wires.blocked, `${project.id}:${step.id} blocked wires`).toEqual([])
          expect(afterCircuitGuide.wires.missing, `${project.id}:${step.id} remaining missing`).toEqual([])
          const topoIssues = checkTopology(afterCircuitInput, ref)
          const hasSeriesMeasure = afterCircuitGuide.measurements.some((m) => m.branch)
          if (hasSeriesMeasure) {
            expect(
              topoIssues.filter((i) => i.code === 'extra-connection'),
              `${project.id}:${step.id} extra-connection after circuit guide`,
            ).toEqual([])
          } else {
            expect(topoIssues, `${project.id}:${step.id} checkTopology after following guide`).toEqual([])
          }
        }

        // 逐个校验本步的每个物理测量组：按 probeGuides 接入后必须通过对应 checkMeasurePoints（0 error、0 polarity warning）
        for (const m of afterCircuitGuide.measurements) {
          checkedMeasureGroups++
          expect(m.endpointBadges.length, `${project.id}:${step.id}:${m.key} badges`).toBeGreaterThanOrEqual(2)
          if (m.deferred) continue
          expect(m.probeGuides.length, `${project.id}:${step.id}:${m.key} probeGuides`).toBeGreaterThanOrEqual(2)
          if (m.differential) continue
          const withMeterWires = [...circuitWires, ...m.probeGuides.map((p) => ({ a: p.meterJack, b: p.targetJack }))]
          const withMeterInput = makeCheckInput(project, desktopToPlace, withMeterWires)
          const singleRef = {
            ...ref,
            measurePoints: ref.measurePoints.filter((mp) => m.measurePointIds.includes(mp.id)),
          }
          const mpIssues = checkMeasurePoints(withMeterInput, singleRef)
          expect(mpIssues, `${project.id}:${step.id}:${m.key} checkMeasurePoints after probeGuides`).toEqual([])
          if (m.branch && afterCircuitGuide.wires.show) {
            expect(
              checkTopology(withMeterInput, ref),
              `${project.id}:${step.id}:${m.key} checkTopology after series meter`,
            ).toEqual([])
          }
        }

        // 对所有 checkWiring: true 的步骤，把全部测量组的 probeGuides 一次性接入并校验整体 checkWiring 通过
        if (step.checkWiring) {
          const allProbeWires = afterCircuitGuide.measurements.flatMap((m) =>
            m.probeGuides.map((p) => ({ a: p.meterJack, b: p.targetJack })),
          )
          const fullInput = makeCheckInput(project, desktopToPlace, [...circuitWires, ...allProbeWires])
          const report = checkWiring(fullInput, ref, {
            measurePointLabels: measurePointLabelMap(project, fullInput),
          })
          expect(report.issues, `${project.id}:${step.id} full checkWiring after guide`).toEqual([])
        }

        completed.push(step.id)
      }
    }

    expect(checkedSteps).toBeGreaterThanOrEqual(300)
    expect(checkedMeasureGroups).toBeGreaterThanOrEqual(300)
  })

  it('SD-01 换步保留上一步异或表线时绝不短接两个逻辑门输出，且手动检查接线仅校验当前待测点（P1-01 / P2-06）', () => {
    const project = findProject('SD-01')
    const baseWires = [
      { id: 'w1', a: 'ins-dc-power.V5P', b: 'dg1.VCC' },
      { id: 'w2', a: 'ins-dc-power.V5N', b: 'dg1.GND' },
      { id: 'w3', a: 'dg1.K0', b: 'dg1.G_A' },
      { id: 'w4', a: 'dg1.K1', b: 'dg1.G_B' },
      { id: 'w5', a: 'dg1.Y_NAND', b: 'dg1.LED0' },
      { id: 'w6', a: 'dg1.Y_XOR', b: 'dg1.LED1' },
    ]
    const taskState = {
      ...createTaskState(project),
      completedSteps: ['prepare', 'wire', 'state_00'],
    }
    // 保留 state_00 结束时留在异或输出 Y_XOR 的实际表线，进入 state_01_10
    const carriedWires = [
      ...baseWires,
      { id: 'w_pos', a: 'ins-dc-voltmeter.POS', b: 'dg1.Y_XOR' },
      { id: 'w_neg', a: 'ins-dc-voltmeter.NEG', b: 'dg1.GND' },
    ]
    const checkInput = makeCheckInput(project, [], carriedWires)
    const guide = deriveStepGuide({
      project,
      taskState,
      checkInput,
      instrumentCatalog,
      powered: false,
      selectedTable: 'gate_truth',
      selectedRow: 1,
      controlValues: { 'dg1.SW_K0': 0, 'dg1.SW_K1': 1 },
    })

    // 同一时间只允许 1 个活跃测点占用电压表 POS：应先测仍已接好的 u_xor，其余 5 项排队，严禁同时给 u_nand 分配 POS
    const activeMeasures = guide.measurements.filter((m) => !m.deferred && !m.captured)
    expect(activeMeasures).toHaveLength(1)
    expect(activeMeasures[0]?.measurePointIds).toEqual(['u_xor'])
    expect(activeMeasures[0]?.status).toBe('connected')
    expect(guide.measurements.filter((m) => m.deferred)).toHaveLength(5)
    expect(guide.action.kind).toBe('power-on')

    // P2-06：轮测期间手动“检查接线”只校验当前活跃测点（u_xor）与完整主电路，不把其余 5 个待轮测点误报缺线
    const { reference: scopedRef, deferredCount } = scopedManualCheckReference(project, guide.step, guide)
    expect(deferredCount).toBe(5)
    expect(scopedRef.measurePoints.map((mp) => mp.id)).toEqual(['u_xor'])
    expect(checkWiring(checkInput, scopedRef).issues).toEqual([])

    // 但主电路缺线依然必须报错（不可放松主电路检查）
    const brokenMain = makeCheckInput(
      project,
      [],
      carriedWires.filter((w) => w.id !== 'w1'),
    )
    expect(checkWiring(brokenMain, scopedRef).issues.some((i) => i.code === 'missing-connection')).toBe(true)

    // 记录完 u_xor 后，引导先要求拔掉 POS ↔ Y_XOR 旧表线，再接 POS → Y_NAND，绝不造成两门输出短接
    const afterXor = deriveStepGuide({
      project,
      taskState,
      checkInput,
      instrumentCatalog,
      powered: false,
      selectedTable: 'gate_truth',
      selectedRow: 1,
      capturedMeasurePoints: new Set(['u_xor']),
    })
    expect(afterXor.action.kind).toBe('remove-wire')
    expect(afterXor.action.wireId).toBe('w_pos')

    const afterRemove = deriveStepGuide({
      project,
      taskState,
      checkInput: makeCheckInput(
        project,
        [],
        carriedWires.filter((w) => w.id !== 'w_pos'),
      ),
      instrumentCatalog,
      powered: false,
      selectedTable: 'gate_truth',
      selectedRow: 1,
      capturedMeasurePoints: new Set(['u_xor']),
    })
    expect(afterRemove.action.kind).toBe('connect-probe')
    expect(afterRemove.action.from?.jackRef).toBe('ins-dc-voltmeter.POS')
    expect(afterRemove.action.to?.jackRef).toBe('dg1.Y_NAND')

    // 接上 POS → Y_NAND 后，拓扑检查零多余连接（两个门输出未短接）
    const nextWired = makeCheckInput(
      project,
      [],
      [...carriedWires.filter((w) => w.id !== 'w_pos'), { id: 'w_pos2', a: 'ins-dc-voltmeter.POS', b: 'dg1.Y_NAND' }],
    )
    expect(checkTopology(nextWired, scopedReference(project, guide.step))).toEqual([])
  })

  it('SD-22 fire-buffered-cv 保留 CH1→T1_OUT、先拆 CH2↔T1_TH 再接 CH2→T2_CV，且扬声器步拆除 CH2（P1-04）', () => {
    const project = findProject('SD-22')
    const cvStep = project.steps.find((s) => s.id === 'fire-buffered-cv')
    expect(cvStep).toBeDefined()
    const cvIdx = project.steps.findIndex((s) => s.id === 'fire-buffered-cv')
    const completedBeforeCv = project.steps.slice(0, cvIdx).map((s) => s.id)
    const taskState = { ...createTaskState(project), completedSteps: completedBeforeCv }

    // 完整 fire-buffered-lf 接线 + 标准低频探头接法（CH1→T1_OUT、CH2→T1_TH、GND→GND1）
    const refNets = scopedReference(project, cvStep).nets
    let wireId = 1
    const baseWires: { id: string; a: string; b: string }[] = []
    for (const net of refNets) {
      const first = net[0] as string
      for (const other of net.slice(1)) baseWires.push({ id: `n${wireId++}`, a: first, b: other })
    }
    const lfProbeWires = [
      { id: 'p_ch1', a: 'scope1.CH1', b: 'timer1.T1_OUT' },
      { id: 'p_ch2', a: 'scope1.CH2', b: 'timer1.T1_TH' },
      { id: 'p_gnd', a: 'scope1.GND', b: 'timer1.GND1' },
    ]
    const desktop = ['ins-oscilloscope']

    // 进入 fire-buffered-cv：必须要求拆掉 CH2 ↔ T1_TH（不是 CH1 ↔ T1_OUT！）
    const step1 = deriveStepGuide({
      project,
      taskState,
      checkInput: makeCheckInput(project, desktop, [...baseWires, ...lfProbeWires]),
      instrumentCatalog,
      powered: false,
      selectedTable: cvStep?.dataTable,
    })
    expect(step1.action.kind).toBe('remove-wire')
    expect(step1.action.wireId).toBe('p_ch2')
    expect(step1.wires.extra.some((e) => e.wireId === 'p_ch1')).toBe(false)

    // 拆掉 CH2 ↔ T1_TH 后：必须引导将 CH2 接到 T2_CV（保持 CH1→T1_OUT）
    const afterRemoveCh2 = [...baseWires, ...lfProbeWires.filter((w) => w.id !== 'p_ch2')]
    const step2 = deriveStepGuide({
      project,
      taskState,
      checkInput: makeCheckInput(project, desktop, afterRemoveCh2),
      instrumentCatalog,
      powered: false,
      selectedTable: cvStep?.dataTable,
    })
    expect(step2.action.kind).toBe('connect-probe')
    expect(step2.action.from?.jackRef).toBe('scope1.CH2')
    expect(step2.action.to?.jackRef).toBe('timer1.T2_CV')

    // 接好 CH2 → T2_CV 后：CH1 仍在 T1_OUT、CH2 在 T2_CV、C1(T1_TH) 已无示波器探头负载，且准备上电
    const finalWires = [...afterRemoveCh2, { id: 'p_ch2_cv', a: 'scope1.CH2', b: 'timer1.T2_CV' }]
    expect(
      finalWires.some(
        (w) =>
          (w.a.startsWith('scope1.') || w.b.startsWith('scope1.')) &&
          (w.a === 'timer1.T1_TH' || w.b === 'timer1.T1_TH'),
      ),
    ).toBe(false)
    const dcPower = instrumentCatalog.find((e) => e.id === 'ins-dc-power')
    const scope = instrumentCatalog.find((e) => e.id === 'ins-oscilloscope')
    const step3 = deriveStepGuide({
      project,
      taskState,
      checkInput: makeCheckInput(project, desktop, finalWires),
      instrumentCatalog,
      powered: false,
      selectedTable: cvStep?.dataTable,
      instrumentSettings:
        dcPower && scope
          ? {
              'ins-dc-power': { ...getInstrumentDefaults(dcPower), ch1_v: 5 },
              scope1: { ...getInstrumentDefaults(scope), tdiv: 0.2 },
            }
          : undefined,
    })
    expect(step3.action.kind).toBe('power-on')

    // 扬声器步（ambulance-speaker）从双通道测法进入时，显式“拆除示波器 CH2 表线”也会标出旧 CH2 线
    const spkIdx = project.steps.findIndex((s) => s.id === 'ambulance-speaker')
    const spkState = {
      ...createTaskState(project),
      completedSteps: project.steps.slice(0, spkIdx).map((s) => s.id),
    }
    const spkNets = scopedReference(project, project.steps[spkIdx]).nets
    const spkBase: { id: string; a: string; b: string }[] = []
    for (const net of spkNets) {
      const first = net[0] as string
      for (const other of net.slice(1)) spkBase.push({ id: `s${wireId++}`, a: first, b: other })
    }
    const spkGuide = deriveStepGuide({
      project,
      taskState: spkState,
      checkInput: makeCheckInput(project, desktop, [
        ...spkBase,
        { id: 'old_ch1', a: 'scope1.CH1', b: 'timer1.T2_OUT' },
        { id: 'old_ch2', a: 'scope1.CH2', b: 'timer1.T2_CV' },
        { id: 'old_gnd', a: 'scope1.GND', b: 'timer1.GND1' },
      ]),
      instrumentCatalog,
      powered: false,
    })
    expect(spkGuide.wires.extra.some((e) => e.wireId === 'old_ch1')).toBe(true)
    expect(spkGuide.wires.extra.some((e) => e.wireId === 'old_ch2')).toBe(true)
  })

  it('DG-05 电流插座短接时先定位拆除旁路导线不死循环，且 6 个测量步主按钮均引导记录数据表（P2-02 / P2-03）', () => {
    const project = findProject('DG-05')
    const supplyWires = [
      { id: 's1', a: 'ins-dc-power.CH1P', b: 'dc1.KH_U1P' },
      { id: 's2', a: 'ins-dc-power.CH1N', b: 'dc1.KH_U1N' },
      { id: 's3', a: 'ins-dc-power.CH2P', b: 'dc1.KH_U2P' },
      { id: 's4', a: 'ins-dc-power.CH2N', b: 'dc1.KH_U2N' },
    ]
    const taskAtI1 = { ...createTaskState(project), completedSteps: ['prepare', 'wire'] }

    // P2-02a：仅用普通导线短接 I1 两孔时，主动作立即要求拆除该旁路导线，而非继续引导接毫安表
    const shortedOnly = makeCheckInput(
      project,
      [],
      [...supplyWires, { id: 'w_short', a: 'dc1.KH_I1A', b: 'dc1.KH_I1B' }],
    )
    const gShortOnly = deriveStepGuide({
      project,
      taskState: taskAtI1,
      checkInput: shortedOnly,
      instrumentCatalog,
      powered: false,
      selectedTable: 'kirchhoff',
    })
    expect(gShortOnly.measurements[0]?.status).toBe('shorted-by-wire')
    expect(gShortOnly.action.kind).toBe('remove-wire')
    expect(gShortOnly.action.wireId).toBe('w_short')

    // P2-02b：即便同时接上了毫安表两根线，断电态仍要求拆 w_short（绝不显示 power-on），上电态先断电后再拆（绝不死循环）
    const shortedWithMeter = makeCheckInput(
      project,
      [],
      [
        ...supplyWires,
        { id: 'w_short', a: 'dc1.KH_I1A', b: 'dc1.KH_I1B' },
        { id: 'm1', a: 'ins-dc-ammeter.POS', b: 'dc1.KH_I1A' },
        { id: 'm2', a: 'ins-dc-ammeter.NEG', b: 'dc1.KH_I1B' },
      ],
    )
    const gShortOff = deriveStepGuide({
      project,
      taskState: taskAtI1,
      checkInput: shortedWithMeter,
      instrumentCatalog,
      powered: false,
      selectedTable: 'kirchhoff',
    })
    expect(gShortOff.action.kind).toBe('remove-wire')
    expect(gShortOff.action.wireId).toBe('w_short')

    const gShortOn = deriveStepGuide({
      project,
      taskState: taskAtI1,
      checkInput: shortedWithMeter,
      instrumentCatalog,
      powered: true,
      selectedTable: 'kirchhoff',
    })
    expect(gShortOn.action.kind).toBe('power-off-first')

    // P2-03：六个未声明 step.dataTable 的测量步骤，上电且对应单元格为空时，主按钮必须为 record-reading 而非 complete-step
    const stepCases: { stepId: string; leads: { id: string; a: string; b: string }[] }[] = [
      {
        stepId: 'i1',
        leads: [
          { id: 'm1', a: 'ins-dc-ammeter.POS', b: 'dc1.KH_I1A' },
          { id: 'm2', a: 'ins-dc-ammeter.NEG', b: 'dc1.KH_I1B' },
        ],
      },
      {
        stepId: 'i2',
        leads: [
          { id: 'm1', a: 'ins-dc-ammeter.POS', b: 'dc1.KH_I2A' },
          { id: 'm2', a: 'ins-dc-ammeter.NEG', b: 'dc1.KH_I2B' },
        ],
      },
      {
        stepId: 'i3',
        leads: [
          { id: 'm1', a: 'ins-dc-ammeter.POS', b: 'dc1.KH_I3A' },
          { id: 'm2', a: 'ins-dc-ammeter.NEG', b: 'dc1.KH_I3B' },
        ],
      },
      {
        stepId: 'u-fa',
        leads: [
          { id: 'm1', a: 'ins-dc-voltmeter.POS', b: 'dc1.KH_F' },
          { id: 'm2', a: 'ins-dc-voltmeter.NEG', b: 'dc1.KH_A' },
        ],
      },
      {
        stepId: 'u-ad',
        leads: [
          { id: 'm1', a: 'ins-dc-voltmeter.POS', b: 'dc1.KH_A' },
          { id: 'm2', a: 'ins-dc-voltmeter.NEG', b: 'dc1.KH_D' },
        ],
      },
      {
        stepId: 'u-de',
        leads: [
          { id: 'm1', a: 'ins-dc-voltmeter.POS', b: 'dc1.KH_D' },
          { id: 'm2', a: 'ins-dc-voltmeter.NEG', b: 'dc1.KH_E' },
        ],
      },
    ]
    for (const sc of stepCases) {
      const idx = project.steps.findIndex((s) => s.id === sc.stepId)
      const st = { ...createTaskState(project), completedSteps: project.steps.slice(0, idx).map((s) => s.id) }
      const g = deriveStepGuide({
        project,
        taskState: st,
        checkInput: makeCheckInput(project, [], [...supplyWires, ...sc.leads]),
        instrumentCatalog,
        powered: true,
        selectedTable: 'kirchhoff',
      })
      expect(g.action.kind, `DG-05:${sc.stepId} should prompt record-reading`).toBe('record-reading')
    }
  })

  it('T3.5 全量 61 项目 × 324 步骤接线与参数导航：保留跨步导线，逐项调节参数并守卫全部文案完整性', () => {
    const assertBalancedCopy = (text: string | undefined, context: string) => {
      if (!text) return
      const count = (ch: string) => text.split(ch).length - 1
      expect(count('（'), `${context} unbalanced （）: ${text}`).toBe(count('）'))
      expect(count('('), `${context} unbalanced (): ${text}`).toBe(count(')'))
      expect(count('“'), `${context} unbalanced “”: ${text}`).toBe(count('”'))
      expect(text, `${context} dangling punctuation: ${text}`).not.toMatch(/^[）：:，、·]|[（(：:]$/)
      expect(text, `${context} raw internal id: ${text}`).not.toMatch(/\b(SLOT_[A-Z0-9_]+|ins-[a-z-]+)\b/)
    }

    let passedSteps = 0
    let targetSettingAdjustments = 0
    let moduleControlAdjustments = 0
    for (const project of allProjects) {
      let taskState = createTaskState(project)
      const placedDesktop: { instanceId: string; instrument: Instrument }[] = []
      const settings: Record<string, Record<string, unknown>> = {}
      for (const fi of fixedInstruments) settings[fi.instanceId] = getInstrumentDefaults(fi.instrument)
      const controlValues: Record<string, number> = {}
      for (const { instanceId, moduleId } of project.modules) {
        const mod = moduleCatalog.get(moduleId)
        if (!mod) throw new Error(`Missing module ${moduleId}`)
        for (const ctrl of mod.controls) {
          controlValues[`${instanceId}.${ctrl.id}`] = ctrl.default
        }
      }

      let wires: { id: string; a: string; b: string }[] = []
      let wireSeq = 1
      let powered = false
      let stepCaptures = new Set<string>()
      let lastStepId = ''
      let selectedTable = project.steps[0]?.dataTable ?? project.dataTables[0]?.id

      for (const step of project.steps) {
        // 严禁研发术语和内部表名裸露进面向学生的步骤文案
        expect(step.text, `${project.id}:${step.id} dev jargon`).not.toMatch(
          /NPN_3DG6_EST|估计模型|旧音频夹具|T0\.\d+|主会话|SIM-\d+/,
        )
        for (const table of project.dataTables) {
          if (table.id.includes('_')) {
            expect(step.text, `${project.id}:${step.id} raw table id ${table.id}`).not.toMatch(
              new RegExp(`(?<![A-Za-z0-9_])${table.id}(?![A-Za-z0-9_])`),
            )
          }
        }
      }

      let iter = 0
      while (iter++ < 800) {
        const step = currentTaskStep(project, taskState)
        if (!step) break
        if (step.id !== lastStepId) {
          lastStepId = step.id
          stepCaptures = new Set<string>()
          if (step.dataTable) selectedTable = step.dataTable
        }

        const checkInput: CheckInput = {
          modules: project.modules.map(({ instanceId, moduleId }) => {
            const module = moduleCatalog.get(moduleId)
            if (!module) throw new Error(`Missing module ${moduleId}`)
            return { instanceId, module }
          }),
          instruments: [...fixedInstruments, ...placedDesktop],
          wires,
        }

        const guide = deriveStepGuide({
          project,
          taskState,
          checkInput,
          instrumentCatalog,
          powered,
          selectedTable,
          selectedRow: 0,
          instrumentSettings: settings,
          controlValues,
          capturedMeasurePoints: stepCaptures,
        })

        const act = guide.action
        expect(act.title.length, `${project.id}:${step.id} action title`).toBeGreaterThan(0)
        expect(act.ctaLabel.length, `${project.id}:${step.id} action cta`).toBeGreaterThan(0)
        assertBalancedCopy(guide.stepTitle, `${project.id}:${step.id} stepTitle`)
        assertBalancedCopy(guide.paramReminder, `${project.id}:${step.id} paramReminder`)
        assertBalancedCopy(act.title, `${project.id}:${step.id} action.title`)
        assertBalancedCopy(act.detail, `${project.id}:${step.id} action.detail`)
        assertBalancedCopy(act.hudSummary, `${project.id}:${step.id} action.hudSummary`)

        if (act.kind === 'power-off-first') {
          powered = false
          continue
        }
        if (act.kind === 'remove-wire') {
          const wire = wires.find((w) => w.id === act.wireId)
          expect(wire, `${project.id}:${step.id} removable wire`).toBeDefined()
          expect(new Set([wire?.a, wire?.b])).toEqual(new Set([act.from?.jackRef, act.to?.jackRef]))
          wires = wires.filter((w) => w.id !== act.wireId)
          continue
        }
        if (act.kind === 'place-instrument') {
          const ins = instrumentCatalog.find((entry) => entry.id === act.instrumentId)
          expect(ins, `${project.id}:${step.id} instrument ${act.instrumentId}`).toBeDefined()
          if (!ins) break
          const prefix = DESKTOP_PREFIX[ins.id] ?? ins.id
          const instanceId = `${prefix}1`
          placedDesktop.push({ instanceId, instrument: ins })
          settings[instanceId] = getInstrumentDefaults(ins)
          continue
        }
        if (act.kind === 'connect-wire' || act.kind === 'connect-probe') {
          expect(act.from && act.to, `${project.id}:${step.id} connect endpoints`).toBeTruthy()
          if (!act.from || !act.to) break
          wires.push({ id: `w${wireSeq++}`, a: act.from.jackRef, b: act.to.jackRef })
          continue
        }
        if (act.kind === 'open-controls') {
          expect(act.settingGroup, `${project.id}:${step.id} module settingGroup`).toBeDefined()
          if (!act.settingGroup) break
          for (const diff of act.settingGroup.diffs) {
            expect(typeof diff.targetValue, `${project.id}:${step.id} numeric module control`).toBe('number')
            controlValues[diff.ref] = diff.targetValue as number
          }
          moduleControlAdjustments++
          continue
        }
        if (act.kind === 'adjust-instrument') {
          if (act.settingGroup) {
            const instanceId = act.settingGroup.instanceId
            const next = { ...(settings[instanceId] ?? {}) }
            for (const diff of act.settingGroup.diffs) {
              next[diff.key] = diff.targetValue
            }
            settings[instanceId] = next
            targetSettingAdjustments++
            continue
          }
          const entry = checkInput.instruments.find((i) => i.instanceId === act.instrumentInstanceId)
          expect(entry, `${project.id}:${step.id} adjust target`).toBeDefined()
          if (!entry) break
          const reqMp = guide.measurements.find((m) => !m.deferred && !m.captured)
          const matchingRanges = reqMp?.mode
            ? entry.instrument.ranges.filter((r) => r.mode === reqMp.mode)
            : entry.instrument.ranges
          const best = matchingRanges.slice().sort((a, b) => b.full - a.full)[0]
          expect(best, `${project.id}:${step.id} valid range`).toBeDefined()
          if (!best) break
          settings[entry.instanceId] = { ...settings[entry.instanceId], range: best.id }
          continue
        }

        const effectiveInput: CheckInput = {
          ...checkInput,
          instruments: checkInput.instruments.map((entry) => ({
            ...entry,
            instrument: isMeasurementInstrument(entry.instrument)
              ? activeInstrumentDefinition(resolveInstrument(entry.instrument, settings[entry.instanceId]))
              : entry.instrument,
          })),
        }

        if (act.kind === 'power-on') {
          expect(detectDanger(effectiveInput), `${project.id}:${step.id} danger before power-on`).toEqual([])
          const { reference: manualRef } = scopedManualCheckReference(project, step, guide)
          const report = checkWiring(effectiveInput, manualRef, {
            measurePointLabels: measurePointLabelMap(project, effectiveInput),
          })
          expect(report.issues, `${project.id}:${step.id} scoped checkWiring before power-on`).toEqual([])
          powered = true
          continue
        }
        if (
          act.kind === 'record-reading' &&
          !requiredMeasurements(step).every(
            (id) => stepCaptures.has(id) || project.reference.measurePoints.find((mp) => mp.id === id)?.indicator,
          )
        ) {
          const newlyCaptured: string[] = []
          for (const m of guide.measurements) {
            if (!m.deferred && !m.captured && (m.status === 'connected' || m.status === 'reversed')) {
              for (const mpId of m.measurePointIds) {
                stepCaptures.add(mpId)
                newlyCaptured.push(mpId)
              }
            }
          }
          expect(newlyCaptured.length, `${project.id}:${step.id} captured measures`).toBeGreaterThan(0)
          continue
        }
        if (['complete-step', 'open-fault', 'record-reading', 'fill-table'].includes(act.kind)) {
          expect(detectDanger(effectiveInput), `${project.id}:${step.id} danger at complete`).toEqual([])
          if (step.checkWiring) {
            const report = checkWiring(effectiveInput, scopedReference(project, step), {
              measurePointLabels: measurePointLabelMap(project, effectiveInput),
            })
            expect(report.issues, `${project.id}:${step.id} checkWiring at complete`).toEqual([])
          }
          const req = requiredMeasurements(step)
          for (const mpId of req) {
            const satisfied =
              Boolean(project.reference.measurePoints.find((mp) => mp.id === mpId)?.indicator || step.faultMilestone) ||
              stepCaptures.has(mpId) ||
              guide.measurements.some(
                (m) => m.measurePointIds.includes(mpId) && (m.status === 'connected' || m.status === 'reversed'),
              )
            expect(satisfied, `${project.id}:${step.id} measurePoint ${mpId} satisfied`).toBe(true)
          }
          taskState = { ...taskState, completedSteps: [...taskState.completedSteps, step.id] }
          passedSteps++
          continue
        }
        throw new Error(`Unexpected action ${act.kind} at ${project.id}:${step.id}`)
      }
      expect(currentTaskStep(project, taskState), `${project.id} finished all steps`).toBeUndefined()
    }
    expect(passedSteps).toBe(326)
    expect(targetSettingAdjustments).toBeGreaterThan(50)
    expect(moduleControlAdjustments).toBeGreaterThan(20)
  })

  it('flags stale voltage lead separated by a currentSocket opened in the current step (DG-16 star_3w -> star_3w_all)', () => {
    const project = Project.parse(loadJson('content/projects/DG-16/project.json'))
    const modules = project.modules.map((entry) => {
      const module = moduleCatalog.get(entry.moduleId)
      if (!module) throw new Error(`Missing module ${entry.moduleId}`)
      return { instanceId: entry.instanceId, module }
    })
    const instruments = fixedInstruments
    const settings = Object.fromEntries(
      instruments.map((entry) => [entry.instanceId, getInstrumentDefaults(entry.instrument)]),
    )
    settings['ins-ac-power'] = { ...settings['ins-ac-power'], u_phase: 127 }
    const wires = [
      { id: 'w1', a: 'ins-ac-power.U', b: 'lamp3.U_IN' },
      { id: 'w2', a: 'ins-ac-power.V', b: 'lamp3.V_IN' },
      { id: 'w3', a: 'ins-ac-power.W', b: 'lamp3.W_IN' },
      { id: 'w4', a: 'lamp3.A2', b: 'lamp3.B2' },
      { id: 'w5', a: 'lamp3.B2', b: 'lamp3.C2' },
      { id: 'w6', a: 'ins-ac-voltmeter.U', b: 'lamp3.A1' },
      { id: 'w7', a: 'ins-ac-voltmeter.STAR', b: 'lamp3.A2' },
      { id: 'w8', a: 'ins-ac-ammeter.I', b: 'lamp3.IA_A' },
      { id: 'w9', a: 'ins-ac-ammeter.STAR', b: 'lamp3.IA_B' },
    ]
    const taskState = { ...createTaskState(project), completedSteps: ['prepare', 'star_3w'] }
    const guide = deriveStepGuide({
      project,
      taskState,
      checkInput: { modules, instruments, wires },
      instrumentCatalog,
      powered: false,
      selectedTable: 'y_delta_compare',
      selectedRow: 0,
      instrumentSettings: settings,
      controlValues: { 'lamp3.KA': 3, 'lamp3.KB': 3, 'lamp3.KC': 3, 'lamp3.KN': 1 },
    })
    expect(guide.step?.id).toBe('star_3w_all')
    expect(guide.wires.extra.some((item) => item.wireId === 'w6' && item.isStaleMeterLead)).toBe(true)
  })
})
