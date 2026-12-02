import { Box3, Euler, Vector3 } from 'three'
import { z } from 'zod'
import catalogData from '../../../../assets/layouts/catalog.json'
import sceneData from '../../../../content/bench/scene.json'
import type { CircuitState } from '../../../shared/schema/circuit'
import type { Project } from '../../../shared/schema/project'
import { BenchScene } from '../../../shared/schema/scene'

export type WiringJack = {
  ref: string
  instanceId: string
  assetId: string
  id: string
  label: string
  deviceName: string
  kind: string
  position: [number, number, number]
  normal: [number, number, number]
}

const vector = z.tuple([z.number(), z.number(), z.number()])
export const wiringAssets = z
  .array(
    z.object({
      id: z.string(),
      name: z.string(),
      kind: z.string(),
      mounting: z.enum(['fixed', 'desktop']).optional(),
      dimensionsMm: vector,
      slots: z
        .array(
          z.object({
            id: z.string(),
            kind: z.enum(['fixed', 'module', 'desktop']),
            position: vector,
            dimensionsMm: vector.optional(),
          }),
        )
        .optional(),
      jacks: z.array(
        z.object({ id: z.string(), label: z.string(), x: z.number(), y: z.number(), kind: z.string().optional() }),
      ),
    }),
  )
  .parse(catalogData.assets)

export const wiringScene = BenchScene.parse(sceneData)
export type ScenePlacement = BenchScene['placements'][number]
type PlacedInstrument = CircuitState['placedInstruments'][number]

export function jacksForPlacements(placements: readonly ScenePlacement[]): WiringJack[] {
  return placements.flatMap((placement) => {
    const asset = wiringAssets.find((entry) => entry.id === placement.assetId)
    if (!asset) throw new Error(`Unknown scene asset ${placement.assetId}`)
    const rotation = new Euler(...(placement.rotation ?? [0, 0, 0]))
    const normal = new Vector3(0, 0, 1).applyEuler(rotation).toArray()
    const [width, height, depth] = asset.dimensionsMm
    return asset.jacks.map((jack) => ({
      ref: `${placement.instanceId}.${jack.id}`,
      instanceId: placement.instanceId,
      assetId: asset.id,
      id: jack.id,
      label: jack.label,
      deviceName: asset.name,
      kind: jack.kind ?? 'banana4',
      position: new Vector3(
        (jack.x - width / 2) / 1000,
        (height - jack.y) / 1000,
        depth / 2000 + (jack.kind === 'bnc' ? 0.007 : 0.004),
      )
        .applyEuler(rotation)
        .add(new Vector3(...placement.position))
        .toArray(),
      normal,
    }))
  })
}

// The complete eight-asset fixture remains available to asset-pipeline tests and previews.
export const wiringJacks = jacksForPlacements(wiringScene.placements)

export const previewInstruments = wiringScene.placements.flatMap((placement) => {
  const asset = wiringAssets.find((entry) => entry.id === placement.assetId)
  return asset?.kind === 'instrument' && asset.mounting === 'desktop' && placement.slot
    ? [{ instanceId: placement.instanceId, instrumentId: asset.id, slot: placement.slot, settings: {} }]
    : []
})

export const initialInstruments: PlacedInstrument[] = []
export const fixedPlacements = wiringScene.placements.filter((placement) => {
  const asset = wiringAssets.find((entry) => entry.id === placement.assetId)
  return asset?.mounting !== 'desktop'
})
const benchPlacement = fixedPlacements.find((placement) =>
  wiringAssets.some((asset) => asset.id === placement.assetId && asset.kind === 'bench'),
)
if (!benchPlacement) throw new Error('Missing bench placement')
const bench = wiringAssets.find((asset) => asset.id === benchPlacement.assetId)
const benchRotation = new Euler(...(benchPlacement.rotation ?? [0, 0, 0]))
const benchSlots = (bench?.slots ?? []).map((slot) => ({
  ...slot,
  position: new Vector3(...slot.position)
    .applyEuler(benchRotation)
    .add(new Vector3(...benchPlacement.position))
    .toArray(),
  rotation: benchPlacement.rotation,
}))
export const desktopSlots = benchSlots.filter((slot) => slot.kind === 'desktop')
export const moduleSlots = benchSlots.filter((slot) => slot.kind === 'module')
const hardwarePlacements = fixedPlacements.filter((placement) => {
  const asset = wiringAssets.find((entry) => entry.id === placement.assetId)
  return asset?.kind === 'bench' || asset?.mounting === 'fixed'
})

