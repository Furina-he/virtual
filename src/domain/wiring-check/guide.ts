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

export type ReferenceNetAnalysis = {
  /** 两端均已上台且尚未连通的参考导线列表。 */
  missingLinks: [string, string][]
  /** 因引用了尚未上台的台式仪表而暂时无法连线的参考连接。 */
  blockedByInstrument: BlockedReferenceLink[]
  /** 完成全部参考网络共需的外部连线总数（已扣除模块板内公共网络）。 */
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
  let totalLinks = 0
  let remainingTotal = 0

  for (const net of nets) {
    const baseRoots = new Set<string>()
    const currentRoots = new Set<string>()
    let previousPlaced: string | undefined
    const seenPlacedRoots = new Set<string>()
    let firstAvailable: string | undefined
    const missingFromThisNet: { ref: string; instrumentId: string }[] = []

    for (const rawRef of net) {
      const resolved = resolveReferenceJack(rawRef, input)
      const mapped = resolved.placed ? resolved.ref : map(rawRef)
      baseRoots.add(baseUf.find(mapped))
      currentRoots.add(currentUf.find(mapped))

      if (resolved.placed && placed.has(resolved.ref)) {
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
