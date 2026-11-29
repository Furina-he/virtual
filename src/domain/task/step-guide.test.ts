import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Instrument, Module, Project } from '../../shared/schema/index.ts'
import { type CheckInput, checkMeasurePoints, checkTopology, checkWiring } from '../wiring-check/index.ts'
import { createTaskState, scopedReference } from './progress.ts'
import {
  buildDiagnosticHighlight,
  deriveQuickTargetHints,
  deriveStepGuide,
  measurePointLabelMap,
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
  wires: { a: string; b: string }[],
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
  })

  it('DG-05：电流插座 I1 提示串入毫安表而非导线直连，导线短接 I1 两孔时精准报错', () => {
    const project = findProject('DG-05')
    const state = { ...createTaskState(project), completedSteps: ['prepare', 'wire'] }
    const supplyWires = [
      { a: 'ins-dc-power.CH1P', b: 'dc1.KH_U1P' },
      { a: 'ins-dc-power.CH1N', b: 'dc1.KH_U1N' },
      { a: 'ins-dc-power.CH2P', b: 'dc1.KH_U2P' },
      { a: 'ins-dc-power.CH2N', b: 'dc1.KH_U2N' },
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
    const shortedInput = makeCheckInput(project, [], [...supplyWires, { a: 'dc1.KH_I1A', b: 'dc1.KH_I1B' }])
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
    const okInput = makeCheckInput(
      project,
      [],
      [...supplyWires, ...i1.probeGuides.map((p) => ({ a: p.meterJack, b: p.targetJack }))],
    )
    const okGuide = deriveStepGuide({
      project,
      taskState: state,
      checkInput: okInput,
      instrumentCatalog,
      powered: false,
    })
    expect(okGuide.measurements[0]?.status).toBe('connected')
    expect(checkWiring(okInput, scopedReference(project, project.steps[2])).issues).toEqual([])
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
})