export function placementsForProject(project?: Project): ScenePlacement[] {
  if (!project) return fixedPlacements
  if (!project.modules.length) throw new Error('项目未配置实训模块。')
  const ids = new Set(hardwarePlacements.map((placement) => placement.instanceId))
  const slots = new Set<string>()
  const modules = project.modules.map(({ instanceId, moduleId, slot: slotId }) => {
    const asset = wiringAssets.find((entry) => entry.id === moduleId && entry.kind === 'module')
    if (!asset) throw new Error(`实训模块资产不可用：${moduleId}。`)
    const slot = benchSlots.find((entry) => entry.id === slotId && entry.kind === 'module')
    if (!slot) throw new Error(`实训模块安装位不存在或类型不符：${slotId}。`)
    if (ids.has(instanceId)) throw new Error(`实训模块实例编号已占用：${instanceId}。`)
    if (slots.has(slot.id)) throw new Error(`实训模块安装位重复：${slot.id}。`)
    if (slot.dimensionsMm?.some((limit, axis) => (asset.dimensionsMm[axis] ?? 0) > limit))
      throw new Error(`实训模块尺寸超过安装位限制：${moduleId} / ${slot.id}。`)
    ids.add(instanceId)
    slots.add(slot.id)
    return { instanceId, assetId: asset.id, position: slot.position, rotation: slot.rotation, slot: slot.id }
  })
  const placements = BenchScene.shape.placements.parse([...hardwarePlacements, ...modules])
  const occupied = placements.filter(
    (placement) => wiringAssets.find((asset) => asset.id === placement.assetId)?.kind !== 'bench',
  )
  for (const module of modules) {
    const bounds = placementBounds(module).expandByScalar(-1e-6)
    if (
      occupied.some((other) => other.instanceId !== module.instanceId && bounds.intersectsBox(placementBounds(other)))
    )
      throw new Error(`实训模块与其他设备重叠：${module.instanceId}。`)
  }
  return placements
}

export function placementSignature(placements: readonly ScenePlacement[]): string {
  return JSON.stringify(
    placements
      .slice()
      .sort((a, b) => a.instanceId.localeCompare(b.instanceId))
      .map(({ assetId, instanceId, slot, position, rotation }) => [
        assetId,
        instanceId,
        slot ?? null,
        position,
        rotation ?? [0, 0, 0],
      ]),
  )
}

function instrumentWorldPosition(
  slot: (typeof desktopSlots)[number],
  offsetXZ?: readonly [number, number],
): [number, number, number] {
  if (!offsetXZ) return slot.position
  return [slot.position[0] + offsetXZ[0], slot.position[1], slot.position[2] + offsetXZ[1]]
}

function normalizeOffsetXZ(offsetXZ?: readonly [number, number]): [number, number] | undefined {
  if (!offsetXZ) return undefined
  const dx = Math.round(offsetXZ[0] * 10000) / 10000
  const dz = Math.round(offsetXZ[1] * 10000) / 10000
  if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) return undefined
  return [dx, dz]
}

export function moduleSlotFitsAsset(assetId: string, slotId: string): boolean {
  const asset = wiringAssets.find((entry) => entry.id === assetId && entry.kind === 'module')
  const slot = moduleSlots.find((entry) => entry.id === slotId)
  if (!asset || !slot) return false
  return !slot.dimensionsMm?.some((limit, axis) => (asset.dimensionsMm[axis] ?? 0) > limit)
}

