import type { Point3 } from './cord.ts'

export interface AvoidZone {
  instanceId: string
  minX: number
  maxX: number
  minY: number
  maxY: number
  frontZ: number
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
  workSurface?: CordWorkSurface
  segments?: number
}

export interface RoutedCordPath {
  points: Point3[]
  midpoint: Point3
  isShortJumper: boolean
}

const DEFAULT_SLACK = 0.12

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
): { points: Point3[]; midIndex: number } {
  const n = controls.length
  if (n < 2) return { points: controls.map((p) => [...p] as Point3), midIndex: 0 }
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
  return { points, midIndex }
}

function clampToWorkSurface(points: Point3[], surface?: CordWorkSurface): void {
  for (let i = 1; i < points.length - 1; i++) {
    const point = points[i]
    if (!point) continue
    const onTable =
      surface &&
      point[0] >= surface.min[0] &&
      point[0] <= surface.max[0] &&
      point[2] >= surface.min[2] &&
      point[2] <= surface.max[2]
    point[1] = Math.max(onTable ? surface.max[1] + 0.007 : 0.008, point[1])
  }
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
  const baseZ = Math.max(input.startExit[2], input.endExit[2], input.interveningMaxZ ?? Number.NEGATIVE_INFINITY)
  const zLift = isShortJumper
    ? 0.018 + (wireIndex % 3) * 0.004
    : input.sameDevice
      ? 0.028 + (wireIndex % 4) * 0.005
      : 0.036 + (wireIndex % 5) * 0.006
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
  const midControl = add(add(midBase, avoidDelta), userBend)
  if (frontFacing && input.interveningMaxZ !== undefined) {
    midControl[2] = Math.max(midControl[2], input.interveningMaxZ + 0.024)
  }
  const floorFor = (pt: Point3): number => {
    const surface = input.workSurface
    const onTable =
      surface &&
      pt[0] >= surface.min[0] &&
      pt[0] <= surface.max[0] &&
      pt[2] >= surface.min[2] &&
      pt[2] <= surface.max[2]
    return onTable ? surface.max[1] + 0.01 : 0.01
  }
  midControl[1] = Math.max(floorFor(midControl), midControl[1])

  // Shoulders blend smoothly between plug exit direction and the draped/detoured body.
  const samePlane = Math.abs(input.startExit[2] - input.endExit[2]) <= 0.12
  const minShoulderZ =
    frontFacing && samePlane && input.interveningMaxZ !== undefined ? input.interveningMaxZ + 0.014 : undefined
  const shoulderBlend = (exit: Point3, normal: Point3): Point3 => {
    const sx = exit[0] + (midControl[0] - exit[0]) * 0.32 + normal[0] * 0.006
    const sy = exit[1] + (midControl[1] - exit[1]) * 0.32 - (isShortJumper ? 0.002 : sag * 0.08)
    let sz = frontFacing
      ? Math.max(exit[2] + 0.012, exit[2] + (midControl[2] - exit[2]) * (samePlane ? 0.65 : 0.45))
      : exit[2] + (midControl[2] - exit[2]) * 0.32 + normal[2] * 0.014
    if (minShoulderZ !== undefined) sz = Math.max(sz, minShoulderZ)
    const pt: Point3 = [sx, sy, sz]
    pt[1] = Math.max(floorFor(pt), pt[1])
    return pt
  }

  const startShoulder = shoulderBlend(input.startExit, nA)
  const endShoulder = shoulderBlend(input.endExit, nB)

  const controls: Point3[] = isShortJumper
    ? [input.startPoint, startStub, midControl, endStub, input.endPoint]
    : [input.startPoint, startStub, startShoulder, midControl, endShoulder, endStub, input.endPoint]

  const segments = Math.max(12, Math.min(96, Math.round(input.segments ?? (isShortJumper ? 20 : 36))))
  const { points, midIndex } = sampleCentripetalSpline(controls, segments)
  clampToWorkSurface(points, input.workSurface)

  const midSample = points[midIndex] ?? midControl
  return {
    points,
    midpoint: [...midSample],
    isShortJumper,
  }
}
