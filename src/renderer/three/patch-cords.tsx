import type { HighlightSpec } from '@domain/task'
import type { Point3 } from '@domain/wiring/cord'
import type { AvoidZone, ObstacleBox } from '@domain/wiring/routing'
import { type CheckInput, missingReferenceLinks } from '@domain/wiring-check'
import { Html, Line } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import type { Wire, WireColor } from '@shared/schema/circuit'
import { ArrowLeftRight, Palette, RotateCcw, Trash2 } from 'lucide-react'
import { memo, type RefObject, useEffect, useMemo, useRef } from 'react'
import { BackSide, Color, type Mesh, Vector3 } from 'three'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { wireColors } from '@/features/practice/wire-options'
import { circuitStore, useCircuit, type WiringJack, wiringScene } from '@/features/practice/wiring-state'
import { useBenchView } from './bench-view'
import { draftCordGeometry, joinedGeometry, patchCordGeometry, plugPosition } from './cord-geometry'
import type { LayoutDragPreview } from './layout-interaction'
import { useQuality } from './quality-store'

const colors: Record<WireColor, string> = {
  red: 'rgb(193, 40, 40)',
  black: 'rgb(30, 33, 35)',
  yellow: 'rgb(236, 188, 29)',
  green: 'rgb(38, 129, 72)',
  blue: 'rgb(31, 99, 177)',
  lightBlue: 'rgb(103, 183, 217)',
  yellowGreen: 'rgb(224, 193, 38)',
  white: 'rgb(219, 219, 219)',
}

/** 导线透视（X-Ray）透明度（技术设计 §10.3，T1.9A）。 */
export const WIRE_XRAY_OPACITY = 0.22
/** 悬停插孔或选中单线时，非关联导线的局部柔化透明度，减少对板面丝印的遮挡。 */
export const WIRE_LOCAL_DIM_OPACITY = 0.3

function CordMaterial({
  color,
  selected,
  netHighlighted,
  highlight,
  opacity,
  transparent,
  overlay = false,
  useClearcoat,
}: {
  color: WireColor
  selected: boolean
  netHighlighted: boolean
  highlight: Color
  opacity: number
  transparent: boolean
  overlay?: boolean
  useClearcoat: boolean
}) {
  const baseColor = color === 'yellowGreen' ? 'white' : wireColorValue(color)
  const vertexColors = color === 'yellowGreen'
  const emissive = selected || netHighlighted ? highlight : 'black'
  const emissiveIntensity = selected ? 0.45 : netHighlighted ? 0.3 : 0
  if (useClearcoat) {
    return (
      <meshPhysicalMaterial
        color={baseColor}
        vertexColors={vertexColors}
        roughness={0.44}
        metalness={0.04}
        clearcoat={0.28}
        clearcoatRoughness={0.32}
        envMapIntensity={1.15}
        emissive={emissive}
        emissiveIntensity={emissiveIntensity}
        transparent={transparent}
        opacity={opacity}
        depthWrite={!transparent}
        polygonOffset={overlay}
        polygonOffsetFactor={overlay ? -2 : 0}
        polygonOffsetUnits={overlay ? -2 : 0}
      />
    )
  }
  return (
    <meshStandardMaterial
      color={baseColor}
      vertexColors={vertexColors}
      roughness={0.48}
      metalness={0.05}
      emissive={emissive}
      emissiveIntensity={emissiveIntensity}
      transparent={transparent}
      opacity={opacity}
      depthWrite={!transparent}
      polygonOffset={overlay}
      polygonOffsetFactor={overlay ? -2 : 0}
      polygonOffsetUnits={overlay ? -2 : 0}
    />
  )
}

export function wireColorValue(color: WireColor) {
  return new Color(colors[color])
}

const EMPTY_WIRE_SET: ReadonlySet<string> = new Set()

/** 计算与指定插孔处于同一电气连通网络内的所有导线 ID（BFS，用于悬停等电位微亮）。 */
export function wiresInJackNet(wires: readonly Wire[], jackRef: string | null): ReadonlySet<string> {
  if (!jackRef || !wires.length) return EMPTY_WIRE_SET
  const result = new Set<string>()
  const visitedJacks = new Set<string>([jackRef])
  const queue: string[] = [jackRef]
  while (queue.length > 0) {
    const current = queue.shift() as string
    for (const wire of wires) {
      if (wire.a === current || wire.b === current) {
        result.add(wire.id)
        const other = wire.a === current ? wire.b : wire.a
        if (!visitedJacks.has(other)) {
          visitedJacks.add(other)
          queue.push(other)
        }
      }
    }
  }
  return result.size > 0 ? result : EMPTY_WIRE_SET
}