export function placementsForInstruments(
  instruments: readonly PlacedInstrument[],
  base: readonly ScenePlacement[] = fixedPlacements,
  moduleSlotOverrides?: Readonly<Record<string, string>>,
): ScenePlacement[] {
  const resolvedBase = base.map((placement) => {
    const overrideSlotId = moduleSlotOverrides?.[placement.instanceId]
    if (!overrideSlotId || overrideSlotId === placement.slot) return placement
    const asset = wiringAssets.find((entry) => entry.id === placement.assetId)
    const slot = moduleSlots.find((entry) => entry.id === overrideSlotId)
    if (asset?.kind !== 'module' || !slot) return placement
    return {
      ...placement,
      position: slot.position,
      rotation: slot.rotation,
      slot: slot.id,
    }
  })
  return [
    ...resolvedBase,
    ...instruments.map((instrument) => {
      const slot = desktopSlots.find((entry) => entry.id === instrument.slot)
      if (!slot) throw new Error(`Unknown desktop slot ${instrument.slot}`)
      return {
        instanceId: instrument.instanceId,
        assetId: instrument.instrumentId,
        position: instrumentWorldPosition(slot, instrument.offsetXZ),
        rotation: slot.rotation,
        slot: slot.id,
      }
    }),
  ]
}

function placementBounds(placement: ScenePlacement): Box3 {
  const asset = wiringAssets.find((entry) => entry.id === placement.assetId)
  if (!asset) throw new Error(`Unknown placement asset ${placement.assetId}`)
  const [width, height, depth] = asset.dimensionsMm.map((value) => value / 1000) as [number, number, number]
  const rotation = new Euler(...(placement.rotation ?? [0, 0, 0]))
  const origin = new Vector3(...placement.position)
  const points = [-width / 2, width / 2].flatMap((x) =>
    [0, height].flatMap((y) =>
      [-depth / 2, depth / 2].map((z) => new Vector3(x, y, z).applyEuler(rotation).add(origin)),
    ),
  )
  return new Box3().setFromPoints(points)
}

function withinWorkSurface(bounds: Box3): boolean {
  const surface = wiringScene.workSurface
  if (!surface) return false
  return !(
    [0, 2].some(
      (axis) =>
        bounds.min.getComponent(axis) < (surface.min[axis] ?? 0) - 1e-6 ||
        bounds.max.getComponent(axis) > (surface.max[axis] ?? 0) + 1e-6,
    ) || Math.abs(bounds.min.y - surface.min[1]) > 1e-6
  )
}

export function instrumentPlacementProblem(
  instrument: PlacedInstrument,
  placed: readonly PlacedInstrument[],
  base: readonly ScenePlacement[] = fixedPlacements,
  moduleSlotOverrides?: Readonly<Record<string, string>>,
): string | null {
  const asset = wiringAssets.find((entry) => entry.id === instrument.instrumentId)
  const slot = desktopSlots.find((entry) => entry.id === instrument.slot)
  if (asset?.mounting !== 'desktop' || !slot) return '该安装位不能放置这台仪表。'
  if (placed.some((item) => item.slot === slot.id)) return '该安装位已有仪表。'
  if (slot.dimensionsMm?.some((limit, axis) => (asset.dimensionsMm[axis] ?? 0) > limit)) {
    return '仪表尺寸超过该安装位的限制。'
  }
  const candidate: ScenePlacement = {
    assetId: asset.id,
    instanceId: instrument.instanceId,
    position: instrumentWorldPosition(slot, instrument.offsetXZ),
    rotation: slot.rotation,
    slot: slot.id,
  }
  const bounds = placementBounds(candidate)
  if (!withinWorkSurface(bounds)) {
    return '仪表超出台面边界，请选择其他安装位。'
  }
  const occupied = placementsForInstruments(placed, base, moduleSlotOverrides).filter(
    (placement) => wiringAssets.find((entry) => entry.id === placement.assetId)?.kind !== 'bench',
  )
  if (occupied.some((placement) => bounds.clone().expandByScalar(-1e-6).intersectsBox(placementBounds(placement)))) {
    return '仪表会与现有设备重叠，请选择其他安装位。'
  }
  return null
}

