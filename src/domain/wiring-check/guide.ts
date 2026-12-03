import { UnionFind } from '../circuit/union-find.ts'
import {
  applyModuleInternals,
  type CheckInput,
  circuitPartition,
  placedJackSet,
  refMapper,
  resolveReferenceJack,
} from './common.ts'

// 引导模式的参考接线（PRD WIR-08）：只给出还缺的连接，已经连通的不再提示

export type BlockedReferenceLink = {
  missingInstrumentId: string
  fromRef: string
  toRef: string
}

export type PlannedReferenceLink = {
  a: string
  b: string
  connected: boolean
  missingInstrumentId?: string
}

export type ReferenceNetAnalysis = {
  /** 两端均已上台且尚未连通的参考导线列表。 */
  missingLinks: [string, string][]
  /** 因引用了尚未上台的台式仪表而暂时无法连线的参考连接。 */
  blockedByInstrument: BlockedReferenceLink[]
  /** 完成当前步骤参考网络所需的全部外接连线清单（已扣除板内共地与电流表串联支路），长度恒等于 totalLinks。 */
  plannedLinks: PlannedReferenceLink[]
  /** 完成全部参考网络共需的外部连线总数（已扣除模块板内公共网络与串联测流支路）。 */
  totalLinks: number
  /** 当前已连通的参考连线数。 */
  connectedLinks: number
}

/**
 * 结合真实台面上下文分析参考网络：
 * - 通过 refMapper 把模板仪表 ID（如 ins-func-gen）映射到已上台实例（如 generator1）；
 * - 纳入模块 commonNets / internalJumpers / 已串入电流表，与 checkTopology 口径 100% 一致；
 * - 若某对端点属于本步骤需要“串入电流表/功率表电流端”的外部支路（seriesBranches），则不在普通导线清单中重复提示直连，避免把电流表短接旁路；
 * - 显式报告因台式仪表未上台而阻塞的连接，不再静默丢弃。
 */
