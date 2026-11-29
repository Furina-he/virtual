import type { Instrument } from '../../shared/schema/instrument.ts'
import type { MeasurePoint, Project, Step } from '../../shared/schema/project.ts'
import { UnionFind } from '../circuit/union-find.ts'
import { applyModuleInternals, circuitPartition, jackLabeler, wiredJacks } from '../wiring-check/common.ts'
import {
  analyzeReferenceNets,
  type CheckInput,
  checkTopology,
  detectDanger,
  plainWirePartition,
  refMapper,
  resolveReferenceJack,
  type WiringIssue,
} from '../wiring-check/index.ts'
import type { MeasurementSnapshot } from './measurements.ts'
import { currentTaskStep, requiredMeasurements, scopedReference, type TaskState, tableRowComplete } from './progress.ts'

export type GuideLinkKind =
  | 'wire'
  | 'wire-remove'
  | 'measure-voltage'
  | 'measure-current'
  | 'measure-waveform'
  | 'measure-power'

export type EndpointBadgeTone = 'primary' | 'warning' | 'destructive'

export type EndpointBadge = {
  jackRef: string
  text: string
  tone: EndpointBadgeTone
}

export type ProbeGuidePair = {
  meterJack: string
  targetJack: string
  role: 'positive' | 'negative' | 'current-in' | 'current-out' | 'scope-ch' | 'scope-gnd'
  meterLabel: string
  targetBadge: string
  connected: boolean
}

export type HighlightSpec = {
  kind: GuideLinkKind
  jacks: readonly string[]
  /** 仅在 kind === 'wire' 时存在：两点间绘制主电路虚线；测点与拆除项严禁填此字段。 */
  guidePair?: readonly [string, string]
  /** 测量类且匹配仪表已在台面上时，从仪表端子到被测点的独立接表点线。 */
  probeGuides?: readonly ProbeGuidePair[]
  /** 3D 插孔旁语义极性/拆除标牌。 */
  endpointBadges?: readonly EndpointBadge[]
  /** 需要顺带提醒用户上台或聚焦的仪表信息。 */
  instrumentId?: string
  instrumentInstanceId?: string
  source?: 'diagnostic' | 'step' | 'danger'
}

export type StepInstrumentGuideItem = {
  instrumentId: string
  name: string
  placed: boolean
  instanceId?: string
  reason: string
}

export type StepWireGuideItem = {
  key: string
  a: string
  b: string
  label: string
  highlight: HighlightSpec
}

export type StepBlockedWireItem = {
  key: string
  instrumentId: string
  instrumentName: string
  label: string
}

export type StepExtraWireItem = {
  key: string
  code: WiringIssue['code']
  message: string
  jacks: string[]
  isMeasureShort: boolean
  highlight: HighlightSpec
}

export type StepMeasureStatus = 'need-instrument' | 'shorted-by-wire' | 'todo' | 'reversed' | 'connected'

export type StepMeasureGuideItem = {
  key: string
  measurePointIds: string[]
  title: string
  kind: MeasurePoint['kind']
  mode?: MeasurePoint['mode']
  modeLabel: string
  differential: boolean
  targetJacks: string[]
  between?: [string, string]
  branch?: [string, string]
  status: StepMeasureStatus
  statusText: string
  instrumentId: string
  instrumentName: string
  instrumentMounting: 'fixed' | 'desktop'
  instrumentPlaced: boolean
  instrumentInstanceId?: string
  probeGuides: ProbeGuidePair[]
  endpointBadges: EndpointBadge[]
  connectionSummary: string
  highlight: HighlightSpec
}

export type StepReadinessItem = {
  id: string
  label: string
  ok: boolean
  severity?: 'info' | 'warning' | 'error'
}

export type StepLocateTarget = {
  jackRef: string
  highlight: HighlightSpec
  label: string
}

export type StepGuide = {
  step?: Step
  stepIndex: number
  totalSteps: number
  phase: 'prepare' | 'wire' | 'measure' | 'analyse' | 'completed'
  instruments: StepInstrumentGuideItem[]
  wires: {
    show: boolean
    total: number
    connected: number
    missing: StepWireGuideItem[]
    blocked: StepBlockedWireItem[]
    extra: StepExtraWireItem[]
  }
  measurements: StepMeasureGuideItem[]
  readiness: {
    items: StepReadinessItem[]
    allReady: boolean
    nextActionSummary: string
    primaryLocate?: StepLocateTarget
  }
}

export type StepGuideInput = {
  project: Project
  taskState: TaskState
  checkInput: CheckInput
  instrumentCatalog: readonly Instrument[]
  powered: boolean
  selectedRow?: number
  snapshot?: MeasurementSnapshot
}

export type QuickTargetSuggestion = {
  jackRef: string
  kind: 'wire' | 'measure'
  reason: string
}

export type QuickTargetAvoid = {
  jackRef: string
  reason: string
}

function shortJackLabel(input: CheckInput | undefined, jackRef: string): string {
  if (!input) {
    const dot = jackRef.indexOf('.')
    return dot > 0 ? jackRef.slice(dot + 1) : jackRef
  }
  const dot = jackRef.indexOf('.')
  if (dot <= 0) return jackRef
  const owner = jackRef.slice(0, dot)
  const jackId = jackRef.slice(dot + 1)
  const mod = input.modules.find((m) => m.instanceId === owner)
  const modJack = mod?.module.jacks.find((j) => j.id === jackId)
  if (modJack) return modJack.label
  const ins =
    input.instruments.find((i) => i.instanceId === owner) ?? input.instruments.find((i) => i.instrument.id === owner)
  const insJack = ins?.instrument.jacks.find((j) => j.id === jackId)
  if (insJack) return insJack.label
  return jackId
}

function fullJackLabel(input: CheckInput, jackRef: string, catalog?: readonly Instrument[]): string {
  const dot = jackRef.indexOf('.')
  if (dot <= 0) return jackRef
  const owner = jackRef.slice(0, dot)
  const jackId = jackRef.slice(dot + 1)
  const mod = input.modules.find((m) => m.instanceId === owner)
  if (mod) {
    const jack = mod.module.jacks.find((j) => j.id === jackId)
    return jack ? `${mod.module.name} · ${jack.label}` : `${mod.module.name} · ${jackId}`
  }
  const ins =
    input.instruments.find((i) => i.instanceId === owner) ?? input.instruments.find((i) => i.instrument.id === owner)
  if (ins) {
    const jack = ins.instrument.jacks.find((j) => j.id === jackId)
    return jack ? `${ins.instrument.name} · ${jack.label}` : `${ins.instrument.name} · ${jackId}`
  }
  const catalogIns = catalog?.find((entry) => entry.id === owner)
  if (catalogIns) {
    const jack = catalogIns.jacks.find((j) => j.id === jackId)
    return jack ? `${catalogIns.name} · ${jack.label}` : `${catalogIns.name} · ${jackId}`
  }
  return jackRef
}

