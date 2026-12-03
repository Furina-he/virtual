import type { HighlightSpec, StepGuide, StepMeasureStatus } from '../../../domain/task/step-guide'
import type { Wire, WireColor } from '../../../shared/schema/circuit'
import type { SchematicJackLink } from '../../../shared/schematic-link'

export interface SchematicJackInfo {
  ref: string
  instanceId: string
  deviceName: string
  label: string
}

export interface SchematicWiredPair {
  id: string
  a: string
  b: string
  color: WireColor
}

export interface TerminalLegendItem {
  jackRef: string
  label: string
  wireCount: number
}

export interface TerminalLegendGroup {
  instanceId: string
  deviceName: string
  terminals: TerminalLegendItem[]
}

export interface ReferenceWireRow {
  key: string
  a: string
  b: string
  aLabel: string
  bLabel: string
  connected: boolean
  missingInstrumentId?: string
  missingInstrumentName?: string
  highlight: HighlightSpec
}

export interface MeasurePointRow {
  key: string
  title: string
  kindLabel: string
  endpoints: string[]
  connectionSummary: string
  status: StepMeasureStatus
  statusText: string
  highlight: HighlightSpec
}

export interface ReferenceWiringGuide {
  phase: StepGuide['phase']
  showWires: boolean
  wireRows: ReferenceWireRow[]
  measureRows: MeasurePointRow[]
  connectedCount: number
  totalCount: number
}

export function formatFriendlyJackLabel(ref: string, jackMap: ReadonlyMap<string, SchematicJackInfo>): string {
  const info = jackMap.get(ref)
  if (info) return `${info.deviceName} · ${info.label}`
  const dot = ref.indexOf('.')
  return dot > 0 ? ref.slice(dot + 1) : ref
}

/** 仅筛选两端均已在当前原理图 SVG 中绑定插孔的已接导线，保证「已接线 (N)」按钮计数与图中叠加曲线完全一致。 */
export function filterRenderableWiredPairs(
  wiredPairs: readonly SchematicWiredPair[] | undefined,
  linkedJackRefs: ReadonlySet<string>,
): SchematicWiredPair[] {
  if (!wiredPairs?.length || linkedJackRefs.size === 0) return []
  return wiredPairs.filter((pair) => linkedJackRefs.has(pair.a) && linkedJackRefs.has(pair.b))
}

/** 按设备分组整理原理图上全部可交互端子的 3D 面板中文丝印对照表（引导与自主模式均可用，不泄题）。 */
export function buildTerminalGroups(
  links: readonly SchematicJackLink[],
  jacks: readonly SchematicJackInfo[],
  wires: readonly Wire[],
): TerminalLegendGroup[] {
  const jackMap = new Map(jacks.map((j) => [j.ref, j]))
  const wireCounts = new Map<string, number>()
  for (const w of wires) {
    wireCounts.set(w.a, (wireCounts.get(w.a) ?? 0) + 1)
    wireCounts.set(w.b, (wireCounts.get(w.b) ?? 0) + 1)
  }

  const seenRefs = new Set<string>()
  const groups = new Map<string, TerminalLegendGroup>()
  for (const link of links) {
    if (seenRefs.has(link.jackRef)) continue
    seenRefs.add(link.jackRef)
    const info = jackMap.get(link.jackRef)
    if (!info) continue
    let group = groups.get(info.instanceId)
    if (!group) {
      group = {
        instanceId: info.instanceId,
        deviceName: info.deviceName,
        terminals: [],
      }
      groups.set(info.instanceId, group)
    }
    group.terminals.push({
      jackRef: info.ref,
      label: info.label,
      wireCount: wireCounts.get(info.ref) ?? 0,
    })
  }
  return [...groups.values()]
}

const MEASURE_KIND_LABELS: Record<string, string> = {
  voltage: '电压测量 (并接电压表)',
  current: '电流测量 (串入电流表)',
  waveform: '波形测量 (接示波器)',
  power: '功率测量 (接功率表)',
  resistance: '电阻测量 (断电测阻)',
}

/**
 * 直接从 deriveStepGuide 单一真源投影原理图对照区的当前步骤主电路接线清单与仪表测点清单：
 * - 复用 analyzeReferenceNets（已扣除板内 commonNets 与电流表串联支路 seriesBranches，严防旁路电流表与冗余共地线）；
 * - 测点严格按当前步骤作用域过滤，且直接复用实时连接态与探针高亮（仅引导模式展示，遵守 PRD WIR-08）。
 */
export function buildReferenceWiringGuide(stepGuide: StepGuide | undefined): ReferenceWiringGuide {
  if (!stepGuide) {
    return {
      phase: 'prepare',
      showWires: false,
      wireRows: [],
      measureRows: [],
      connectedCount: 0,
      totalCount: 0,
    }
  }

  const wireRows: ReferenceWireRow[] = stepGuide.wires.show
    ? stepGuide.wires.planned.map((item) => ({
        key: item.key,
        a: item.a,
        b: item.b,
        aLabel: item.from.fullLabel,
        bLabel: item.to.fullLabel,
        connected: item.connected,
        ...(item.missingInstrumentId
          ? {
              missingInstrumentId: item.missingInstrumentId,
              missingInstrumentName: item.missingInstrumentName,
            }
          : {}),
        highlight: item.highlight,
      }))
    : []

  const measureRows: MeasurePointRow[] = stepGuide.measurements.map((item) => ({
    key: item.key,
    title: item.title,
    kindLabel: MEASURE_KIND_LABELS[item.kind] ?? item.modeLabel,
    endpoints: [...item.targetJacks],
    connectionSummary: item.connectionSummary,
    status: item.status,
    statusText: item.statusText,
    highlight: item.highlight,
  }))

  return {
    phase: stepGuide.phase,
    showWires: stepGuide.wires.show,
    wireRows,
    measureRows,
    connectedCount: stepGuide.wires.show ? stepGuide.wires.connected : 0,
    totalCount: stepGuide.wires.show ? stepGuide.wires.total : 0,
  }
}