export type ModuleSlotMoveResult =
  | { ok: true; moduleSlots?: Record<string, string>; swappedWith?: string }
  | { ok: false; message: string }

/**
 * 校验并计算实训模块挂箱换位结果（支持空位移动与兼容尺寸模块互换；纳入已放置台式仪表做完整碰撞校验，所有接线保持连接）。
 */
export function resolveModuleSlotMove(
  instanceId: string,
  targetSlotId: string,
  base: readonly ScenePlacement[] = fixedPlacements,
  currentModuleSlots?: Readonly<Record<string, string>>,
  placed: readonly PlacedInstrument[] = [],
): ModuleSlotMoveResult {
  const baseModules = base.filter(
    (placement) => wiringAssets.find((asset) => asset.id === placement.assetId)?.kind === 'module',
  )
  const moving = baseModules.find((entry) => entry.instanceId === instanceId)
  if (!moving) return { ok: false, message: '只能移动当前实训项目中的实训模块。' }
  const targetSlot = moduleSlots.find((entry) => entry.id === targetSlotId)
  if (!targetSlot) return { ok: false, message: '目标位置不是有效的模块挂箱位。' }
  if (!moduleSlotFitsAsset(moving.assetId, targetSlot.id)) {
    return { ok: false, message: '该模块尺寸超出目标挂箱位限制，请拖至大挂箱位。' }
  }
  const effectiveSlot = (placement: ScenePlacement) => currentModuleSlots?.[placement.instanceId] ?? placement.slot
  const currentSlotId = effectiveSlot(moving)
  if (currentSlotId === targetSlot.id) {
    const cleaned = currentModuleSlots && Object.keys(currentModuleSlots).length ? { ...currentModuleSlots } : undefined
    return { ok: true, moduleSlots: cleaned }
  }
  const occupant = baseModules.find(
    (entry) => entry.instanceId !== instanceId && effectiveSlot(entry) === targetSlot.id,
  )
  if (occupant) {
    if (!currentSlotId || !moduleSlotFitsAsset(occupant.assetId, currentSlotId)) {
      return { ok: false, message: '无法互换：对方模块尺寸超出原挂箱位限制。' }
    }
  }
  const nextMap: Record<string, string> = { ...(currentModuleSlots ?? {}) }
  if (targetSlot.id === moving.slot) delete nextMap[instanceId]
  else nextMap[instanceId] = targetSlot.id
  if (occupant && currentSlotId) {
    if (currentSlotId === occupant.slot) delete nextMap[occupant.instanceId]
    else nextMap[occupant.instanceId] = currentSlotId
  }
  const nextOverrides = Object.keys(nextMap).length > 0 ? nextMap : undefined
  const resolved = placementsForInstruments(placed, base, nextOverrides).filter(
    (placement) => wiringAssets.find((asset) => asset.id === placement.assetId)?.kind !== 'bench',
  )
  for (let i = 0; i < resolved.length; i++) {
    const a = resolved[i]
    if (!a) continue
    const boxA = placementBounds(a).expandByScalar(-1e-6)
    for (let j = i + 1; j < resolved.length; j++) {
      const b = resolved[j]
      if (!b) continue
      if (boxA.intersectsBox(placementBounds(b))) {
        return { ok: false, message: '模块移至该挂箱位后会与已有设备或台面仪表重叠，请先移开前方仪表。' }
      }
    }
  }
  return { ok: true, moduleSlots: nextOverrides, swappedWith: occupant?.instanceId }
}