function fallbackMeasurePointLabel(mp: MeasurePoint, input?: CheckInput): string {
  if (mp.kind === 'power') {
    const qtyMap: Record<NonNullable<MeasurePoint['powerQuantity']>, string> = {
      P: '有功功率 P',
      Q: '无功功率 Q',
      S: '视在功率 S',
      pf: '功率因数 cosφ',
      U: '负载电压 U',
      I: '线路电流 I',
    }
    return mp.powerQuantity ? qtyMap[mp.powerQuantity] : '电路功率'
  }
  if (mp.kind === 'current') {
    const [x, y] = mp.branch ?? []
    const modePrefix = mp.mode === 'aca' ? '交流电流' : '直流电流'
    if (x && y) {
      const lx = shortJackLabel(input, x)
      const ly = shortJackLabel(input, y)
      const cleanX = lx.replace(/\s*(左|右|上|下|A|B)$/, '').trim()
      return cleanX ? `${cleanX} 支路${modePrefix}` : `${lx}–${ly} ${modePrefix}`
    }
    return modePrefix
  }
  if (mp.kind === 'waveform') {
    const [p] = mp.between ?? []
    const lp = p ? shortJackLabel(input, p) : ''
    const qtyMap: Record<NonNullable<MeasurePoint['quantity']>, string> = {
      vpp: '波形峰峰值',
      frequency: '波形频率',
      period: '波形周期',
      mean: '波形均值',
      min: '波形最小值',
      max: '波形最大值',
    }
    const suffix = mp.quantity ? qtyMap[mp.quantity] : '波形'
    return lp ? `${lp} ${suffix}` : suffix
  }
  const [p, n] = mp.between ?? []
  const modePrefix = mp.mode === 'acv' ? '交流电压' : '直流电压'
  if (p && n) {
    return `${shortJackLabel(input, p)}–${shortJackLabel(input, n)} ${modePrefix}`
  }
  return modePrefix
}

/**
 * 为项目全部测量点生成面向学生的中文测项名映射（优先采用数据表列标题，绝不裸露内部 mp.id）。
 */
export function measurePointLabelMap(project: Project, input?: CheckInput): Record<string, string> {
  const map: Record<string, string> = {}
  const columns = project.dataTables.flatMap((table) => table.columns)
  for (const mp of project.reference.measurePoints) {
    const col = columns.find((entry) => entry.measurePoint === mp.id)
    map[mp.id] = col?.title ?? fallbackMeasurePointLabel(mp, input)
  }
  return map
}

function isCurrentSocketPair(input: CheckInput, a: string, b: string): boolean {
  const [instA, jackA] = a.split('.')
  const [instB, jackB] = b.split('.')
  if (!instA || instA !== instB) return false
  const mod = input.modules.find((m) => m.instanceId === instA)
  if (!mod?.module.internalJumpers) return false
  return mod.module.internalJumpers.some(
    (jp) => jp.kind === 'currentSocket' && ((jp.a === jackA && jp.b === jackB) || (jp.a === jackB && jp.b === jackA)),
  )
}

function instrumentMatchesMeasurePoint(instrument: Instrument, mp: MeasurePoint): boolean {
  if (mp.kind === 'power') return instrument.kind === 'wattmeter'
  if (mp.kind === 'waveform') return instrument.kind === 'scope'
  if (mp.kind === 'current') {
    if (mp.mode === 'aca') return instrument.kind === 'aca' || instrument.kind === 'multimeter'
    return instrument.kind === 'dca' || instrument.kind === 'galvanometer' || instrument.kind === 'multimeter'
  }
  if (mp.mode === 'acv') {
    return instrument.kind === 'acMillivolt' || instrument.kind === 'acv' || instrument.kind === 'multimeter'
  }
  return instrument.kind === 'dcv' || instrument.kind === 'multimeter'
}

function preferredInstrumentCandidates(
  project: Project,
  mp: MeasurePoint,
  input: CheckInput,
  catalog: readonly Instrument[],
): Instrument[] {
  const allowedDesktop = new Set(project.allowedInstruments)
  const available = (id: string) => {
    const ins = catalog.find((entry) => entry.id === id)
    if (!ins) return undefined
    if (ins.mounting === 'desktop' && !allowedDesktop.has(ins.id)) return undefined
    return ins
  }

  let ids: string[] = []
  if (mp.kind === 'power') {
    ids = ['ins-power-meter']
  } else if (mp.kind === 'waveform') {
    ids = ['ins-oscilloscope']
  } else if (mp.kind === 'current') {
    if (mp.mode === 'aca') {
      ids = ['ins-ac-ammeter', 'ins-multimeter']
    } else {
      const [x, y] = mp.branch ?? []
      const preferGalv = allowedDesktop.has('ins-galvanometer') && !(x && y && isCurrentSocketPair(input, x, y))
      ids = preferGalv
        ? ['ins-galvanometer', 'ins-dc-ammeter', 'ins-multimeter']
        : ['ins-dc-ammeter', 'ins-multimeter', 'ins-galvanometer']
    }
  } else if (mp.mode === 'acv') {
    ids = allowedDesktop.has('ins-ac-millivoltmeter')
      ? ['ins-ac-millivoltmeter', 'ins-ac-voltmeter', 'ins-multimeter']
      : ['ins-ac-voltmeter', 'ins-multimeter', 'ins-ac-millivoltmeter']
  } else {
    ids = ['ins-dc-voltmeter', 'ins-multimeter']
  }

  const result: Instrument[] = []
  for (const id of ids) {
    const ins = available(id)
    if (ins) result.push(ins)
  }
  if (result.length === 0) {
    for (const ins of catalog) {
      if ((ins.mounting === 'fixed' || allowedDesktop.has(ins.id)) && instrumentMatchesMeasurePoint(ins, mp)) {
        result.push(ins)
      }
    }
  }
  return result
}

function terminalPairsForMeasure(instrument: Instrument, mp: MeasurePoint): [string, string][] {
  if (mp.kind === 'current') {
    return instrument.measure?.series ?? []
  }
  return instrument.measure?.voltage ?? []
}

function buildExpectedPartition(input: CheckInput, nets: readonly (readonly string[])[]): UnionFind<string> {
  const map = refMapper(input)
  const expected = new UnionFind<string>()
  applyModuleInternals(expected, input, new Set())
  for (const { instanceId, instrument } of input.instruments) {
    for (const j of instrument.jacks) expected.add(`${instanceId}.${j.id}`)
  }
  for (const net of nets) {
    const [first, ...rest] = net.map(map)
    for (const j of rest) expected.union(first as string, j)
  }
  return expected
}

