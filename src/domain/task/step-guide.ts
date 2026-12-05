import type { Instrument } from '../../shared/schema/instrument.ts'
import type { MeasurePoint, Project, Step } from '../../shared/schema/project.ts'
import { UnionFind } from '../circuit/union-find.ts'
import {
  activeInstrumentDefinition,
  getInstrumentDefaults,
  isMeasurementInstrument,
  resolveInstrument,
} from '../instruments/index.ts'
import { applyModuleInternals, circuitPartition, jackLabeler, wiredJacks } from '../wiring-check/common.ts'
import {
  analyzeReferenceNets,
  type CheckInput,
  checkTopology,
  detectDanger,
  differentialScopeGroundRoots,
  plainWirePartition,
  refMapper,
  resolveReferenceJack,
  type WiringIssue,
} from '../wiring-check/index.ts'
import type { FaultFlowState } from './fault-flow.ts'
import type { MeasurementSnapshot } from './measurements.ts'
import {
  allowsSequentialCapture,
  columnPoint,
  currentTaskStep,
  measureColumn,
  pendingFault,
  pendingTrial,
  requiredMeasurements,
  rowColumns,
  scopedReference,
  type TaskState,
  tableRowComplete,
} from './progress.ts'
import {
  compactDeviceName,
  effectiveStepSettings,
  evaluateTargetSettings,
  explicitStepSettings,
  formatSettingSummary,
  type TargetSettingGroupIssue,
} from './step-settings.ts'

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

export type GuideEndpoint = {
  jackRef: string
  deviceName: string
  jackLabel: string
  fullLabel: string
}

export type ProbeGuidePair = {
  meterJack: string
  targetJack: string
  role: 'positive' | 'negative' | 'current-in' | 'current-out' | 'scope-ch' | 'scope-gnd'
  meterLabel: string
  targetBadge: string
  connected: boolean
  meterEndpoint: GuideEndpoint
  targetEndpoint: GuideEndpoint
}

export type HighlightSpec = {
  kind: GuideLinkKind
  jacks: readonly string[]
  /** 仅在 kind === 'wire' 时存在：两点间绘制主电路虚线；测点与拆除项严禁填此字段。 */
  guidePair?: readonly [string, string]
  /** 精确待拆导线 ID（存在时 3D 优先标红这些导线）。 */
  wireIds?: readonly string[]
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
  from: GuideEndpoint
  to: GuideEndpoint
  label: string
  highlight: HighlightSpec
}

export type StepPlannedWireItem = StepWireGuideItem & {
  connected: boolean
  missingInstrumentId?: string
  missingInstrumentName?: string
}

export type StepBlockedWireItem = {
  key: string
  instrumentId: string
  instrumentName: string
  label: string
}

export type StepExtraWireItem = {
  key: string
  code: WiringIssue['code'] | 'stale-meter-wire'
  message: string
  shortMessage: string
  jacks: string[]
  issueJacks?: string[]
  wireId?: string
  from?: GuideEndpoint
  to?: GuideEndpoint
  isMeasureShort: boolean
  isStaleMeterLead: boolean
  highlight: HighlightSpec
}

export type StepMeasureStatus =
  | 'need-instrument'
  | 'shorted-by-wire'
  | 'todo'
  | 'wrong-setting'
  | 'reversed'
  | 'connected'
  | 'captured'
  | 'queued'

export type StepSettingIssue = {
  key: string
  instrumentId: string
  instanceId: string
  instrumentName: string
  message: string
  severity: 'warning' | 'error'
}

