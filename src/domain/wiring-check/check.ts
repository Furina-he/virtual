import type { Project } from '../../shared/schema/index.ts'
import { UnionFind } from '../circuit/union-find.ts'
import {
  applyModuleInternals,
  type CheckInput,
  circuitPartition,
  jackLabeler,
  meterJacks,
  plainWirePartition,
  refMapper,
  type WiringIssue,
  wiredJacks,
} from './common.ts'

type Reference = Project['reference']

export type CheckWiringOptions = {
  /** 测量点 ID → 面向学生的中文测项名映射（避免 UI 裸露 u_c、i1 等内部标识）。 */
  measurePointLabels?: Readonly<Record<string, string>>
}

/**
 * 推导当前参考电路中示波器差分测点允许的参考地连通根集合（防止地夹接在悬空闲置仪表插孔上误判通过）。
 */
export function differentialScopeGroundRoots(
  input: CheckInput,
  reference: Reference,
  expected: UnionFind<string>,
  full: UnionFind<string>,
  diffNegJack: string,
): Set<string> {
  const map = refMapper(input)
  const refGroundRoots = new Set<string>()
  for (const other of reference.measurePoints) {
    if (other.kind !== 'waveform' || !other.between) continue
    const otherNeg = map(other.between[1])
    if (expected.find(otherNeg) !== expected.find(diffNegJack)) {
      refGroundRoots.add(full.find(otherNeg))
    }
  }
  if (refGroundRoots.size === 0) {
    for (const rawRef of reference.nets.flat()) {
      const mapped = map(rawRef)
      const dot = mapped.indexOf('.')
      if (dot <= 0) continue
      const owner = mapped.slice(0, dot)
      const jackId = mapped.slice(dot + 1)
      const modJack = input.modules.find((m) => m.instanceId === owner)?.module.jacks.find((j) => j.id === jackId)
      const insJack = input.instruments
        .find((i) => i.instanceId === owner)
        ?.instrument.jacks.find((j) => j.id === jackId)
      const isNegRef =
        modJack?.polarityHint === '-' ||
        insJack?.polarityHint === '-' ||
        /(?:^|_)(?:GND\d*|COM|CH\d+N|V\d+N|N)$/i.test(jackId)
      if (isNegRef) refGroundRoots.add(full.find(mapped))
    }
  }
  if (refGroundRoots.size === 0) {
    for (const rawRef of reference.nets.flat()) {
      refGroundRoots.add(full.find(map(rawRef)))
    }
  }
  return refGroundRoots
}

function buildExpectedPartition(input: CheckInput, reference: Reference): UnionFind<string> {
  const map = refMapper(input)
  const expected = new UnionFind<string>()
  // 参考电路中电流表按短路处理，电流插座等同接通
  applyModuleInternals(expected, input, new Set())
  for (const { instanceId, instrument } of input.instruments)
    for (const j of instrument.jacks) expected.add(`${instanceId}.${j.id}`)
  for (const net of reference.nets) {
    const [first, ...rest] = net.map(map)
    for (const j of rest) expected.union(first as string, j)
  }
  return expected
}

function classesOf(uf: UnionFind<string>, universe: string[]): Map<string, string[]> {
  const byRoot = new Map<string, string[]>()
  for (const j of universe) {
    const r = uf.find(j)
    const g = byRoot.get(r)
    if (g) g.push(j)
    else byRoot.set(r, [j])
  }
  return byRoot
}

function measureName(mpId: string, options?: CheckWiringOptions): string {
  return options?.measurePointLabels?.[mpId] ?? mpId
}

/** 拓扑比对：比较两个插孔划分，差异转为可读提示（技术设计 §6 第 1、2 步） */
export function checkTopology(input: CheckInput, reference: Reference, options?: CheckWiringOptions): WiringIssue[] {
  const label = jackLabeler(input)
  const map = refMapper(input)
  const meters = meterJacks(input)

  const student = circuitPartition(input)
  const expected = buildExpectedPartition(input, reference)

  const universe = [...new Set([...student.groups().flat(), ...expected.groups().flat()])].filter((j) => !meters.has(j))
  const issues: WiringIssue[] = []
  const wired = wiredJacks(input)
  // 每组里优先挑学员实际接了线的插孔做代表，提示更好理解
  const pick = (group: string[]) => group.find((j) => wired.has(j)) ?? (group[0] as string)

  const betweenMeasurePoints = reference.measurePoints
    .filter((mp) => mp.between)
    .map((mp) => {
      const [p, n] = (mp.between as [string, string]).map(map) as [string, string]
      return { mp, p, n }
    })

  for (const group of classesOf(expected, universe).values()) {
    const pieces = [...classesOf(student, group).values()]
    const [head, ...others] = pieces
    if (!head) continue
    for (const piece of others)
      issues.push({
        severity: 'error',
        code: 'missing-connection',
        message: `${label(pick(head))} 应与 ${label(pick(piece))} 相连。`,
        jacks: [pick(head), pick(piece)],
      })
  }
  for (const group of classesOf(student, universe).values()) {
    const pieces = [...classesOf(expected, group).values()]
    const [head, ...others] = pieces
    if (!head) continue
    for (const piece of others) {
      const a = pick(head)
      const b = pick(piece)
      const shortedMp = betweenMeasurePoints.find(
        ({ p, n }) =>
          (expected.find(a) === expected.find(p) && expected.find(b) === expected.find(n)) ||
          (expected.find(a) === expected.find(n) && expected.find(b) === expected.find(p)),
      )
      if (shortedMp) {
        const what =
          shortedMp.mp.kind === 'waveform' ? '示波器探头' : shortedMp.mp.kind === 'power' ? '功率表电压端' : '电压表'
        issues.push({
          severity: 'error',
          code: 'extra-connection',
          message: `${label(a)} 与 ${label(b)} 是 ${measureName(shortedMp.mp.id, options)} 测量点，不应使用导线直接短接，请拆除短接导线后改接${what}。`,
          jacks: [a, b],
          measureKind: shortedMp.mp.kind,
          shortedMeasurePointId: shortedMp.mp.id,
        })
      } else {
        issues.push({
          severity: 'error',
          code: 'extra-connection',
          message: `${label(a)} 与 ${label(b)} 之间多了连线，这两点不应相连。`,
          jacks: [a, b],
        })
      }
    }
  }
  return issues
}