const Cord = memo(function Cord({
  wire,
  jacks,
  wires,
  avoidZones,
  obstacles,
  radialSegments,
  useClearcoat,
  bendOffsetOverride,
  selected,
  netHighlighted,
  dimmed,
  localDimmed,
  highlight,
  overlay = false,
}: {
  wire: Wire
  jacks: WiringJack[]
  wires: Wire[]
  avoidZones?: readonly AvoidZone[]
  obstacles?: readonly ObstacleBox[]
  radialSegments: number
  useClearcoat: boolean
  bendOffsetOverride?: Point3
  selected: boolean
  netHighlighted: boolean
  dimmed: boolean
  localDimmed: boolean
  highlight: Color
  overlay?: boolean
}) {
  const geometry = useMemo(
    () =>
      patchCordGeometry(wire, jacks, wires, wiringScene.workSurface, {
        radialSegments,
        avoidZones,
        obstacles,
        bendOffsetOverride,
      }).geometry,
    [wire, jacks, wires, radialSegments, avoidZones, obstacles, bendOffsetOverride],
  )
  const outline = useMemo(() => {
    if (!selected) return null
    const copy = geometry.clone()
    const positions = copy.getAttribute('position')
    const normals = copy.getAttribute('normal')
    for (let index = 0; index < positions.count; index++)
      positions.setXYZ(
        index,
        positions.getX(index) + normals.getX(index) * 0.0009,
        positions.getY(index) + normals.getY(index) * 0.0009,
        positions.getZ(index) + normals.getZ(index) * 0.0009,
      )
    return copy
  }, [geometry, selected])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => outline?.dispose(), [outline])
  const transparent = dimmed || localDimmed
  const opacity = dimmed ? WIRE_XRAY_OPACITY : localDimmed ? WIRE_LOCAL_DIM_OPACITY : 1
  return (
    <group>
      {selected && outline && (
        <mesh geometry={outline} raycast={() => null}>
          <meshBasicMaterial color={highlight} side={BackSide} toneMapped={false} />
        </mesh>
      )}
      {/* Selection is screen-space picking in useWiringInteraction; the wiring list covers keyboard use. */}
      <mesh geometry={geometry} userData={{ wireId: wire.id }}>
        <CordMaterial
          color={wire.color}
          selected={selected}
          netHighlighted={netHighlighted}
          highlight={highlight}
          transparent={transparent}
          opacity={opacity}
          overlay={overlay}
          useClearcoat={useClearcoat}
        />
      </mesh>
    </group>
  )
})

const CordBatch = memo(function CordBatch({
  wires,
  allWires,
  jacks,
  avoidZones,
  obstacles,
  radialSegments,
  useClearcoat,
  color,
  dimmed,
  localDimmed,
  highlight,
}: {
  wires: Wire[]
  allWires: Wire[]
  jacks: WiringJack[]
  avoidZones?: readonly AvoidZone[]
  obstacles?: readonly ObstacleBox[]
  radialSegments: number
  useClearcoat: boolean
  color: WireColor
  dimmed: boolean
  localDimmed: boolean
  highlight: Color
}) {
  const geometry = useMemo(
    () =>
      joinedGeometry(
        wires.map(
          (wire) =>
            patchCordGeometry(wire, jacks, allWires, wiringScene.workSurface, {
              radialSegments,
              avoidZones,
              obstacles,
            }).geometry,
        ),
      ),
    [wires, allWires, jacks, radialSegments, avoidZones, obstacles],
  )
  useEffect(() => () => geometry.dispose(), [geometry])
  const transparent = dimmed || localDimmed
  const opacity = dimmed ? WIRE_XRAY_OPACITY : localDimmed ? WIRE_LOCAL_DIM_OPACITY : 1
  return (
    <mesh geometry={geometry} userData={{ ignoreWiringHit: true }}>
      <CordMaterial
        color={color}
        selected={false}
        netHighlighted={false}
        highlight={highlight}
        transparent={transparent}
        opacity={opacity}
        useClearcoat={useClearcoat}
      />
    </mesh>
  )
})

export interface DragDraft {
  target: Vector3
  revision: number
}