/**
 * 整体校验存档中的挂箱槽位映射（与键顺序无关）：要求所有模块最终槽位有效、不重复、满足尺寸限制且无 3D 重叠。
 */
export function validateModuleSlotsMap(
  candidateSlots: Readonly<Record<string, string>> | undefined,
  base: readonly ScenePlacement[] = fixedPlacements,
): Record<string, string> | undefined {
  if (!candidateSlots || Object.keys(candidateSlots).length === 0) return undefined
  const baseModules = base.filter(
    (placement) => wiringAssets.find((asset) => asset.id === placement.assetId)?.kind === 'module',
  )
  if (!baseModules.length) return undefined
  const usedSlots = new Set<string>()
  const normalized: Record<string, string> = {}
  for (const mod of baseModules) {
    const targetSlotId = candidateSlots[mod.instanceId] ?? mod.slot
    if (!targetSlotId || !moduleSlots.some((entry) => entry.id === targetSlotId)) return undefined
    if (usedSlots.has(targetSlotId)) return undefined
    if (!moduleSlotFitsAsset(mod.assetId, targetSlotId)) return undefined
    usedSlots.add(targetSlotId)
    if (targetSlotId !== mod.slot) normalized[mod.instanceId] = targetSlotId
  }
  const overrides = Object.keys(normalized).length > 0 ? normalized : undefined
  if (!overrides) return undefined
  const resolved = placementsForInstruments([], base, overrides).filter(
    (placement) => wiringAssets.find((asset) => asset.id === placement.assetId)?.kind !== 'bench',
  )
  for (let i = 0; i < resolved.length; i++) {
    const a = resolved[i]
    if (!a) continue
    const boxA = placementBounds(a).expandByScalar(-1e-6)
    for (let j = i + 1; j < resolved.length; j++) {
      const b = resolved[j]
      if (!b) continue
      if (boxA.intersectsBox(placementBounds(b))) return undefined
    }
  }
  return overrides
}

export type InstrumentMoveResult =
  | { ok: true; placedInstruments: PlacedInstrument[]; swappedWith?: string }
  | { ok: false; message: string }

/**
 * 校验并计算台式仪表台面换位或自由微调结果（支持空位入位、互换槽位及台面防重叠微调；所有接线保持连接）。
 */
