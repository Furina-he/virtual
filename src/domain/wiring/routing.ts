import { cordPoints, type Point3 } from './cord.ts'

export interface AvoidZone {
  instanceId: string
  minX: number
  maxX: number
  minY: number
  maxY: number
  frontZ: number
}

export interface ObstacleBox {
  instanceId: string
  kind: 'module' | 'desktop-instrument' | 'fixed-instrument'
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
  /** Lateral, top and rear safety envelope clearance in meters (default 0.010). */
  margin?: number
  /** Front face clearance covering knobs, bezels and displays in meters (default 0.012). */
  frontMargin?: number
}

export interface Box3D {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

export interface CordWorkSurface {
  min: Point3
  max: Point3
}

export interface RouteCordInput {
  startPoint: Point3
  startExit: Point3
  startNormal: Point3
  endPoint: Point3
  endExit: Point3
  endNormal: Point3
  sameDevice: boolean
  slack?: number
  bendOffset?: Point3
  wireIndex?: number
  interveningMaxZ?: number
  avoidZones?: readonly AvoidZone[]
  obstacles?: readonly ObstacleBox[]
  workSurface?: CordWorkSurface
  segments?: number
}

export interface RoutedCordPath {
  points: Point3[]
  midpoint: Point3
  isShortJumper: boolean
}

const DEFAULT_SLACK = 0.12
const DEFAULT_OBSTACLE_MARGIN = 0.01
const DEFAULT_OBSTACLE_FRONT_MARGIN = 0.012
const HARD_CLEARANCE_MARGIN = 0.007
const HARD_CLEARANCE_FRONT_MARGIN = 0.008
const PLUG_BOOT_FRONT_MARGIN = 0.002

function add(a: Point3, b: Point3): Point3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

function sub(a: Point3, b: Point3): Point3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

function scale(a: Point3, s: number): Point3 {
  return [a[0] * s, a[1] * s, a[2] * s]
}

function dist(a: Point3, b: Point3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
}

function normalize(v: Point3): Point3 {
  const len = Math.hypot(v[0], v[1], v[2])
  if (len < 1e-8) return [0, 0, 1]
  return [v[0] / len, v[1] / len, v[2] / len]
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function expandObstacleBox(obs: ObstacleBox, extraMargin = 0): Box3D {
  const m = (obs.margin ?? DEFAULT_OBSTACLE_MARGIN) + extraMargin
  const fm = (obs.frontMargin ?? DEFAULT_OBSTACLE_FRONT_MARGIN) + extraMargin
  return {
    minX: obs.minX - m,
    maxX: obs.maxX + m,
    minY: obs.minY - 0.002,
    maxY: obs.maxY + m,
    minZ: obs.minZ - m,
    maxZ: obs.maxZ + fm,
  }
}

function hardClearanceBox(obs: ObstacleBox, extra = 0): Box3D {
  const m = Math.max(HARD_CLEARANCE_MARGIN, (obs.margin ?? DEFAULT_OBSTACLE_MARGIN) - 0.003) + extra
  const fm = Math.max(HARD_CLEARANCE_FRONT_MARGIN, (obs.frontMargin ?? DEFAULT_OBSTACLE_FRONT_MARGIN) - 0.004) + extra
  return {
    minX: obs.minX - m,
    maxX: obs.maxX + m,
    minY: obs.minY - 0.002,
    maxY: obs.maxY + m,
    minZ: obs.minZ - m,
    maxZ: obs.maxZ + fm,
  }
}

export function pointInsideBox(pt: Point3, box: Box3D): boolean {
  return (
    pt[0] > box.minX && pt[0] < box.maxX && pt[1] > box.minY && pt[1] < box.maxY && pt[2] > box.minZ && pt[2] < box.maxZ
  )
}

/** Exact 3D line-segment vs AABB slab test; returns intersection interval [tEnter, tExit] in [0, 1] or null. */
export function segmentBoxInterval(a: Point3, b: Point3, box: Box3D): [number, number] | null {
  let tMin = 0
  let tMax = 1
  const minBounds: [number, number, number] = [box.minX, box.minY, box.minZ]
  const maxBounds: [number, number, number] = [box.maxX, box.maxY, box.maxZ]

  for (let axis = 0; axis < 3; axis++) {
    const o = a[axis] as number
    const d = (b[axis] as number) - o
    const bMin = minBounds[axis] as number
    const bMax = maxBounds[axis] as number
    if (Math.abs(d) < 1e-9) {
      if (o <= bMin || o >= bMax) return null
    } else {
      let t1 = (bMin - o) / d
      let t2 = (bMax - o) / d
      if (t1 > t2) {
        const tmp = t1
        t1 = t2
        t2 = tmp
      }
      tMin = Math.max(tMin, t1)
      tMax = Math.min(tMax, t2)
      if (tMin >= tMax) return null
    }
  }
  return [tMin, tMax]
}

export function segmentIntersectsBox(a: Point3, b: Point3, box: Box3D): boolean {
  return segmentBoxInterval(a, b, box) !== null
}

/** Centripetal Catmull-Rom segment evaluation (alpha = 0.5) guarantees zero cusps or self-loops. */
function centripetalSegment(p0: Point3, p1: Point3, p2: Point3, p3: Point3, t: number): Point3 {
  const alpha = 0.5
  const d01 = Math.max(1e-5, dist(p0, p1)) ** alpha
  const d12 = Math.max(1e-5, dist(p1, p2)) ** alpha
  const d23 = Math.max(1e-5, dist(p2, p3)) ** alpha
  const t0 = 0
  const t1 = t0 + d01
  const t2 = t1 + d12
  const t3 = t2 + d23
  const u = t1 + (t2 - t1) * t

  const lerp3 = (a: Point3, b: Point3, ta: number, tb: number): Point3 => {
    const denom = tb - ta
    if (Math.abs(denom) < 1e-8) return a
    const w = (u - ta) / denom
    return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w]
  }

  const a1 = lerp3(p0, p1, t0, t1)
  const a2 = lerp3(p1, p2, t1, t2)
  const a3 = lerp3(p2, p3, t2, t3)
  const b1 = lerp3(a1, a2, t0, t2)
  const b2 = lerp3(a2, a3, t1, t3)
  return lerp3(b1, b2, t1, t2)
}

/**
 * Sample centripetal Catmull-Rom spans symmetrically so the middle control point
 * is hit exactly at `midSampleIndex`, keeping midpoint bend dragging 1:1 with cursor movement.
 */
function sampleCentripetalSpline(
  controls: readonly Point3[],
  totalSegments: number,
): { points: Point3[]; midIndex: number; perSpan: number } {
  const n = controls.length
  if (n < 2) return { points: controls.map((p) => [...p] as Point3), midIndex: 0, perSpan: 1 }
  const first = controls[0] as Point3
  const second = controls[1] as Point3
  const last = controls[n - 1] as Point3
  const prevLast = controls[n - 2] as Point3
  const pStart = sub(scale(first, 2), second)
  const pEnd = sub(scale(last, 2), prevLast)
  const padded: Point3[] = [pStart, ...controls, pEnd]

  const spans = n - 1
  const midControlIdx = Math.floor(spans / 2)
  const perSpan = Math.max(2, Math.round(totalSegments / spans))
  const points: Point3[] = [[...first]]
  let midIndex = 0

  for (let segIdx = 0; segIdx < spans; segIdx++) {
    for (let step = 1; step <= perSpan; step++) {
      const localT = step / perSpan
      const pt = centripetalSegment(
        padded[segIdx] as Point3,
        padded[segIdx + 1] as Point3,
        padded[segIdx + 2] as Point3,
        padded[segIdx + 3] as Point3,
        localT,
      )
      points.push(pt)
    }
    if (segIdx + 1 === midControlIdx) {
      midIndex = points.length - 1
    }
  }
  points[points.length - 1] = [...last]
  return { points, midIndex, perSpan }
}

function floorAt(_pt: Point3, surface?: CordWorkSurface, clearance = 0.007): number {
  return surface ? surface.max[1] + clearance : 0.008
}

function clampToWorkSurface(points: Point3[], surface?: CordWorkSurface): void {
  if (!surface) return
  for (let i = 1; i < points.length - 1; i++) {
    const point = points[i]
    if (!point) continue
    point[1] = Math.max(floorAt(point, surface, 0.007), point[1])
  }
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function polylineLength(points: readonly Point3[]): number {
  let len = 0
  for (let i = 0; i < points.length - 1; i++) {
    len += dist(points[i] as Point3, points[i + 1] as Point3)
  }
  return len
}

function nearestExitVector(pt: Point3, box: Box3D, obs: ObstacleBox, surface?: CordWorkSurface, extra = 0.002): Point3 {
  const floor = floorAt(pt, surface, 0.008)
  const candidates: { dist: number; delta: Point3; weight: number }[] = [
    { dist: Math.abs(pt[0] - box.minX) + extra, delta: [box.minX - extra - pt[0], 0, 0], weight: 0.92 },
    { dist: Math.abs(box.maxX - pt[0]) + extra, delta: [box.maxX + extra - pt[0], 0, 0], weight: 0.92 },
    { dist: Math.abs(box.maxY - pt[1]) + extra, delta: [0, box.maxY + extra - pt[1], 0], weight: 0.95 },
    { dist: Math.abs(box.maxZ - pt[2]) + extra, delta: [0, 0, box.maxZ + extra - pt[2]], weight: 1.05 },
  ]
  if (obs.kind === 'desktop-instrument' && box.minZ - extra > -0.165) {
    candidates.push({
      dist: Math.abs(pt[2] - box.minZ) + extra,
      delta: [0, 0, box.minZ - extra - pt[2]],
      weight: 0.95,
    })
  }
  if (box.minY - extra >= floor) {
    candidates.push({
      dist: Math.abs(pt[1] - box.minY) + extra,
      delta: [0, box.minY - extra - pt[1], 0],
      weight: 1.15,
    })
  }
  let best = candidates[0] as { dist: number; delta: Point3; weight: number }
  let bestScore = best.dist * best.weight
  for (let i = 1; i < candidates.length; i++) {
    const c = candidates[i]
    if (!c) continue
    const score = c.dist * c.weight
    if (score < bestScore) {
      bestScore = score
      best = c
    }
  }
  return best.delta
}

function physicalEnclosureBox(obs: ObstacleBox): Box3D {
  return {
    minX: obs.minX - 0.004,
    maxX: obs.maxX + 0.004,
    minY: obs.minY - 0.002,
    maxY: obs.maxY + 0.004,
    minZ: obs.minZ - 0.004,
    maxZ: obs.maxZ + PLUG_BOOT_FRONT_MARGIN,
  }
}

/**
 * 将自由落点（如拉线预览光标平面求交点）投影至全部设备机箱包围盒外部，防止自由端点钻入仪表机身。
 */
export function projectPointOutsideObstacles(
  point: Point3,
  obstacles: readonly ObstacleBox[],
  surface?: CordWorkSurface,
  options?: { useHardEnvelope?: boolean; extra?: number },
): Point3 {
  const pt: Point3 = [point[0], point[1], point[2]]
  if (!obstacles.length) return pt
  const useHard = options?.useHardEnvelope ?? false
  const extra = options?.extra ?? 0.004
  const boxes = obstacles.map((obs) => ({ obs, box: useHard ? hardClearanceBox(obs) : physicalEnclosureBox(obs) }))

  for (let pass = 0; pass < 4; pass++) {
    let moved = false
    for (const { obs, box } of boxes) {
      if (pointInsideBox(pt, box)) {
        const delta = nearestExitVector(pt, box, obs, surface, extra)
        pt[0] += delta[0]
        pt[1] += delta[1]
        pt[2] += delta[2]
        moved = true
      }
    }
    if (surface) pt[1] = Math.max(floorAt(pt, surface, 0.007), pt[1])
    if (!moved) break
  }
  return pt
}

/**
 * Post-spline hard AABB safety envelope projector: ensures every sampled vertex and segment along
 * the cable body remains strictly outside all device enclosures (including user bendOffset drags).
 */
export function enforceObstacleClearance(
  points: Point3[],
  obstacles: readonly ObstacleBox[],
  surface?: CordWorkSurface,
  bodyStart = 2,
  bodyEnd = points.length - 3,
): void {
  if (!obstacles.length || points.length < 4) return
  const startIdx = Math.max(1, Math.min(bodyStart, points.length - 2))
  const endIdx = Math.max(startIdx, Math.min(bodyEnd, points.length - 2))
  const hardBoxes = obstacles.map((obs) => ({ obs, box: hardClearanceBox(obs) }))
  const bootBoxes = obstacles.map((obs) => ({ obs, box: physicalEnclosureBox(obs) }))

  for (let pass = 0; pass < 6; pass++) {
    let movedAny = false
    const movedFlags = new Uint8Array(points.length)

    // 1. Protect near-boot samples against raw physical enclosure penetration.
    for (let i = 1; i < points.length - 1; i++) {
      if (i >= startIdx && i <= endIdx) continue
      const pt = points[i] as Point3
      for (const { obs, box } of bootBoxes) {
        if (pointInsideBox(pt, box)) {
          const delta = nearestExitVector(pt, box, obs, surface, 0.002)
          pt[0] += delta[0]
          pt[1] += delta[1]
          pt[2] += delta[2]
          movedAny = true
          movedFlags[i] = 1
        }
      }
    }

    // 2. Project cable body vertices outside safety envelopes.
    for (let i = startIdx; i <= endIdx; i++) {
      const pt = points[i] as Point3
      for (const { obs, box } of hardBoxes) {
        if (pointInsideBox(pt, box)) {
          const delta = nearestExitVector(pt, box, obs, surface, 0.0025)
          pt[0] += delta[0]
          pt[1] += delta[1]
          pt[2] += delta[2]
          movedAny = true
          movedFlags[i] = 1
        }
      }
    }

    // 3. Eliminate segment corner-clipping where endpoints are outside but chord cuts an AABB corner (including first/last chords).
    for (let i = Math.max(0, startIdx - 1); i <= Math.min(points.length - 2, endIdx); i++) {
      const a = points[i] as Point3
      const b = points[i + 1] as Point3
      const useHard = i >= startIdx && i + 1 <= endIdx
      const list = useHard ? hardBoxes : bootBoxes
      for (const { obs, box } of list) {
        const hit = segmentBoxInterval(a, b, box)
        if (!hit) continue
        const tMid = (hit[0] + hit[1]) * 0.5
        const midPt: Point3 = [lerpNum(a[0], b[0], tMid), lerpNum(a[1], b[1], tMid), lerpNum(a[2], b[2], tMid)]
        const delta = nearestExitVector(midPt, box, obs, surface, 0.003)
        const canMoveA = i >= 1 && i <= points.length - 2
        const canMoveB = i + 1 >= 1 && i + 1 <= points.length - 2
        if (canMoveA) {
          const wa = !canMoveB ? 1.0 : i >= startIdx ? 1 - tMid * 0.35 : 0.4
          a[0] += delta[0] * wa
          a[1] += delta[1] * wa
          a[2] += delta[2] * wa
          movedFlags[i] = 1
        }
        if (canMoveB) {
          const wb = !canMoveA ? 1.0 : i + 1 <= endIdx ? 0.65 + tMid * 0.35 : 0.4
          b[0] += delta[0] * wb
          b[1] += delta[1] * wb
          b[2] += delta[2] * wb
          movedFlags[i + 1] = 1
        }
        movedAny = true
      }
    }

    clampToWorkSurface(points, surface)
    if (!movedAny) break

    // Gentle local smoothing on neighbors of pushed points only if smoothing stays collision-free.
    if (pass < 4) {
      for (let i = startIdx + 1; i < endIdx; i++) {
        if (!movedFlags[i] && !movedFlags[i - 1] && !movedFlags[i + 1]) continue
        const prev = points[i - 1] as Point3
        const cur = points[i] as Point3
        const next = points[i + 1] as Point3
        const candidate: Point3 = [
          cur[0] * 0.6 + (prev[0] + next[0]) * 0.2,
          Math.max(floorAt(cur, surface, 0.007), cur[1] * 0.6 + (prev[1] + next[1]) * 0.2),
          cur[2] * 0.6 + (prev[2] + next[2]) * 0.2,
        ]
        if (
          !hardBoxes.some(
            ({ box }) =>
              pointInsideBox(candidate, box) ||
              segmentIntersectsBox(prev, candidate, box) ||
              segmentIntersectsBox(candidate, next, box),
          )
        ) {
          points[i] = candidate
        }
      }
    }
  }
}

function findBlockingObstacle(
  points: readonly Point3[],
  bodyStart: number,
  bodyEnd: number,
  obstacles: readonly ObstacleBox[],
): { obstacle: ObstacleBox; firstSeg: number; lastSeg: number } | null {
  let best: { obstacle: ObstacleBox; firstSeg: number; lastSeg: number; priority: number } | null = null
  for (const obs of obstacles) {
    const box = expandObstacleBox(obs)
    let firstSeg = -1
    let lastSeg = -1
    let hitCount = 0
    for (let i = bodyStart; i < bodyEnd; i++) {
      if (segmentIntersectsBox(points[i] as Point3, points[i + 1] as Point3, box)) {
        if (firstSeg === -1) firstSeg = i
        lastSeg = i
        hitCount++
      }
    }
    if (hitCount === 0) continue
    // Prioritize desktop instruments (primary visual & physical blockers on tabletop) and larger penetrations.
    const priority = (obs.kind === 'desktop-instrument' ? 100 : 10) + hitCount
    if (!best || priority > best.priority) {
      best = { obstacle: obs, firstSeg, lastSeg, priority }
    }
  }
  return best ? { obstacle: best.obstacle, firstSeg: best.firstSeg, lastSeg: best.lastSeg } : null
}

function scoreCandidatePath(
  points: readonly Point3[],
  bodyStart: number,
  bodyEnd: number,
  obstacles: readonly ObstacleBox[],
  surface?: CordWorkSurface,
): { cost: number; hitCount: number; firstBlocker: ObstacleBox | null } {
  let hitCount = 0
  let firstBlocker: ObstacleBox | null = null
  let displayPenalty = 0
  let boundsPenalty = 0

  for (const obs of obstacles) {
    const box = expandObstacleBox(obs)
    let obsHits = 0
    for (let i = bodyStart; i < bodyEnd; i++) {
      if (segmentIntersectsBox(points[i] as Point3, points[i + 1] as Point3, box)) {
        obsHits++
      }
    }
    if (obsHits > 0) {
      hitCount += obsHits
      if (!firstBlocker || (obs.kind === 'desktop-instrument' && firstBlocker.kind !== 'desktop-instrument')) {
        firstBlocker = obs
      }
    }
    // Penalize cords hanging directly across a desktop instrument's upper front LCD/readout zone.
    if (obs.kind === 'desktop-instrument') {
      const w = obs.maxX - obs.minX
      const h = obs.maxY - obs.minY
      const screenZone: Box3D = {
        minX: obs.minX + Math.min(0.025, w * 0.1),
        maxX: obs.maxX - Math.min(0.05, w * 0.24),
        minY: obs.minY + h * 0.32,
        maxY: obs.maxY + 0.01,
        minZ: obs.maxZ,
        maxZ: obs.maxZ + 0.09,
      }
      if (screenZone.minX < screenZone.maxX) {
        for (let i = bodyStart; i < bodyEnd; i++) {
          if (segmentIntersectsBox(points[i] as Point3, points[i + 1] as Point3, screenZone)) {
            displayPenalty += 0.22
          }
        }
      }
    }
  }

  for (let i = bodyStart; i <= bodyEnd; i++) {
    const pt = points[i] as Point3
    if (surface) {
      if (pt[0] < surface.min[0] - 0.04 || pt[0] > surface.max[0] + 0.04) boundsPenalty += 0.35
      if (pt[2] > surface.max[2] + 0.025) boundsPenalty += 0.45
    }
    if (pt[2] < -0.225) boundsPenalty += 0.6
  }

  const length = polylineLength(points)
  const cost = hitCount * 100 + length + displayPenalty + boundsPenalty
  return { cost, hitCount, firstBlocker }
}

function buildObstacleDetourWaypoints(
  from: Point3,
  to: Point3,
  obs: ObstacleBox,
  wireIndex: number,
  surface?: CordWorkSurface,
): Point3[][] {
  const layer = (wireIndex % 5) * 0.005
  const pad = (obs.margin ?? DEFAULT_OBSTACLE_MARGIN) + 0.007 + layer
  const frontPad = (obs.frontMargin ?? DEFAULT_OBSTACLE_FRONT_MARGIN) + 0.009 + layer
  const ex0 = obs.minX - pad
  const ex1 = obs.maxX + pad
  const ey1 = obs.maxY + pad + 0.006
  const ez0 = obs.minZ - pad
  const ez1 = obs.maxZ + frontPad

  const zA = clamp(from[2], ez0, ez1)
  const zB = clamp(to[2], ez0, ez1)
  const xA = clamp(from[0], ex0, ex1)
  const xB = clamp(to[0], ex0, ex1)
  const lowY = Math.max(floorAt([xA, obs.minY, ez1], surface, 0.012), obs.minY + 0.02 + (wireIndex % 3) * 0.004)
  const spanZ = Math.abs(zB - zA) > 0.055
  const spanX = Math.abs(xB - xA) > 0.055

  const candidates: Point3[][] = []

  // 1. Right-side corridor (+X flank)
  if (spanZ) {
    const y1 = Math.max(floorAt([ex1, 0, zA], surface, 0.012), lerpNum(from[1], to[1], 0.35))
    const y2 = Math.max(floorAt([ex1, 0, zB], surface, 0.012), lerpNum(from[1], to[1], 0.72))
    candidates.push([
      [ex1, y1, zA],
      [ex1, y2, zB],
    ])
  } else {
    const mz = (zA + zB) * 0.5
    const my = Math.max(floorAt([ex1, 0, mz], surface, 0.012), (from[1] + to[1]) * 0.5)
    candidates.push([[ex1, my, mz]])
  }

  // 2. Left-side corridor (-X flank)
  if (spanZ) {
    const y1 = Math.max(floorAt([ex0, 0, zA], surface, 0.012), lerpNum(from[1], to[1], 0.35))
    const y2 = Math.max(floorAt([ex0, 0, zB], surface, 0.012), lerpNum(from[1], to[1], 0.72))
    candidates.push([
      [ex0, y1, zA],
      [ex0, y2, zB],
    ])
  } else {
    const mz = (zA + zB) * 0.5
    const my = Math.max(floorAt([ex0, 0, mz], surface, 0.012), (from[1] + to[1]) * 0.5)
    candidates.push([[ex0, my, mz]])
  }

  // 3. Over-top corridor (+Y roof arch, stepping cleanly past front face when entering a front jack)
  const topArch = ey1 + 0.008
  const topWps: Point3[] = []
  if (spanZ || spanX) {
    const fromFront = from[2] >= obs.maxZ - 0.005 && from[1] < obs.maxY
    const toFront = to[2] >= obs.maxZ - 0.005 && to[1] < obs.maxY
    const p1: Point3 = [fromFront ? from[0] : lerpNum(from[0], to[0], 0.35), topArch, fromFront ? ez1 + 0.006 : zA]
    const p2: Point3 = [toFront ? to[0] : lerpNum(from[0], to[0], 0.72), topArch, toFront ? ez1 + 0.006 : zB]
    topWps.push(p1, p2)
  } else {
    topWps.push([(from[0] + to[0]) * 0.5, topArch, (zA + zB) * 0.5])
  }
  candidates.push(topWps)

  // 4. Rear tabletop gap corridor (-Z behind desktop instrument)
  if (obs.kind === 'desktop-instrument' && ez0 > -0.155) {
    if (spanX) {
      candidates.push([
        [xA, lowY, ez0],
        [xB, lowY, ez0],
      ])
    } else {
      candidates.push([[(xA + xB) * 0.5, lowY, ez0]])
    }
  }

  // 5. Front-low corridor (+Z along lower front edge)
  if (spanX) {
    candidates.push([
      [xA, lowY, ez1],
      [xB, lowY, ez1],
    ])
  } else {
    candidates.push([[(xA + xB) * 0.5, lowY, ez1]])
  }

  return candidates
}

function applyUserBendToControls(controls: Point3[], userBend: Point3, surface?: CordWorkSurface): Point3[] {
  if (userBend[0] === 0 && userBend[1] === 0 && userBend[2] === 0) return controls
  const next = controls.map((p) => [...p] as Point3)
  const firstInterior = 2
  const lastInterior = next.length - 3
  if (firstInterior > lastInterior) return next
  const center = (firstInterior + lastInterior) * 0.5
  const halfSpan = Math.max(1, (lastInterior - firstInterior) * 0.5 + 0.5)
  for (let i = firstInterior; i <= lastInterior; i++) {
    const pt = next[i]
    if (!pt) continue
    const distFromCenter = Math.abs(i - center)
    // Center control(s) move smoothly with userBend; adjacent interior controls taper smoothly without kinking.
    const weight = distFromCenter <= 0.5 ? 1 : Math.max(0.35, 1 - (distFromCenter / halfSpan) * 0.65)
    pt[0] += userBend[0] * weight
    pt[1] = Math.max(floorAt(pt, surface, 0.01), pt[1] + userBend[1] * weight)
    pt[2] += userBend[2] * weight
  }
  return next
}

/**
 * 仅依据未拖拽的原始几何规划宏观绕行走廊（与 userBend 完全解耦），
 * 确保手动微调理线偏移时绝不发生跨仪表跳变（单调连续）。
 */
function planObstacleDetourWaypoints(
  startPoint: Point3,
  startStub: Point3,
  endStub: Point3,
  endPoint: Point3,
  firstObstacle: ObstacleBox,
  obstacles: readonly ObstacleBox[],
  wireIndex: number,
  segments: number,
  surface?: CordWorkSurface,
): Point3[] | null {
  const evaluateWaypoints = (waypoints: Point3[]) => {
    const controls: Point3[] = [startPoint, startStub, ...waypoints, endStub, endPoint]
    const sampled = sampleCentripetalSpline(controls, Math.max(segments, 36))
    clampToWorkSurface(sampled.points, surface)
    const bodyStart = sampled.perSpan
    const bodyEnd = sampled.points.length - 1 - sampled.perSpan
    const scored = scoreCandidatePath(sampled.points, bodyStart, bodyEnd, obstacles, surface)
    return { waypoints, scored }
  }

  const firstCandidates = buildObstacleDetourWaypoints(startStub, endStub, firstObstacle, wireIndex, surface)
  const firstCand = firstCandidates[0]
  if (!firstCand) return null
  let best = evaluateWaypoints(firstCand)
  for (let i = 1; i < firstCandidates.length; i++) {
    const cand = firstCandidates[i]
    if (!cand) continue
    const evalRes = evaluateWaypoints(cand)
    if (evalRes.scored.cost < best.scored.cost) best = evalRes
  }

  // If the best path around obstacle #1 still clips a second obstacle (e.g. adjacent desktop instruments),
  // perform one secondary detour insertion around obstacle #2 and pick the lowest-cost collision-free path.
  if (best.scored.hitCount > 0 && best.scored.firstBlocker && best.scored.firstBlocker !== firstObstacle) {
    const secondObs = best.scored.firstBlocker
    const baseWps = best.waypoints
    const chain: Point3[] = [startStub, ...baseWps, endStub]
    const secondBox = expandObstacleBox(secondObs)
    let splitIdx = 0
    for (let i = 0; i < chain.length - 1; i++) {
      if (segmentIntersectsBox(chain[i] as Point3, chain[i + 1] as Point3, secondBox)) {
        splitIdx = i
        break
      }
    }
    const segFrom = chain[splitIdx] as Point3
    const segTo = chain[splitIdx + 1] as Point3
    const subCandidates = buildObstacleDetourWaypoints(segFrom, segTo, secondObs, wireIndex, surface)
    for (const sub of subCandidates) {
      const merged = [...baseWps.slice(0, splitIdx), ...sub, ...baseWps.slice(splitIdx)]
      const evalRes = evaluateWaypoints(merged)
      if (evalRes.scored.cost < best.scored.cost) best = evalRes
    }
  }

  return best.waypoints
}

/** Compute silkscreen perimeter detour for long cords that would otherwise slash across a module's core labels. */
function computeAvoidanceDelta(
  a: Point3,
  b: Point3,
  mid: Point3,
  sameDevice: boolean,
  zones: readonly AvoidZone[],
  wireIndex: number,
): Point3 {
  if (!zones.length) return [0, 0, 0]
  const dx = Math.abs(b[0] - a[0])
  const dy = Math.abs(b[1] - a[1])
  const chord = Math.hypot(dx, dy, b[2] - a[2])
  if (chord < 0.095) return [0, 0, 0]

  const spread = ((wireIndex % 5) - 2) * 0.005
  // Probe both the draped midpoint and chord interior points so high-crossing cords also route below/around labels.
  const probes: Point3[] = [
    mid,
    [a[0] + (b[0] - a[0]) * 0.5, a[1] + (b[1] - a[1]) * 0.5, mid[2]],
    [a[0] + (b[0] - a[0]) * 0.35, a[1] + (b[1] - a[1]) * 0.35, mid[2]],
    [a[0] + (b[0] - a[0]) * 0.65, a[1] + (b[1] - a[1]) * 0.65, mid[2]],
  ]

  for (const zone of zones) {
    const w = zone.maxX - zone.minX
    const h = zone.maxY - zone.minY
    if (w < 0.05 || h < 0.05) continue
    const marginX = Math.min(0.025, w * 0.12)
    const marginY = Math.min(0.025, h * 0.12)
    const hitProbe = probes.find(
      (pt) =>
        pt[0] > zone.minX + marginX &&
        pt[0] < zone.maxX - marginX &&
        pt[1] > zone.minY + marginY &&
        pt[1] < zone.maxY - marginY,
    )
    if (!hitProbe) continue

    // Only detour when the wire spans substantially across the module or connects across devices.
    if (sameDevice && dx < w * 0.45 && dy < h * 0.45) continue

    const targetBottomY = zone.minY - 0.018
    const distBottom = Math.max(0.03, mid[1] - targetBottomY)
    const distLeft = Math.max(0.02, mid[0] - (zone.minX - 0.018))
    const distRight = Math.max(0.02, zone.maxX + 0.018 - mid[0])

    // Prefer draping smoothly below the bottom bezel (natural gravity), or side corridor for steep vertical runs.
    if (dy > dx * 1.4 && Math.min(distLeft, distRight) < distBottom * 1.15) {
      const pushX = distLeft <= distRight ? -(distLeft * 0.78) + spread : distRight * 0.78 + spread
      return [clamp(pushX, -0.15, 0.15), 0, 0.014]
    }
    const pushDown = -clamp(distBottom * 0.75, 0.035, 0.16)
    return [spread, pushDown, 0.016]
  }
  return [0, 0, 0]
}

/**
 * 3D 导线智能避让与 C1 平滑连续路径求解器（纯 TS，无 Three/React 依赖，技术设计 §10.3）：
 * - 短距板内跳线走紧凑前拱，不拖长垂度遮挡下方丝印；
 * - 中长与跨设备线按弦长自适应垂度、自动 Z 轴分层并绕开挂箱核心丝印区；
 * - 遇到台面仪表/电源箱/挂箱等 3D 实体障碍时优先沿外侧走廊或顶面平滑绕行，并经后置硬包络校验确保零穿模；
 * - 端口沿插头轴向平滑出线，彻底消除硬拐角；支持 bendOffset 手动微调理线。
 */
export function routePatchCord(input: RouteCordInput): RoutedCordPath {
  const nA = normalize(input.startNormal)
  const nB = normalize(input.endNormal)
  const chord = dist(input.startExit, input.endExit)
  const isShortJumper = input.sameDevice && chord < 0.085
  const frontFacing = nA[2] > 0.85 && nB[2] > 0.85
  const wireIndex = input.wireIndex ?? 0
  const slackRatio = clamp((input.slack ?? DEFAULT_SLACK) / DEFAULT_SLACK, 0.16, 3.35)

  // Axial strain-relief stub straight out of the banana plug so the cable bends naturally outside the boot.
  const stubLen = isShortJumper ? 0.012 : 0.016
  const startStub = add(input.startPoint, scale(nA, stubLen))
  const endStub = add(input.endPoint, scale(nB, stubLen))

  // Layering depth in front of panel plane (+Z) prevents wires from fighting on one flat sheet.
  // Near the desktop front edge, blend lift down C1-continuously (smoothstep) so dragging a desktop
  // instrument 1 mm forward never snaps or jumps the cord midpoint backwards.
  const baseZ = Math.max(input.startExit[2], input.endExit[2], input.interveningMaxZ ?? Number.NEGATIVE_INFINITY)
  const frontEdgeU = input.workSurface ? clamp((baseZ - (input.workSurface.max[2] - 0.15)) / 0.1, 0, 1) : 0
  const frontEdgeBlend = frontEdgeU * frontEdgeU * (3 - 2 * frontEdgeU)
  const farLift = 0.036 + (wireIndex % 5) * 0.006
  const edgeLift = 0.016 + (wireIndex % 4) * 0.004
  const zLift = isShortJumper
    ? 0.018 + (wireIndex % 3) * 0.004
    : input.sameDevice
      ? 0.028 + (wireIndex % 4) * 0.005
      : farLift + (edgeLift - farLift) * frontEdgeBlend
  const clearZ = frontFacing ? baseZ + zLift : Math.max(input.startExit[2], input.endExit[2]) + 0.018

  // Adaptive vertical sag: short jumpers bow slightly forward instead of drooping 12 cm over labels.
  const naturalSag = isShortJumper
    ? clamp(chord * 0.24, 0.008, 0.022) * Math.min(1.6, slackRatio)
    : clamp(chord * 0.24, 0.04, 0.21) * slackRatio
  const sag = clamp(naturalSag, 0.008, 0.36)

  const midBase: Point3 = [
    (input.startExit[0] + input.endExit[0]) / 2,
    (input.startExit[1] + input.endExit[1]) / 2 - sag,
    frontFacing ? clearZ + (isShortJumper ? 0.006 : 0.012) : (input.startExit[2] + input.endExit[2]) / 2 + 0.022,
  ]

  const avoidDelta =
    frontFacing && input.avoidZones?.length
      ? computeAvoidanceDelta(input.startExit, input.endExit, midBase, input.sameDevice, input.avoidZones, wireIndex)
      : ([0, 0, 0] as Point3)

  const userBend: Point3 = input.bendOffset ?? [0, 0, 0]
  const hasUserBend = userBend[0] !== 0 || userBend[1] !== 0 || userBend[2] !== 0
  const baseMidControl = add(midBase, avoidDelta)
  if (frontFacing && input.interveningMaxZ !== undefined) {
    baseMidControl[2] = Math.max(baseMidControl[2], input.interveningMaxZ + 0.024)
  }
  baseMidControl[1] = Math.max(floorAt(baseMidControl, input.workSurface, 0.01), baseMidControl[1])

  // Shoulders blend smoothly between plug exit direction and the draped/detoured body.
  const samePlane = Math.abs(input.startExit[2] - input.endExit[2]) <= 0.12
  const minShoulderZ =
    frontFacing && samePlane && input.interveningMaxZ !== undefined ? input.interveningMaxZ + 0.014 : undefined
  const shoulderBlend = (exit: Point3, normal: Point3, midRef: Point3): Point3 => {
    const sx = exit[0] + (midRef[0] - exit[0]) * 0.32 + normal[0] * 0.006
    const sy = exit[1] + (midRef[1] - exit[1]) * 0.32 - (isShortJumper ? 0.002 : sag * 0.08)
    let sz = frontFacing
      ? Math.max(exit[2] + 0.012, exit[2] + (midRef[2] - exit[2]) * (samePlane ? 0.65 : 0.45))
      : exit[2] + (midRef[2] - exit[2]) * 0.32 + normal[2] * 0.014
    if (minShoulderZ !== undefined) sz = Math.max(sz, minShoulderZ)
    const pt: Point3 = [sx, sy, sz]
    pt[1] = Math.max(floorAt(pt, input.workSurface, 0.01), pt[1])
    return pt
  }

  const startShoulder = shoulderBlend(input.startExit, nA, baseMidControl)
  const endShoulder = shoulderBlend(input.endExit, nB, baseMidControl)

  let baseControls: Point3[] = isShortJumper
    ? [input.startPoint, startStub, baseMidControl, endStub, input.endPoint]
    : [input.startPoint, startStub, startShoulder, baseMidControl, endShoulder, endStub, input.endPoint]

  const segments = Math.max(12, Math.min(96, Math.round(input.segments ?? (isShortJumper ? 20 : 36))))
  let baseSegments = segments
  const unbentSampled = sampleCentripetalSpline(baseControls, segments)
  clampToWorkSurface(unbentSampled.points, input.workSurface)

  let sampled = unbentSampled
  let detoured = false
  if (input.obstacles?.length) {
    const bodyStart = unbentSampled.perSpan
    const bodyEnd = unbentSampled.points.length - 1 - unbentSampled.perSpan
    // Strictly select macro detour corridor from unbent geometry so bendOffset never flips corridors.
    const blocking = findBlockingObstacle(unbentSampled.points, bodyStart, bodyEnd, input.obstacles)
    if (blocking) {
      const waypoints = planObstacleDetourWaypoints(
        input.startPoint,
        startStub,
        endStub,
        input.endPoint,
        blocking.obstacle,
        input.obstacles,
        wireIndex,
        segments,
        input.workSurface,
      )
      if (waypoints) {
        baseControls = [input.startPoint, startStub, ...waypoints, endStub, input.endPoint]
        baseSegments = Math.max(segments, 36)
        detoured = true
      }
    }
  }

  if (hasUserBend || detoured) {
    const finalControls = hasUserBend
      ? applyUserBendToControls(baseControls, userBend, input.workSurface)
      : baseControls
    sampled = sampleCentripetalSpline(finalControls, baseSegments)
    clampToWorkSurface(sampled.points, input.workSurface)
  }

  if (input.obstacles?.length) {
    enforceObstacleClearance(
      sampled.points,
      input.obstacles,
      input.workSurface,
      sampled.perSpan,
      sampled.points.length - 1 - sampled.perSpan,
    )
  }
  clampToWorkSurface(sampled.points, input.workSurface)

  const midSample = sampled.points[sampled.midIndex] ?? baseMidControl
  return {
    points: sampled.points,
    midpoint: [...midSample],
    isShortJumper,
  }
}

/**
 * 拉线拖拽实时预览路径求解器（纯 TS）：
 * - 先将自由落点 end 投影出全部设备机箱包围盒，避免光标落在仪表机身中部时预览端点与末段穿入机身；
 * - 若直连悬链线穿过任意设备，沿安全走廊绕行并执行后置硬包络投影确保全段零穿模。
 */
export function routeDraftCord(
  start: Point3,
  end: Point3,
  surface?: CordWorkSurface,
  obstacles?: readonly ObstacleBox[],
): Point3[] {
  const safeEnd = obstacles?.length
    ? projectPointOutsideObstacles(end, obstacles, surface, { useHardEnvelope: false, extra: 0.004 })
    : ([end[0], end[1], end[2]] as Point3)
  let points = cordPoints(start, safeEnd, 0.08, 24)
  clampToWorkSurface(points, surface)
  if (surface) {
    const last = points[points.length - 1]
    if (last) last[1] = Math.max(floorAt(last, surface, 0.007), last[1])
  }
  if (!obstacles?.length) return points

  const blocking = findBlockingObstacle(points, 1, points.length - 2, obstacles)
  if (blocking) {
    const dx = safeEnd[0] - start[0]
    const dy = safeEnd[1] - start[1]
    const dz = safeEnd[2] - start[2]
    const len = Math.hypot(dx, dy, dz) || 1
    const step = Math.min(0.014, len * 0.15)
    const startStub: Point3 = [start[0] + (dx / len) * step, start[1] + (dy / len) * step, start[2] + (dz / len) * step]
    const endStub: Point3 = [
      safeEnd[0] - (dx / len) * step,
      safeEnd[1] - (dy / len) * step,
      safeEnd[2] - (dz / len) * step,
    ]
    const waypoints = planObstacleDetourWaypoints(
      start,
      startStub,
      endStub,
      safeEnd,
      blocking.obstacle,
      obstacles,
      0,
      24,
      surface,
    )
    if (waypoints) {
      const sampled = sampleCentripetalSpline([start, startStub, ...waypoints, endStub, safeEnd], 24)
      points = sampled.points
      clampToWorkSurface(points, surface)
    }
  }

  enforceObstacleClearance(points, obstacles, surface, 1, points.length - 2)
  clampToWorkSurface(points, surface)
  if (surface) {
    const last = points[points.length - 1]
    if (last) last[1] = Math.max(floorAt(last, surface, 0.007), last[1])
  }
  return points
}