export function DraftCord({
  jacks,
  obstacles,
  draft,
  meshRef,
}: {
  jacks: WiringJack[]
  obstacles?: readonly ObstacleBox[]
  draft: RefObject<DragDraft>
  meshRef: RefObject<Mesh | null>
}) {
  const pending = useCircuit((state) => state.pendingJack)
  const pendingRewire = useCircuit((state) => state.pendingRewire)
  const wireColor = useCircuit((state) => state.wireColor)
  const wires = useCircuit((state) => state.wires)
  const color = pendingRewire
    ? (wires.find((entry) => entry.id === pendingRewire.wireId)?.color ?? wireColor)
    : wireColor
  const start = useMemo(() => {
    const jack = jacks.find((entry) => entry.ref === pending)
    if (!jack) return null
    const existing = wires.filter(
      (wire) => wire.id !== pendingRewire?.wireId && (wire.a === pending || wire.b === pending),
    ).length
    return plugPosition(jack, existing).exit
  }, [jacks, pending, pendingRewire, wires])
  const invalidate = useThree((state) => state.invalidate)
  useEffect(() => {
    if (start) invalidate()
  }, [invalidate, start])
  useFrame(() => {
    const mesh = meshRef.current
    if (!mesh || !start) return
    if (mesh.userData.revision === draft.current.revision) return
    const geometry = draftCordGeometry(
      start.toArray(),
      draft.current.target.toArray(),
      wiringScene.workSurface,
      obstacles,
    )
    mesh.geometry.dispose()
    mesh.geometry = geometry
    mesh.userData.revision = draft.current.revision
  })
  if (!start) return null
  return (
    <mesh ref={meshRef} raycast={() => null}>
      <bufferGeometry />
      <meshBasicMaterial color={wireColorValue(color)} transparent opacity={0.85} />
    </mesh>
  )
}

function sampleAlongPath(path: readonly [number, number, number][], distance: number): Vector3 {
  if (path.length === 0) return new Vector3()
  if (path.length === 1) return new Vector3(...(path[0] as [number, number, number]))
  let walked = 0
  for (let i = 0; i < path.length - 1; i++) {
    const p0 = path[i] as [number, number, number]
    const p1 = path[i + 1] as [number, number, number]
    const segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
    if (walked + segLen >= distance && segLen > 1e-6) {
      const t = Math.max(0, Math.min(1, (distance - walked) / segLen))
      return new Vector3(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t)
    }
    walked += segLen
  }
  return new Vector3(...(path[path.length - 1] as [number, number, number]))
}

export function wireEndpointPositions(
  wire: Wire,
  jacks: readonly WiringJack[],
  wires: readonly Wire[],
  avoidZones?: readonly AvoidZone[],
  bendOffsetOverride?: Point3,
  obstacles?: readonly ObstacleBox[],
): { a: Vector3; b: Vector3; midpoint: Vector3 } | null {
  const ja = jacks.find((jack) => jack.ref === wire.a)
  const jb = jacks.find((jack) => jack.ref === wire.b)
  if (!ja || !jb) return null
  const { geometry, midpoint, path } = patchCordGeometry(wire, jacks, wires as Wire[], wiringScene.workSurface, {
    avoidZones,
    obstacles,
    bendOffsetOverride,
  })
  geometry.dispose()
  let totalLen = 0
  for (let i = 0; i < path.length - 1; i++) {
    const p0 = path[i] as [number, number, number]
    const p1 = path[i + 1] as [number, number, number]
    totalLen += Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
  }
  // 把拔插手柄落在插头护套后方沿导线 2.8 cm 处，避免与插孔中心叠插重合（T1.9B）
  const offset = Math.min(0.028, totalLen * 0.16)
  return {
    a: sampleAlongPath(path, offset),
    b: sampleAlongPath(path, Math.max(0, totalLen - offset)),
    midpoint,
  }
}