/** 测量点检查：电压表跨接在 between 两点，电流表串在 branch 中（技术设计 §6 第 3 步） */
export function checkMeasurePoints(
  input: CheckInput,
  reference: Reference,
  options?: CheckWiringOptions,
): WiringIssue[] {
  const label = jackLabeler(input)
  const map = refMapper(input)
  const wired = wiredJacks(input)
  const full = circuitPartition(input)
  const plain = plainWirePartition(input)
  const expected = buildExpectedPartition(input, reference)
  const internalsOnly = new UnionFind<string>()
  applyModuleInternals(internalsOnly, input, wired)
  const issues: WiringIssue[] = []

  for (const mp of reference.measurePoints) {
    if (mp.indicator) continue
    const mpLabel = measureName(mp.id, options)
    if (mp.kind === 'power' && mp.between && mp.branch) {
      const [p, n] = mp.between.map(map) as [string, string]
      const [x, y] = mp.branch.map(map) as [string, string]
      let found: 'ok' | 'reversed' | undefined
      for (const { instanceId, instrument } of input.instruments) {
        const voltagePairs = instrument.measure?.voltage ?? []
        const seriesPairs = instrument.measure?.series ?? []
        if (!voltagePairs.length || !seriesPairs.length) continue
        let vSign: 1 | -1 | 0 = 0
        for (const [va, vb] of voltagePairs) {
          const rva = `${instanceId}.${va}`
          const rvb = `${instanceId}.${vb}`
          if (!wired.has(rva) || !wired.has(rvb)) continue
          if (full.find(rva) === full.find(p) && full.find(rvb) === full.find(n)) {
            vSign = 1
            break
          }
          if (full.find(rva) === full.find(n) && full.find(rvb) === full.find(p)) vSign = -1
        }
        if (!vSign) continue
        seriesPairs.forEach(([ia, ib], pair) => {
          const ria = `${instanceId}.${ia}`
          const rib = `${instanceId}.${ib}`
          if (found === 'ok' || !wired.has(ria) || !wired.has(rib)) return
          const uf = circuitPartition(input, { instanceId, pair })
          if (uf.find(x) === uf.find(y)) return
          let iSign: 1 | -1 | 0 = 0
          if (uf.find(ria) === uf.find(x) && uf.find(rib) === uf.find(y)) iSign = 1
          else if (uf.find(ria) === uf.find(y) && uf.find(rib) === uf.find(x)) iSign = -1
          if (!iSign) return
          found = vSign * iSign === 1 ? 'ok' : 'reversed'
        })
      }
      if (found === 'reversed')
        issues.push({
          severity: 'warning',
          code: 'measure-polarity',
          message: `测量 ${mpLabel} 的功率表电压端或电流端极性接反，有功功率读数为负。请检查同名端（*）接法。`,
          jacks: [p, n, x, y],
          measureKind: 'power',
          measurePointId: mp.id,
        })
      else if (!found) {
        const voltageShorted = expected.find(p) !== expected.find(n) && full.find(p) === full.find(n)
        const currentShorted =
          wired.has(x) &&
          wired.has(y) &&
          internalsOnly.find(x) !== internalsOnly.find(y) &&
          plain.find(x) === plain.find(y)
        issues.push({
          severity: 'error',
          code: 'measure-missing',
          message:
            voltageShorted || currentShorted
              ? `测量 ${mpLabel} 需要将功率表电压端并联在 ${label(p)} 与 ${label(n)} 两端，并将电流端串入 ${label(x)} 与 ${label(y)} 之间，请拆除直接短接测量点的导线后再接功率表。`
              : `测量 ${mpLabel} 需要将功率表电压端接在 ${label(p)} 与 ${label(n)} 两端，并将电流端串入 ${label(x)} 与 ${label(y)} 之间。`,
          jacks: [p, n, x, y],
          measureKind: 'power',
          measurePointId: mp.id,
          ...(voltageShorted || currentShorted ? { shortedMeasurePointId: mp.id } : {}),
        })
      }
      continue
    }
    if (mp.kind === 'current' && mp.branch) {
      const [x, y] = mp.branch.map(map) as [string, string]
      let found: 'ok' | 'reversed' | undefined
      for (const { instanceId, instrument } of input.instruments) {
        instrument.measure?.series.forEach(([a, b], pair) => {
          const ra = `${instanceId}.${a}`
          const rb = `${instanceId}.${b}`
          if (found === 'ok' || !wired.has(ra) || !wired.has(rb)) return
          // 去掉这块表的短接后，两端应分别落在支路两侧
          const uf = circuitPartition(input, { instanceId, pair })
          if (uf.find(x) === uf.find(y)) return
          if (uf.find(ra) === uf.find(x) && uf.find(rb) === uf.find(y)) found = 'ok'
          else if (uf.find(ra) === uf.find(y) && uf.find(rb) === uf.find(x)) found = 'reversed'
        })
      }
      if (found === 'reversed')
        issues.push({
          severity: 'warning',
          code: 'measure-polarity',
          message: `测量 ${mpLabel} 的电流表极性接反，读数为负。电流应从电流表正端流入。`,
          jacks: [x, y],
          measureKind: 'current',
          measurePointId: mp.id,
        })
      else if (!found) {
        const shortedByWire =
          wired.has(x) &&
          wired.has(y) &&
          internalsOnly.find(x) !== internalsOnly.find(y) &&
          plain.find(x) === plain.find(y)
        issues.push({
          severity: 'error',
          code: 'measure-missing',
          message: shortedByWire
            ? `测量 ${mpLabel} 需要把电流表串入 ${label(x)} 与 ${label(y)} 之间，当前这两点被普通导线直接相连，请拆除短接导线后再串入电流表。`
            : `测量 ${mpLabel} 需要把电流表串入 ${label(x)} 与 ${label(y)} 之间。`,
          jacks: [x, y],
          measureKind: 'current',
          measurePointId: mp.id,
          ...(shortedByWire ? { shortedMeasurePointId: mp.id } : {}),
        })
      }
      continue
    }
    if (!mp.between) continue
    const [p, n] = mp.between.map(map) as [string, string]
    let found: 'ok' | 'reversed' | undefined
    for (const { instanceId, instrument } of input.instruments)
      for (const [a, b] of instrument.measure?.voltage ?? []) {
        const ra = `${instanceId}.${a}`
        const rb = `${instanceId}.${b}`
        if (found === 'ok' || !wired.has(ra) || !wired.has(rb)) continue
        if (full.find(ra) === full.find(p) && full.find(rb) === full.find(n)) found = 'ok'
        else if (full.find(ra) === full.find(n) && full.find(rb) === full.find(p)) found = 'reversed'
      }
    // 示波器同步差分测点（如 VCE = CH1 − CH2，GND 接板地）：支持双通道 CH1/CH2 组合识别，且地夹必须连通本阶段参考地（防悬空地夹误判通过）
    if (found !== 'ok' && mp.kind === 'waveform') {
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
        if (full.find(r1) === full.find(p) && full.find(r2) === full.find(n)) {
          found = 'ok'
          break
        }
        if (full.find(r1) === full.find(n) && full.find(r2) === full.find(p)) {
          found = 'reversed'
        }
      }
    }
    const what = mp.kind === 'waveform' ? '示波器探头' : '电压表'
    if (found === 'reversed')
      issues.push({
        severity: 'warning',
        code: 'measure-polarity',
        message: `测量 ${mpLabel} 的${what}正负端接反，读数为负。正端应接 ${label(p)}。`,
        jacks: [p, n],
        measureKind: mp.kind,
        measurePointId: mp.id,
      })
    else if (!found) {
      const shortedByWire = expected.find(p) !== expected.find(n) && full.find(p) === full.find(n)
      issues.push({
        severity: 'error',
        code: 'measure-missing',
        message: shortedByWire
          ? `测量 ${mpLabel} 需要把${what}接在 ${label(p)} 与 ${label(n)} 两端，当前这两点被导线直接短接，请先拆除短接导线后再接入${what}。`
          : `测量 ${mpLabel} 需要把${what}接在 ${label(p)} 与 ${label(n)} 两端。`,
        jacks: [p, n],
        measureKind: mp.kind,
        measurePointId: mp.id,
        ...(shortedByWire ? { shortedMeasurePointId: mp.id } : {}),
      })
    }
  }
  return issues
}

/** "检查接线"：拓扑 + 测量点。仪表接法不参与拓扑判定（WIR-03） */
export function checkWiring(input: CheckInput, reference: Reference, options?: CheckWiringOptions) {
  const topology = checkTopology(input, reference, options)
  const measurements = checkMeasurePoints(input, reference, options)
  return {
    circuitOk: topology.length === 0,
    measurementsOk: measurements.every((i) => i.severity !== 'error'),
    issues: [...topology, ...measurements],
  }
}