function detectConnectedMeter(
  mp: MeasurePoint,
  input: CheckInput,
  full: UnionFind<string>,
  wired: Set<string>,
  differential: boolean,
):
  | {
      status: 'connected' | 'reversed'
      instanceId: string
      instrument: Instrument
      voltagePair?: [string, string]
      seriesPair?: [string, string]
    }
  | undefined {
  const map = refMapper(input)
  if (mp.kind === 'power' && mp.between && mp.branch) {
    const [p, n] = mp.between.map(map) as [string, string]
    const [x, y] = mp.branch.map(map) as [string, string]
    let reversedMatch:
      | {
          status: 'reversed'
          instanceId: string
          instrument: Instrument
          voltagePair: [string, string]
          seriesPair: [string, string]
        }
      | undefined
    for (const { instanceId, instrument } of input.instruments) {
      if (!instrumentMatchesMeasurePoint(instrument, mp)) continue
      const voltagePairs = instrument.measure?.voltage ?? []
      const seriesPairs = instrument.measure?.series ?? []
      for (const vp of voltagePairs) {
        const rva = `${instanceId}.${vp[0]}`
        const rvb = `${instanceId}.${vp[1]}`
        if (!wired.has(rva) || !wired.has(rvb)) continue
        const vSign =
          full.find(rva) === full.find(p) && full.find(rvb) === full.find(n)
            ? 1
            : full.find(rva) === full.find(n) && full.find(rvb) === full.find(p)
              ? -1
              : 0
        if (!vSign) continue
        for (let idx = 0; idx < seriesPairs.length; idx++) {
          const sp = seriesPairs[idx] as [string, string]
          const ria = `${instanceId}.${sp[0]}`
          const rib = `${instanceId}.${sp[1]}`
          if (!wired.has(ria) || !wired.has(rib)) continue
          const uf = circuitPartition(input, { instanceId, pair: idx })
          if (uf.find(x) === uf.find(y)) continue
          const iSign =
            uf.find(ria) === uf.find(x) && uf.find(rib) === uf.find(y)
              ? 1
              : uf.find(ria) === uf.find(y) && uf.find(rib) === uf.find(x)
                ? -1
                : 0
          if (!iSign) continue
          if (vSign * iSign === 1) {
            return { status: 'connected', instanceId, instrument, voltagePair: vp, seriesPair: sp }
          }
          reversedMatch = { status: 'reversed', instanceId, instrument, voltagePair: vp, seriesPair: sp }
        }
      }
    }
    return reversedMatch
  }

  if (mp.kind === 'current' && mp.branch) {
    const [x, y] = mp.branch.map(map) as [string, string]
    let reversedMatch:
      | { status: 'reversed'; instanceId: string; instrument: Instrument; seriesPair: [string, string] }
      | undefined
    for (const { instanceId, instrument } of input.instruments) {
      if (!instrumentMatchesMeasurePoint(instrument, mp)) continue
      const seriesPairs = instrument.measure?.series ?? []
      for (let idx = 0; idx < seriesPairs.length; idx++) {
        const sp = seriesPairs[idx] as [string, string]
        const ra = `${instanceId}.${sp[0]}`
        const rb = `${instanceId}.${sp[1]}`
        if (!wired.has(ra) || !wired.has(rb)) continue
        const uf = circuitPartition(input, { instanceId, pair: idx })
        if (uf.find(x) === uf.find(y)) continue
        if (uf.find(ra) === uf.find(x) && uf.find(rb) === uf.find(y)) {
          return { status: 'connected', instanceId, instrument, seriesPair: sp }
        }
        if (uf.find(ra) === uf.find(y) && uf.find(rb) === uf.find(x)) {
          reversedMatch = { status: 'reversed', instanceId, instrument, seriesPair: sp }
        }
      }
    }
    return reversedMatch
  }

  if (!mp.between) return undefined
  const [p, n] = mp.between.map(map) as [string, string]

  if (mp.kind === 'waveform' && differential) {
    for (const { instanceId, instrument } of input.instruments) {
      const channels = instrument.scope?.channels ?? []
      if (channels.length < 2) continue
      const ch1 = channels[0]
      const ch2 = channels[1]
      if (!ch1 || !ch2) continue
      const r1 = `${instanceId}.${ch1.positiveJack}`
      const r2 = `${instanceId}.${ch2.positiveJack}`
      const gnd = `${instanceId}.${ch1.negativeJack}`
      if (!wired.has(r1) || !wired.has(r2) || !wired.has(gnd)) continue
      if (full.find(r1) === full.find(p) && full.find(r2) === full.find(n)) {
        return {
          status: 'connected',
          instanceId,
          instrument,
          voltagePair: [ch1.positiveJack, ch2.positiveJack],
        }
      }
      if (full.find(r1) === full.find(n) && full.find(r2) === full.find(p)) {
        return {
          status: 'reversed',
          instanceId,
          instrument,
          voltagePair: [ch1.positiveJack, ch2.positiveJack],
        }
      }
    }
  }

  let reversedMatch:
    | { status: 'reversed'; instanceId: string; instrument: Instrument; voltagePair: [string, string] }
    | undefined
  for (const { instanceId, instrument } of input.instruments) {
    if (!instrumentMatchesMeasurePoint(instrument, mp)) continue
    for (const vp of instrument.measure?.voltage ?? []) {
      const ra = `${instanceId}.${vp[0]}`
      const rb = `${instanceId}.${vp[1]}`
      if (!wired.has(ra) || !wired.has(rb)) continue
      if (full.find(ra) === full.find(p) && full.find(rb) === full.find(n)) {
        return { status: 'connected', instanceId, instrument, voltagePair: vp }
      }
      if (full.find(ra) === full.find(n) && full.find(rb) === full.find(p)) {
        reversedMatch = { status: 'reversed', instanceId, instrument, voltagePair: vp }
      }
    }
  }
  return reversedMatch
}

function isMeasurePointShortedByWire(
  mp: MeasurePoint,
  input: CheckInput,
  expected: UnionFind<string>,
  full: UnionFind<string>,
  plain: UnionFind<string>,
  internalsOnly: UnionFind<string>,
  wired: Set<string>,
): boolean {
  const map = refMapper(input)
  if (mp.kind === 'current' && mp.branch) {
    const [x, y] = mp.branch.map(map) as [string, string]
    return (
      wired.has(x) && wired.has(y) && internalsOnly.find(x) !== internalsOnly.find(y) && plain.find(x) === plain.find(y)
    )
  }
  if (mp.kind === 'power' && mp.between && mp.branch) {
    const [p, n] = mp.between.map(map) as [string, string]
    const [x, y] = mp.branch.map(map) as [string, string]
    const vShort = expected.find(p) !== expected.find(n) && full.find(p) === full.find(n)
    const iShort =
      wired.has(x) && wired.has(y) && internalsOnly.find(x) !== internalsOnly.find(y) && plain.find(x) === plain.find(y)
    return vShort || iShort
  }
  if (mp.between) {
    const [p, n] = mp.between.map(map) as [string, string]
    return expected.find(p) !== expected.find(n) && full.find(p) === full.find(n)
  }
  return false
}

function measureKindToGuideKind(kind: MeasurePoint['kind']): GuideLinkKind {
  if (kind === 'current') return 'measure-current'
  if (kind === 'waveform') return 'measure-waveform'
  if (kind === 'power') return 'measure-power'
  return 'measure-voltage'
}

/**
 * 统一的步骤引导推导引擎（零项目编号分支，自动覆盖全部 61 个项目 × 324 个步骤）。
 * 保证与 checkWiring、3D 语义高亮、快捷落点浮窗共用同一套拓扑与测量规则。
 */
