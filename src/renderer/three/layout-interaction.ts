import { useThree } from '@react-three/fiber'
import { type RefObject, useEffect, useRef } from 'react'
import { type Object3D, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { wiringAssets } from '@/features/practice/wiring-context'
import {
  circuitStore,
  desktopSlots,
  getActiveBasePlacements,
  moduleSlots,
  resolveInstrumentMove,
  resolveModuleSlotMove,
  wiringScene,
} from '@/features/practice/wiring-state'
import { useBenchView } from './bench-view'
import { pointerInCanvas, toNdc } from './screen-picking'

const DRAG_SLOP_PX = 4
const DESK_SNAP_RADIUS_M = 0.11

export interface LayoutDragPreview {
  instanceId: string
  delta: [number, number, number]
  revision: number
}

interface LayoutDragState {
  pointerId: number
  instanceId: string
  kind: 'module' | 'instrument'
  assetId: string
  group: Object3D
  origin: Vector3
  plane: Plane
  grabOffset: Vector3
  start: Vector2
  moved: boolean
  candidateSlot: string
  candidateOffsetXZ?: [number, number]
  valid: boolean
}

/**
 * 3D 布局整理拖拽交互（T3.5-UX）：
 * - 拖拽实训模块：沿挂箱导轨水平移动，吸附至兼容尺寸的 SLOT_BOX_* 挂箱位（支持与已占用模块互换）；
 * - 拖拽台式仪表：沿台面平面自由移动，靠近台面槽位自动吸附/互换，其他位置在台面边界内防碰撞微调；
 * - 拖拽期间仅直接修改 Three.js Group.position（零 React 状态抖动），松手后一次性提交至 circuitStore（可 Ctrl+Z 撤销），已接导线保持连接并自动跟随。
 */
export function useLayoutDragInteraction(
  groups: RefObject<Map<string, Object3D>>,
  solids: RefObject<Object3D[]>,
  enabled: boolean,
  previewRef?: RefObject<LayoutDragPreview | null>,
) {
  const { gl, camera, invalidate } = useThree()
  const drag = useRef<LayoutDragState | null>(null)
  const raycaster = useRef(new Raycaster())
  const originalTouchAction = useRef('')
  const previewRevision = useRef(0)

  useEffect(() => {
    const canvas = gl.domElement
    if (!enabled) {
      if (previewRef) previewRef.current = null
      if (useBenchView.getState().draggingLayoutDevice) {
        useBenchView.getState().setDraggingLayoutDevice(null)
      }
      return
    }

    const updatePreview = (instanceId: string, dx: number, dy: number, dz: number) => {
      if (!previewRef) return
      previewRef.current = {
        instanceId,
        delta: [dx, dy, dz],
        revision: ++previewRevision.current,
      }
    }

    const clearPreview = () => {
      if (previewRef) previewRef.current = null
    }

    const size = () => ({ width: canvas.clientWidth, height: canvas.clientHeight })
    const point = (event: PointerEvent | MouseEvent) => pointerInCanvas(event, canvas.getBoundingClientRect())
    const setCursor = (value: string) => {
      if (canvas.style.cursor !== value) canvas.style.cursor = value
    }

    const hitMovableDevice = (at: {
      x: number
      y: number
    }): { instanceId: string; kind: 'module' | 'instrument'; assetId: string; currentSlot: string } | null => {
      raycaster.current.setFromCamera(toNdc(at, size()), camera)
      raycaster.current.far = Number.POSITIVE_INFINITY
      let node: Object3D | null = raycaster.current.intersectObjects(solids.current ?? [], false)[0]?.object ?? null
      while (node && !node.userData.benchInstance) node = node.parent
      if (!node) return null
      const instanceId = String(node.userData.benchInstance)
      const kind = String(node.userData.benchKind)
      if (kind === 'module') {
        const base = getActiveBasePlacements().find((entry) => entry.instanceId === instanceId)
        if (!base) return null
        const currentSlot = circuitStore.getState().moduleSlots?.[instanceId] ?? base.slot ?? ''
        return { instanceId, kind: 'module', assetId: base.assetId, currentSlot }
      }
      if (kind === 'instrument') {
        const placed = circuitStore.getState().placedInstruments.find((entry) => entry.instanceId === instanceId)
        if (!placed) return null
        return { instanceId, kind: 'instrument', assetId: placed.instrumentId, currentSlot: placed.slot }
      }
      return null
    }

    const syncOverlay = (
      instanceId: string,
      kind: 'module' | 'instrument',
      assetId: string,
      hoveredSlotId: string | null,
      valid: boolean,
      swapTarget: string | null,
    ) => {
      const current = useBenchView.getState().draggingLayoutDevice
      if (
        current &&
        current.instanceId === instanceId &&
        current.hoveredSlotId === hoveredSlotId &&
        current.valid === valid &&
        current.swapTarget === swapTarget
      ) {
        return
      }
      useBenchView.getState().setDraggingLayoutDevice({
        instanceId,
        kind,
        assetId,
        hoveredSlotId,
        valid,
        swapTarget,
      })
    }

    const abortDrag = () => {
      const active = drag.current
      if (!active) return
      drag.current = null
      active.group.position.copy(active.origin)
      clearPreview()
      if (canvas.hasPointerCapture(active.pointerId)) {
        canvas.releasePointerCapture(active.pointerId)
      }
      canvas.style.touchAction = originalTouchAction.current
      useBenchView.getState().setDraggingLayoutDevice(null)
      setCursor('')
      invalidate()
    }

    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || circuitStore.getState().powered) return
      const at = point(event)
      if (!at) return
      const hit = hitMovableDevice(at)
      if (!hit) return
      const group = groups.current.get(hit.instanceId)
      if (!group) return
      event.stopPropagation()
      const origin = group.position.clone()
      const planeNormal = hit.kind === 'module' ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0)
      const dragPlane = new Plane().setFromNormalAndCoplanarPoint(planeNormal, origin)
      const hitWorld = new Vector3()
      raycaster.current.setFromCamera(toNdc(at, size()), camera)
      const intersected = raycaster.current.ray.intersectPlane(dragPlane, hitWorld)
      const grabOffset = intersected ? origin.clone().sub(hitWorld) : new Vector3()
      drag.current = {
        pointerId: event.pointerId,
        instanceId: hit.instanceId,
        kind: hit.kind,
        assetId: hit.assetId,
        group,
        origin,
        plane: dragPlane,
        grabOffset,
        start: new Vector2(event.clientX, event.clientY),
        moved: false,
        candidateSlot: hit.currentSlot,
        candidateOffsetXZ: undefined,
        valid: true,
      }
      originalTouchAction.current = canvas.style.touchAction
      canvas.style.touchAction = 'none'
      canvas.setPointerCapture(event.pointerId)
      updatePreview(hit.instanceId, 0, 0, 0)
      syncOverlay(hit.instanceId, hit.kind, hit.assetId, hit.currentSlot || null, true, null)
      setCursor('grabbing')
      invalidate()
    }

    const onMove = (event: PointerEvent) => {
      const active = drag.current
      const at = point(event)
      if (!active) {
        if (!at || event.buttons !== 0) return
        setCursor(hitMovableDevice(at) ? 'grab' : '')
        return
      }
      if (event.pointerId !== active.pointerId || !at) return
      if (active.start.distanceTo(new Vector2(event.clientX, event.clientY)) > DRAG_SLOP_PX) {
        active.moved = true
      }
      const hitWorld = new Vector3()
      raycaster.current.setFromCamera(toNdc(at, size()), camera)
      if (!raycaster.current.ray.intersectPlane(active.plane, hitWorld)) return
      const desired = hitWorld.add(active.grabOffset)
      const state = circuitStore.getState()

      if (active.kind === 'module') {
        let nearest = moduleSlots[0]
        let bestDist = Number.POSITIVE_INFINITY
        for (const slot of moduleSlots) {
          const dist = Math.abs(slot.position[0] - desired.x)
          if (dist < bestDist) {
            bestDist = dist
            nearest = slot
          }
        }
        const minX = Math.min(...moduleSlots.map((slot) => slot.position[0])) - 0.12
        const maxX = Math.max(...moduleSlots.map((slot) => slot.position[0])) + 0.12
        const clampedX = Math.max(minX, Math.min(maxX, desired.x))
        active.group.position.set(clampedX, active.origin.y, active.origin.z + 0.025)
        if (nearest) {
          const check = resolveModuleSlotMove(
            active.instanceId,
            nearest.id,
            getActiveBasePlacements(),
            state.moduleSlots,
            state.placedInstruments,
          )
          active.candidateSlot = nearest.id
          active.valid = check.ok
          syncOverlay(
            active.instanceId,
            'module',
            active.assetId,
            nearest.id,
            check.ok,
            check.ok ? (check.swappedWith ?? null) : null,
          )
        }
      } else {
        const asset = wiringAssets.find((entry) => entry.id === active.assetId)
        const halfW = (asset?.dimensionsMm[0] ?? 180) / 2000
        const halfD = (asset?.dimensionsMm[2] ?? 180) / 2000
        const surface = wiringScene.workSurface
        const minX = (surface?.min[0] ?? -0.9) + halfW + 0.002
        const maxX = (surface?.max[0] ?? 0.9) - halfW - 0.002
        const minZ = (surface?.min[2] ?? -0.375) + halfD + 0.002
        const maxZ = (surface?.max[2] ?? 0.375) - halfD - 0.002
        const clampedX = Math.max(minX, Math.min(maxX, desired.x))
        const clampedZ = Math.max(minZ, Math.min(maxZ, desired.z))
        active.group.position.set(clampedX, active.origin.y + 0.008, clampedZ)

        let closestSlot = desktopSlots[0]
        let closestDist = Number.POSITIVE_INFINITY
        for (const slot of desktopSlots) {
          const dist = Math.hypot(slot.position[0] - clampedX, slot.position[2] - clampedZ)
          if (dist < closestDist) {
            closestDist = dist
            closestSlot = slot
          }
        }
        let targetSlotId = closestSlot?.id ?? active.candidateSlot
        let offsetXZ: [number, number] | undefined
        let hoveredSlotId: string | null = null
        if (closestSlot && closestDist <= DESK_SNAP_RADIUS_M) {
          targetSlotId = closestSlot.id
          offsetXZ = undefined
          hoveredSlotId = closestSlot.id
        } else {
          const occupiedByOthers = new Set(
            state.placedInstruments
              .filter((entry) => entry.instanceId !== active.instanceId)
              .map((entry) => entry.slot),
          )
          const freeSlots = desktopSlots.filter((slot) => !occupiedByOthers.has(slot.id))
          let anchor = freeSlots[0] ?? closestSlot
          let anchorDist = Number.POSITIVE_INFINITY
          for (const slot of freeSlots) {
            const dist = Math.hypot(slot.position[0] - clampedX, slot.position[2] - clampedZ)
            if (dist < anchorDist) {
              anchorDist = dist
              anchor = slot
            }
          }
          if (anchor) {
            targetSlotId = anchor.id
            offsetXZ = [clampedX - anchor.position[0], clampedZ - anchor.position[2]]
          }
        }
        const check = resolveInstrumentMove(
          active.instanceId,
          targetSlotId,
          offsetXZ,
          state.placedInstruments,
          getActiveBasePlacements(),
          state.moduleSlots,
        )
        active.candidateSlot = targetSlotId
        active.candidateOffsetXZ = offsetXZ
        active.valid = check.ok
        syncOverlay(
          active.instanceId,
          'instrument',
          active.assetId,
          hoveredSlotId,
          check.ok,
          check.ok ? (check.swappedWith ?? null) : null,
        )
      }
      updatePreview(
        active.instanceId,
        active.group.position.x - active.origin.x,
        active.group.position.y - active.origin.y,
        active.group.position.z - active.origin.z,
      )
      setCursor('grabbing')
      invalidate()
    }

    const onUp = (event: PointerEvent) => {
      const active = drag.current
      if (!active || event.pointerId !== active.pointerId || event.button !== 0) return
      drag.current = null
      clearPreview()
      if (canvas.hasPointerCapture(active.pointerId)) {
        canvas.releasePointerCapture(active.pointerId)
      }
      canvas.style.touchAction = originalTouchAction.current
      useBenchView.getState().setDraggingLayoutDevice(null)
      setCursor('')
      if (active.moved) {
        const committed =
          active.kind === 'module'
            ? circuitStore.getState().moveModuleSlot(active.instanceId, active.candidateSlot)
            : circuitStore.getState().moveInstrument(active.instanceId, active.candidateSlot, active.candidateOffsetXZ)
        if (!committed) {
          active.group.position.copy(active.origin)
        }
      } else {
        active.group.position.copy(active.origin)
      }
      invalidate()
    }

    canvas.addEventListener('pointerdown', onDown, { capture: true })
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointercancel', abortDrag)
    canvas.addEventListener('lostpointercapture', abortDrag)
    document.addEventListener('pointerup', onUp)
    window.addEventListener('blur', abortDrag)
    return () => {
      canvas.removeEventListener('pointerdown', onDown, { capture: true })
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointercancel', abortDrag)
      canvas.removeEventListener('lostpointercapture', abortDrag)
      document.removeEventListener('pointerup', onUp)
      window.removeEventListener('blur', abortDrag)
      abortDrag()
      canvas.style.cursor = ''
    }
  }, [gl, camera, groups, solids, enabled, previewRef, invalidate])
}