export function resolveInstrumentMove(
  instanceId: string,
  targetSlotId: string,
  offsetXZ: readonly [number, number] | undefined,
  placed: readonly PlacedInstrument[],
  base: readonly ScenePlacement[] = fixedPlacements,
  moduleSlotOverrides?: Readonly<Record<string, string>>,
): InstrumentMoveResult {
  const moving = placed.find((entry) => entry.instanceId === instanceId)
  if (!moving) return { ok: false, message: '只能移动台面上的台式仪表。' }
  const movingAsset = wiringAssets.find((entry) => entry.id === moving.instrumentId)
  const targetSlot = desktopSlots.find((entry) => entry.id === targetSlotId)
  if (movingAsset?.mounting !== 'desktop' || !targetSlot) {
    return { ok: false, message: '目标位置不是有效的台面安装位。' }
  }
  if (targetSlot.dimensionsMm?.some((limit, axis) => (movingAsset.dimensionsMm[axis] ?? 0) > limit)) {
    return { ok: false, message: '仪表尺寸超过该安装位的限制。' }
  }
  const normalizedOffset = normalizeOffsetXZ(offsetXZ)
  const occupant = placed.find((entry) => entry.instanceId !== instanceId && entry.slot === targetSlot.id)
  if (occupant && normalizedOffset) {
    return { ok: false, message: '该安装位已有其他仪表，请直接拖至其位置互换或放到空闲区域。' }
  }
  if (occupant) {
    const occupantAsset = wiringAssets.find((entry) => entry.id === occupant.instrumentId)
    const sourceSlot = desktopSlots.find((entry) => entry.id === moving.slot)
    if (!occupantAsset || !sourceSlot) {
      return { ok: false, message: '无法与目标安装位的仪表互换位置。' }
    }
    if (sourceSlot.dimensionsMm?.some((limit, axis) => (occupantAsset.dimensionsMm[axis] ?? 0) > limit)) {
      return { ok: false, message: '无法互换：对方仪表尺寸超过原安装位限制。' }
    }
  }
  const nextPlaced = placed.map((item) => {
    if (item.instanceId === instanceId) {
      const updated: PlacedInstrument = { ...item, slot: targetSlot.id }
      if (normalizedOffset) updated.offsetXZ = normalizedOffset
      else delete updated.offsetXZ
      return updated
    }
    if (occupant && item.instanceId === occupant.instanceId) {
      const swapped: PlacedInstrument = { ...item, slot: moving.slot }
      delete swapped.offsetXZ
      return swapped
    }
    return item
  })
  const allPlacements = placementsForInstruments(nextPlaced, base, moduleSlotOverrides).filter(
    (placement) => wiringAssets.find((asset) => asset.id === placement.assetId)?.kind !== 'bench',
  )
  const changedIds = new Set([instanceId, ...(occupant ? [occupant.instanceId] : [])])
  for (const placement of allPlacements) {
    if (!changedIds.has(placement.instanceId)) continue
    const bounds = placementBounds(placement)
    if (!withinWorkSurface(bounds)) {
      return { ok: false, message: '目标位置超出台面边界，请在台面范围内调整。' }
    }
    const shrunk = bounds.clone().expandByScalar(-1e-6)
    if (
      allPlacements.some(
        (other) => other.instanceId !== placement.instanceId && shrunk.intersectsBox(placementBounds(other)),
      )
    ) {
      return { ok: false, message: '仪表会与其他设备重叠，请选择空闲位置。' }
    }
  }
  return { ok: true, placedInstruments: nextPlaced, swappedWith: occupant?.instanceId }
}

const SLOT_DISPLAY_NAMES: Record<string, string> = {
  SLOT_DESK_1: '台面左位',
  SLOT_DESK_2: '台面中位',
  SLOT_DESK_3: '台面右中位',
  SLOT_DESK_4: '台面右位',
  SLOT_SCOPE: '示波器位',
  SLOT_BOX_L1: '挂箱左大位',
  SLOT_BOX_L2: '挂箱右大位',
  SLOT_BOX_S1: '挂箱右中位',
  SLOT_BOX_S2: '挂箱最右位',
}

/** 将台面安装位 ID 转为可读中文名（T1.9A，技术设计 §11）。 */
export function slotDisplayName(slotId: string): string {
  return SLOT_DISPLAY_NAMES[slotId] ?? slotId
}

/** 为指定台式仪表寻找第一个空闲且通过边界/碰撞校验的台面安装位（示波器优先示波器位）。 */
export function findAvailableDesktopSlot(
  instrumentId: string,
  placed: readonly PlacedInstrument[],
  base: readonly ScenePlacement[] = fixedPlacements,
): string | null {
  const ordered =
    instrumentId === 'ins-oscilloscope'
      ? [...desktopSlots].sort((a, b) => (a.id === 'SLOT_SCOPE' ? -1 : b.id === 'SLOT_SCOPE' ? 1 : 0))
      : desktopSlots
  for (const slot of ordered) {
    const candidate: PlacedInstrument = {
      instanceId: `__probe_${slot.id}`,
      instrumentId,
      slot: slot.id,
      settings: {},
    }
    if (instrumentPlacementProblem(candidate, placed, base) === null) return slot.id
  }
  return null
}

export function jackName(ref: string, jacks: readonly WiringJack[] = wiringJacks): string {
  const jack = jacks.find((entry) => entry.ref === ref)
  return jack ? `${jack.deviceName} / ${jack.label} (${jack.id})` : ref
}