/** 选中/悬停导线的可视化端点拔插手柄、中点拖拽理线手柄与微型操作条（技术设计 §10.3，T1.9B）。 */
function ActiveWireOverlay({
  wire,
  jacks,
  wires,
  avoidZones,
  obstacles,
  bendOffsetOverride,
  selected,
  powered,
  highlight,
}: {
  wire: Wire
  jacks: WiringJack[]
  wires: Wire[]
  avoidZones?: readonly AvoidZone[]
  obstacles?: readonly ObstacleBox[]
  bendOffsetOverride?: Point3
  selected: boolean
  powered: boolean
  highlight: Color
}) {
  const wireMenuOpen = useBenchView((state) => state.wireMenu !== null)
  const positions = useMemo(
    () => wireEndpointPositions(wire, jacks, wires, avoidZones, bendOffsetOverride, obstacles),
    [wire, jacks, wires, avoidZones, bendOffsetOverride, obstacles],
  )
  if (!positions || powered) return null
  const radius = selected ? 0.008 : 0.006
  const hasManualBend = Boolean(wire.bendOffset)
  return (
    <group>
      <mesh position={positions.a} raycast={() => null}>
        <sphereGeometry args={[radius, 16, 12]} />
        <meshBasicMaterial color={highlight} toneMapped={false} />
      </mesh>
      <mesh position={positions.b} raycast={() => null}>
        <sphereGeometry args={[radius, 16, 12]} />
        <meshBasicMaterial color={highlight} toneMapped={false} />
      </mesh>
      {selected && (
        <mesh position={positions.midpoint} raycast={() => null}>
          <sphereGeometry args={[0.0065, 16, 12]} />
          <meshBasicMaterial color={highlight} toneMapped={false} />
        </mesh>
      )}
      {selected && !wireMenuOpen && !bendOffsetOverride && (
        <Html center zIndexRange={[10, 0]} position={positions.midpoint} style={{ pointerEvents: 'none' }}>
          <div
            role="toolbar"
            aria-label="导线快捷操作"
            data-wire-micro-toolbar={wire.id}
            onPointerDown={(event) => event.stopPropagation()}
            className="pointer-events-auto -translate-y-7 flex items-center gap-0.5 rounded-md border bg-popover/95 p-0.5 text-popover-foreground shadow-md"
          >
            <Button
              size="xs"
              variant="ghost"
              disabled={powered}
              onClick={() => circuitStore.getState().startRewire(wire.id, 'a')}
            >
              <ArrowLeftRight className="size-3" />
              改接起点
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={powered}
              onClick={() => circuitStore.getState().startRewire(wire.id, 'b')}
            >
              <ArrowLeftRight className="size-3" />
              改接终点
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="xs" variant="ghost" disabled={powered} aria-label="更换导线颜色">
                  <Palette className="size-3" />
                  换色
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center">
                <DropdownMenuRadioGroup
                  value={wire.color}
                  onValueChange={(color) => {
                    const matched = wireColors.find((item) => item.value === color)
                    if (matched) circuitStore.getState().updateWire(wire.id, { color: matched.value })
                  }}
                >
                  {wireColors.map((color) => (
                    <DropdownMenuRadioItem key={color.value} value={color.value}>
                      {color.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {hasManualBend && (
              <Button
                size="xs"
                variant="ghost"
                disabled={powered}
                title="清除手动拖拽偏移，恢复自动避让走线"
                onClick={() => circuitStore.getState().updateWire(wire.id, { bendOffset: undefined })}
              >
                <RotateCcw className="size-3" />
                重置走线
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              disabled={powered}
              className="text-destructive hover:text-destructive"
              onClick={() => circuitStore.getState().deleteWire(wire.id)}
            >
              <Trash2 className="size-3" />
              删除
            </Button>
          </div>
        </Html>
      )}
    </group>
  )
}

const LiveDraggedCord = memo(function LiveDraggedCord({
  wire,
  allWires,
  jacks,
  avoidZones,
  obstacles,
  layoutPreview,
  radialSegments,
  useClearcoat,
  highlight,
}: {
  wire: Wire
  allWires: Wire[]
  jacks: WiringJack[]
  avoidZones?: readonly AvoidZone[]
  obstacles?: readonly ObstacleBox[]
  layoutPreview: RefObject<LayoutDragPreview | null>
  radialSegments: number
  useClearcoat: boolean
  highlight: Color
}) {
  const meshRef = useRef<Mesh>(null)
  const lastRevRef = useRef(-1)

  useEffect(() => {
    return () => {
      meshRef.current?.geometry.dispose()
    }
  }, [])

  useFrame(() => {
    const mesh = meshRef.current
    const preview = layoutPreview.current
    if (!mesh || !preview) return
    if (lastRevRef.current === preview.revision) return
    const [dx, dy, dz] = preview.delta
    const shiftedJacks = jacks.map((jack) =>
      jack.instanceId === preview.instanceId
        ? {
            ...jack,
            position: [jack.position[0] + dx, jack.position[1] + dy, jack.position[2] + dz] as Point3,
          }
        : jack,
    )
    const shiftedAvoidZones = avoidZones?.map((zone) =>
      zone.instanceId === preview.instanceId
        ? {
            ...zone,
            minX: zone.minX + dx,
            maxX: zone.maxX + dx,
            minY: zone.minY + dy,
            maxY: zone.maxY + dy,
            frontZ: zone.frontZ + dz,
          }
        : zone,
    )
    const shiftedObstacles = obstacles?.map((obs) =>
      obs.instanceId === preview.instanceId
        ? {
            ...obs,
            minX: obs.minX + dx,
            maxX: obs.maxX + dx,
            minY: obs.minY + dy,
            maxY: obs.maxY + dy,
            minZ: obs.minZ + dz,
            maxZ: obs.maxZ + dz,
          }
        : obs,
    )
    const { geometry } = patchCordGeometry(wire, shiftedJacks, allWires, wiringScene.workSurface, {
      radialSegments,
      avoidZones: shiftedAvoidZones,
      obstacles: shiftedObstacles,
    })
    mesh.geometry.dispose()
    mesh.geometry = geometry
    lastRevRef.current = preview.revision
  })

  return (
    <mesh ref={meshRef} raycast={() => null} userData={{ wireId: wire.id }}>
      <bufferGeometry />
      <CordMaterial
        color={wire.color}
        selected={false}
        netHighlighted={false}
        highlight={highlight}
        transparent={false}
        opacity={1}
        useClearcoat={useClearcoat}
      />
    </mesh>
  )
})

export function PatchCords3D({
  jacks,
  avoidZones,
  obstacles,
  layoutPreview,
  highlight,
  region,
}: {
  jacks: WiringJack[]
  avoidZones?: readonly AvoidZone[]
  obstacles?: readonly ObstacleBox[]
  layoutPreview?: RefObject<LayoutDragPreview | null>
  highlight: Color
  region?: RefObject<HTMLElement | null>
}) {
  const wires = useCircuit((state) => state.wires)
  const powered = useCircuit((state) => state.powered)
  const selected = useCircuit((state) => state.selectedWireId)
  const pending = useCircuit((state) => state.pendingJack)
  const pendingRewire = useCircuit((state) => state.pendingRewire)
  const wireXRay = useBenchView((state) => state.wireXRay)
  const altHeld = useBenchView((state) => state.altHeld)
  const hoveredJack = useBenchView((state) => state.hoveredJack)
  const hoveredWire = useBenchView((state) => state.hoveredWire)
  const wireBendDraft = useBenchView((state) => state.wireBendDraft)
  const draggingInstanceId = useBenchView((state) => state.draggingLayoutDevice?.instanceId ?? null)
  const quality = useQuality((state) => state.quality)
  const invalidate = useThree((state) => state.invalidate)

  const radialSegments = quality === 'high' ? 12 : quality === 'medium' ? 10 : 8
  const useClearcoat = quality !== 'low'
  const xRayActive = wireXRay || altHeld || Boolean(pending)
  const visibleWires = useMemo(
    () => (pendingRewire ? wires.filter((wire) => wire.id !== pendingRewire.wireId) : wires),
    [wires, pendingRewire],
  )
  const liveDraggedWireIds = useMemo(() => {
    if (!draggingInstanceId || !layoutPreview) return new Set<string>()
    const prefix = `${draggingInstanceId}.`
    const ids = new Set<string>()
    for (const wire of visibleWires) {
      if (wire.a.startsWith(prefix) || wire.b.startsWith(prefix)) ids.add(wire.id)
    }
    return ids
  }, [draggingInstanceId, layoutPreview, visibleWires])
  const liveDraggedWires = useMemo(
    () => (liveDraggedWireIds.size > 0 ? visibleWires.filter((wire) => liveDraggedWireIds.has(wire.id)) : []),
    [visibleWires, liveDraggedWireIds],
  )
  const staticWires = useMemo(
    () =>
      liveDraggedWireIds.size > 0 ? visibleWires.filter((wire) => !liveDraggedWireIds.has(wire.id)) : visibleWires,
    [visibleWires, liveDraggedWireIds],
  )
  const activeOverlayWire = useMemo(() => {
    if (pending || draggingInstanceId) return null
    const id = selected ?? hoveredWire
    if (!id) return null
    return visibleWires.find((wire) => wire.id === id) ?? null
  }, [pending, draggingInstanceId, selected, hoveredWire, visibleWires])
  const netHighlighted = useMemo(() => wiresInJackNet(visibleWires, hoveredJack), [visibleWires, hoveredJack])
  const localFocusActive = !xRayActive && (netHighlighted.size > 0 || selected !== null)

  useEffect(() => {
    if (region?.current) {
      region.current.dataset.wireXrayActive = xRayActive ? 'on' : 'off'
      region.current.dataset.netHighlightedWires = String(netHighlighted.size)
      region.current.dataset.activeWireOverlay = activeOverlayWire?.id ?? ''
      region.current.dataset.wireBendDragging = wireBendDraft ? 'on' : 'off'
    }
    invalidate()
  }, [xRayActive, netHighlighted, activeOverlayWire, wireBendDraft, region, invalidate])

  const groups = useMemo(() => {
    const grouped = new Map<WireColor, Wire[]>()
    for (const wire of staticWires) {
      if (wire.id === selected) continue
      const group = grouped.get(wire.color) ?? []
      group.push(wire)
      grouped.set(wire.color, group)
    }
    return grouped
  }, [staticWires, selected])

  const activeBendOverride =
    activeOverlayWire && wireBendDraft?.wireId === activeOverlayWire.id ? wireBendDraft.offset : undefined

  const overlayNode = activeOverlayWire ? (
    <ActiveWireOverlay
      wire={activeOverlayWire}
      jacks={jacks}
      wires={visibleWires}
      avoidZones={avoidZones}
      obstacles={obstacles}
      bendOffsetOverride={activeBendOverride}
      selected={activeOverlayWire.id === selected}
      powered={powered}
      highlight={highlight}
    />
  ) : null

  const liveDraggedNodes =
    layoutPreview && liveDraggedWires.length > 0
      ? liveDraggedWires.map((wire) => (
          <LiveDraggedCord
            key={`drag:${wire.id}`}
            wire={wire}
            allWires={visibleWires}
            jacks={jacks}
            avoidZones={avoidZones}
            obstacles={obstacles}
            layoutPreview={layoutPreview}
            radialSegments={radialSegments}
            useClearcoat={useClearcoat}
            highlight={highlight}
          />
        ))
      : null

  if (visibleWires.length <= 20)
    return (
      <>
        {staticWires.map((wire) => {
          const isSelected = wire.id === selected
          const isNet = netHighlighted.has(wire.id)
          const dimmed = xRayActive && !isSelected && !isNet
          const localDimmed = localFocusActive && !isSelected && !isNet
          const bendOverride = wireBendDraft?.wireId === wire.id ? wireBendDraft.offset : undefined
          return (
            <Cord
              key={wire.id}
              wire={wire}
              wires={visibleWires}
              jacks={jacks}
              avoidZones={avoidZones}
              obstacles={obstacles}
              radialSegments={radialSegments}
              useClearcoat={useClearcoat}
              bendOffsetOverride={bendOverride}
              selected={isSelected}
              netHighlighted={isNet}
              dimmed={dimmed}
              localDimmed={localDimmed}
              highlight={highlight}
            />
          )
        })}
        {liveDraggedNodes}
        {overlayNode}
      </>
    )
  return (
    <>
      {[...groups].map(([color, entries]) => (
        <CordBatch
          key={color}
          wires={entries}
          allWires={visibleWires}
          jacks={jacks}
          avoidZones={avoidZones}
          obstacles={obstacles}
          radialSegments={radialSegments}
          useClearcoat={useClearcoat}
          color={color}
          dimmed={xRayActive}
          localDimmed={localFocusActive}
          highlight={highlight}
        />
      ))}
      {staticWires
        .filter((wire) => wire.id === selected || netHighlighted.has(wire.id))
        .map((wire) => (
          <Cord
            key={wire.id}
            wire={wire}
            wires={visibleWires}
            jacks={jacks}
            avoidZones={avoidZones}
            obstacles={obstacles}
            radialSegments={radialSegments}
            useClearcoat={useClearcoat}
            bendOffsetOverride={wireBendDraft?.wireId === wire.id ? wireBendDraft.offset : undefined}
            selected={wire.id === selected}
            netHighlighted={netHighlighted.has(wire.id)}
            dimmed={false}
            localDimmed={false}
            highlight={highlight}
            overlay={wire.id !== selected}
          />
        ))}
      {liveDraggedNodes}
      {overlayNode}
    </>
  )
}

function findWiresConnecting(wires: readonly Wire[], jacks: readonly string[]): Wire[] {
  if (jacks.length < 2 || wires.length === 0) return []
  const jackSet = new Set(jacks)
  const direct = wires.filter((wire) => jackSet.has(wire.a) && jackSet.has(wire.b))
  if (direct.length > 0) return direct

  // 若两孔经中间节点间接相连，按 BFS 找出最短导线链路以便标红提示拆除
  const [start, target] = jacks
  if (!start || !target) return []
  const queue: string[] = [start]
  const prev = new Map<string, { node: string; wire: Wire }>()
  const visited = new Set<string>([start])
  while (queue.length > 0) {
    const cur = queue.shift()
    if (!cur) break
    if (cur === target) break
    for (const wire of wires) {
      const next = wire.a === cur ? wire.b : wire.b === cur ? wire.a : null
      if (!next || visited.has(next)) continue
      visited.add(next)
      prev.set(next, { node: cur, wire })
      queue.push(next)
    }
  }
  if (!prev.has(target)) return []
  const chain: Wire[] = []
  let node = target
  while (node !== start) {
    const step = prev.get(node)
    if (!step) break
    chain.push(step.wire)
    node = step.node
  }
  return chain
}

/**
 * 单条诊断/步骤悬停或定位的 3D 语义化视觉引导（不触发 CordBatch 重建；自主模式下屏蔽过程引导）：
 * - kind === 'wire'：画工程蓝主电路虚线；
 * - kind === 'wire-remove'：绝不画建议导线，改为标红实际多余/短接导线；
 * - kind === 'measure-*'：绝不在被测两点间画导线，匹配仪表在台面上时从仪表端子引出独立琥珀色接表点线。
 */
export function DiagnosticGuideCord({
  jacks,
  avoidZones,
  obstacles,
  color,
  warningColor,
  destructiveColor,
  region,
  guideMode,
  autoHighlight,
}: {
  jacks: WiringJack[]
  avoidZones?: readonly AvoidZone[]
  obstacles?: readonly ObstacleBox[]
  color: Color
  warningColor: Color
  destructiveColor: Color
  region: RefObject<HTMLElement | null>
  guideMode: 'guided' | 'free'
  autoHighlight?: HighlightSpec
}) {
  const highlighted = useBenchView((state) => state.highlightedLink)
  const wires = useCircuit((state) => state.wires)
  const invalidate = useThree((state) => state.invalidate)

  const effectiveHighlighted =
    highlighted && !(guideMode === 'free' && highlighted.source === 'step')
      ? highlighted
      : guideMode === 'guided'
        ? (autoHighlight ?? null)
        : null

  const visual = useMemo(() => {
    if (!effectiveHighlighted) return null

    const placed = new Set(jacks.map((jack) => jack.ref))
    const effectiveKind = effectiveHighlighted.kind ?? (effectiveHighlighted.guidePair ? 'wire' : undefined)

    if (effectiveKind === 'wire' && effectiveHighlighted.guidePair) {
      const [a, b] = effectiveHighlighted.guidePair
      if (!placed.has(a) || !placed.has(b)) return null
      const guide: Wire = { id: `diag:${a}:${b}`, a, b, color: 'white' }
      const { geometry, path } = patchCordGeometry(guide, jacks, [guide], wiringScene.workSurface, {
        avoidZones,
        obstacles,
      })
      geometry.dispose()
      return {
        kind: 'wire' as const,
        linkKey: `${a}:${b}`,
        lines: [{ id: guide.id, path, connected: false }],
      }
    }

    if (effectiveKind === 'wire-remove') {
      const exactWires = effectiveHighlighted.wireIds?.length
        ? wires.filter((wire) => effectiveHighlighted.wireIds?.includes(wire.id))
        : []
      const badWires = exactWires.length > 0 ? exactWires : findWiresConnecting(wires, effectiveHighlighted.jacks)
      const lines = badWires
        .filter((wire) => placed.has(wire.a) && placed.has(wire.b))
        .map((wire) => {
          const { geometry, path } = patchCordGeometry(wire, jacks, wires, wiringScene.workSurface, {
            avoidZones,
            obstacles,
          })
          geometry.dispose()
          return { id: `remove:${wire.id}`, path, connected: false }
        })
      return {
        kind: 'wire-remove' as const,
        linkKey: '',
        lines,
      }
    }

    if (effectiveKind?.startsWith('measure-')) {
      const probes = (effectiveHighlighted.probeGuides ?? []).filter(
        (probe) => placed.has(probe.meterJack) && placed.has(probe.targetJack),
      )
      const lines = probes.map((probe) => {
        const guide: Wire = {
          id: `probe:${probe.meterJack}:${probe.targetJack}`,
          a: probe.meterJack,
          b: probe.targetJack,
          color: 'white',
        }
        const { geometry, path } = patchCordGeometry(guide, jacks, [guide], wiringScene.workSurface, {
          avoidZones,
          obstacles,
        })
        geometry.dispose()
        return {
          id: guide.id,
          key: `${probe.meterJack}:${probe.targetJack}`,
          path,
          connected: probe.connected,
        }
      })
      return {
        kind: effectiveKind,
        linkKey: '',
        probeKeys: lines.map((line) => line.key).join(' '),
        lines,
      }
    }

    return null
  }, [effectiveHighlighted, jacks, wires, avoidZones, obstacles])

  useEffect(() => {
    const element = region.current
    if (element) {
      if (visual?.kind === 'wire' && visual.linkKey) {
        element.dataset.diagnosticGuideLink = visual.linkKey
      } else {
        delete element.dataset.diagnosticGuideLink
      }
      if (visual) {
        element.dataset.diagnosticGuideKind = visual.kind
      } else {
        delete element.dataset.diagnosticGuideKind
      }
      if (visual && 'probeKeys' in visual && visual.probeKeys) {
        element.dataset.diagnosticProbeLinks = visual.probeKeys
      } else {
        delete element.dataset.diagnosticProbeLinks
      }
    }
    invalidate()
    return () => {
      if (element) {
        delete element.dataset.diagnosticGuideLink
        delete element.dataset.diagnosticGuideKind
        delete element.dataset.diagnosticProbeLinks
      }
    }
  }, [visual, region, invalidate])

  if (!visual || visual.lines.length === 0) return null

  if (visual.kind === 'wire') {
    const line = visual.lines[0]
    if (!line) return null
    return (
      <Line
        points={line.path}
        color={color}
        lineWidth={2.5}
        dashed
        dashSize={0.014}
        gapSize={0.008}
        toneMapped={false}
        raycast={() => null}
      />
    )
  }

  if (visual.kind === 'wire-remove') {
    return (
      <>
        {visual.lines.map((line) => (
          <Line
            key={line.id}
            points={line.path}
            color={destructiveColor}
            lineWidth={4}
            toneMapped={false}
            raycast={() => null}
          />
        ))}
      </>
    )
  }

  return (
    <>
      {visual.lines.map((line) => (
        <Line
          key={line.id}
          points={line.path}
          color={warningColor}
          lineWidth={line.connected ? 1.5 : 2.5}
          dashed
          dashSize={0.008}
          gapSize={0.006}
          transparent={line.connected}
          opacity={line.connected ? 0.35 : 0.95}
          toneMapped={false}
          raycast={() => null}
        />
      ))}
    </>
  )
}

/** Dashed cords for reference links the student has not wired yet (PRD WIR-08). */
export function GuideCords({
  jacks,
  avoidZones,
  obstacles,
  nets,
  checkInput,
  seriesBranches,
  color,
  region,
  autoHighlight,
}: {
  jacks: WiringJack[]
  avoidZones?: readonly AvoidZone[]
  obstacles?: readonly ObstacleBox[]
  nets: readonly (readonly string[])[]
  checkInput?: CheckInput
  seriesBranches?: readonly (readonly [string, string])[]
  color: Color
  region: RefObject<HTMLElement | null>
  autoHighlight?: HighlightSpec
}) {
  const wires = useCircuit((state) => state.wires)
  const highlighted = useBenchView((state) => state.highlightedLink)
  const effectiveHighlight = highlighted ?? autoHighlight ?? null
  const paths = useMemo(() => {
    const placed = new Set(jacks.map((jack) => jack.ref))
    return missingReferenceLinks(nets, wires, checkInput, seriesBranches)
      .filter(([a, b]) => placed.has(a) && placed.has(b))
      .map(([a, b]) => {
        const guide: Wire = { id: `guide:${a}:${b}`, a, b, color: 'white' }
        const { geometry, path } = patchCordGeometry(guide, jacks, [guide], wiringScene.workSurface, {
          avoidZones,
          obstacles,
        })
        geometry.dispose()
        return { id: guide.id, a, b, path }
      })
  }, [jacks, avoidZones, obstacles, nets, wires, checkInput, seriesBranches])
  const invalidate = useThree((state) => state.invalidate)
  useEffect(() => {
    const element = region.current
    if (element) element.dataset.guideLinks = paths.map((item) => item.id.slice('guide:'.length)).join(' ')
    invalidate()
    return () => {
      if (element) delete element.dataset.guideLinks
    }
  }, [paths, region, invalidate])
  const hasFocus = Boolean(effectiveHighlight)
  return (
    <>
      {paths.map((item) => {
        const isFocusedWire =
          effectiveHighlight?.kind === 'wire' &&
          effectiveHighlight.guidePair &&
          ((effectiveHighlight.guidePair[0] === item.a && effectiveHighlight.guidePair[1] === item.b) ||
            (effectiveHighlight.guidePair[0] === item.b && effectiveHighlight.guidePair[1] === item.a))
        const dimmed = hasFocus && !isFocusedWire
        return (
          <Line
            key={item.id}
            points={item.path}
            color={color}
            lineWidth={dimmed ? 1.5 : 2}
            dashed
            dashSize={0.012}
            gapSize={0.008}
            transparent={dimmed}
            opacity={dimmed ? 0.18 : 0.92}
            toneMapped={false}
            raycast={() => null}
          />
        )
      })}
    </>
  )
}
