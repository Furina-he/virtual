import type { Point3 } from '@domain/wiring/cord'
import { type AvoidZone, type ObstacleBox, routeDraftCord, routePatchCord } from '@domain/wiring/routing'
import type { Wire } from '@shared/schema/circuit'
import {
  type BufferGeometry,
  Color,
  Curve,
  CylinderGeometry,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  TubeGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export type { AvoidZone, ObstacleBox }

export interface JackPosition {
  ref: string
  position: Point3
  normal: Point3
}

export interface WorkSurface {
  min: Point3
  max: Point3
}

export interface CordGeometryOptions {
  radialSegments?: number
  avoidZones?: readonly AvoidZone[]
  obstacles?: readonly ObstacleBox[]
  bendOffsetOverride?: Point3
}

export const CORD_RADIUS = 0.0022
const DEFAULT_RADIAL_SEGMENTS = 10

/** Preserve the solver's routed samples without spline overshoot at the tabletop. */
class CordCurve extends Curve<Vector3> {
  constructor(private readonly points: Point3[]) {
    super()
  }

  override getPoint(t: number, target = new Vector3()) {
    const scaled = Math.max(0, Math.min(1, t)) * (this.points.length - 1)
    const index = Math.min(this.points.length - 2, Math.floor(scaled))
    const a = this.points[index]
    const b = this.points[index + 1]
    if (!a || !b) return target
    return target.set(
      a[0] + (b[0] - a[0]) * (scaled - index),
      a[1] + (b[1] - a[1]) * (scaled - index),
      a[2] + (b[2] - a[2]) * (scaled - index),
    )
  }
}

export function jackStackCount(wires: Wire[], ref: string): number {
  return wires.filter((wire) => wire.a === ref || wire.b === ref).length
}

export function plugPosition(jack: JackPosition, stackIndex: number) {
  const normal = new Vector3(...jack.normal).normalize()
  const point = new Vector3(...jack.position).addScaledVector(normal, 0.003 + stackIndex * 0.008)
  const sideways = new Vector3(0, 1, 0).cross(normal).normalize()
  const upwards = normal.clone().cross(sideways).normalize()
  const angle = (stackIndex * Math.PI * 2) / 3
  const exit = point
    .clone()
    .addScaledVector(normal, 0.006)
    .addScaledVector(sideways, Math.cos(angle) * 0.012)
    .addScaledVector(upwards, Math.sin(angle) * 0.012)
  return { point, exit, normal }
}

function joinedGeometry(parts: BufferGeometry[]): BufferGeometry {
  const geometry = mergeGeometries(parts, false)
  for (const part of parts) part.dispose()
  if (!geometry) throw new Error('Cannot merge patch cord geometry')
  return geometry
}

function tube(points: Point3[], radius = CORD_RADIUS, radialSegments = DEFAULT_RADIAL_SEGMENTS) {
  return new TubeGeometry(new CordCurve(points), Math.max(4, points.length - 1), radius, radialSegments, false)
}

export function clampCordPoints(points: Point3[], surface?: WorkSurface) {
  for (const point of points) {
    const onTable =
      surface &&
      point[0] >= surface.min[0] &&
      point[0] <= surface.max[0] &&
      point[2] >= surface.min[2] &&
      point[2] <= surface.max[2]
    point[1] = Math.max(onTable ? surface.max[1] + 0.006 : 0.008, point[1])
  }
  return points
}

function steppedPlugParts(endpoint: ReturnType<typeof plugPosition>, radialSegments: number): BufferGeometry[] {
  const quat = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), endpoint.normal)
  const scaleOne = new Vector3(1, 1, 1)
  // Shrouded 4mm banana plug grip barrel + tapered strain-relief collar along jack normal.
  const gripCenter = endpoint.point.clone().addScaledVector(endpoint.normal, 0.001)
  const bootCenter = endpoint.point.clone().addScaledVector(endpoint.normal, 0.008)
  const grip = new CylinderGeometry(0.0044, 0.0046, 0.008, radialSegments).applyMatrix4(
    new Matrix4().compose(gripCenter, quat, scaleOne),
  )
  const boot = new CylinderGeometry(0.0028, 0.004, 0.0065, radialSegments).applyMatrix4(
    new Matrix4().compose(bootCenter, quat, scaleOne),
  )
  return [grip, boot]
}

function devicePrefix(ref: string): string {
  const dot = ref.indexOf('.')
  return dot > 0 ? ref.slice(0, dot) : ref
}

