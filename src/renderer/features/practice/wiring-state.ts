import { useMemo } from 'react'
import { useStore } from 'zustand'
import { JackRef } from '../../../shared/schema/common'
import type { Project } from '../../../shared/schema/project'
import type { SaveFile } from '../../../shared/schema/save'
import { type CircuitEditorState, type CircuitSceneContext, createCircuitStore } from '../../stores/circuit'
import { instrumentCatalog, moduleCatalog } from './practice-content'
import {
  desktopSlots,
  findAvailableDesktopSlot as findDesktopSlot,
  fixedPlacements,
  initialInstruments,
  instrumentPlacementProblem,
  jacksForPlacements,
  jackName as nameOfJack,
  placementSignature,
  placementsForInstruments,
  placementsForProject,
  previewInstruments,
  resolveInstrumentMove,
  resolveModuleSlotMove,
  type ScenePlacement,
  validateModuleSlotsMap,
  wiringAssets,
} from './wiring-context'

export {
  desktopSlots,
  moduleSlotFitsAsset,
  moduleSlots,
  resolveInstrumentMove,
  resolveModuleSlotMove,
  slotDisplayName,
  type WiringJack,
  wiringJacks,
  wiringScene,
} from './wiring-context'

function sceneContext(placements: readonly ScenePlacement[]): CircuitSceneContext {
  const controlValues: Record<string, number> = {}
  for (const placement of placements) {
    if (!wiringAssets.some((asset) => asset.id === placement.assetId && asset.kind === 'module')) continue
    const module = moduleCatalog.find((entry) => entry.id === placement.assetId)
    if (!module) throw new Error(`实训模块配置不可用：${placement.assetId}。`)
    for (const control of module.controls) controlValues[`${placement.instanceId}.${control.id}`] = control.default
  }
  return {
    jackRefs: jacksForPlacements(placements).map((jack) => JackRef.parse(jack.ref)),
    reservedInstanceIds: placements.map((placement) => placement.instanceId),
    controlValues,
  }
}

let activeProject: Project | undefined
let activeBasePlacements = fixedPlacements
const initialContext = sceneContext(activeBasePlacements)
export const circuitStore = createCircuitStore(
  initialContext.jackRefs,
  {
    placedInstruments: initialInstruments,
    controlValues: initialContext.controlValues,
  },
  {
    instruments: instrumentCatalog
      .filter((instrument) => instrument.mounting === 'desktop')
      .map((instrument) => ({
        instrumentId: instrument.id,
        jacks: instrument.jacks.map((jack) => jack.id),
        slots: desktopSlots.map((slot) => slot.id),
      })),
    reservedInstanceIds: initialContext.reservedInstanceIds,
    placementProblem: (instrument, placed, moduleSlotOverrides) =>
      instrumentPlacementProblem(instrument, placed, activeBasePlacements, moduleSlotOverrides),
    resolveModuleSlotMove: (instanceId, targetSlot, currentModuleSlots, placed) =>
      resolveModuleSlotMove(instanceId, targetSlot, activeBasePlacements, currentModuleSlots, placed),
    validateModuleSlots: (candidateSlots) => validateModuleSlotsMap(candidateSlots, activeBasePlacements),
    resolveInstrumentMove: (instanceId, targetSlot, offsetXZ, placed, moduleSlotOverrides) =>
      resolveInstrumentMove(instanceId, targetSlot, offsetXZ, placed, activeBasePlacements, moduleSlotOverrides),
  },
)