export function deriveStepGuide({
  project,
  taskState,
  checkInput,
  instrumentCatalog,
  powered,
  selectedRow = 0,
}: StepGuideInput): StepGuide {
  const step = currentTaskStep(project, taskState)
  const totalSteps = project.steps.length
  if (!step) {
    return {
      stepIndex: totalSteps,
      totalSteps,
      phase: 'completed',
      instruments: [],
      wires: { show: false, total: 0, connected: 0, missing: [], blocked: [], extra: [] },
      measurements: [],
      readiness: {
        items: [{ id: 'done', label: '本项目全部步骤已完成', ok: true }],
        allReady: true,
        nextActionSummary: '全部步骤已完成，可查看曲线或导出实训报告',
      },
    }
  }

  const stepIndex = project.steps.findIndex((entry) => entry.id === step.id)
  const reqMeasureIds = requiredMeasurements(step)
  const hasLaterWiringStep = project.steps.slice(stepIndex + 1).some((entry) => Boolean(entry.checkWiring))
  const isPrepareStep = !step.checkWiring && !step.referenceNets && reqMeasureIds.length === 0 && hasLaterWiringStep
  const isAnalyseStep =
    !step.checkWiring &&
    reqMeasureIds.length === 0 &&
    (Boolean(step.recordTable) || stepIndex === totalSteps - 1) &&
    !isPrepareStep

  const phase: StepGuide['phase'] = isPrepareStep
    ? 'prepare'
    : isAnalyseStep
      ? 'analyse'
      : reqMeasureIds.length > 0
        ? 'measure'
        : 'wire'

  const ref = scopedReference(project, step)
  const map = refMapper(checkInput)
  const full = circuitPartition(checkInput)
  const plain = plainWirePartition(checkInput)
  const wired = wiredJacks(checkInput)
  const internalsOnly = new UnionFind<string>()
  applyModuleInternals(internalsOnly, checkInput, wired)
  const expected = buildExpectedPartition(checkInput, ref.nets)
  const mpLabels = measurePointLabelMap(project, checkInput)

  // 1. 拓扑分析（与 checkTopology 口径完全一致；排除需由电流表串联闭合的支路，防止普通导线旁路电流表）
  const seriesBranches = reqMeasureIds
    .map((id) => project.reference.measurePoints.find((entry) => entry.id === id))
    .filter((entry): entry is MeasurePoint => Boolean(entry?.branch))
    .map((entry) => entry.branch as [string, string])
  const netAnalysis = analyzeReferenceNets(ref.nets, checkInput, seriesBranches)
  const dangers = detectDanger(checkInput)
  const topoIssues = checkTopology(checkInput, ref, { measurePointLabels: mpLabels })
  const extraIssues: WiringIssue[] = [...dangers, ...topoIssues.filter((issue) => issue.code === 'extra-connection')]

  const extraWires: StepExtraWireItem[] = extraIssues.map((issue, idx) => {
    const jacks = issue.jacks
    const isMeasureShort = Boolean(issue.shortedMeasurePointId)
    const badges: EndpointBadge[] = jacks.slice(0, 2).map((jackRef) => ({
      jackRef,
      text: isMeasureShort ? '拆除短接线' : '多余连线',
      tone: 'destructive',
    }))
    return {
      key: `extra:${issue.code}:${jacks.join(':')}:${idx}`,
      code: issue.code,
      message: issue.message,
      jacks,
      isMeasureShort,
      highlight: {
        kind: 'wire-remove',
        jacks,
        endpointBadges: badges,
        source: issue.code === 'source-short' || issue.code === 'ammeter-across-source' ? 'danger' : 'step',
      },
    }
  })

  const missingWireItems: StepWireGuideItem[] = netAnalysis.missingLinks.map(([a, b]) => {
    const label = `${shortJackLabel(checkInput, a)} → ${shortJackLabel(checkInput, b)}`
    return {
      key: `net:${a}:${b}`,
      a,
      b,
      label,
      highlight: {
        kind: 'wire',
        jacks: [a, b],
        guidePair: [a, b],
        endpointBadges: [
          { jackRef: a, text: '起点', tone: 'primary' },
          { jackRef: b, text: '终点', tone: 'primary' },
        ],
        source: 'step',
      },
    }
  })

  const blockedWireItems: StepBlockedWireItem[] = netAnalysis.blockedByInstrument.map((blocked, idx) => {
    const ins = instrumentCatalog.find((entry) => entry.id === blocked.missingInstrumentId)
    const insName = ins?.name ?? blocked.missingInstrumentId
    return {
      key: `blocked:${blocked.fromRef}:${blocked.toRef}:${idx}`,
      instrumentId: blocked.missingInstrumentId,
      instrumentName: insName,
      label: `${fullJackLabel(checkInput, blocked.fromRef, instrumentCatalog)} → ${shortJackLabel(checkInput, blocked.toRef)}`,
    }
  })

  // 2. 测量点物理合并去重 + 仪表端子分配
  const stepMps = reqMeasureIds
    .map((id) => project.reference.measurePoints.find((entry) => entry.id === id))
    .filter((entry): entry is MeasurePoint => Boolean(entry))

  // 判断双通道示波器是否存在差分测点（同一步骤里有两个不同参考端的 waveform，如 MD-03 的 VCE = C − E）
  const waveGroupsByNeg = new Map<string, MeasurePoint[]>()
  for (const mp of stepMps) {
    if (mp.kind !== 'waveform' || !mp.between) continue
    const negRoot = expected.find(map(mp.between[1]))
    const list = waveGroupsByNeg.get(negRoot) ?? []
    list.push(mp)
    waveGroupsByNeg.set(negRoot, list)
  }
  let primaryWaveGroundRoot: string | undefined
  if (waveGroupsByNeg.size > 1) {
    // 优先把连接到公共地（连接点数多或名称含 GND）的作为示波器公共地参考
    let bestScore = -1
    for (const [root, mps] of waveGroupsByNeg.entries()) {
      const sampleNeg = mps[0]?.between?.[1] ?? ''
      const isGndName = /GND|COM|N$/i.test(sampleNeg) ? 10 : 0
      const score = isGndName + mps.length
      if (score > bestScore) {
        bestScore = score
        primaryWaveGroundRoot = root
      }
    }
  }

  const physicalGroups: { signature: string; primary: MeasurePoint; mps: MeasurePoint[]; differential: boolean }[] = []
  const seenSig = new Map<string, number>()
  for (const mp of stepMps) {
    const differential =
      mp.kind === 'waveform' &&
      mp.between !== undefined &&
      primaryWaveGroundRoot !== undefined &&
      expected.find(map(mp.between[1])) !== primaryWaveGroundRoot
    const signature = `${mp.kind}|${mp.mode ?? ''}|${(mp.between ?? []).join(',')}|${(mp.branch ?? []).join(',')}|${differential ? 'diff' : 'se'}`
    const existingIdx = seenSig.get(signature)
    const existingGroup = existingIdx !== undefined ? physicalGroups[existingIdx] : undefined
    if (existingGroup) {
      existingGroup.mps.push(mp)
    } else {
      seenSig.set(signature, physicalGroups.length)
      physicalGroups.push({ signature, primary: mp, mps: [mp], differential })
    }
  }

  const usedChannelKeys = new Set<string>()
  const measurements: StepMeasureGuideItem[] = []
  const requiredInstrumentsMap = new Map<string, string>()

  // 记录本步网络引用的台式仪器（例如 ins-func-gen）
  const inspectNetsForDesktop = isPrepareStep ? project.reference.nets : ref.nets
  for (const net of inspectNetsForDesktop) {
    for (const rawRef of net) {
      const resolved = resolveReferenceJack(rawRef, checkInput)
      const owner = rawRef.slice(0, rawRef.indexOf('.'))
      const catalogIns = instrumentCatalog.find((entry) => entry.id === owner && entry.mounting === 'desktop')
      if (catalogIns) {
        requiredInstrumentsMap.set(catalogIns.id, '主电路信号源')
      } else if (resolved.missingInstrumentId) {
        const missingIns = instrumentCatalog.find((entry) => entry.id === resolved.missingInstrumentId)
        if (missingIns?.mounting === 'desktop') {
          requiredInstrumentsMap.set(missingIns.id, '主电路连线所需')
        }
      }
    }
  }

  // 在 prepare 步骤，也收集整个项目测量所需的主要台式仪表（供学生提前在准备步全部上台）
  if (isPrepareStep) {
    for (const allowedId of project.allowedInstruments) {
      const ins = instrumentCatalog.find((entry) => entry.id === allowedId && entry.mounting === 'desktop')
      if (!ins) continue
      if (requiredInstrumentsMap.has(ins.id)) continue
      const neededByProjectMp = project.reference.measurePoints.some((mp) => {
        if (mp.kind === 'waveform') return ins.kind === 'scope'
        if (mp.kind === 'voltage' && mp.mode === 'acv') return ins.kind === 'acMillivolt'
        if (mp.kind === 'current' && mp.mode === 'dca') return ins.kind === 'galvanometer'
        return false
      })
      if (neededByProjectMp) {
        const reason =
          ins.kind === 'scope'
            ? '波形测量'
            : ins.kind === 'acMillivolt'
              ? '交流电压测量'
              : ins.kind === 'galvanometer'
                ? '桥路检流测量'
                : '实训测量'
        requiredInstrumentsMap.set(ins.id, reason)
      }
    }
  }

  for (const group of physicalGroups) {
    const mp = group.primary
    const titles = [
      ...new Set(group.mps.map((entry) => mpLabels[entry.id] ?? fallbackMeasurePointLabel(entry, checkInput))),
    ]
    const title = titles.length <= 2 ? titles.join(' / ') : `${titles.slice(0, 2).join('、')} 等 ${titles.length} 项`
    const between = mp.between ? (mp.between.map(map) as [string, string]) : undefined
    const branch = mp.branch ? (mp.branch.map(map) as [string, string]) : undefined
    const targetJacks =
      mp.kind === 'power' && between && branch
        ? [...between, ...branch]
        : mp.kind === 'current' && branch
          ? [...branch]
          : between
            ? [...between]
            : []

    const connected = detectConnectedMeter(mp, checkInput, full, wired, group.differential)
    const shortedByWire =
      !connected && isMeasurePointShortedByWire(mp, checkInput, expected, full, plain, internalsOnly, wired)

    // 选择推荐（或已连接）的仪表和端子
    const candidates = preferredInstrumentCandidates(project, mp, checkInput, instrumentCatalog)
    let chosenInstrument: Instrument | undefined = connected?.instrument
    let chosenInstanceId: string | undefined = connected?.instanceId
    let chosenVoltagePair: [string, string] | undefined = connected?.voltagePair
    let chosenSeriesPair: [string, string] | undefined = connected?.seriesPair

    if (!chosenInstrument) {
      // 优先选择有空闲通道的候选仪表
      for (const candidate of candidates) {
        const placed = checkInput.instruments.find((entry) => entry.instrument.id === candidate.id)
        const keyOwner = placed?.instanceId ?? candidate.id
        if (mp.kind === 'power') {
          const vp = candidate.measure?.voltage[0]
          const sp = candidate.measure?.series[0]
          if (vp && sp) {
            chosenInstrument = candidate
            chosenInstanceId = placed?.instanceId
            chosenVoltagePair = vp
            chosenSeriesPair = sp
            usedChannelKeys.add(`${keyOwner}:${vp.join(':')}`)
            usedChannelKeys.add(`${keyOwner}:${sp.join(':')}`)
            break
          }
          continue
        }
        if (mp.kind === 'waveform' && group.differential && candidate.scope && candidate.scope.channels.length >= 2) {
          const [ch1, ch2] = candidate.scope.channels
          if (ch1 && ch2) {
            chosenInstrument = candidate
            chosenInstanceId = placed?.instanceId
            chosenVoltagePair = [ch1.positiveJack, ch2.positiveJack]
            usedChannelKeys.add(`${keyOwner}:${ch2.positiveJack}:${ch2.negativeJack}`)
            break
          }
        }
        const pairs = terminalPairsForMeasure(candidate, mp)
        const freePair = pairs.find((pair) => !usedChannelKeys.has(`${keyOwner}:${pair.join(':')}`))
        if (freePair) {
          chosenInstrument = candidate
          chosenInstanceId = placed?.instanceId
          if (mp.kind === 'current') chosenSeriesPair = freePair
          else chosenVoltagePair = freePair
          usedChannelKeys.add(`${keyOwner}:${freePair.join(':')}`)
          break
        }
      }
      // 全部通道都被前序测点占用（如数字电路多输出顺序探测）时，回退至首选表（提示移动表笔）
      if (!chosenInstrument && candidates[0]) {
        const fallback = candidates[0]
        const placed = checkInput.instruments.find((entry) => entry.instrument.id === fallback.id)
        chosenInstrument = fallback
        chosenInstanceId = placed?.instanceId
        if (mp.kind === 'power') {
          chosenVoltagePair = fallback.measure?.voltage[0]
          chosenSeriesPair = fallback.measure?.series[0]
        } else if (mp.kind === 'current') {
          chosenSeriesPair = fallback.measure?.series[0]
        } else {
          chosenVoltagePair = fallback.measure?.voltage[0]
        }
      }
    } else if (chosenInstanceId) {
      if (chosenVoltagePair) usedChannelKeys.add(`${chosenInstanceId}:${chosenVoltagePair.join(':')}`)
      if (chosenSeriesPair) usedChannelKeys.add(`${chosenInstanceId}:${chosenSeriesPair.join(':')}`)
    }

    const fallbackIns = chosenInstrument ?? candidates[0] ?? instrumentCatalog[0]
    if (!fallbackIns) continue
    const instrumentPlaced = Boolean(chosenInstanceId)
    if (fallbackIns.mounting === 'desktop') {
      const reason =
        mp.kind === 'waveform'
          ? '测量波形'
          : mp.kind === 'current'
            ? '测量电流'
            : mp.mode === 'acv'
              ? '测量交流电压'
              : '测量电压'
      if (!requiredInstrumentsMap.has(fallbackIns.id)) {
        requiredInstrumentsMap.set(fallbackIns.id, reason)
      }
    }

    const modeLabel =
      mp.kind === 'power'
        ? '功率表四端接入'
        : mp.kind === 'current'
          ? '串入电流表'
          : mp.kind === 'waveform'
            ? group.differential
              ? '示波器差分探头'
              : '示波器探头'
            : '并联电压表'

    const probeGuides: ProbeGuidePair[] = []
    const endpointBadges: EndpointBadge[] = []
    const badgeTone: EndpointBadgeTone = shortedByWire ? 'destructive' : 'warning'

    if (mp.kind === 'power' && between && branch) {
      const [p, n] = between
      const [x, y] = branch
      endpointBadges.push(
        { jackRef: p, text: '电压 U（+）', tone: badgeTone },
        { jackRef: n, text: '电压 *U（−）', tone: badgeTone },
        { jackRef: x, text: '电流入 I', tone: badgeTone },
        { jackRef: y, text: '电流出 *I', tone: badgeTone },
      )
      if (chosenInstanceId && chosenVoltagePair && chosenSeriesPair) {
        const [vp, vn] = chosenVoltagePair
        const [ip, ineg] = chosenSeriesPair
        const rvp = `${chosenInstanceId}.${vp}`
        const rvn = `${chosenInstanceId}.${vn}`
        const rip = `${chosenInstanceId}.${ip}`
        const rin = `${chosenInstanceId}.${ineg}`
        probeGuides.push(
          {
            meterJack: rvp,
            targetJack: p,
            role: 'positive',
            meterLabel: shortJackLabel(checkInput, rvp),
            targetBadge: '电压 U（+）',
            connected: wired.has(rvp) && full.find(rvp) === full.find(p),
          },
          {
            meterJack: rvn,
            targetJack: n,
            role: 'negative',
            meterLabel: shortJackLabel(checkInput, rvn),
            targetBadge: '电压 *U（−）',
            connected: wired.has(rvn) && full.find(rvn) === full.find(n),
          },
          {
            meterJack: rip,
            targetJack: x,
            role: 'current-in',
            meterLabel: shortJackLabel(checkInput, rip),
            targetBadge: '电流入 I',
            connected: wired.has(rip) && plain.find(rip) === plain.find(x),
          },
          {
            meterJack: rin,
            targetJack: y,
            role: 'current-out',
            meterLabel: shortJackLabel(checkInput, rin),
            targetBadge: '电流出 *I',
            connected: wired.has(rin) && plain.find(rin) === plain.find(y),
          },
        )
      }
    } else if (mp.kind === 'current' && branch) {
      const [x, y] = branch
      endpointBadges.push(
        { jackRef: x, text: shortedByWire ? '拆短线·接表 +' : '电流入（接表 +）', tone: badgeTone },
        { jackRef: y, text: shortedByWire ? '拆短线·接表 −' : '电流出（接表 −）', tone: badgeTone },
      )
      if (chosenInstanceId && chosenSeriesPair) {
        const [ip, ineg] = chosenSeriesPair
        const rip = `${chosenInstanceId}.${ip}`
        const rin = `${chosenInstanceId}.${ineg}`
        probeGuides.push(
          {
            meterJack: rip,
            targetJack: x,
            role: 'current-in',
            meterLabel: shortJackLabel(checkInput, rip),
            targetBadge: '电流入（+）',
            connected: wired.has(rip) && plain.find(rip) === plain.find(x),
          },
          {
            meterJack: rin,
            targetJack: y,
            role: 'current-out',
            meterLabel: shortJackLabel(checkInput, rin),
            targetBadge: '电流出（−）',
            connected: wired.has(rin) && plain.find(rin) === plain.find(y),
          },
        )
      }
    } else if (between) {
      const [p, n] = between
      const posMeterLabel = chosenVoltagePair
        ? shortJackLabel(checkInput, `${chosenInstanceId ?? fallbackIns.id}.${chosenVoltagePair[0]}`)
        : '+'
      const negMeterLabel = chosenVoltagePair
        ? shortJackLabel(checkInput, `${chosenInstanceId ?? fallbackIns.id}.${chosenVoltagePair[1]}`)
        : '−'

      if (mp.kind === 'waveform' && group.differential) {
        endpointBadges.push(
          { jackRef: p, text: `接 ${posMeterLabel}（+）`, tone: badgeTone },
          { jackRef: n, text: `接 ${negMeterLabel}（−）`, tone: badgeTone },
        )
      } else if (mp.kind === 'waveform') {
        endpointBadges.push(
          { jackRef: p, text: shortedByWire ? `拆短线·接 ${posMeterLabel}` : `接 ${posMeterLabel}`, tone: badgeTone },
          { jackRef: n, text: shortedByWire ? '拆短线·接 GND' : '接示波器 GND', tone: badgeTone },
        )
      } else {
        endpointBadges.push(
          { jackRef: p, text: shortedByWire ? '拆短线·接表 +' : '接表 +', tone: badgeTone },
          { jackRef: n, text: shortedByWire ? '拆短线·接表 −' : '接表 −', tone: badgeTone },
        )
      }

      if (chosenInstanceId && chosenVoltagePair) {
        const [vp, vn] = chosenVoltagePair
        const rvp = `${chosenInstanceId}.${vp}`
        const rvn = `${chosenInstanceId}.${vn}`
        probeGuides.push(
          {
            meterJack: rvp,
            targetJack: p,
            role: mp.kind === 'waveform' ? 'scope-ch' : 'positive',
            meterLabel: posMeterLabel,
            targetBadge: mp.kind === 'waveform' ? `接 ${posMeterLabel}` : '接表 +',
            connected: wired.has(rvp) && full.find(rvp) === full.find(p),
          },
          {
            meterJack: rvn,
            targetJack: n,
            role: mp.kind === 'waveform' ? (group.differential ? 'scope-ch' : 'scope-gnd') : 'negative',
            meterLabel: negMeterLabel,
            targetBadge: mp.kind === 'waveform' ? (group.differential ? `接 ${negMeterLabel}` : '接 GND') : '接表 −',
            connected: wired.has(rvn) && full.find(rvn) === full.find(n),
          },
        )
      }
    }

    const status: StepMeasureStatus = connected
      ? connected.status
      : shortedByWire
        ? 'shorted-by-wire'
        : !instrumentPlaced
          ? 'need-instrument'
          : 'todo'

    const statusText =
      status === 'connected'
        ? '已接好'
        : status === 'reversed'
          ? '极性接反'
          : status === 'shorted-by-wire'
            ? '误用导线短接，请拆线改接表'
            : status === 'need-instrument'
              ? `请先将${fallbackIns.name}上台`
              : '待接表'

    const connectionSummary = (() => {
      if (mp.kind === 'power' && between && branch) {
        return `${fallbackIns.name}：电压 U/*U 并联 ${shortJackLabel(checkInput, between[0])}/${shortJackLabel(checkInput, between[1])}，电流 I/*I 串入 ${shortJackLabel(checkInput, branch[0])}/${shortJackLabel(checkInput, branch[1])}`
      }
      if (mp.kind === 'current' && branch) {
        const posLbl = chosenSeriesPair
          ? shortJackLabel(checkInput, `${chosenInstanceId ?? fallbackIns.id}.${chosenSeriesPair[0]}`)
          : '+'
        const negLbl = chosenSeriesPair
          ? shortJackLabel(checkInput, `${chosenInstanceId ?? fallbackIns.id}.${chosenSeriesPair[1]}`)
          : '−'
        return `${fallbackIns.name}（串入）：${posLbl} → ${shortJackLabel(checkInput, branch[0])}，${negLbl} → ${shortJackLabel(checkInput, branch[1])}`
      }
      if (between) {
        const posLbl = chosenVoltagePair
          ? shortJackLabel(checkInput, `${chosenInstanceId ?? fallbackIns.id}.${chosenVoltagePair[0]}`)
          : '+'
        const negLbl = chosenVoltagePair
          ? shortJackLabel(checkInput, `${chosenInstanceId ?? fallbackIns.id}.${chosenVoltagePair[1]}`)
          : '−'
        if (mp.kind === 'waveform' && group.differential) {
          return `${fallbackIns.name}（差分）：${posLbl} → ${shortJackLabel(checkInput, between[0])}，${negLbl} → ${shortJackLabel(checkInput, between[1])}（GND 保持接板地）`
        }
        return `${fallbackIns.name}（并联）：${posLbl} → ${shortJackLabel(checkInput, between[0])}，${negLbl} → ${shortJackLabel(checkInput, between[1])}`
      }
      return fallbackIns.name
    })()

    const highlight: HighlightSpec = shortedByWire
      ? {
          kind: 'wire-remove',
          jacks: targetJacks,
          endpointBadges,
          instrumentId: fallbackIns.id,
          ...(chosenInstanceId ? { instrumentInstanceId: chosenInstanceId } : {}),
          source: 'step',
        }
      : {
          kind: measureKindToGuideKind(mp.kind),
          jacks: targetJacks,
          ...(probeGuides.length ? { probeGuides } : {}),
          endpointBadges,
          instrumentId: fallbackIns.id,
          ...(chosenInstanceId ? { instrumentInstanceId: chosenInstanceId } : {}),
          source: 'step',
        }

    measurements.push({
      key: `mp:${mp.id}`,
      measurePointIds: group.mps.map((entry) => entry.id),
      title,
      kind: mp.kind,
      ...(mp.mode ? { mode: mp.mode } : {}),
      modeLabel,
      differential: group.differential,
      targetJacks,
      ...(between ? { between } : {}),
      ...(branch ? { branch } : {}),
      status,
      statusText,
      instrumentId: fallbackIns.id,
      instrumentName: fallbackIns.name,
      instrumentMounting: fallbackIns.mounting,
      instrumentPlaced,
      ...(chosenInstanceId ? { instrumentInstanceId: chosenInstanceId } : {}),
      probeGuides,
      endpointBadges,
      connectionSummary,
      highlight,
    })
  }

  // 3. 整理所需台式仪器列表（未上台的排在前面）
  const instruments: StepInstrumentGuideItem[] = [...requiredInstrumentsMap.entries()]
    .map(([instrumentId, reason]) => {
      const ins = instrumentCatalog.find((entry) => entry.id === instrumentId)
      const placed = checkInput.instruments.find((entry) => entry.instrument.id === instrumentId)
      return {
        instrumentId,
        name: ins?.name ?? instrumentId,
        placed: Boolean(placed),
        ...(placed ? { instanceId: placed.instanceId } : {}),
        reason,
      }
    })
    .sort((a, b) => Number(a.placed) - Number(b.placed))

  // 4. 步骤完成门禁与微提示条摘要
  const showWires = (!isPrepareStep && !isAnalyseStep && netAnalysis.totalLinks > 0) || extraWires.length > 0
  const readinessItems: StepReadinessItem[] = []
  const unplacedInstruments = instruments.filter((item) => !item.placed)

  if (unplacedInstruments.length > 0) {
    readinessItems.push({
      id: 'instruments',
      label: `先从仪表柜上台：${unplacedInstruments.map((item) => item.name).join('、')}`,
      ok: false,
      severity: 'warning',
    })
  }
  if (extraWires.length > 0) {
    readinessItems.push({
      id: 'extra-wires',
      label: `拆除 ${extraWires.length} 处多余或短接导线`,
      ok: false,
      severity: 'error',
    })
  }
  if (showWires && (missingWireItems.length > 0 || blockedWireItems.length > 0)) {
    readinessItems.push({
      id: 'circuit-wires',
      label: `完成主电路连线（${netAnalysis.connectedLinks}/${netAnalysis.totalLinks}）`,
      ok: false,
      severity: 'info',
    })
  }
  const pendingMeasures = measurements.filter((item) => item.status !== 'connected' && item.status !== 'reversed')
  const reversedMeasures = measurements.filter((item) => item.status === 'reversed')
  if (pendingMeasures.length > 0) {
    const shortedCount = pendingMeasures.filter((item) => item.status === 'shorted-by-wire').length
    readinessItems.push({
      id: 'measure-wiring',
      label:
        shortedCount > 0
          ? `拆除测量点短接线并接入对应仪表（${measurements.length - pendingMeasures.length}/${measurements.length}）`
          : `接入测量仪表：${pendingMeasures
              .slice(0, 2)
              .map((item) => item.title)
              .join('、')}`,
      ok: false,
      severity: shortedCount > 0 ? 'error' : 'warning',
    })
  } else if (reversedMeasures.length > 0) {
    readinessItems.push({
      id: 'measure-polarity',
      label: `注意极性：${reversedMeasures.map((item) => item.title).join('、')} 表线反接`,
      ok: true,
      severity: 'warning',
    })
  }
  if (reqMeasureIds.length > 0 && pendingMeasures.length === 0 && !powered) {
    readinessItems.push({
      id: 'power-on',
      label: '点击“上电”获取真实读数后记录或完成步骤',
      ok: false,
      severity: 'info',
    })
  }
  if (step.recordTable && !tableRowComplete(project, taskState, step.recordTable, selectedRow)) {
    const tableTitle = project.dataTables.find((t) => t.id === step.recordTable)?.title ?? '数据记录表'
    readinessItems.push({
      id: 'record-table',
      label: `补齐「${tableTitle}」当前行测量数据`,
      ok: false,
      severity: 'info',
    })
  }

  const allReady = readinessItems.every((item) => item.ok)
  let primaryLocate: StepLocateTarget | undefined
  if (extraWires[0]?.jacks[0]) {
    primaryLocate = {
      jackRef: extraWires[0].jacks[0],
      highlight: extraWires[0].highlight,
      label: extraWires[0].isMeasureShort ? '定位短接点' : '定位多余线',
    }
  } else if (showWires && missingWireItems[0]) {
    primaryLocate = {
      jackRef: missingWireItems[0].a,
      highlight: missingWireItems[0].highlight,
      label: `定位导线：${missingWireItems[0].label}`,
    }
  } else if (pendingMeasures[0]?.targetJacks[0]) {
    primaryLocate = {
      jackRef: pendingMeasures[0].targetJacks[0],
      highlight: pendingMeasures[0].highlight,
      label: `定位测点：${pendingMeasures[0].title}`,
    }
  }

  const nextActionSummary = (() => {
    const firstExtra = extraWires[0]
    if (firstExtra) {
      return firstExtra.isMeasureShort
        ? '检测到导线短接测量点，请拆线后改接仪表'
        : `检测到 ${extraWires.length} 处多余/异常连线，请先拆除`
    }
    if (unplacedInstruments.length > 0) {
      return `先从右栏仪表柜上台：${unplacedInstruments.map((i) => i.name).join('、')}`
    }
    const firstWire = missingWireItems[0]
    if (showWires && firstWire) {
      return `主电路连线 ${netAnalysis.connectedLinks}/${netAnalysis.totalLinks} · 下一条：${firstWire.label}`
    }
    const firstMeasure = pendingMeasures[0]
    if (firstMeasure) {
      return `${firstMeasure.modeLabel}（${firstMeasure.title}）：${firstMeasure.instrumentName}`
    }
    if (reqMeasureIds.length > 0 && !powered) {
      return '接线已就绪，请点“上电”观察并记录真实读数'
    }
    if (step.recordTable && !tableRowComplete(project, taskState, step.recordTable, selectedRow)) {
      return '请核对并补齐数据记录表后完成本步'
    }
    if (isPrepareStep) {
      return '核对器材与初始档位后，点击“完成当前步骤”进入接线'
    }
    return '本步条件已满足，可点击“记录读数”或“完成当前步骤”'
  })()

  return {
    step,
    stepIndex,
    totalSteps,
    phase,
    instruments,
    wires: {
      show: showWires,
      total: netAnalysis.totalLinks,
      connected: netAnalysis.connectedLinks,
      missing: showWires ? missingWireItems : [],
      blocked: showWires ? blockedWireItems : [],
      extra: extraWires,
    },
    measurements,
    readiness: {
      items: readinessItems,
      allReady,
      nextActionSummary,
      ...(primaryLocate ? { primaryLocate } : {}),
    },
  }
}