export function patchCordGeometry(
  wire: Wire,
  jacks: readonly JackPosition[],
  wires: Wire[],
  surface?: WorkSurface,
  options?: CordGeometryOptions,
) {
  const a = jacks.find((jack) => jack.ref === wire.a)
  const b = jacks.find((jack) => jack.ref === wire.b)
  if (!a || !b) throw new Error(`Missing endpoints for wire ${wire.id}`)
  const end = (jack: JackPosition) =>
    plugPosition(
      jack,
      Math.max(
        0,
        wires.filter((item) => item.a === jack.ref || item.b === jack.ref).findIndex((item) => item.id === wire.id),
      ),
    )
  const start = end(a)
  const finish = end(b)
  const wireIndex = Math.max(
    0,
    wires.findIndex((item) => item.id === wire.id),
  )
  const radialSegments = options?.radialSegments ?? DEFAULT_RADIAL_SEGMENTS
  const sameDevice = devicePrefix(wire.a) === devicePrefix(wire.b)

  let interveningMaxZ: number | undefined
  if (a.normal[2] > 0.85 && b.normal[2] > 0.85) {
    const left = Math.min(a.position[0], b.position[0]) - 0.03
    const right = Math.max(a.position[0], b.position[0]) + 0.03
    const bottom = Math.min(a.position[1], b.position[1]) - (wire.slack ?? 0.12) - 0.03
    const top = Math.max(a.position[1], b.position[1]) + 0.03
    const maxEndZ = Math.max(start.exit.z, finish.exit.z)
    // Only clear obstacles near the chord's Z plane (e.g. adjacent rack modules), not desktop instruments far in front.
    const maxRelevantZ = maxEndZ + 0.1
    let maxZ = maxEndZ
    for (const jack of jacks) {
      if (
        jack.normal[2] > 0.85 &&
        jack.position[0] >= left &&
        jack.position[0] <= right &&
        jack.position[1] >= bottom &&
        jack.position[1] <= top &&
        jack.position[2] <= maxRelevantZ
      ) {
        if (jack.position[2] > maxZ) maxZ = jack.position[2]
      }
    }
    for (const zone of options?.avoidZones ?? []) {
      if (
        zone.maxX >= left &&
        zone.minX <= right &&
        zone.maxY >= bottom &&
        zone.minY <= top &&
        zone.frontZ <= maxRelevantZ
      ) {
        if (zone.frontZ > maxZ) maxZ = zone.frontZ
      }
    }
    interveningMaxZ = maxZ
  }

  const routed = routePatchCord({
    startPoint: start.point.toArray(),
    startExit: start.exit.toArray(),
    startNormal: start.normal.toArray(),
    endPoint: finish.point.toArray(),
    endExit: finish.exit.toArray(),
    endNormal: finish.normal.toArray(),
    sameDevice,
    slack: wire.slack,
    bendOffset: options?.bendOffsetOverride ?? wire.bendOffset,
    wireIndex,
    interveningMaxZ,
    avoidZones: options?.avoidZones,
    obstacles: options?.obstacles,
    workSurface: surface,
  })

  const geometry = joinedGeometry([
    tube(routed.points, CORD_RADIUS, radialSegments),
    ...steppedPlugParts(start, radialSegments),
    ...steppedPlugParts(finish, radialSegments),
  ])

  if (wire.color === 'yellowGreen') {
    const green = new Color('rgb(38, 129, 72)')
    const yellow = new Color('rgb(236, 188, 29)')
    const uv = geometry.getAttribute('uv')
    const stripeCount = Math.max(24, routed.points.length - 1)
    const values: number[] = []
    for (let index = 0; index < uv.count; index++) {
      const color = Math.floor(uv.getX(index) * stripeCount) % 2 === 0 ? green : yellow
      values.push(color.r, color.g, color.b)
    }
    geometry.setAttribute('color', new Float32BufferAttribute(values, 3))
  }

  return {
    geometry,
    midpoint: new Vector3(...routed.midpoint),
    path: routed.points,
  }
}

export function draftCordGeometry(
  start: Point3,
  end: Point3,
  surface?: WorkSurface,
  obstacles?: readonly ObstacleBox[],
) {
  const points = routeDraftCord(start, end, surface, obstacles)
  return tube(points, CORD_RADIUS, 8)
}

export { joinedGeometry }