let activePlacements = fixedPlacements
let activePlacementKey = ''
function cachedPlacements(
  instruments: CircuitEditorState['placedInstruments'],
  moduleSlotOverrides?: CircuitEditorState['moduleSlots'],
) {
  const key = JSON.stringify([
    placementSignature(activeBasePlacements),
    instruments
      .slice()
      .sort((a, b) => a.instanceId.localeCompare(b.instanceId))
      .map(({ instanceId, instrumentId, slot, offsetXZ }) => [instanceId, instrumentId, slot, offsetXZ ?? null]),
    moduleSlotOverrides ? Object.entries(moduleSlotOverrides).sort(([a], [b]) => a.localeCompare(b)) : null,
  ])
  if (key !== activePlacementKey) {
    activePlacementKey = key
    activePlacements = placementsForInstruments(instruments, activeBasePlacements, moduleSlotOverrides)
  }
  return activePlacements
}

/** Project configuration is separate from the circuit's undoable learner edits. */
export function activateProject(project?: Project): boolean {
  if (project === activeProject) return false
  const placements = placementsForProject(project)
  const context = sceneContext(placements)
  activeProject = project
  activeBasePlacements = placements
  circuitStore.getState().resetScene(context)
  return true
}

export function resetProject(): void {
  circuitStore.getState().resetScene(sceneContext(activeBasePlacements))
}

export function restoreProjectCircuit(save: SaveFile): boolean {
  const defaults = sceneContext(activeBasePlacements).controlValues ?? {}
  return circuitStore.getState().restoreState(save.circuit, defaults)
}

export function getActiveProject(): Project | undefined {
  return activeProject
}

export function getActiveBasePlacements(): readonly ScenePlacement[] {
  return activeBasePlacements
}

export function getActivePlacements() {
  const state = circuitStore.getState()
  return cachedPlacements(state.placedInstruments, state.moduleSlots)
}

export function nextInstrumentInstanceId(instrumentId: string): string {
  const preview = previewInstruments.find((instrument) => instrument.instrumentId === instrumentId)
  const prefix = preview?.instanceId.replace(/\d+$/, '') ?? instrumentId
  const history = circuitStore.temporal.getState()
  const used = new Set([
    ...getActivePlacements().map((placement) => placement.instanceId),
    ...[circuitStore.getState(), ...history.pastStates, ...history.futureStates].flatMap((state) =>
      (state.placedInstruments ?? []).map((instrument) => instrument.instanceId),
    ),
  ])
  let index = 1
  while (used.has(`${prefix}${index}`)) index++
  return `${prefix}${index}`
}

/** 一键放置台式仪表到首个空闲台面安装位（T1.9A，不自动接线）。 */
export function placeInstrumentInFirstSlot(instrumentId: string): boolean {
  const state = circuitStore.getState()
  if (state.powered) {
    return state.placeInstrument({
      instanceId: nextInstrumentInstanceId(instrumentId),
      instrumentId,
      slot: desktopSlots[0]?.id ?? 'SLOT_DESK_1',
      settings: {},
    })
  }
  const slot = findDesktopSlot(instrumentId, state.placedInstruments, activeBasePlacements)
  if (!slot) {
    circuitStore.setState({ notice: '当前没有适合该仪表的空闲台面安装位，请先移除已有台式仪表。' })
    return false
  }
  return state.placeInstrument({
    instanceId: nextInstrumentInstanceId(instrumentId),
    instrumentId,
    slot,
    settings: {},
  })
}

export function getWiringJacks() {
  return jacksForPlacements(getActivePlacements())
}

export function jackName(ref: string): string {
  return nameOfJack(ref, getWiringJacks())
}

export function useCircuit<T>(selector: (state: CircuitEditorState) => T): T {
  return useStore(circuitStore, selector)
}

export function useActivePlacements() {
  return useCircuit((state) => cachedPlacements(state.placedInstruments, state.moduleSlots))
}

export function useWiringJacks() {
  const placements = useActivePlacements()
  return useMemo(() => jacksForPlacements(placements), [placements])
}

export function useHistorySize() {
  const undoCount = useStore(circuitStore.temporal, (state) => state.pastStates.length)
  const redoCount = useStore(circuitStore.temporal, (state) => state.futureStates.length)
  return { undoCount, redoCount }
}