/**
 * 将接线检查（checkWiring / detectDanger）产生的单条问题转为 3D 语义高亮规格，
 * 避免诊断报告把多余线或测点错误画成导线引导虚线。
 */
export function buildDiagnosticHighlight(issue: WiringIssue, guide?: StepGuide): HighlightSpec {
  const isDanger = issue.code === 'source-short' || issue.code === 'ammeter-across-source'
  const source: HighlightSpec['source'] = isDanger ? 'danger' : 'diagnostic'

  if (issue.code === 'missing-connection' && issue.jacks.length >= 2) {
    const [a, b] = issue.jacks as [string, string]
    return {
      kind: 'wire',
      jacks: [a, b],
      guidePair: [a, b],
      endpointBadges: [
        { jackRef: a, text: '起点', tone: 'primary' },
        { jackRef: b, text: '终点', tone: 'primary' },
      ],
      source,
    }
  }

  if (issue.code === 'extra-connection' || isDanger) {
    const tone: EndpointBadgeTone = 'destructive'
    const text = issue.shortedMeasurePointId
      ? '拆短线·改接表'
      : issue.code === 'source-short'
        ? '电源短接'
        : issue.code === 'ammeter-across-source'
          ? '电流表误并联'
          : '多余连线'
    return {
      kind: 'wire-remove',
      jacks: issue.jacks,
      endpointBadges: issue.jacks.slice(0, 2).map((jackRef) => ({ jackRef, text, tone })),
      source,
    }
  }

  // measure-missing / measure-polarity
  const mpId = issue.measurePointId
  if (mpId && guide) {
    const matched = guide.measurements.find((item) => item.measurePointIds.includes(mpId))
    if (matched) {
      return {
        ...matched.highlight,
        source,
      }
    }
  }

  const kind = measureKindToGuideKind(issue.measureKind ?? 'voltage')
  const tone: EndpointBadgeTone = issue.shortedMeasurePointId ? 'destructive' : 'warning'
  const badges: EndpointBadge[] = []
  const [j0, j1, j2, j3] = issue.jacks
  if (kind === 'measure-power' && j0 && j1 && j2 && j3) {
    badges.push(
      { jackRef: j0, text: '电压 U（+）', tone },
      { jackRef: j1, text: '电压 *U（−）', tone },
      { jackRef: j2, text: '电流入 I', tone },
      { jackRef: j3, text: '电流出 *I', tone },
    )
  } else if (kind === 'measure-current' && j0 && j1) {
    badges.push({ jackRef: j0, text: '电流入（接表 +）', tone }, { jackRef: j1, text: '电流出（接表 −）', tone })
  } else if (kind === 'measure-waveform' && j0 && j1) {
    badges.push({ jackRef: j0, text: '接示波器通道', tone }, { jackRef: j1, text: '接示波器 GND', tone })
  } else if (j0 && j1) {
    badges.push({ jackRef: j0, text: '接表 +', tone }, { jackRef: j1, text: '接表 −', tone })
  }

  // 若是导线误短接导致 measure-missing，同时用 wire-remove 标红短接导线
  return {
    kind: issue.shortedMeasurePointId ? 'wire-remove' : kind,
    jacks: issue.jacks,
    endpointBadges: badges,
    source,
  }
}