export function analyzeReferenceNets(
  nets: readonly (readonly string[])[],
  input: CheckInput,
  seriesBranches: readonly (readonly [string, string])[] = [],
): ReferenceNetAnalysis {
  const map = refMapper(input)
  const currentUf = circuitPartition(input)
  const baseUf = new UnionFind<string>()
  applyModuleInternals(baseUf, input, new Set())
  for (const { instanceId, instrument } of input.instruments) {
    for (const j of instrument.jacks) baseUf.add(`${instanceId}.${j.id}`)
  }
  // 本步骤要求通过电流表串联连通的支路，不在“普通导线”里提示直连，交由测量接表引导完成
  for (const [bx, by] of seriesBranches) {
    const mx = map(bx)
    const my = map(by)
    baseUf.union(mx, my)
    currentUf.union(mx, my)
  }
  const placed = placedJackSet(input)

  const missingLinks: [string, string][] = []
  const blockedByInstrument: BlockedReferenceLink[] = []
  const plannedLinks: PlannedReferenceLink[] = []
  let totalLinks = 0
  let remainingTotal = 0

  for (const net of nets) {
    const baseRoots = new Set<string>()
    const currentRoots = new Set<string>()
    let previousPlaced: string | undefined
    const seenPlacedRoots = new Set<string>()
    let firstAvailable: string | undefined
    const missingFromThisNet: { ref: string; instrumentId: string }[] = []

    // 每个板内等价类（含 commonNets 与 seriesBranches）保留一个代表端点，优先选已上台插孔，保证 plannedLinks 数量恒等于 baseRoots.size - 1
    type NetRep = { ref: string; mapped: string; placed: boolean; missingInstrumentId?: string }
    const repByBaseRoot = new Map<string, NetRep>()

    for (const rawRef of net) {
      const resolved = resolveReferenceJack(rawRef, input)
      const mapped = resolved.placed ? resolved.ref : map(rawRef)
      const baseRoot = baseUf.find(mapped)
      const isPlaced = resolved.placed && placed.has(resolved.ref)
      baseRoots.add(baseRoot)
      currentRoots.add(currentUf.find(mapped))

      const existingRep = repByBaseRoot.get(baseRoot)
      if (!existingRep || (!existingRep.placed && isPlaced)) {
        repByBaseRoot.set(baseRoot, {
          ref: isPlaced ? resolved.ref : rawRef,
          mapped,
          placed: isPlaced,
          ...(isPlaced
            ? {}
            : resolved.missingInstrumentId
              ? { missingInstrumentId: resolved.missingInstrumentId }
              : {}),
        })
      }

      if (isPlaced) {
        if (!firstAvailable) firstAvailable = resolved.ref
        const root = currentUf.find(resolved.ref)
        if (!seenPlacedRoots.has(root)) {
          seenPlacedRoots.add(root)
          if (previousPlaced) missingLinks.push([previousPlaced, resolved.ref])
          previousPlaced = resolved.ref
        }
      } else if (resolved.missingInstrumentId) {
        missingFromThisNet.push({ ref: rawRef, instrumentId: resolved.missingInstrumentId })
      }
    }

    const reps = [...repByBaseRoot.values()]
    if (reps.length >= 2) {
      const groupsByCurrent = new Map<string, NetRep[]>()
      for (const rep of reps) {
        const curRoot = currentUf.find(rep.mapped)
        const list = groupsByCurrent.get(curRoot) ?? []
        list.push(rep)
        groupsByCurrent.set(curRoot, list)
      }
      const groupHeads: NetRep[] = []
      for (const group of groupsByCurrent.values()) {
        const head = group.find((r) => r.placed) ?? group[0]
        if (head) groupHeads.push(head)
        for (let i = 1; i < group.length; i++) {
          const prev = group[i - 1]
          const cur = group[i]
          if (prev && cur) plannedLinks.push({ a: prev.ref, b: cur.ref, connected: true })
        }
      }
      const placedHeads = groupHeads.filter((r) => r.placed)
      for (let i = 1; i < placedHeads.length; i++) {
        const prev = placedHeads[i - 1]
        const cur = placedHeads[i]
        if (prev && cur) plannedLinks.push({ a: prev.ref, b: cur.ref, connected: false })
      }
      const anchor = placedHeads[0] ?? groupHeads[0]
      for (const unplaced of groupHeads.filter((r) => !r.placed)) {
        if (!anchor || anchor.ref === unplaced.ref) continue
        plannedLinks.push({
          a: unplaced.ref,
          b: anchor.ref,
          connected: false,
          ...(unplaced.missingInstrumentId ? { missingInstrumentId: unplaced.missingInstrumentId } : {}),
        })
      }
    }

    totalLinks += Math.max(0, baseRoots.size - 1)
    remainingTotal += Math.max(0, currentRoots.size - 1)

    for (const blocked of missingFromThisNet) {
      const peer = firstAvailable ?? net.find((entry) => entry !== blocked.ref) ?? blocked.ref
      blockedByInstrument.push({
        missingInstrumentId: blocked.instrumentId,
        fromRef: blocked.ref,
        toRef: peer,
      })
    }
  }

  return {
    missingLinks,
    blockedByInstrument,
    plannedLinks,
    totalLinks,
    connectedLinks: Math.max(0, totalLinks - remainingTotal),
  }
}

/**
 * Jack pairs still needed so every reference net is connected by student wires.
 * Each net's already-connected groups are chained in net order, so a net of N groups yields N−1 links.
 * When CheckInput is provided, maps desktop instrument IDs and respects module commonNets / series meters.
 */
export function missingReferenceLinks(
  nets: readonly (readonly string[])[],
  wires: readonly { a: string; b: string }[],
  input?: CheckInput,
  seriesBranches?: readonly (readonly [string, string])[],
): [string, string][] {
  if (input) {
    return analyzeReferenceNets(nets, input, seriesBranches).missingLinks
  }
  const uf = new UnionFind<string>()
  for (const wire of wires) uf.union(wire.a, wire.b)
  const links: [string, string][] = []
  for (const net of nets) {
    const seen = new Set<string>()
    let previous: string | undefined
    for (const jack of net) {
      const root = uf.find(jack)
      if (seen.has(root)) continue
      seen.add(root)
      if (previous) links.push([previous, jack])
      previous = jack
    }
  }
  return links
}