export type StepMeasureGuideItem = {
  key: string
  measurePointIds: string[]
  title: string
  kind: MeasurePoint['kind']
  mode?: MeasurePoint['mode']
  modeLabel: string
  differential: boolean
  deferred: boolean
  captured: boolean
  targetJacks: string[]
  between?: [string, string]
  branch?: [string, string]
  status: StepMeasureStatus
  statusText: string
  settingMessage?: string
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

export type StepActionKind =
  | 'power-off-first'
  | 'remove-wire'
  | 'place-instrument'
  | 'connect-wire'
  | 'connect-probe'
  | 'adjust-instrument'
  | 'open-controls'
  | 'open-fault'
  | 'power-on'
  | 'record-reading'
  | 'fill-table'
  | 'complete-step'
  | 'all-done'

export type StepPrimaryAction = {
  kind: StepActionKind
  tone: 'primary' | 'warning' | 'destructive' | 'success'
  title: string
  detail: string
  hudSummary: string
  progressText?: string
  ctaLabel: string
  from?: GuideEndpoint
  to?: GuideEndpoint
  wireId?: string
  instrumentId?: string
  instrumentInstanceId?: string
  control?: string
  /** 当前待调的电源/信号源/模块参数组（用于导航卡结构化差值展示及仪表面板目标控件高亮）。 */
  settingGroup?: TargetSettingGroupIssue
  locateTarget?: StepLocateTarget
}

export type StepGuide = {
  step?: Step
  stepIndex: number
  totalSteps: number
  stepTitle: string
  paramReminder?: string
  phase: 'prepare' | 'wire' | 'measure' | 'analyse' | 'completed'
  instruments: StepInstrumentGuideItem[]
  wires: {
    show: boolean
    total: number
    connected: number
    planned: StepPlannedWireItem[]
    missing: StepWireGuideItem[]
    blocked: StepBlockedWireItem[]
    extra: StepExtraWireItem[]
  }
  measurements: StepMeasureGuideItem[]
  settingIssues: StepSettingIssue[]
  /** 电源、信号发生器与模块控件的参数偏差组（由 step.settings 与 trials[].settings 统一推导）。 */
  targetSettingIssues: TargetSettingGroupIssue[]
  missingTableColumns: string[]
  /** 此刻唯一核心动作（供左栏单动作导航卡与 3D 左上角 HUD 共享唯一真源）。 */
  action: StepPrimaryAction
  /** 引导模式下 3D 自动聚焦高亮的当前这一根线或当前这 1 组测点。 */
  activeHighlight?: HighlightSpec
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
  /** 当前选中的数据表 ID（与任务状态栏及记录入口保持一致，避免未显式声明 step.dataTable 时漏判待记录列）。 */
  selectedTable?: string
  selectedRow?: number
  snapshot?: MeasurementSnapshot
  /** 各台仪表当前的低频档位/量程/通道设置（来自 useInstrumentPanels）。 */
  instrumentSettings?: Readonly<Record<string, Record<string, unknown>>>
  /** 各实训模块控件的当前数值（来自 circuitStore.controlValues）。 */
  controlValues?: Readonly<Record<string, number>>
  /** 本步骤已通过真实仿真采集的测量点 ID 集合（用于单步多测点分时轮测）。 */
  capturedMeasurePoints?: ReadonlySet<string>
  faultFlow?: FaultFlowState
  /** 可选：各测量仪表当前实时状态（仅检测 overload / error）。 */
  instrumentStatuses?: Readonly<Record<string, string>>
}

export type QuickTargetSuggestion = {
  jackRef: string
  kind: 'wire' | 'measure'
  reason: string
  primary?: boolean
}

export type QuickTargetAvoid = {
  jackRef: string
  reason: string
}

export { compactDeviceName }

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

function resolveEndpoint(input: CheckInput, jackRef: string, catalog?: readonly Instrument[]): GuideEndpoint {
  const dot = jackRef.indexOf('.')
  if (dot <= 0) {
    return { jackRef, deviceName: '', jackLabel: jackRef, fullLabel: jackRef }
  }
  const owner = jackRef.slice(0, dot)
  const jackId = jackRef.slice(dot + 1)
  const mod = input.modules.find((m) => m.instanceId === owner)
  if (mod) {
    const jack = mod.module.jacks.find((j) => j.id === jackId)
    const jackLabel = jack?.label ?? jackId
    return {
      jackRef,
      deviceName: compactDeviceName(mod.module.name),
      jackLabel,
      fullLabel: `${mod.module.name} · ${jackLabel}`,
    }
  }
  const ins =
    input.instruments.find((i) => i.instanceId === owner) ?? input.instruments.find((i) => i.instrument.id === owner)
  if (ins) {
    const jack = ins.instrument.jacks.find((j) => j.id === jackId)
    const jackLabel = jack?.label ?? jackId
    return {
      jackRef,
      deviceName: compactDeviceName(ins.instrument.name),
      jackLabel,
      fullLabel: `${ins.instrument.name} · ${jackLabel}`,
    }
  }
  const catalogIns = catalog?.find((entry) => entry.id === owner)
  if (catalogIns) {
    const jack = catalogIns.jacks.find((j) => j.id === jackId)
    const jackLabel = jack?.label ?? jackId
    return {
      jackRef,
      deviceName: compactDeviceName(catalogIns.name),
      jackLabel,
      fullLabel: `${catalogIns.name} · ${jackLabel}`,
    }
  }
  return { jackRef, deviceName: '', jackLabel: jackId, fullLabel: jackRef }
}

function formatEndpointPair(from: GuideEndpoint, to: GuideEndpoint, arrow = '→'): string {
  const sameDevice = from.deviceName !== '' && from.deviceName === to.deviceName
  const left = sameDevice || !from.deviceName ? from.jackLabel : `${from.deviceName} ${from.jackLabel}`
  const right = sameDevice || !to.deviceName ? to.jackLabel : `${to.deviceName} ${to.jackLabel}`
  return `${left} ${arrow} ${right}`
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
export function measurePointLabelMap(project: Project, input?: CheckInput, step?: Step): Record<string, string> {
  const map: Record<string, string> = {}
  for (const mp of project.reference.measurePoints) {
    const col = measureColumn(project, mp.id, step)
    map[mp.id] = col?.title ?? fallbackMeasurePointLabel(mp, input)
  }
  return map
}

/**
 * 为折叠式步骤目录生成简短易扫读的一行步骤标题（零项目编号分支）。
 */
export function summarizeStepTitle(
  project: Project,
  step: Step,
  stepIndex: number,
  mpLabels?: Readonly<Record<string, string>>,
): string {
  const req = requiredMeasurements(step)
  const hasLaterWiring = project.steps.slice(stepIndex + 1).some((entry) => Boolean(entry.checkWiring))
  const isPrepare = !step.checkWiring && !step.referenceNets && req.length === 0 && hasLaterWiring
  const isAnalyse =
    !step.checkWiring &&
    req.length === 0 &&
    (Boolean(step.recordTable) || stepIndex === project.steps.length - 1) &&
    !isPrepare

  // 优先提取“阶段 X（...）”中的括号主题
  const stageMatch = /^阶段\s*[\dA-Za-z]+\s*[（(]([^）)]+)[）)]/.exec(step.text)
  if (stageMatch?.[1]) {
    const raw = stageMatch[1].trim()
    return raw.length > 16 ? `${raw.slice(0, 15)}…` : raw
  }
  if (isPrepare) return '准备器材与初始设置'
  if (isAnalyse) return '核对数据与思考题'
  if (step.checkWiring && req.length === 0) return '搭建并检查主电路'
  if (req.length > 0) {
    const names = [...new Set(req.map((id) => mpLabels?.[id] ?? id))]
    const prefix = step.checkWiring
      ? '接线并测'
      : step.text.includes('扫频')
        ? '扫频测'
        : step.expect
          ? '实测验证'
          : '测量'
    if (names.length === 1) return `${prefix} ${names[0]}`
    if (names.length === 2) return `${prefix} ${names[0]}、${names[1]}`
    return `分项测量 ${names[0]} 等 ${names.length} 项`
  }
  // 兜底：取首句简洁主干
  const firstClause = step.text.split(/[。；;！!]/)[0]?.trim() ?? ''
  return firstClause.length > 16 ? `${firstClause.slice(0, 15)}…` : firstClause || `步骤 ${stepIndex + 1}`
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

function collectCurrentSocketJacks(input: CheckInput): Set<string> {
  const set = new Set<string>()
  for (const { instanceId, module } of input.modules) {
    for (const jp of module.internalJumpers ?? []) {
      if (jp.kind === 'currentSocket') {
        set.add(`${instanceId}.${jp.a}`)
        set.add(`${instanceId}.${jp.b}`)
      }
    }
  }
  return set
}

function buildDirectWirePartition(input: CheckInput): UnionFind<string> {
  const uf = new UnionFind<string>()
  for (const { instanceId, module } of input.modules) {
    for (const j of module.jacks) uf.add(`${instanceId}.${j.id}`)
  }
  for (const { instanceId, instrument } of input.instruments) {
    for (const j of instrument.jacks) uf.add(`${instanceId}.${j.id}`)
  }
  for (const wire of input.wires) uf.union(wire.a, wire.b)
  return uf
}

function buildOpenSocketsPlain(input: CheckInput, currentSocketJacks: Set<string>): UnionFind<string> {
  const uf = new UnionFind<string>()
  applyModuleInternals(uf, input, currentSocketJacks)
  for (const { instanceId, instrument } of input.instruments) {
    for (const j of instrument.jacks) uf.add(`${instanceId}.${j.id}`)
  }
  for (const wire of input.wires) uf.union(wire.a, wire.b)
  return uf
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
  // 双通道交流毫伏表单次只能读 1 个选定通道，引导分配默认用 CH1 避免双通道同时采集冲突
  if (instrument.kind === 'acMillivolt' && instrument.measure?.voltage.length) {
    const first = instrument.measure.voltage[0]
    return first ? [first] : []
  }
  return instrument.measure?.voltage ?? []
}

function buildExpectedPartition(
  input: CheckInput,
  nets: readonly (readonly string[])[],
  openSockets: Set<string> = new Set(),
): UnionFind<string> {
  const map = refMapper(input)
  const expected = new UnionFind<string>()
  applyModuleInternals(expected, input, openSockets)
  for (const { instanceId, instrument } of input.instruments) {
    for (const j of instrument.jacks) expected.add(`${instanceId}.${j.id}`)
  }
  for (const net of nets) {
    const [first, ...rest] = net.map(map)
    for (const j of rest) expected.union(first as string, j)
  }
  return expected
}

function buildEffectiveCheckInput(
  rawInput: CheckInput,
  instrumentSettings?: Readonly<Record<string, Record<string, unknown>>>,
): CheckInput {
  if (!instrumentSettings) return rawInput
  return {
    modules: rawInput.modules,
    wires: rawInput.wires,
    instruments: rawInput.instruments.map((entry) => {
      if (!isMeasurementInstrument(entry.instrument)) return entry
      const settings = instrumentSettings[entry.instanceId]
      if (!settings) return entry
      try {
        const resolved = resolveInstrument(entry.instrument, settings)
        return { instanceId: entry.instanceId, instrument: activeInstrumentDefinition(resolved) }
      } catch {
        return entry
      }
    }),
  }
}

function modeChineseName(mode?: MeasurePoint['mode']): string {
  if (mode === 'dcv') return '直流电压（DCV）'
  if (mode === 'acv') return '交流电压（ACV）'
  if (mode === 'dca') return '直流电流（DCA）'
  if (mode === 'aca') return '交流电流（ACA）'
  return '测量'
}

function evaluateInstrumentSettingIssue(params: {
  instrument: Instrument
  instanceId: string
  mp: MeasurePoint
  step: Step
  groupMps: readonly MeasurePoint[]
  chosenVoltagePair?: [string, string]
  chosenSeriesPair?: [string, string]
  instrumentSettings?: Readonly<Record<string, Record<string, unknown>>>
  instrumentStatuses?: Readonly<Record<string, string>>
}): StepSettingIssue | undefined {
  const {
    instrument,
    instanceId,
    mp,
    step,
    groupMps,
    chosenVoltagePair,
    chosenSeriesPair,
    instrumentSettings,
    instrumentStatuses,
  } = params
  if (!isMeasurementInstrument(instrument) || mp.kind === 'waveform') return undefined

  const rawSettings = instrumentSettings?.[instanceId]
  const effectiveSettings = rawSettings ?? getInstrumentDefaults(instrument)
  let resolved: ReturnType<typeof resolveInstrument>
  try {
    resolved = resolveInstrument(instrument, effectiveSettings)
  } catch {
    return undefined
  }

  const shortName = compactDeviceName(instrument.name)

  // 1. 实时超量程或错误
  const liveStatus = instrumentStatuses?.[instanceId]
  if (liveStatus === 'overload') {
    const larger = instrument.ranges.find((r) => (!mp.mode || r.mode === mp.mode) && r.full > resolved.fullScale)
    return {
      key: `setting:${instanceId}:overload`,
      instrumentId: instrument.id,
      instanceId,
      instrumentName: instrument.name,
      severity: 'error',
      message: larger
        ? `${shortName}超量程（OL.），请调大至 ${larger.label ?? larger.id} 或更高档位`
        : (step.overloadHint?.text ?? `${shortName}已达最大量程，请降低输入并核对接线。`),
    }
  }

  // 2. 测量模式不匹配（典型：数字万用表留在默认 DCV 档却用于测 DCA/ACA/ACV）
  if (mp.mode && resolved.mode !== mp.mode) {
    const suggested = instrument.ranges.find((r) => r.mode === mp.mode)
    return {
      key: `setting:${instanceId}:mode:${mp.mode}`,
      instrumentId: instrument.id,
      instanceId,
      instrumentName: instrument.name,
      severity: 'error',
      message: suggested
        ? `将${shortName}切至${modeChineseName(mp.mode)}档（如 ${suggested.label ?? suggested.id}）`
        : `将${shortName}切至${modeChineseName(mp.mode)}档`,
    }
  }

  // 3. 通道或电流插孔不匹配（如交流毫伏表接 CH2 但面板选 CH1；或万用表接 10A 孔但在 mA 档）
  if (instrument.inputChannels?.length && chosenVoltagePair) {
    const wiredChannel = instrument.inputChannels.find((ch) => ch.positiveJack === chosenVoltagePair[0])
    if (wiredChannel && resolved.channelId && resolved.channelId !== wiredChannel.id) {
      return {
        key: `setting:${instanceId}:channel:${wiredChannel.id}`,
        instrumentId: instrument.id,
        instanceId,
        instrumentName: instrument.name,
        severity: 'error',
        message: `将${shortName}输入通道切至 ${wiredChannel.label}`,
      }
    }
  }
  if (mp.kind === 'current' && chosenSeriesPair && resolved.positiveJack !== chosenSeriesPair[0]) {
    const matchingRange = instrument.ranges.find(
      (r) => (!mp.mode || r.mode === mp.mode) && r.positiveJack === chosenSeriesPair[0],
    )
    return {
      key: `setting:${instanceId}:jack:${chosenSeriesPair[0]}`,
      instrumentId: instrument.id,
      instanceId,
      instrumentName: instrument.name,
      severity: 'error',
      message: matchingRange
        ? `表笔接在 ${chosenSeriesPair[0]} 孔，请将${shortName}切至 ${matchingRange.label ?? matchingRange.id} 档`
        : `请核对${shortName}电流档位与插孔一致`,
    }
  }

  // 4. 静态预检：本步期望读数上限超过当前量程（防止如 DG-14 默认 1 V 档必现 OL.）
  const expects = [...(step.expect ? [step.expect] : []), ...(step.expects ?? [])]
  const mpIds = new Set(groupMps.map((entry) => entry.id))
  const relevantExpects = expects.filter((ex) => mpIds.has(ex.measurePoint))
  if (relevantExpects.length > 0 && mp.kind !== 'power') {
    const maxExpected = Math.max(...relevantExpects.map((ex) => Math.max(Math.abs(ex.min), Math.abs(ex.max))))
    if (maxExpected > resolved.fullScale * 1.0001) {
      const sortedMatching = instrument.ranges
        .filter((r) => (!mp.mode || !r.mode || r.mode === mp.mode) && r.full >= maxExpected)
        .sort((a, b) => a.full - b.full)
      const recommended = sortedMatching[0]
      if (recommended) {
        return {
          key: `setting:${instanceId}:range:${recommended.id}`,
          instrumentId: instrument.id,
          instanceId,
          instrumentName: instrument.name,
          severity: 'warning',
          message: `将${shortName}量程调至 ${recommended.label ?? recommended.id}（当前 ${resolved.range.label ?? resolved.range.id} 会超量程 OL.）`,
        }
      }
    }
  }

  return undefined
}

function prefersScopeChannel2(stepText: string): boolean {
  if (/CH1\s*保持/.test(stepText)) return true
  const mentionsCh2Assign = /(?:示波器\s*)?CH2\s*(?:从[^，。；]*?)?(?:改接|移[至到]|接[至到]?|测|→)/.test(stepText)
  const mentionsCh1Assign = /(?:示波器\s*)?CH1\s*(?:从[^，。；]*?)?(?:改接|移[至到]|接[至到]?|测|→)/.test(stepText)
  const removesCh2 = /(?:拆除|拔[掉出]?|拆[掉除]?)[^，。；]{0,12}CH2/.test(stepText)
  return mentionsCh2Assign && !mentionsCh1Assign && !removesCh2
}

function removesScopeChannel(stepText: string, channelId: string): boolean {
  return new RegExp(`(?:拆除|拔[掉出]?|拆[掉除]?)[^，。；]{0,12}${channelId}`).test(stepText)
}

function detectConnectedMeter(
  mp: MeasurePoint,
  input: CheckInput,
  reference: Project['reference'],
  expected: UnionFind<string>,
  full: UnionFind<string>,
  plain: UnionFind<string>,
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
          plain.find(rva) === plain.find(p) && plain.find(rvb) === plain.find(n)
            ? 1
            : plain.find(rva) === plain.find(n) && plain.find(rvb) === plain.find(p)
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
    const refGroundRoots = differentialScopeGroundRoots(input, reference, expected, full, n)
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
      if (!refGroundRoots.has(full.find(gnd))) continue
      if (plain.find(r1) === plain.find(p) && plain.find(r2) === plain.find(n)) {
        return {
          status: 'connected',
          instanceId,
          instrument,
          voltagePair: [ch1.positiveJack, ch2.positiveJack],
        }
      }
      if (plain.find(r1) === plain.find(n) && plain.find(r2) === plain.find(p)) {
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
      if (plain.find(ra) === plain.find(p) && plain.find(rb) === plain.find(n)) {
        return { status: 'connected', instanceId, instrument, voltagePair: vp }
      }
      if (plain.find(ra) === plain.find(n) && plain.find(rb) === plain.find(p)) {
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

function findPathWire(
  input: CheckInput,
  a: string,
  b: string,
  wired: Set<string>,
  expected?: UnionFind<string>,
): CheckInput['wires'][number] | undefined {
  const direct = input.wires.find((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))
  if (direct) return direct
  type Edge = { to: string; wire?: CheckInput['wires'][number] }
  const adj = new Map<string, Edge[]>()
  const addEdge = (u: string, v: string, wire?: CheckInput['wires'][number]) => {
    const listU = adj.get(u) ?? []
    listU.push({ to: v, wire })
    adj.set(u, listU)
    const listV = adj.get(v) ?? []
    listV.push({ to: u, wire })
    adj.set(v, listV)
  }
  for (const { instanceId, module } of input.modules) {
    for (const net of module.commonNets ?? []) {
      const first = `${instanceId}.${net[0]}`
      for (const jack of net.slice(1)) addEdge(first, `${instanceId}.${jack}`)
    }
    for (const jp of module.internalJumpers ?? []) {
      const ja = `${instanceId}.${jp.a}`
      const jb = `${instanceId}.${jp.b}`
      if (jp.kind === 'currentSocket' && wired.has(ja) && wired.has(jb)) continue
      addEdge(ja, jb)
    }
  }
  for (const w of input.wires) addEdge(w.a, w.b, w)
  if (expected) {
    for (const { instanceId, instrument } of input.instruments) {
      if (instrument.kind === 'galvanometer') continue
      for (const [p, n] of instrument.measure?.series ?? []) {
        const x = `${instanceId}.${p}`,
          y = `${instanceId}.${n}`
        if (wired.has(x) && wired.has(y)) addEdge(x, y)
      }
    }
  }

  const prev = new Map<string, { from: string; wire?: CheckInput['wires'][number] }>()
  const visited = new Set<string>([a])
  const queue: string[] = [a]
  while (queue.length > 0) {
    const cur = queue.shift() as string
    if (cur === b) break
    for (const edge of adj.get(cur) ?? []) {
      if (visited.has(edge.to)) continue
      visited.add(edge.to)
      prev.set(edge.to, { from: cur, wire: edge.wire })
      queue.push(edge.to)
    }
  }
  if (!visited.has(b)) return undefined
  const pathWires: CheckInput['wires'][number][] = []
  let node = b
  while (node !== a) {
    const step = prev.get(node)
    if (!step) break
    if (step.wire) pathWires.push(step.wire)
    node = step.from
  }
  const meterOwners = new Set(
    input.instruments.filter((i) => i.instrument.measure !== undefined).map((i) => i.instanceId),
  )
  const isMeterJack = (jackRef: string) => meterOwners.has(jackRef.slice(0, jackRef.indexOf('.')))
  const crossing = expected ? pathWires.filter((w) => expected.find(w.a) !== expected.find(w.b)) : pathWires
  return crossing.find((w) => !isMeterJack(w.a) && !isMeterJack(w.b)) ?? crossing[0] ?? pathWires[0]
}

function missingRecordTableColumns(
  project: Project,
  taskState: TaskState,
  tableId: string | undefined,
  row: number,
  step: Step,
): string[] {
  if (!tableId) return []
  const table = project.dataTables.find((t) => t.id === tableId)
  if (!table) return []
  const values = taskState.tables[tableId]?.[row]
  return rowColumns(table, step, project, row)
    .filter((col) => {
      if (col.computed) return false
      const val = values?.[col.id]
      return typeof val !== 'number' || !Number.isFinite(val)
    })
    .map((col) => col.title)
}

/**
 * 统一的 Turn-by-Turn 步骤引导推导引擎（零项目编号分支，自动覆盖全部 61 个项目 × 324 个步骤）。
 * 核心特性：
 * - 统一 refMapper、commonNets、串联电流支路与真实仪表档位设置，与 checkWiring 100% 口径一致；
 * - 换步自动识别占用当前仪表插孔的“旧表线”，先提示拆除再连新点，根治移表笔导致的电路短接；
 * - 多测点自动分时轮测（绝不把同一电压表插孔同时指派给多个不同输出端），与真实采样记录联动自动推进；
 * - 收敛为唯一核心动作 `action` 与单根聚焦高亮 `activeHighlight`，实现低文字密度、“无脑”按步操作。
 */
export function deriveStepGuide({
  project,
  taskState,
  checkInput,
  instrumentCatalog,
  powered,
  selectedTable,
  selectedRow = 0,
  instrumentSettings,
  controlValues,
  capturedMeasurePoints,
  instrumentStatuses,
  faultFlow,
}: StepGuideInput): StepGuide {
  const step = currentTaskStep(project, taskState, selectedRow)
  const totalSteps = project.steps.length
  if (!step) {
    return {
      stepIndex: totalSteps,
      totalSteps,
      stepTitle: '实训已完成',
      phase: 'completed',
      instruments: [],
      wires: { show: false, total: 0, connected: 0, planned: [], missing: [], blocked: [], extra: [] },
      measurements: [],
      settingIssues: [],
      targetSettingIssues: [],
      missingTableColumns: [],
      action: {
        kind: 'all-done',
        tone: 'success',
        title: '全部步骤已完成',
        detail: '可查看特性曲线、作答思考题或导出实训报告',
        hudSummary: '全部步骤已完成，可导出实训报告',
        ctaLabel: '查看数据表',
      },
      readiness: {
        items: [{ id: 'done', label: '本项目全部步骤已完成', ok: true }],
        allReady: true,
        nextActionSummary: '全部步骤已完成，可查看曲线或导出实训报告',
      },
    }
  }

  const stepIndex = project.steps.findIndex((entry) => entry.id === step.id)
  const reqMeasureIds = requiredMeasurements(step)
  const wiringIds = [...new Set([...reqMeasureIds, ...(step.wiringMeasurePoints ?? [])])]
  const trial = pendingTrial(step, taskState)
  const faultHint = pendingFault(step, faultFlow)
  const hasLaterWiringStep = project.steps.slice(stepIndex + 1).some((entry) => Boolean(entry.checkWiring))
  const isPrepareStep = !step.checkWiring && !step.referenceNets && reqMeasureIds.length === 0 && hasLaterWiringStep
  const isAnalyseStep =
    !step.checkWiring &&
    !step.referenceNets &&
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

  const effectiveInput = buildEffectiveCheckInput(checkInput, instrumentSettings)
  const ref = scopedReference(project, step)
  const map = refMapper(checkInput)
  const rawFull = circuitPartition(checkInput)
  const plain = plainWirePartition(checkInput)
  const wired = wiredJacks(checkInput)
  const currentSocketJacks = collectCurrentSocketJacks(checkInput)
  const directWires = buildDirectWirePartition(checkInput)
  const openSocketsPlain = buildOpenSocketsPlain(checkInput, currentSocketJacks)
  const internalsOnly = new UnionFind<string>()
  applyModuleInternals(internalsOnly, checkInput, wired)
  const expected = buildExpectedPartition(checkInput, ref.nets)
  const expectedOpenSockets = buildExpectedPartition(checkInput, ref.nets, currentSocketJacks)
  const mpLabels = measurePointLabelMap(project, checkInput, step)
  const stepTitle = summarizeStepTitle(project, step, stepIndex, mpLabels)
  const targetSettings = effectiveStepSettings(step, trial)
  const explicitSettings = explicitStepSettings(step, trial)
  const paramReminder = formatSettingSummary({ settings: explicitSettings, checkInput, instrumentCatalog })
  const targetSettingIssues = isAnalyseStep
    ? []
    : evaluateTargetSettings({
        targetSettings,
        explicitKeys: new Set(Object.keys(explicitSettings)),
        checkInput,
        instrumentSettings,
        controlValues,
      })

  // 1. 拓扑分析（排除需由电流表串联闭合的支路，防止普通导线旁路电流表）
  const seriesBranches = wiringIds
    .map((id) => project.reference.measurePoints.find((entry) => entry.id === id))
    .filter((entry): entry is MeasurePoint => Boolean(entry?.branch))
    .map((entry) => entry.branch as [string, string])
  const activeSeriesSocketJacks = new Set(seriesBranches.flat().filter((jack) => currentSocketJacks.has(jack)))
  const expectedVoltage =
    activeSeriesSocketJacks.size > 0 ? buildExpectedPartition(checkInput, ref.nets, activeSeriesSocketJacks) : expected
  const netAnalysis = analyzeReferenceNets(ref.nets, effectiveInput, seriesBranches)
  const dangers = detectDanger(effectiveInput)
  // 分析收官步（isAnalyseStep）不拿阶段 1 默认网表误报多余线，只保留真实危险接法告警
  const topoIssues = isAnalyseStep ? [] : checkTopology(effectiveInput, ref, { measurePointLabels: mpLabels })
  const extraIssues: WiringIssue[] = [...dangers, ...topoIssues.filter((issue) => issue.code === 'extra-connection')]

  const extraWires: StepExtraWireItem[] = extraIssues.map((issue, idx) => {
    const [a, b] = issue.jacks
    const wire =
      issue.code === 'ammeter-across-source'
        ? checkInput.wires.find((w) => w.a === a || w.b === a)
        : a && b
          ? findPathWire(effectiveInput, a, b, wired, expectedOpenSockets)
          : undefined
    const jacks = wire ? [wire.a, wire.b] : issue.jacks
    const isMeasureShort = Boolean(issue.shortedMeasurePointId)
    const from = jacks[0] ? resolveEndpoint(checkInput, jacks[0], instrumentCatalog) : undefined
    const to = jacks[1] ? resolveEndpoint(checkInput, jacks[1], instrumentCatalog) : undefined
    const wireId = wire?.id
    const badges: EndpointBadge[] = jacks.slice(0, 2).map((jackRef) => ({
      jackRef,
      text: isMeasureShort ? '拆除短接线' : '多余连线',
      tone: 'destructive',
    }))
    const shortMessage =
      from && to
        ? isMeasureShort
          ? `拆短接线：${formatEndpointPair(from, to, '↔')}`
          : `拆多余线：${formatEndpointPair(from, to, '↔')}`
        : issue.message
    return {
      key: `extra:${issue.code}:${jacks.join(':')}:${idx}`,
      code: issue.code,
      message: issue.message,
      shortMessage,
      jacks,
      issueJacks: issue.jacks,
      ...(wireId ? { wireId } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      isMeasureShort,
      isStaleMeterLead: false,
      highlight: {
        kind: 'wire-remove',
        jacks,
        ...(wireId ? { wireIds: [wireId] } : {}),
        endpointBadges: badges,
        source: issue.code === 'source-short' || issue.code === 'ammeter-across-source' ? 'danger' : 'step',
      },
    }
  })

  const plannedWireItems: StepPlannedWireItem[] = netAnalysis.plannedLinks.map((item, idx) => {
    const from = resolveEndpoint(checkInput, item.a, instrumentCatalog)
    const to = resolveEndpoint(checkInput, item.b, instrumentCatalog)
    const label = formatEndpointPair(from, to, '→')
    const ins = item.missingInstrumentId
      ? instrumentCatalog.find((entry) => entry.id === item.missingInstrumentId)
      : undefined
    return {
      key: `plan:${item.a}:${item.b}:${idx}`,
      a: item.a,
      b: item.b,
      from,
      to,
      label,
      connected: item.connected,
      ...(item.missingInstrumentId
        ? {
            missingInstrumentId: item.missingInstrumentId,
            missingInstrumentName: ins?.name ?? item.missingInstrumentId,
          }
        : {}),
      highlight: {
        kind: 'wire',
        jacks: [item.a, item.b],
        guidePair: [item.a, item.b],
        endpointBadges: [
          { jackRef: item.a, text: '① 起点', tone: 'primary' },
          { jackRef: item.b, text: '② 终点', tone: 'primary' },
        ],
        ...(item.missingInstrumentId ? { instrumentId: item.missingInstrumentId } : {}),
        source: 'step',
      },
    }
  })

  const missingWireItems: StepWireGuideItem[] = netAnalysis.missingLinks.map(([a, b]) => {
    const from = resolveEndpoint(checkInput, a, instrumentCatalog)
    const to = resolveEndpoint(checkInput, b, instrumentCatalog)
    const label = formatEndpointPair(from, to, '→')
    return {
      key: `net:${a}:${b}`,
      a,
      b,
      from,
      to,
      label,
      highlight: {
        kind: 'wire',
        jacks: [a, b],
        guidePair: [a, b],
        endpointBadges: [
          { jackRef: a, text: '① 起点', tone: 'primary' },
          { jackRef: b, text: '② 终点', tone: 'primary' },
        ],
        source: 'step',
      },
    }
  })

  const blockedWireItems: StepBlockedWireItem[] = netAnalysis.blockedByInstrument.map((blocked, idx) => {
    const ins = instrumentCatalog.find((entry) => entry.id === blocked.missingInstrumentId)
    const insName = ins?.name ?? blocked.missingInstrumentId
    const from = resolveEndpoint(checkInput, blocked.fromRef, instrumentCatalog)
    const to = resolveEndpoint(checkInput, blocked.toRef, instrumentCatalog)
    return {
      key: `blocked:${blocked.fromRef}:${blocked.toRef}:${idx}`,
      instrumentId: blocked.missingInstrumentId,
      instrumentName: insName,
      label: formatEndpointPair(from, to, '→'),
    }
  })

  // 2. 测量点物理合并去重 + 分时轮测与仪表端子分配
  const stepMps = wiringIds
    .map((id) => project.reference.measurePoints.find((entry) => entry.id === id))
    .filter((entry): entry is MeasurePoint => Boolean(entry && !entry.indicator))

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

  const isSequentialStep = allowsSequentialCapture(project, step)
  const singleEndedWaveformCount = physicalGroups.filter(
    (entry) => entry.primary.kind === 'waveform' && !entry.differential,
  ).length
  const preferScopeCh2 = singleEndedWaveformCount === 1 && prefersScopeChannel2(step.text)
  const usedChannelKeys = new Set<string>()
  const usedMeterPositiveJacks = new Map<string, string>() // meterJack -> expectedTargetRoot (prevent shorting 2 distinct points!)
  const measurements: StepMeasureGuideItem[] = []
  const settingIssues: StepSettingIssue[] = []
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

  // 若本步结构化 settings 显式引用了台式仪表（例如准备步预调信号发生器），也纳入待上台清单
  for (const ref of Object.keys(explicitSettings)) {
    const owner = ref.slice(0, ref.indexOf('.'))
    const catalogIns = instrumentCatalog.find((entry) => entry.id === owner && entry.mounting === 'desktop')
    if (catalogIns && !requiredInstrumentsMap.has(catalogIns.id)) {
      requiredInstrumentsMap.set(catalogIns.id, catalogIns.kind === 'funcGen' ? '主电路信号源' : '本步参数设定')
    }
  }

  // 在 prepare 步骤，收集项目所需的全部主要台式仪表（含准备步文案明确要求的数字万用表）
  if (isPrepareStep) {
    for (const allowedId of project.allowedInstruments) {
      const ins = instrumentCatalog.find((entry) => entry.id === allowedId && entry.mounting === 'desktop')
      if (!ins || requiredInstrumentsMap.has(ins.id)) continue
      const neededByProjectMp = project.reference.measurePoints.some((mp) => {
        if (mp.kind === 'waveform') return ins.kind === 'scope'
        if (mp.kind === 'voltage' && mp.mode === 'acv') return ins.kind === 'acMillivolt'
        if (mp.kind === 'current' && mp.mode === 'dca') return ins.kind === 'galvanometer'
        return false
      })
      const neededByPrepareText = ins.kind === 'multimeter' && step.text.includes('万用表')
      if (neededByProjectMp || neededByPrepareText) {
        const reason =
          ins.kind === 'scope'
            ? '波形测量'
            : ins.kind === 'acMillivolt'
              ? '交流电压测量'
              : ins.kind === 'galvanometer'
                ? '桥路检流测量'
                : ins.kind === 'multimeter'
                  ? '本步准备所需'
                  : '实训测量'
        requiredInstrumentsMap.set(ins.id, reason)
      }
    }
  }

  // 辅助：检查某仪表正端插孔是否已被另一个不同目标占用（避免多个测点短接到同一个仪表插孔）
  const canUsePositiveJack = (meterJack: string, targetJack: string): boolean => {
    const existingRoot = usedMeterPositiveJacks.get(meterJack)
    if (!existingRoot) return true
    return existingRoot === expected.find(targetJack)
  }
  const claimPositiveJack = (meterJack: string, targetJack: string) => {
    usedMeterPositiveJacks.set(meterJack, expected.find(targetJack))
  }

  // 两阶段仪表通道分配：
  // Pass 1：先为台面上已接通且尚未采集的测点锁定其当前占用通道（防换步后把同一表孔再派给另一测点导致短接）；
  // Pass 2：再为其余待测点分配空闲通道，已采集测点立即释放通道，无空闲通道的测点排队轮测（deferred）。
  type GroupMeta = {
    group: (typeof physicalGroups)[number]
    mp: MeasurePoint
    title: string
    between?: [string, string]
    branch?: [string, string]
    targetJacks: string[]
    alreadyCaptured: boolean
    connected: ReturnType<typeof detectConnectedMeter>
    shortedByWire: boolean
    candidates: Instrument[]
    primaryTarget?: string
  }
  type GroupAllocation = {
    chosenInstrument?: Instrument
    chosenInstanceId?: string
    chosenVoltagePair?: [string, string]
    chosenSeriesPair?: [string, string]
    deferred: boolean
    allocated: boolean
  }

  const groupMetas: GroupMeta[] = physicalGroups.map((group) => {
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
    const alreadyCaptured =
      isSequentialStep &&
      (!step.sequentialMeasurePoints || group.mps.every((mp) => step.sequentialMeasurePoints?.includes(mp.id))) &&
      Boolean(capturedMeasurePoints) &&
      group.mps.every((entry) => capturedMeasurePoints?.has(entry.id))
    const connected = detectConnectedMeter(mp, checkInput, ref, expected, rawFull, plain, wired, group.differential)
    const shortedByWire =
      !connected && isMeasurePointShortedByWire(mp, checkInput, expected, rawFull, plain, internalsOnly, wired)
    const candidates = preferredInstrumentCandidates(project, mp, checkInput, instrumentCatalog)
    const primaryTarget = mp.kind === 'current' ? branch?.[0] : between?.[0]
    return {
      group,
      mp,
      title,
      between,
      branch,
      targetJacks,
      alreadyCaptured,
      connected,
      shortedByWire,
      candidates,
      primaryTarget,
    }
  })

  const allocations: GroupAllocation[] = groupMetas.map(() => ({ deferred: false, allocated: false }))

  // Pass 1：优先锁定台面上已经接好的未采集测点
  for (let i = 0; i < groupMetas.length; i++) {
    const meta = groupMetas[i]
    const alloc = allocations[i]
    if (!meta || !alloc || meta.alreadyCaptured || !meta.connected) continue
    const conn = meta.connected
    const { mp, group, between, branch } = meta
    if (mp.kind === 'power' && conn.voltagePair && conn.seriesPair) {
      const vpKey = `${conn.instanceId}:${conn.voltagePair.join(':')}`
      const spKey = `${conn.instanceId}:${conn.seriesPair.join(':')}`
      if (!usedChannelKeys.has(vpKey) && !usedChannelKeys.has(spKey)) {
        usedChannelKeys.add(vpKey)
        usedChannelKeys.add(spKey)
        alloc.chosenInstrument = conn.instrument
        alloc.chosenInstanceId = conn.instanceId
        alloc.chosenVoltagePair = conn.voltagePair
        alloc.chosenSeriesPair = conn.seriesPair
        alloc.allocated = true
      }
      continue
    }
    if (mp.kind === 'waveform' && group.differential && conn.voltagePair && conn.instrument.scope) {
      const ch2 = conn.instrument.scope.channels[1]
      if (ch2) {
        const ch2Key = `${conn.instanceId}:${ch2.positiveJack}:${ch2.negativeJack}`
        if (!usedChannelKeys.has(ch2Key)) {
          usedChannelKeys.add(ch2Key)
          alloc.chosenInstrument = conn.instrument
          alloc.chosenInstanceId = conn.instanceId
          alloc.chosenVoltagePair = conn.voltagePair
          alloc.allocated = true
        }
      }
      continue
    }
    if (mp.kind === 'current' && conn.seriesPair) {
      const chKey = `${conn.instanceId}:${conn.seriesPair.join(':')}`
      const posJack = `${conn.instanceId}.${conn.seriesPair[0]}`
      if (!usedChannelKeys.has(chKey) && (!branch?.[0] || canUsePositiveJack(posJack, branch[0]))) {
        usedChannelKeys.add(chKey)
        if (branch?.[0]) claimPositiveJack(posJack, branch[0])
        alloc.chosenInstrument = conn.instrument
        alloc.chosenInstanceId = conn.instanceId
        alloc.chosenSeriesPair = conn.seriesPair
        alloc.allocated = true
      }
      continue
    }
    if (conn.voltagePair) {
      const chKey = `${conn.instanceId}:${conn.voltagePair.join(':')}`
      const posJack = `${conn.instanceId}.${conn.voltagePair[0]}`
      if (!usedChannelKeys.has(chKey) && (!between?.[0] || canUsePositiveJack(posJack, between[0]))) {
        usedChannelKeys.add(chKey)
        if (between?.[0]) claimPositiveJack(posJack, between[0])
        alloc.chosenInstrument = conn.instrument
        alloc.chosenInstanceId = conn.instanceId
        alloc.chosenVoltagePair = conn.voltagePair
        alloc.allocated = true
      }
    }
  }

  // Pass 2：处理已采集测点与未接通测点
  for (let i = 0; i < groupMetas.length; i++) {
    const meta = groupMetas[i]
    const alloc = allocations[i]
    if (!meta || !alloc || alloc.allocated) continue
    const { group, mp, candidates, primaryTarget, alreadyCaptured } = meta
    if (alreadyCaptured) {
      // 多测点轮测中本测点已通过真实仿真采集完成：无论旧表笔是否尚未拔掉，都立即释放仪表给下一待测点，让旧表线检测自然引导移表笔
      const fallback = candidates[0] ?? instrumentCatalog[0]
      if (fallback) {
        const placed = checkInput.instruments.find((entry) => entry.instrument.id === fallback.id)
        alloc.chosenInstrument = fallback
        alloc.chosenInstanceId = placed?.instanceId
        alloc.allocated = true
      }
      continue
    }
    const hasAlreadyClaimedFixedOrPlaced = usedChannelKeys.size > 0
    for (const candidate of candidates) {
      const placed = checkInput.instruments.find((entry) => entry.instrument.id === candidate.id)
      // 非 checkWiring 的多点轮测步骤，若台面已有可用表承担前面测点，不强迫学生额外拖出备用台式万用表
      if (
        !placed &&
        candidate.mounting === 'desktop' &&
        candidate.kind === 'multimeter' &&
        !step.checkWiring &&
        isSequentialStep &&
        hasAlreadyClaimedFixedOrPlaced
      ) {
        continue
      }
      const keyOwner = placed?.instanceId ?? candidate.id
      if (mp.kind === 'power') {
        const vp = candidate.measure?.voltage[0]
        const sp = candidate.measure?.series[0]
        if (vp && sp) {
          alloc.chosenInstrument = candidate
          alloc.chosenInstanceId = placed?.instanceId
          alloc.chosenVoltagePair = vp
          alloc.chosenSeriesPair = sp
          alloc.allocated = true
          usedChannelKeys.add(`${keyOwner}:${vp.join(':')}`)
          usedChannelKeys.add(`${keyOwner}:${sp.join(':')}`)
          break
        }
        continue
      }
      if (mp.kind === 'waveform' && group.differential && candidate.scope && candidate.scope.channels.length >= 2) {
        const [ch1, ch2] = candidate.scope.channels
        if (ch1 && ch2) {
          alloc.chosenInstrument = candidate
          alloc.chosenInstanceId = placed?.instanceId
          alloc.chosenVoltagePair = [ch1.positiveJack, ch2.positiveJack]
          alloc.allocated = true
          usedChannelKeys.add(`${keyOwner}:${ch2.positiveJack}:${ch2.negativeJack}`)
          break
        }
      }
      const rawPairs = terminalPairsForMeasure(candidate, mp)
      const pairs =
        mp.kind === 'waveform' &&
        !group.differential &&
        candidate.kind === 'scope' &&
        preferScopeCh2 &&
        rawPairs.length >= 2
          ? [rawPairs[1] as [string, string], rawPairs[0] as [string, string], ...rawPairs.slice(2)]
          : rawPairs
      const freePair = pairs.find((pair) => {
        const chKey = `${keyOwner}:${pair.join(':')}`
        if (usedChannelKeys.has(chKey)) return false
        if (primaryTarget && !canUsePositiveJack(`${keyOwner}.${pair[0]}`, primaryTarget)) return false
        return true
      })
      if (freePair) {
        alloc.chosenInstrument = candidate
        alloc.chosenInstanceId = placed?.instanceId
        if (mp.kind === 'current') alloc.chosenSeriesPair = freePair
        else alloc.chosenVoltagePair = freePair
        alloc.allocated = true
        usedChannelKeys.add(`${keyOwner}:${freePair.join(':')}`)
        if (primaryTarget) claimPositiveJack(`${keyOwner}.${freePair[0]}`, primaryTarget)
        break
      }
    }
    // 全部通道都被前序待测点占用 -> 标记为分时轮测排队（deferred），严禁复用到同一插孔导致短接！
    if (!alloc.allocated && candidates[0]) {
      const fallback = candidates[0]
      const placed = checkInput.instruments.find((entry) => entry.instrument.id === fallback.id)
      alloc.chosenInstrument = fallback
      alloc.chosenInstanceId = placed?.instanceId
      alloc.deferred = true
      alloc.allocated = true
    }
  }

  for (let i = 0; i < groupMetas.length; i++) {
    const meta = groupMetas[i]
    const alloc = allocations[i]
    if (!meta || !alloc) continue
    const { group, mp, title, between, branch, targetJacks, alreadyCaptured, connected, shortedByWire, candidates } =
      meta
    const { chosenInstrument, chosenInstanceId, chosenVoltagePair, chosenSeriesPair, deferred } = alloc

    const fallbackIns = chosenInstrument ?? candidates[0] ?? instrumentCatalog[0]
    if (!fallbackIns) continue
    const instrumentPlaced = Boolean(chosenInstanceId)
    if (!deferred && !alreadyCaptured && fallbackIns.mounting === 'desktop') {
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
      if (!deferred && !alreadyCaptured && chosenInstanceId && chosenVoltagePair && chosenSeriesPair) {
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
            connected: wired.has(rvp) && plain.find(rvp) === plain.find(p),
            meterEndpoint: resolveEndpoint(checkInput, rvp, instrumentCatalog),
            targetEndpoint: resolveEndpoint(checkInput, p, instrumentCatalog),
          },
          {
            meterJack: rvn,
            targetJack: n,
            role: 'negative',
            meterLabel: shortJackLabel(checkInput, rvn),
            targetBadge: '电压 *U（−）',
            connected: wired.has(rvn) && plain.find(rvn) === plain.find(n),
            meterEndpoint: resolveEndpoint(checkInput, rvn, instrumentCatalog),
            targetEndpoint: resolveEndpoint(checkInput, n, instrumentCatalog),
          },
          {
            meterJack: rip,
            targetJack: x,
            role: 'current-in',
            meterLabel: shortJackLabel(checkInput, rip),
            targetBadge: '电流入 I',
            connected:
              wired.has(rip) &&
              (currentSocketJacks.has(x)
                ? directWires.find(rip) === directWires.find(x)
                : openSocketsPlain.find(rip) === openSocketsPlain.find(x)),
            meterEndpoint: resolveEndpoint(checkInput, rip, instrumentCatalog),
            targetEndpoint: resolveEndpoint(checkInput, x, instrumentCatalog),
          },
          {
            meterJack: rin,
            targetJack: y,
            role: 'current-out',
            meterLabel: shortJackLabel(checkInput, rin),
            targetBadge: '电流出 *I',
            connected:
              wired.has(rin) &&
              (currentSocketJacks.has(y)
                ? directWires.find(rin) === directWires.find(y)
                : openSocketsPlain.find(rin) === openSocketsPlain.find(y)),
            meterEndpoint: resolveEndpoint(checkInput, rin, instrumentCatalog),
            targetEndpoint: resolveEndpoint(checkInput, y, instrumentCatalog),
          },
        )
      }
    } else if (mp.kind === 'current' && branch) {
      const [x, y] = branch
      endpointBadges.push(
        { jackRef: x, text: shortedByWire ? '拆短线·接表 +' : '电流入（接表 +）', tone: badgeTone },
        { jackRef: y, text: shortedByWire ? '拆短线·接表 −' : '电流出（接表 −）', tone: badgeTone },
      )
      if (!deferred && !alreadyCaptured && chosenInstanceId && chosenSeriesPair) {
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
            connected:
              wired.has(rip) &&
              (currentSocketJacks.has(x)
                ? directWires.find(rip) === directWires.find(x)
                : openSocketsPlain.find(rip) === openSocketsPlain.find(x)),
            meterEndpoint: resolveEndpoint(checkInput, rip, instrumentCatalog),
            targetEndpoint: resolveEndpoint(checkInput, x, instrumentCatalog),
          },
          {
            meterJack: rin,
            targetJack: y,
            role: 'current-out',
            meterLabel: shortJackLabel(checkInput, rin),
            targetBadge: '电流出（−）',
            connected:
              wired.has(rin) &&
              (currentSocketJacks.has(y)
                ? directWires.find(rin) === directWires.find(y)
                : openSocketsPlain.find(rin) === openSocketsPlain.find(y)),
            meterEndpoint: resolveEndpoint(checkInput, rin, instrumentCatalog),
            targetEndpoint: resolveEndpoint(checkInput, y, instrumentCatalog),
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

      if (!deferred && !alreadyCaptured && chosenInstanceId && chosenVoltagePair) {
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
            connected: wired.has(rvp) && plain.find(rvp) === plain.find(p),
            meterEndpoint: resolveEndpoint(checkInput, rvp, instrumentCatalog),
            targetEndpoint: resolveEndpoint(checkInput, p, instrumentCatalog),
          },
          {
            meterJack: rvn,
            targetJack: n,
            role: mp.kind === 'waveform' ? (group.differential ? 'scope-ch' : 'scope-gnd') : 'negative',
            meterLabel: negMeterLabel,
            targetBadge: mp.kind === 'waveform' ? (group.differential ? `接 ${negMeterLabel}` : '接 GND') : '接表 −',
            connected: wired.has(rvn) && plain.find(rvn) === plain.find(n),
            meterEndpoint: resolveEndpoint(checkInput, rvn, instrumentCatalog),
            targetEndpoint: resolveEndpoint(checkInput, n, instrumentCatalog),
          },
        )
      }
    }

    // 检查已接通仪表的档位/通道/量程是否匹配
    const settingIssue =
      connected && chosenInstanceId && !alreadyCaptured
        ? evaluateInstrumentSettingIssue({
            instrument: fallbackIns,
            instanceId: chosenInstanceId,
            mp,
            step,
            groupMps: group.mps,
            chosenVoltagePair,
            chosenSeriesPair,
            instrumentSettings,
            instrumentStatuses,
          })
        : undefined
    if (settingIssue && !settingIssues.some((entry) => entry.key === settingIssue.key)) {
      settingIssues.push(settingIssue)
    }

    const status: StepMeasureStatus = alreadyCaptured
      ? 'captured'
      : deferred
        ? 'queued'
        : connected
          ? settingIssue
            ? 'wrong-setting'
            : connected.status
          : shortedByWire
            ? 'shorted-by-wire'
            : !instrumentPlaced
              ? 'need-instrument'
              : 'todo'

    const statusText =
      status === 'captured'
        ? '已测得'
        : status === 'queued'
          ? '轮到时再移表笔测量'
          : status === 'connected'
            ? '已接好'
            : status === 'wrong-setting'
              ? (settingIssue?.message ?? '请调整仪表档位或量程')
              : status === 'reversed'
                ? '极性接反'
                : status === 'shorted-by-wire'
                  ? '误用导线短接，请拆线改接表'
                  : status === 'need-instrument'
                    ? `请先将${compactDeviceName(fallbackIns.name)}上台`
                    : '待接表'

    const shortInsName = compactDeviceName(fallbackIns.name)
    const connectionSummary = (() => {
      if (status === 'captured') return '已记录真实读数'
      if (status === 'queued') return `待前项记录后用${shortInsName}依次测量`
      if (mp.kind === 'power' && between && branch) {
        return `${shortInsName}：U/*U 接 ${shortJackLabel(checkInput, between[0])}/${shortJackLabel(checkInput, between[1])}，I/*I 串 ${shortJackLabel(checkInput, branch[0])}/${shortJackLabel(checkInput, branch[1])}`
      }
      if (mp.kind === 'current' && branch) {
        const posLbl = chosenSeriesPair
          ? shortJackLabel(checkInput, `${chosenInstanceId ?? fallbackIns.id}.${chosenSeriesPair[0]}`)
          : '+'
        const negLbl = chosenSeriesPair
          ? shortJackLabel(checkInput, `${chosenInstanceId ?? fallbackIns.id}.${chosenSeriesPair[1]}`)
          : '−'
        return `${shortInsName}（串入）：${posLbl} → ${shortJackLabel(checkInput, branch[0])}，${negLbl} → ${shortJackLabel(checkInput, branch[1])}`
      }
      if (between) {
        const posLbl = chosenVoltagePair
          ? shortJackLabel(checkInput, `${chosenInstanceId ?? fallbackIns.id}.${chosenVoltagePair[0]}`)
          : '+'
        const negLbl = chosenVoltagePair
          ? shortJackLabel(checkInput, `${chosenInstanceId ?? fallbackIns.id}.${chosenVoltagePair[1]}`)
          : '−'
        if (mp.kind === 'waveform' && group.differential) {
          return `${shortInsName}（差分）：${posLbl} → ${shortJackLabel(checkInput, between[0])}，${negLbl} → ${shortJackLabel(checkInput, between[1])}`
        }
        return `${shortInsName}：${posLbl} → ${shortJackLabel(checkInput, between[0])}，${negLbl} → ${shortJackLabel(checkInput, between[1])}`
      }
      return shortInsName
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
      deferred,
      captured: alreadyCaptured,
      targetJacks,
      ...(between ? { between } : {}),
      ...(branch ? { branch } : {}),
      status,
      statusText,
      ...(settingIssue ? { settingMessage: settingIssue.message } : {}),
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

  // 2.4 测量点被普通导线直接短接（含电流插座被普通导线旁路，如 DG-05 KH_I1A ↔ KH_I1B）时，
  // 主动定位并推送待拆短接线进 extraWires，避免继续提示接表或在上电/断电间死循环。
  for (const m of measurements) {
    if (m.deferred || m.captured || m.status !== 'shorted-by-wire') continue
    const alreadyListed = extraWires.some(
      (entry) => entry.isMeasureShort && entry.jacks.some((jack) => m.targetJacks.includes(jack)),
    )
    if (alreadyListed) continue
    const pair: [string, string] | undefined =
      m.branch &&
      wired.has(m.branch[0]) &&
      wired.has(m.branch[1]) &&
      internalsOnly.find(m.branch[0]) !== internalsOnly.find(m.branch[1]) &&
      plain.find(m.branch[0]) === plain.find(m.branch[1])
        ? m.branch
        : m.between
    if (!pair) continue
    const [a, b] = pair
    const bypassWire = findPathWire(checkInput, a, b, wired)
    const wireA = bypassWire?.a ?? a
    const wireB = bypassWire?.b ?? b
    const from = resolveEndpoint(checkInput, wireA, instrumentCatalog)
    const to = resolveEndpoint(checkInput, wireB, instrumentCatalog)
    const shortMessage = `拆短接线：${formatEndpointPair(from, to, '↔')}`
    extraWires.push({
      key: bypassWire?.id ? `measure-short:${m.key}:${bypassWire.id}` : `measure-short:${m.key}:${wireA}:${wireB}`,
      code: 'extra-connection',
      message: `${m.title} 两端被导线直接短接，请先拆除 ${formatEndpointPair(from, to, '↔')}，再接入${compactDeviceName(m.instrumentName)}。`,
      shortMessage,
      jacks: [wireA, wireB],
      ...(bypassWire?.id ? { wireId: bypassWire.id } : {}),
      from,
      to,
      isMeasureShort: true,
      isStaleMeterLead: false,
      highlight: {
        kind: 'wire-remove',
        jacks: [wireA, wireB],
        ...(bypassWire?.id ? { wireIds: [bypassWire.id] } : {}),
        endpointBadges: [
          { jackRef: wireA, text: '拆除短接线', tone: 'destructive' },
          { jackRef: wireB, text: '拆除短接线', tone: 'destructive' },
        ],
        source: 'step',
      },
    })
  }

  // 2.5 检测占用当前活跃仪表插孔的“旧表线”（防止换步移表笔时直接叠插造成短接！）
  const allowedTargetsByMeterJack = new Map<string, Set<string>>()
  const strictSocketMeterJacks = new Set<string>()
  const reversedMeterJacks = new Set<string>()
  for (const m of measurements) {
    if (m.deferred || m.captured) continue
    if (m.status === 'reversed') {
      for (const p of m.probeGuides) reversedMeterJacks.add(p.meterJack)
      continue
    }
    for (const p of m.probeGuides) {
      const allowed = allowedTargetsByMeterJack.get(p.meterJack) ?? new Set<string>()
      allowed.add(p.targetJack)
      if (p.role === 'current-in' || p.role === 'current-out') {
        strictSocketMeterJacks.add(p.meterJack)
        if (!currentSocketJacks.has(p.targetJack)) {
          allowed.add(expectedOpenSockets.find(p.targetJack))
        }
      } else {
        allowed.add(expectedVoltage.find(p.targetJack))
      }
      allowedTargetsByMeterJack.set(p.meterJack, allowed)
    }
  }

  const ammeterJackSet = new Set<string>()
  const removedScopeJacks = new Set<string>()
  for (const { instanceId, instrument } of checkInput.instruments) {
    if (instrument.kind === 'dca' || instrument.kind === 'aca' || instrument.kind === 'galvanometer') {
      for (const j of instrument.jacks) ammeterJackSet.add(`${instanceId}.${j.id}`)
    }
    if (instrument.scope) {
      for (const ch of instrument.scope.channels) {
        if (removesScopeChannel(step.text, ch.id)) {
          removedScopeJacks.add(`${instanceId}.${ch.positiveJack}`)
        }
      }
    }
  }

  const stepUsesCurrent = stepMps.some((mp) => mp.kind === 'current' || mp.kind === 'power')
  const seenStaleKey = new Set<string>()
  for (let idx = 0; idx < checkInput.wires.length; idx++) {
    const wire = checkInput.wires[idx]
    if (!wire) continue
    const candidates: [string, string][] = []
    if (allowedTargetsByMeterJack.has(wire.a) && !reversedMeterJacks.has(wire.a)) candidates.push([wire.a, wire.b])
    if (allowedTargetsByMeterJack.has(wire.b) && !reversedMeterJacks.has(wire.b)) candidates.push([wire.b, wire.a])
    // 本步指导书明确要求拆除某闲置示波器通道表线（如“拆除示波器 CH2 表线”）时，标红提醒拆除
    if (!isAnalyseStep && wiringIds.length > 0) {
      if (removedScopeJacks.has(wire.a) && !allowedTargetsByMeterJack.has(wire.a)) {
        candidates.push([wire.a, wire.b])
      }
      if (removedScopeJacks.has(wire.b) && !allowedTargetsByMeterJack.has(wire.b)) {
        candidates.push([wire.b, wire.a])
      }
    }
    // 电流表从电流插座切到纯电压/波形测量步骤时（如 DG-05 i3 -> u-fa），自动提示拆除遗留在电流插座上的旧电流表线以恢复常闭
    if (!isAnalyseStep && wiringIds.length > 0 && !stepUsesCurrent) {
      if (ammeterJackSet.has(wire.a) && !allowedTargetsByMeterJack.has(wire.a) && currentSocketJacks.has(wire.b)) {
        candidates.push([wire.a, wire.b])
      }
      if (ammeterJackSet.has(wire.b) && !allowedTargetsByMeterJack.has(wire.b) && currentSocketJacks.has(wire.a)) {
        candidates.push([wire.b, wire.a])
      }
    }
    for (const [meterJack, otherJack] of candidates) {
      const allowed = allowedTargetsByMeterJack.get(meterJack)
      if (allowed) {
        if (strictSocketMeterJacks.has(meterJack)) {
          const isExact = allowed.has(otherJack)
          const isOpenExpected = !currentSocketJacks.has(otherJack) && allowed.has(expectedOpenSockets.find(otherJack))
          if (isExact || isOpenExpected) continue
        } else {
          if (allowed.has(otherJack) || allowed.has(expectedVoltage.find(otherJack))) continue
        }
      }
      const staleKey = wire.id ? `stale:${wire.id}` : `stale:${meterJack}:${otherJack}`
      if (seenStaleKey.has(staleKey)) continue
      seenStaleKey.add(staleKey)
      const from = resolveEndpoint(checkInput, meterJack, instrumentCatalog)
      const to = resolveEndpoint(checkInput, otherJack, instrumentCatalog)
      const shortMessage = `先拔旧表线：${formatEndpointPair(from, to, '↔')}`
      extraWires.push({
        key: staleKey,
        code: 'stale-meter-wire',
        message: `${from.deviceName} ${from.jackLabel} 仍连着上一测点 ${to.deviceName} ${to.jackLabel}，请先拆除旧表线再改接新测点，避免短接。`,
        shortMessage,
        jacks: [meterJack, otherJack],
        ...(wire.id ? { wireId: wire.id } : {}),
        from,
        to,
        isMeasureShort: false,
        isStaleMeterLead: true,
        highlight: {
          kind: 'wire-remove',
          jacks: [meterJack, otherJack],
          ...(wire.id ? { wireIds: [wire.id] } : {}),
          endpointBadges: [
            { jackRef: meterJack, text: '先拔旧表线', tone: 'destructive' },
            { jackRef: otherJack, text: '旧测点', tone: 'destructive' },
          ],
          source: 'step',
        },
      })
    }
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

  // 4. 校验完成门禁 + 推导唯一核心动作 `action` 与 3D 自动聚焦高亮 `activeHighlight`
  const showWires = (!isPrepareStep && !isAnalyseStep && netAnalysis.totalLinks > 0) || extraWires.length > 0
  const readinessItems: StepReadinessItem[] = []
  const unplacedInstruments = instruments.filter((item) => !item.placed)
  const activeMeasurements = measurements.filter((item) => !item.deferred && !item.captured)
  const pendingMeasures = activeMeasurements.filter(
    (item) => item.status !== 'connected' && item.status !== 'reversed' && item.status !== 'wrong-setting',
  )
  const queuedMeasures = measurements.filter((item) => item.deferred && !item.captured)
  const reversedMeasures = activeMeasurements.filter((item) => item.status === 'reversed')
  const capturedCount = measurements.filter((item) => item.captured).length
  const trialTable = trial && project.dataTables.find((t) => t.id === step.dataTable)
  const missingTableColumns =
    trialTable && reqMeasureIds.every((id) => capturedMeasurePoints?.has(id))
      ? rowColumns(trialTable, step)
          .filter(
            (c) =>
              !c.measurePoint &&
              !c.computed &&
              typeof taskState.tables[trialTable.id]?.[selectedRow]?.[c.id] !== 'number',
          )
          .map((c) => c.title)
      : step.recordTable && !tableRowComplete(project, taskState, step.recordTable, selectedRow, step)
        ? missingRecordTableColumns(project, taskState, step.recordTable, selectedRow, step)
        : []

  if (unplacedInstruments.length > 0) {
    readinessItems.push({
      id: 'instruments',
      label: `先放台式表：${unplacedInstruments.map((item) => compactDeviceName(item.name)).join('、')}`,
      ok: false,
      severity: 'warning',
    })
  }
  if (extraWires.length > 0) {
    readinessItems.push({
      id: 'extra-wires',
      label: `先拆 ${extraWires.length} 根异常或旧表线`,
      ok: false,
      severity: 'error',
    })
  }
  if (showWires && (missingWireItems.length > 0 || blockedWireItems.length > 0)) {
    readinessItems.push({
      id: 'circuit-wires',
      label: `主电路连线（${netAnalysis.connectedLinks}/${netAnalysis.totalLinks}）`,
      ok: false,
      severity: 'info',
    })
  }
  if (pendingMeasures.length > 0) {
    const shortedCount = pendingMeasures.filter((item) => item.status === 'shorted-by-wire').length
    readinessItems.push({
      id: 'measure-wiring',
      label:
        shortedCount > 0
          ? '拆测量点短接线并改接仪表'
          : `接入仪表：${pendingMeasures
              .slice(0, 2)
              .map((item) => item.title)
              .join('、')}`,
      ok: false,
      severity: shortedCount > 0 ? 'error' : 'warning',
    })
  } else if (settingIssues.length > 0) {
    readinessItems.push({
      id: 'instrument-setting',
      label: settingIssues[0]?.message ?? '请调整仪表档位或量程',
      ok: false,
      severity: settingIssues[0]?.severity ?? 'warning',
    })
  } else if (targetSettingIssues.length > 0) {
    readinessItems.push({
      id: 'target-settings',
      label: targetSettingIssues[0]?.summary ?? '请按步骤要求调节仪表或模块参数',
      ok: false,
      severity: 'warning',
    })
  } else if (reversedMeasures.length > 0) {
    readinessItems.push({
      id: 'measure-polarity',
      label: `注意极性：${reversedMeasures.map((item) => item.title).join('、')} 表线反接`,
      ok: true,
      severity: 'warning',
    })
  }
  if (
    reqMeasureIds.length > 0 &&
    pendingMeasures.length === 0 &&
    settingIssues.length === 0 &&
    targetSettingIssues.length === 0 &&
    !powered
  ) {
    const allSequentialDone = isSequentialStep && capturedCount === measurements.length
    if (!allSequentialDone) {
      readinessItems.push({
        id: 'power-on',
        label: '点击“上电”获取真实读数',
        ok: false,
        severity: 'info',
      })
    }
  }
  if (queuedMeasures.length > 0) {
    readinessItems.push({
      id: 'sequential-queue',
      label: `分项轮测进度：已完成 ${capturedCount}/${measurements.length} 项`,
      ok: false,
      severity: 'info',
    })
  }
  if (missingTableColumns.length > 0) {
    readinessItems.push({
      id: 'record-table',
      label: `补填数据表：${missingTableColumns.join('、')}`,
      ok: false,
      severity: 'info',
    })
  }

  if (faultHint) readinessItems.push({ id: 'fault', label: faultHint, ok: false })
  if (trial) readinessItems.push({ id: 'trial', label: `第 ${trial.row} 行：${trial.label}`, ok: false })
  const allReady = readinessItems.every((item) => item.ok)

  // 找到当前第一个未连的接表线（用于单根聚焦接表）
  const firstPendingMeasure = pendingMeasures[0]
  const firstPendingProbe = firstPendingMeasure?.probeGuides.find((probe) => !probe.connected)
  const needsBenchModification =
    extraWires.length > 0 ||
    unplacedInstruments.length > 0 ||
    (showWires && missingWireItems.length > 0) ||
    Boolean(firstPendingMeasure)

  // 构造当前待接表笔的单根聚焦高亮（3D 只亮当前这一根琥珀点线 + ①/② 标牌，零视觉噪音）
  const singleProbeHighlight: HighlightSpec | undefined =
    firstPendingMeasure && firstPendingProbe
      ? {
          kind: measureKindToGuideKind(firstPendingMeasure.kind),
          jacks: [firstPendingProbe.targetJack],
          probeGuides: [firstPendingProbe],
          endpointBadges: [
            { jackRef: firstPendingProbe.meterJack, text: `① 表端 ${firstPendingProbe.meterLabel}`, tone: 'warning' },
            { jackRef: firstPendingProbe.targetJack, text: `② ${firstPendingProbe.targetBadge}`, tone: 'warning' },
          ],
          instrumentId: firstPendingMeasure.instrumentId,
          ...(firstPendingMeasure.instrumentInstanceId
            ? { instrumentInstanceId: firstPendingMeasure.instrumentInstanceId }
            : {}),
          source: 'step',
        }
      : undefined

  // 检查当前步是否有尚未记录进数据表的绑定列（与 recordTaskReadings 使用同一套选表规则：step.dataTable ?? selectedTable ?? 首张表）
  const resolvedTableId = step.dataTable ?? selectedTable ?? project.dataTables[0]?.id
  const currentStepTable = resolvedTableId ? project.dataTables.find((t) => t.id === resolvedTableId) : undefined
  const effectiveRow = currentStepTable ? Math.min(selectedRow, currentStepTable.rows - 1) : 0
  const activeStepRowValues = currentStepTable ? taskState.tables[currentStepTable.id]?.[effectiveRow] : undefined
  const activeMeasureIds = new Set(activeMeasurements.flatMap((m) => m.measurePointIds))
  const hasUnrecordedColumn = Boolean(
    currentStepTable?.columns.some((col) => {
      const pointId = columnPoint(col, effectiveRow)
      if (!pointId || !activeMeasureIds.has(pointId)) return false
      if (col.captureSteps && !col.captureSteps.includes(step.id)) return false
      const val = activeStepRowValues?.[col.id]
      return typeof val !== 'number' || !Number.isFinite(val)
    }),
  )

  let activeHighlight: HighlightSpec | undefined
  let action: StepPrimaryAction

  if (needsBenchModification && powered) {
    const upcomingHighlight =
      extraWires[0]?.highlight ?? (showWires ? missingWireItems[0]?.highlight : undefined) ?? singleProbeHighlight
    activeHighlight = upcomingHighlight
    action = {
      kind: 'power-off-first',
      tone: 'warning',
      title: '先断电再操作接线',
      detail: extraWires.length > 0 ? '断电后拆除异常或旧表线' : '断电后再放表或连线',
      hudSummary: '当前已上电，请先断电再修改接线',
      ctaLabel: '立即断电',
    }
  } else if (extraWires[0]) {
    const firstExtra = extraWires[0]
    activeHighlight = firstExtra.highlight
    const firstJack = firstExtra.jacks[0]
    const locateTarget: StepLocateTarget | undefined = firstJack
      ? {
          jackRef: firstJack,
          highlight: firstExtra.highlight,
          label: firstExtra.isStaleMeterLead ? '定位旧表线' : firstExtra.isMeasureShort ? '定位短接线' : '定位多余线',
        }
      : undefined
    action = {
      kind: 'remove-wire',
      tone: 'destructive',
      title: firstExtra.isMeasureShort
        ? '拆掉误短接导线'
        : firstExtra.isStaleMeterLead
          ? '先拔掉旧表线'
          : '拆掉多余导线',
      detail: firstExtra.isMeasureShort
        ? '测量点不能用普通导线直连，请拆线后改接仪表'
        : firstExtra.isStaleMeterLead
          ? '该表孔还连着上一测点，先拔掉再接新测点'
          : '这两点在本步不应直接相连',
      hudSummary: firstExtra.shortMessage,
      ...(extraWires.length > 1 ? { progressText: `剩 ${extraWires.length} 根` } : {}),
      ctaLabel: firstExtra.wireId ? '选中并定位' : '在 3D 定位',
      ...(firstExtra.from ? { from: firstExtra.from } : {}),
      ...(firstExtra.to ? { to: firstExtra.to } : {}),
      ...(firstExtra.wireId ? { wireId: firstExtra.wireId } : {}),
      ...(locateTarget ? { locateTarget } : {}),
    }
  } else if (unplacedInstruments[0]) {
    const firstIns = unplacedInstruments[0]
    const placedCount = instruments.filter((i) => i.placed).length
    action = {
      kind: 'place-instrument',
      tone: 'warning',
      title: `放上 ${compactDeviceName(firstIns.name)}`,
      detail: `${firstIns.reason}（放置后不会自动连线）`,
      hudSummary: `先放上台面：${compactDeviceName(firstIns.name)}`,
      ...(instruments.length > 1 ? { progressText: `${placedCount}/${instruments.length}` } : {}),
      ctaLabel: '一键上台',
      instrumentId: firstIns.instrumentId,
    }
  } else if (showWires && missingWireItems[0]) {
    const firstWire = missingWireItems[0]
    activeHighlight = firstWire.highlight
    const wireOrdinal = Math.min(netAnalysis.totalLinks, netAnalysis.connectedLinks + 1)
    const locateTarget: StepLocateTarget = {
      jackRef: firstWire.a,
      highlight: firstWire.highlight,
      label: `定位导线：${firstWire.label}`,
    }
    action = {
      kind: 'connect-wire',
      tone: 'primary',
      title: '连接主电路导线',
      detail: '点 3D 亮起的 ① 起点，再点 ② 终点（或右侧快捷落点）',
      hudSummary: `连线 ${wireOrdinal}/${netAnalysis.totalLinks}：${firstWire.label}`,
      progressText: `${wireOrdinal}/${netAnalysis.totalLinks}`,
      ctaLabel: '聚焦起点',
      from: firstWire.from,
      to: firstWire.to,
      locateTarget,
    }
  } else if (firstPendingMeasure && firstPendingProbe && singleProbeHighlight) {
    activeHighlight = singleProbeHighlight
    const doneProbes = firstPendingMeasure.probeGuides.filter((p) => p.connected).length
    const totalProbes = firstPendingMeasure.probeGuides.length
    const probeOrdinal = Math.min(totalProbes, doneProbes + 1)
    const pairText = formatEndpointPair(firstPendingProbe.meterEndpoint, firstPendingProbe.targetEndpoint, '→')
    const locateTarget: StepLocateTarget = {
      jackRef: firstPendingProbe.targetJack,
      highlight: singleProbeHighlight,
      label: `定位表笔落点：${firstPendingMeasure.title}`,
    }
    action = {
      kind: 'connect-probe',
      tone: 'warning',
      title: `${firstPendingMeasure.modeLabel} · ${firstPendingMeasure.title}`,
      detail: `把表笔接到测点（非导线短接）`,
      hudSummary: `接表 ${probeOrdinal}/${totalProbes}（${firstPendingMeasure.title}）：${pairText}`,
      progressText: `${probeOrdinal}/${totalProbes}`,
      ctaLabel: '聚焦测点',
      from: firstPendingProbe.meterEndpoint,
      to: firstPendingProbe.targetEndpoint,
      instrumentId: firstPendingMeasure.instrumentId,
      ...(firstPendingMeasure.instrumentInstanceId
        ? { instrumentInstanceId: firstPendingMeasure.instrumentInstanceId }
        : {}),
      locateTarget,
    }
  } else if (firstPendingMeasure) {
    activeHighlight = firstPendingMeasure.highlight
    const firstJack = firstPendingMeasure.targetJacks[0]
    const locateTarget: StepLocateTarget | undefined = firstJack
      ? {
          jackRef: firstJack,
          highlight: firstPendingMeasure.highlight,
          label: `定位测点：${firstPendingMeasure.title}`,
        }
      : undefined
    action = {
      kind: firstPendingMeasure.status === 'shorted-by-wire' ? 'remove-wire' : 'connect-probe',
      tone: firstPendingMeasure.status === 'shorted-by-wire' ? 'destructive' : 'warning',
      title:
        firstPendingMeasure.status === 'shorted-by-wire'
          ? `拆除 ${firstPendingMeasure.title} 短接线`
          : `${firstPendingMeasure.modeLabel} · ${firstPendingMeasure.title}`,
      detail: firstPendingMeasure.connectionSummary,
      hudSummary:
        firstPendingMeasure.status === 'shorted-by-wire'
          ? `请先拆除 ${firstPendingMeasure.title} 两端短接线`
          : `接入仪表（${firstPendingMeasure.title}）：${firstPendingMeasure.connectionSummary}`,
      ctaLabel: '聚焦测点',
      instrumentId: firstPendingMeasure.instrumentId,
      ...(firstPendingMeasure.instrumentInstanceId
        ? { instrumentInstanceId: firstPendingMeasure.instrumentInstanceId }
        : {}),
      ...(locateTarget ? { locateTarget } : {}),
    }
  } else if (settingIssues[0]) {
    const issue = settingIssues[0]
    const control = step.overloadHint?.text === issue.message ? step.overloadHint.control : undefined
    action = {
      kind: control ? 'open-controls' : 'adjust-instrument',
      tone: issue.severity === 'error' ? 'destructive' : 'warning',
      title: `调整 ${compactDeviceName(issue.instrumentName)}`,
      detail: issue.message,
      hudSummary: issue.message,
      ctaLabel: control ? '打开模块控件' : '打开该表',
      ...(control ? { control } : {}),
      instrumentId: issue.instrumentId,
      instrumentInstanceId: issue.instanceId,
    }
  } else if (targetSettingIssues[0]) {
    const group = targetSettingIssues[0]
    const remaining = targetSettingIssues.length
    if (group.ownerKind === 'instrument') {
      const targetName = group.channelId ? `${group.shortName} ${group.channelId}` : group.shortName
      action = {
        kind: 'adjust-instrument',
        tone: 'warning',
        title: `调整 ${targetName}`,
        detail: group.summary,
        hudSummary: group.summary,
        ...(remaining > 1 ? { progressText: `待调 ${remaining} 项` } : {}),
        ctaLabel: `打开${targetName}`,
        instrumentId: group.ownerId,
        instrumentInstanceId: group.instanceId,
        settingGroup: group,
      }
    } else {
      action = {
        kind: 'open-controls',
        tone: 'warning',
        title: `调节 ${group.shortName}`,
        detail: group.summary,
        hudSummary: group.summary,
        ...(remaining > 1 ? { progressText: `待调 ${remaining} 项` } : {}),
        ctaLabel: '打开模块控件',
        ...(group.diffs[0] ? { control: group.diffs[0].ref } : {}),
        settingGroup: group,
      }
    }
  } else if (faultHint) {
    action = {
      kind: 'open-fault',
      tone: 'warning',
      title: '继续排故实训',
      detail: faultHint,
      hudSummary: faultHint,
      ctaLabel: '打开排故面板',
    }
  } else if (reqMeasureIds.length > 0 && !powered && !(isSequentialStep && capturedCount === measurements.length)) {
    action = {
      kind: 'power-on',
      tone: 'primary',
      title: '接线就绪，可以上电',
      detail: paramReminder ? `核对参数：${paramReminder}` : '点击上电获取真实仿真读数',
      hudSummary: paramReminder ? `接线就绪（${paramReminder}），点击上电` : '接线已就绪，点击“上电”测量',
      ctaLabel: '立即上电',
    }
  } else if (
    powered &&
    reqMeasureIds.length > 0 &&
    (queuedMeasures.length > 0 ||
      hasUnrecordedColumn ||
      (trial && !missingTableColumns.length) ||
      (!isSequentialStep && reqMeasureIds.some((id) => !capturedMeasurePoints?.has(id))) ||
      (isSequentialStep && !missingTableColumns.length && capturedCount < measurements.length))
  ) {
    const activeNames =
      activeMeasurements.map((m) => m.title).join('、') || reqMeasureIds.map((id) => mpLabels[id]).join('、')
    const seqSuffix = isSequentialStep ? `（${capturedCount}/${measurements.length}）` : ''
    action = {
      kind: 'record-reading',
      tone: 'primary',
      title: `记录真实读数${seqSuffix}`,
      detail: trial
        ? `第 ${trial.row} 行：${trial.label}`
        : reqMeasureIds.some((id) => project.reference.measurePoints.find((mp) => mp.id === id)?.indicator)
          ? step.text
          : paramReminder
            ? `${activeNames} · ${paramReminder}`
            : `当前已接通：${activeNames}`,
      hudSummary: `已上电，点击记录「${activeNames}」读数${seqSuffix}`,
      ...(isSequentialStep ? { progressText: `${capturedCount}/${measurements.length}` } : {}),
      ctaLabel: '记录当前读数',
    }
  } else if (missingTableColumns.length > 0) {
    const colList = missingTableColumns.join('、')
    action = {
      kind: 'fill-table',
      tone: 'warning',
      title: `补填数据表第 ${selectedRow + 1} 行`,
      detail: `待填列：${colList}`,
      hudSummary: `请先在底栏数据表补填：${colList}`,
      ctaLabel: '打开数据表',
    }
  } else {
    action = {
      kind: 'complete-step',
      tone: 'success',
      title: isPrepareStep ? '确认器材与初始设置' : '本步条件已满足',
      detail: paramReminder
        ? `确认：${paramReminder}`
        : isPrepareStep
          ? '确认无误后点击进入接线'
          : '可继续记录或进入下一步',
      hudSummary: isPrepareStep ? '器材就绪，点击“完成当前步骤”进入下一步' : '本步已就绪，可进入下一步',
      ctaLabel: '完成当前步骤',
    }
  }

  const primaryLocate: StepLocateTarget | undefined =
    action.locateTarget ??
    (extraWires[0]?.jacks[0]
      ? {
          jackRef: extraWires[0].jacks[0],
          highlight: extraWires[0].highlight,
          label: extraWires[0].isMeasureShort ? '定位短接点' : '定位多余线',
        }
      : showWires && missingWireItems[0]
        ? {
            jackRef: missingWireItems[0].a,
            highlight: missingWireItems[0].highlight,
            label: `定位导线：${missingWireItems[0].label}`,
          }
        : pendingMeasures[0]?.targetJacks[0]
          ? {
              jackRef: pendingMeasures[0].targetJacks[0],
              highlight: pendingMeasures[0].highlight,
              label: `定位测点：${pendingMeasures[0].title}`,
            }
          : undefined)

  return {
    step,
    stepIndex,
    totalSteps,
    stepTitle,
    ...(paramReminder ? { paramReminder } : {}),
    phase,
    instruments,
    wires: {
      show: showWires,
      total: netAnalysis.totalLinks,
      connected: netAnalysis.connectedLinks,
      planned: showWires ? plannedWireItems : [],
      missing: showWires ? missingWireItems : [],
      blocked: showWires ? blockedWireItems : [],
      extra: extraWires,
    },
    measurements,
    settingIssues,
    targetSettingIssues,
    missingTableColumns,
    action,
    ...(activeHighlight ? { activeHighlight } : {}),
    readiness: {
      items: readinessItems,
      allReady,
      nextActionSummary: action.hudSummary,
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
        { jackRef: a, text: '① 起点', tone: 'primary' },
        { jackRef: b, text: '② 终点', tone: 'primary' },
      ],
      source,
    }
  }

  if (issue.code === 'extra-connection' || isDanger) {
    const wire = guide?.wires.extra.find(
      (item) => item.code === issue.code && item.issueJacks?.join('|') === issue.jacks.join('|'),
    )
    if (wire) return { ...wire.highlight, source }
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

  const addRec = (jackRef: string, kind: 'wire' | 'measure', reason: string, primary = false) => {
    if (jackRef === sourceJack) return
    const existing = recMap.get(jackRef)
    if (existing) {
      if (primary && !existing.primary) recMap.set(jackRef, { ...existing, primary: true })
      return
    }
    recMap.set(jackRef, { jackRef, kind, reason, ...(primary ? { primary: true } : {}) })
  }

  // 0. 优先置顶当前唯一聚焦动作的目标落点
  const focusFrom = guide.action.from?.jackRef
  const focusTo = guide.action.to?.jackRef
  if ((guide.action.kind === 'connect-wire' || guide.action.kind === 'connect-probe') && focusFrom && focusTo) {
    const kind = guide.action.kind === 'connect-wire' ? 'wire' : 'measure'
    if (focusFrom === sourceJack) addRec(focusTo, kind, `本步当前目标 · ${guide.action.title}`, true)
    else if (focusTo === sourceJack) addRec(focusFrom, kind, `本步当前目标 · ${guide.action.title}`, true)
  }

  // 1. 匹配未连主电路参考线（支持起点与参考端点在同一连通组）
  for (const wire of guide.wires.missing) {
    if (uf.find(wire.a) === sourceRoot && uf.find(wire.b) !== sourceRoot) {
      addRec(wire.b, 'wire', '主电路连线')
    } else if (uf.find(wire.b) === sourceRoot && uf.find(wire.a) !== sourceRoot) {
      addRec(wire.a, 'wire', '主电路连线')
    }
  }

  // 2. 匹配当前活跃测量点的双向映射（绝不为排队中的测点或已被旧线占用的表孔推荐）
  const staleMeterJacks = new Set(
    guide.wires.extra.filter((e) => e.isStaleMeterLead).flatMap((e) => e.jacks.slice(0, 1)),
  )
  for (const measure of guide.measurements) {
    if (measure.deferred || measure.captured || measure.status === 'connected') continue
    for (const probe of measure.probeGuides) {
      if (probe.connected || staleMeterJacks.has(probe.meterJack)) continue
      if (probe.targetJack === sourceJack) {
        addRec(probe.meterJack, 'measure', `${measure.title} · ${probe.targetBadge}`)
      } else if (probe.meterJack === sourceJack) {
        addRec(probe.targetJack, 'measure', `${measure.title} · ${probe.targetBadge}`)
      }
    }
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
    recommended: [...recMap.values()].sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary))),
    avoid: [...avoidMap.values()],
  }
}

/**
 * 推导当前步骤手动“检查接线”的参考规格：
 * - 主电路网表（reference.nets）始终保持完整，不放松任何主电路与危险接法检查；
 * - 仅对单步多测点分时轮测步骤（allowsSequentialCapture），仪表测点只校验当前这一轮活跃（未排队且未采集）的测点，
 *   避免手动点击“检查接线”把等待轮测的测点全部报缺线而与引导矛盾。
 */
export function scopedManualCheckReference(
  project: Project,
  step: Step | undefined,
  guide?: StepGuide,
): { reference: Project['reference']; deferredCount: number } {
  const reference = scopedReference(project, step)
  if (!step || !allowsSequentialCapture(project, step) || !guide || guide.step?.id !== step.id) {
    return { reference, deferredCount: 0 }
  }
  const activeMpIds = new Set(
    guide.measurements.filter((item) => !item.deferred && !item.captured).flatMap((item) => item.measurePointIds),
  )
  const deferredCount = guide.measurements.filter((item) => item.deferred && !item.captured).length
  if (deferredCount === 0 && activeMpIds.size === 0) {
    const allCaptured = guide.measurements.length > 0 && guide.measurements.every((item) => item.captured)
    if (allCaptured) {
      return { reference: { ...reference, measurePoints: [] }, deferredCount: 0 }
    }
    return { reference, deferredCount: 0 }
  }
  return {
    reference: {
      ...reference,
      measurePoints: reference.measurePoints.filter((mp) => activeMpIds.has(mp.id)),
    },
    deferredCount,
  }
}

export { jackLabeler }