/**
 * 引导模式下，根据当前正在拉线的起点插孔（sourceJack）推导快捷落点浮窗的建议目标与避坑提醒。
 * 自主模式禁止调用或渲染此结果。
 */
export function deriveQuickTargetHints(
  guide: StepGuide | undefined,
  sourceJack: string | null,
  checkInput: CheckInput,
): { recommended: QuickTargetSuggestion[]; avoid: QuickTargetAvoid[] } {
  if (!guide || !sourceJack) return { recommended: [], avoid: [] }
  const uf = circuitPartition(checkInput)
  const sourceRoot = uf.find(sourceJack)
  const recMap = new Map<string, QuickTargetSuggestion>()
  const avoidMap = new Map<string, QuickTargetAvoid>()

  const addRec = (jackRef: string, kind: 'wire' | 'measure', reason: string) => {
    if (jackRef === sourceJack || recMap.has(jackRef)) return
    recMap.set(jackRef, { jackRef, kind, reason })
  }

  // 1. 匹配未连主电路参考线（支持起点与参考端点在同一连通组）
  for (const wire of guide.wires.missing) {
    if (uf.find(wire.a) === sourceRoot && uf.find(wire.b) !== sourceRoot) {
      addRec(wire.b, 'wire', '主电路连线')
    } else if (uf.find(wire.b) === sourceRoot && uf.find(wire.a) !== sourceRoot) {
      addRec(wire.a, 'wire', '主电路连线')
    }
  }

  // 2. 匹配待接测量点的双向映射（从挂箱孔→表端子，或从表端子→挂箱孔）
  for (const measure of guide.measurements) {
    if (measure.status === 'connected') continue
    for (const probe of measure.probeGuides) {
      if (probe.connected) continue
      if (probe.targetJack === sourceJack) {
        addRec(probe.meterJack, 'measure', `${measure.title} · ${probe.targetBadge}`)
      } else if (probe.meterJack === sourceJack) {
        addRec(probe.targetJack, 'measure', `${measure.title} · ${probe.targetBadge}`)
      }
    }
    // 防止用户把同一测量点的另一端当成普通导线落点直接短接
    const pairs: [string, string][] = []
    if (measure.between) pairs.push(measure.between)
    if (measure.branch) pairs.push(measure.branch)
    for (const [p, n] of pairs) {
      if (sourceJack === p && !recMap.has(n)) {
        avoidMap.set(n, { jackRef: n, reason: `${measure.title} 另一测量端，请勿用导线直接短接` })
      } else if (sourceJack === n && !recMap.has(p)) {
        avoidMap.set(p, { jackRef: p, reason: `${measure.title} 另一测量端，请勿用导线直接短接` })
      }
    }
  }

  return {
    recommended: [...recMap.values()],
    avoid: [...avoidMap.values()],
  }
}

export { jackLabeler }
