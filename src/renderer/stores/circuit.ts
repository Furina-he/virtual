import { temporal } from 'zundo'
import { createStore } from 'zustand/vanilla'
import { CircuitState, PlacedInstrument, Wire, WireColor } from '../../shared/schema/circuit.ts'
import { InstanceId, JackRef } from '../../shared/schema/common.ts'

export const DEFAULT_WIRE_SLACK = 0.12
export const POWERED_WIRING_NOTICE = '当前已上电，请先断电再修改接线。'
export const POWERED_INSTRUMENT_NOTICE = '当前已上电，请先断电再放置或移除仪表。'
export const SIGNAL_WIRE_CYCLE: readonly WireColor[] = ['blue', 'yellow', 'green']

function classifyJackPolarity(ref: string): 'ground' | 'positive' | 'signal' {
  const jackId = (ref.includes('.') ? ref.slice(ref.indexOf('.') + 1) : ref).toUpperCase()
  if (
    /(^|_)(GND\d*|COM\d*|NEG\d*|AGND|DGND|PGND|CH\d+N|V\d+N|ISN|U\d+N|N)($|_)/.test(jackId) ||
    jackId.endsWith('_N') ||
    jackId.endsWith('-') ||
    jackId.endsWith('−')
  ) {
    return 'ground'
  }
  if (
    /(^|_)(VCC\d*|VDD\d*|POS\d*|CH\d+P|V\d+P|ISP|U\d+P)($|_)/.test(jackId) ||
    jackId.endsWith('_P') ||
    jackId.endsWith('+')
  ) {
    return 'positive'
  }
  return 'signal'
}

/** 可选极性自动配色推断（T1.9A，技术设计 §11）：地/负端黑线、电源/正端红线、其余测量与信号线轮换蓝/黄/绿。 */
export function inferPolarityWireColor(a: string, b?: string, signalCount = 0): WireColor {
  const pa = classifyJackPolarity(a)
  const pb = b ? classifyJackPolarity(b) : 'signal'
  if (pa === 'ground' || pb === 'ground') return 'black'
  if (pa === 'positive' || pb === 'positive') return 'red'
  const index = Math.abs(Math.trunc(signalCount)) % SIGNAL_WIRE_CYCLE.length
  return SIGNAL_WIRE_CYCLE[index] ?? 'blue'
}

export type PendingRewire = {
  wireId: string
  end: 'a' | 'b'
  /** 保持固定不动的那一端插孔 */
  fixedJack: string
  /** 被拔起的原插孔 */
  originalJack: string
}

export type WirePatch = Partial<Pick<Wire, 'color' | 'label' | 'slack' | 'bendOffset'>>
export type CircuitHistoryState = Pick<CircuitState, 'wires' | 'placedInstruments' | 'controlValues' | 'moduleSlots'>
export type InstrumentPlacement = CircuitState['placedInstruments'][number]
export type CircuitPlacementDefinition = {
  instrumentId: string
  jacks: readonly string[]
  slots: readonly string[]
}
export type ModuleSlotMoveCheck =
  | { ok: true; moduleSlots?: Record<string, string>; swappedWith?: string }
  | { ok: false; message: string }
export type InstrumentMoveCheck =
  | { ok: true; placedInstruments: InstrumentPlacement[]; swappedWith?: string }
  | { ok: false; message: string }
export type CircuitStoreOptions = {
  instruments?: readonly CircuitPlacementDefinition[]
  reservedInstanceIds?: readonly string[]
  placementProblem?: (
    instrument: InstrumentPlacement,
    placed: readonly InstrumentPlacement[],
    moduleSlots?: Readonly<Record<string, string>>,
  ) => string | null
  resolveModuleSlotMove?: (
    instanceId: string,
    targetSlot: string,
    currentModuleSlots?: Readonly<Record<string, string>>,
    placed?: readonly InstrumentPlacement[],
  ) => ModuleSlotMoveCheck
  validateModuleSlots?: (candidateSlots: Readonly<Record<string, string>>) => Record<string, string> | undefined
  resolveInstrumentMove?: (
    instanceId: string,
    targetSlot: string,
    offsetXZ: readonly [number, number] | undefined,
    placed: readonly InstrumentPlacement[],
    moduleSlots?: Readonly<Record<string, string>>,
  ) => InstrumentMoveCheck
}
export type CircuitSceneContext = {
  jackRefs: readonly string[]
  reservedInstanceIds?: readonly string[]
  controlValues?: Record<string, number>
}
export type CircuitEditorState = CircuitState & {
  selectedWireId: string | null
  wireColor: WireColor
  autoWireColor: boolean
  manualColorOverride: boolean
  pendingJack: string | null
  pendingRewire: PendingRewire | null
  notice: string | null
  addWire: (a: string, b: string, color?: WireColor, slack?: number) => boolean
  deleteWire: (id: string) => boolean
  clearWires: () => boolean
  updateWire: (id: string, patch: WirePatch) => boolean
  rewireEndpoint: (wireId: string, end: 'a' | 'b', nextJack: string) => boolean
  startRewire: (wireId: string, end: 'a' | 'b') => boolean
  selectWire: (id: string | null) => boolean
  setWireColor: (color: WireColor) => boolean
  setAutoWireColor: (enabled: boolean) => void
  setPendingJack: (ref: string | null) => boolean
  completeConnection: (targetRef: string, options?: { keepSource?: boolean }) => boolean
  cancelConnection: () => boolean
  togglePower: () => boolean
  placeInstrument: (instrument: InstrumentPlacement) => boolean
  removeInstrument: (instanceId: string) => boolean
  moveModuleSlot: (instanceId: string, targetSlot: string) => boolean
  moveInstrument: (instanceId: string, targetSlot: string, offsetXZ?: [number, number]) => boolean
  setInstrumentSettings: (instanceId: string, patch: Record<string, unknown>) => boolean
  setControlValue: (id: string, value: number) => boolean
  setControlValues: (patch: Record<string, number>) => boolean
  resetScene: (scene: CircuitSceneContext) => void
  restoreState: (snapshot: Omit<CircuitState, 'powered'>, defaultControls?: Record<string, number>) => boolean
  undo: () => boolean
  redo: () => boolean
}

function sameEndpoints(wire: Wire, a: string, b: string): boolean {
  return (wire.a === a && wire.b === b) || (wire.a === b && wire.b === a)
}

function sameModuleSlots(a?: Readonly<Record<string, string>>, b?: Readonly<Record<string, string>>): boolean {
  const entriesA = a ? Object.entries(a) : []
  const entriesB = b ? Object.entries(b) : []
  if (entriesA.length !== entriesB.length) return false
  return entriesA.every(([key, value]) => b?.[key] === value)
}

function samePlacedLayout(a: readonly InstrumentPlacement[], b: readonly InstrumentPlacement[]): boolean {
  if (a.length !== b.length) return false
  return a.every((item, index) => {
    const other = b[index]
    if (!other) return false
    const sameOffset =
      (item.offsetXZ === undefined && other.offsetXZ === undefined) ||
      (item.offsetXZ !== undefined &&
        other.offsetXZ !== undefined &&
        item.offsetXZ[0] === other.offsetXZ[0] &&
        item.offsetXZ[1] === other.offsetXZ[1])
    return item.instanceId === other.instanceId && item.slot === other.slot && sameOffset
  })
}

function historyState(state: CircuitEditorState): CircuitHistoryState {
  return {
    wires: state.wires,
    placedInstruments: state.placedInstruments,
    controlValues: state.controlValues,
    moduleSlots: state.moduleSlots,
  }
}

export function createCircuitStore(
  jackRefs: readonly string[],
  initial?: Partial<CircuitState>,
  options: CircuitStoreOptions = {},
) {
  const fixedJacks = new Set(jackRefs.map((ref) => JackRef.parse(ref)))
  const definitions = new Map(options.instruments?.map((instrument) => [instrument.instrumentId, instrument]))
  const reservedIds = new Set([...jackRefs.map((ref) => ref.split('.')[0]), ...(options.reservedInstanceIds ?? [])])
  const initialState = CircuitState.parse(
    structuredClone({ wires: [], placedInstruments: [], controlValues: {}, powered: false, ...initial }),
  )
  // Derive endpoints from the current history snapshot, never a mutable registration cache.
  function knownJacks(state: Pick<CircuitState, 'placedInstruments'>): Set<string> {
    const refs = new Set(fixedJacks)
    for (const instrument of state.placedInstruments) {
      for (const id of definitions.get(instrument.instrumentId)?.jacks ?? []) {
        refs.add(JackRef.parse(`${instrument.instanceId}.${id}`))
      }
    }
    return refs
  }
  const initialJacks = knownJacks(initialState)
  for (const [index, wire] of initialState.wires.entries()) {
    if (!initialJacks.has(wire.a) || !initialJacks.has(wire.b)) {
      throw new Error(`Initial wire ${wire.id} refers to an unknown jack`)
    }
    if (
      initialState.wires.slice(0, index).some((other) => other.id === wire.id || sameEndpoints(other, wire.a, wire.b))
    ) {
      throw new Error(`Initial wire ${wire.id} duplicates a wire id or endpoint pair`)
    }
  }

  function reject(notice: string): false {
    store.setState({ notice })
    return false
  }

  function editable(): boolean {
    return !store.getState().powered || reject(POWERED_WIRING_NOTICE)
  }

  function instrumentEditable(): boolean {
    return !store.getState().powered || reject(POWERED_INSTRUMENT_NOTICE)
  }

  function validSettings(settings: Record<string, unknown>): boolean {
    return Object.values(settings).every(
      (value) =>
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value)),
    )
  }

  function setControlValues(patch: Record<string, number>): boolean {
    if (Object.entries(patch).some(([id, value]) => !id || !Number.isFinite(value))) {
      return reject('仪表设置无效，请输入有限数值。')
    }
    const state = store.getState()
    if (Object.entries(patch).every(([id, value]) => state.controlValues[id] === value)) return false
    store.setState({ controlValues: { ...state.controlValues, ...patch }, pendingJack: null, notice: null })
    return true
  }

  function resetScene(scene: CircuitSceneContext): void {
    const jacks = new Set(scene.jackRefs.map((ref) => JackRef.parse(ref)))
    const reserved = new Set([
      ...scene.jackRefs.map((ref) => ref.split('.')[0]),
      ...(scene.reservedInstanceIds ?? []).map((id) => InstanceId.parse(id)),
    ])
    const next = CircuitState.parse({
      wires: [],
      placedInstruments: [],
      controlValues: structuredClone(scene.controlValues ?? {}),
      powered: false,
    })
    // Scene context is not an undo step; old snapshots must never revive its endpoints.
    const history = store.temporal.getState()
    const wasTracking = history.isTracking
    history.pause()
    history.clear()
    try {
      fixedJacks.clear()
      for (const ref of jacks) fixedJacks.add(ref)
      reservedIds.clear()
      for (const id of reserved) if (id) reservedIds.add(id)
      store.setState({
        ...next,
        moduleSlots: undefined,
        activeFault: undefined,
        selectedWireId: null,
        wireColor: 'red',
        autoWireColor: true,
        manualColorOverride: false,
        pendingJack: null,
        pendingRewire: null,
        notice: null,
      })
    } finally {
      if (wasTracking) history.resume()
    }
  }

  function restoreState(
    snapshot: Omit<CircuitState, 'powered'>,
    defaultControls: Record<string, number> = {},
  ): boolean {
    const parsed = CircuitState.safeParse(
      structuredClone({
        ...snapshot,
        powered: false,
      }),
    )
    if (!parsed.success) return reject('存档电路数据无效，无法恢复。')
    let validModuleSlots: Record<string, string> | undefined
    if (parsed.data.moduleSlots && Object.keys(parsed.data.moduleSlots).length > 0) {
      if (options.validateModuleSlots) {
        validModuleSlots = options.validateModuleSlots(parsed.data.moduleSlots)
      } else if (options.resolveModuleSlotMove) {
        let currentSlots: Record<string, string> | undefined
        for (const [instanceId, targetSlot] of Object.entries(parsed.data.moduleSlots)) {
          const moved = options.resolveModuleSlotMove(instanceId, targetSlot, currentSlots)
          if (moved.ok) currentSlots = moved.moduleSlots
        }
        validModuleSlots = currentSlots
      } else {
        validModuleSlots = { ...parsed.data.moduleSlots }
      }
    }
    const validInstruments: InstrumentPlacement[] = []
    for (const instrument of parsed.data.placedInstruments) {
      const definition = definitions.get(instrument.instrumentId)
      if (!definition?.slots.includes(instrument.slot)) continue
      if (
        reservedIds.has(instrument.instanceId) ||
        validInstruments.some((item) => item.instanceId === instrument.instanceId || item.slot === instrument.slot)
      ) {
        continue
      }
      if (!validSettings(instrument.settings)) continue
      const problem = options.placementProblem?.(instrument, validInstruments, validModuleSlots)
      if (problem) continue
      validInstruments.push(instrument)
    }
    const refs = knownJacks({ placedInstruments: validInstruments })
    const validWires: Wire[] = []
    for (const wire of parsed.data.wires) {
      if (wire.a === wire.b || !refs.has(wire.a) || !refs.has(wire.b)) continue
      if (validWires.some((other) => other.id === wire.id || sameEndpoints(other, wire.a, wire.b))) continue
      validWires.push(wire)
    }
    const mergedControls: Record<string, number> = { ...defaultControls }
    for (const [id, value] of Object.entries(parsed.data.controlValues)) {
      if (id && Number.isFinite(value)) mergedControls[id] = value
    }

    const history = store.temporal.getState()
    const wasTracking = history.isTracking
    history.pause()
    history.clear()
    try {
      store.setState({
        placedInstruments: validInstruments,
        wires: validWires,
        controlValues: mergedControls,
        moduleSlots: validModuleSlots,
        powered: false,
        activeFault: parsed.data.activeFault,
        selectedWireId: null,
        pendingJack: null,
        pendingRewire: null,
        notice: null,
      })
    } finally {
      if (wasTracking) history.resume()
    }
    return true
  }

  function moveHistory(direction: 'undo' | 'redo', steps = 1): boolean {
    if (!editable()) return false
    if (!Number.isSafeInteger(steps) || steps < 1) return false
    const history = store.temporal.getState()
    const available = direction === 'undo' ? history.pastStates.length : history.futureStates.length
    if (!available) return false
    originalHistory[direction](Math.min(available, steps))
    const state = store.getState()
    store.setState({
      selectedWireId: state.wires.some((wire) => wire.id === state.selectedWireId) ? state.selectedWireId : null,
      pendingJack: null,
      pendingRewire: null,
      notice: null,
    })
    return true
  }

  const store = createStore<CircuitEditorState>()(
    temporal(
      (set, get) => ({
        ...initialState,
        selectedWireId: null,
        wireColor: 'red',
        autoWireColor: true,
        manualColorOverride: false,
        pendingJack: null,
        pendingRewire: null,
        notice: null,
        addWire: (a, b, color, slack = DEFAULT_WIRE_SLACK) => {
          if (!editable()) return false
          const refs = knownJacks(get())
          if (!refs.has(a) || !refs.has(b)) return reject('插孔不存在，请选择台面上的插孔。')
          if (a === b) return reject('导线两端不能是同一插孔。')
          const state = get()
          if (state.wires.some((wire) => sameEndpoints(wire, a, b))) return reject('这两个插孔之间已有导线。')
          const signalCount = state.wires.filter((wire) => SIGNAL_WIRE_CYCLE.includes(wire.color)).length
          const resolvedColor =
            color ??
            (state.autoWireColor && !state.manualColorOverride
              ? inferPolarityWireColor(a, b, signalCount)
              : state.wireColor)
          const result = Wire.safeParse({ id: crypto.randomUUID(), a, b, color: resolvedColor, slack })
          if (!result.success) return reject('导线颜色或走线参数无效。')
          set({
            wires: [...state.wires, result.data],
            selectedWireId: result.data.id,
            wireColor: state.autoWireColor ? resolvedColor : state.wireColor,
            manualColorOverride: false,
            pendingJack: null,
            pendingRewire: null,
            notice: null,
          })
          return true
        },
        deleteWire: (id) => {
          if (!editable()) return false
          const state = get()
          if (!state.wires.some((wire) => wire.id === id)) return false
          set({
            wires: state.wires.filter((wire) => wire.id !== id),
            selectedWireId: state.selectedWireId === id ? null : state.selectedWireId,
            pendingJack: null,
            pendingRewire: null,
            notice: null,
          })
          return true
        },
        clearWires: () => {
          if (!editable()) return false
          if (get().wires.length === 0) return false
          set({ wires: [], selectedWireId: null, pendingJack: null, pendingRewire: null, notice: null })
          return true
        },
        updateWire: (id, patch) => {
          if (!editable()) return false
          const state = get()
          const wire = state.wires.find((entry) => entry.id === id)
          if (!wire) return reject('未找到该导线。')
          const next = { ...wire }
          if (patch.color !== undefined) next.color = patch.color
          if (patch.slack !== undefined) next.slack = patch.slack
          if (Object.hasOwn(patch, 'bendOffset')) {
            if (patch.bendOffset === undefined) delete next.bendOffset
            else next.bendOffset = patch.bendOffset
          }
          if (Object.hasOwn(patch, 'label')) {
            if (patch.label === '' || patch.label === undefined) delete next.label
            else next.label = patch.label
          }
          if (next.label !== undefined && next.label.length > 48) return reject('导线标签不能超过 48 个字符。')
          const result = Wire.safeParse(next)
          if (!result.success) return reject('导线颜色、标签或走线参数无效。')
          const sameBend =
            (next.bendOffset === undefined && wire.bendOffset === undefined) ||
            (next.bendOffset !== undefined &&
              wire.bendOffset !== undefined &&
              next.bendOffset[0] === wire.bendOffset[0] &&
              next.bendOffset[1] === wire.bendOffset[1] &&
              next.bendOffset[2] === wire.bendOffset[2])
          if (
            next.color === wire.color &&
            next.label === wire.label &&
            (next.slack ?? DEFAULT_WIRE_SLACK) === (wire.slack ?? DEFAULT_WIRE_SLACK) &&
            sameBend
          ) {
            return false
          }
          set({ wires: state.wires.map((entry) => (entry.id === id ? result.data : entry)), notice: null })
          return true
        },
        rewireEndpoint: (wireId, end, nextJack) => {
          if (!editable()) return false
          const state = get()
          const wire = state.wires.find((entry) => entry.id === wireId)
          if (!wire) return reject('未找到该导线。')
          const refs = knownJacks(state)
          if (!refs.has(nextJack)) return reject('插孔不存在，请选择台面上的插孔。')
          const fixedJack = end === 'a' ? wire.b : wire.a
          if (nextJack === fixedJack) return reject('导线两端不能是同一插孔。')
          if (nextJack === wire[end]) {
            set({ pendingJack: null, pendingRewire: null, notice: null })
            return false
          }
          const nextA = end === 'a' ? nextJack : wire.a
          const nextB = end === 'b' ? nextJack : wire.b
          if (state.wires.some((other) => other.id !== wireId && sameEndpoints(other, nextA, nextB))) {
            return reject('这两个插孔之间已有导线。')
          }
          const result = Wire.safeParse({ ...wire, a: nextA, b: nextB })
          if (!result.success) return reject('导线改接参数无效。')
          set({
            wires: state.wires.map((entry) => (entry.id === wireId ? result.data : entry)),
            selectedWireId: wireId,
            pendingJack: null,
            pendingRewire: null,
            notice: null,
          })
          return true
        },
        startRewire: (wireId, end) => {
          if (!editable()) return false
          const state = get()
          const wire = state.wires.find((entry) => entry.id === wireId)
          if (!wire) return reject('未找到该导线。')
          const fixedJack = end === 'a' ? wire.b : wire.a
          const originalJack = wire[end]
          set({
            selectedWireId: wireId,
            pendingJack: fixedJack,
            pendingRewire: { wireId, end, fixedJack, originalJack },
            notice: null,
          })
          return true
        },
        selectWire: (id) => {
          if (id !== null && !get().wires.some((wire) => wire.id === id)) return reject('未找到该导线。')
          if (get().selectedWireId === id) return false
          set({ selectedWireId: id, notice: null })
          return true
        },
        setWireColor: (color) => {
          if (!WireColor.safeParse(color).success) return reject('请选择有效的导线颜色。')
          const state = get()
          if (state.wireColor === color && (!state.autoWireColor || state.manualColorOverride)) return false
          set({ wireColor: color, manualColorOverride: state.autoWireColor, notice: null })
          return true
        },
        setAutoWireColor: (enabled) => {
          set({ autoWireColor: enabled, manualColorOverride: false })
        },
        setPendingJack: (ref) => {
          if (ref !== null) {
            if (!editable()) return false
            if (!knownJacks(get()).has(ref)) return reject('插孔不存在，请选择台面上的插孔。')
          }
          const state = get()
          if (state.pendingJack === ref && state.pendingRewire === null) return false
          const signalCount = state.wires.filter((wire) => SIGNAL_WIRE_CYCLE.includes(wire.color)).length
          const nextColor =
            ref !== null && state.autoWireColor && !state.manualColorOverride
              ? inferPolarityWireColor(ref, undefined, signalCount)
              : state.wireColor
          set({ pendingJack: ref, pendingRewire: null, wireColor: nextColor, notice: null })
          return true
        },
        completeConnection: (targetRef, options) => {
          const state = get()
          if (state.pendingRewire) {
            if (targetRef === state.pendingRewire.fixedJack) {
              return state.cancelConnection()
            }
            return state.rewireEndpoint(state.pendingRewire.wireId, state.pendingRewire.end, targetRef)
          }
          const source = state.pendingJack
          if (!source) return false
          if (source === targetRef) return reject('导线两端不能是同一插孔。')
          const ok = state.addWire(source, targetRef)
          if (ok && options?.keepSource) {
            const after = get()
            const signalCount = after.wires.filter((wire) => SIGNAL_WIRE_CYCLE.includes(wire.color)).length
            const nextColor =
              after.autoWireColor && !after.manualColorOverride
                ? inferPolarityWireColor(source, undefined, signalCount)
                : after.wireColor
            set({ pendingJack: source, pendingRewire: null, wireColor: nextColor })
          }
          return ok
        },
        cancelConnection: () => {
          const state = get()
          if (state.pendingJack === null && state.pendingRewire === null) return false
          set({ pendingJack: null, pendingRewire: null, notice: null })
          return true
        },
        togglePower: () => {
          set({ powered: !get().powered, pendingJack: null, pendingRewire: null, notice: null })
          return true
        },
        placeInstrument: (instrument) => {
          if (!instrumentEditable()) return false
          const result = PlacedInstrument.safeParse(instrument)
          if (!result.success || !validSettings(result.data.settings)) return reject('仪表放置参数无效。')
          const next = result.data
          const definition = definitions.get(next.instrumentId)
          if (!definition) return reject('该仪表尚无可用配置，不能从仪表柜放置。')
          if (!definition.slots.includes(next.slot)) return reject('该安装位不能放置这台仪表。')
          const state = get()
          if (
            reservedIds.has(next.instanceId) ||
            state.placedInstruments.some((item) => item.instanceId === next.instanceId)
          ) {
            return reject('仪表实例编号已占用。')
          }
          if (state.placedInstruments.some((item) => item.slot === next.slot)) return reject('该安装位已有仪表。')
          const problem = options.placementProblem?.(next, state.placedInstruments, state.moduleSlots)
          if (problem) return reject(problem)
          set({
            placedInstruments: [...state.placedInstruments, next],
            pendingJack: null,
            pendingRewire: null,
            notice: null,
          })
          return true
        },
        removeInstrument: (instanceId) => {
          if (!instrumentEditable()) return false
          const state = get()
          if (!state.placedInstruments.some((item) => item.instanceId === instanceId))
            return reject('只能移除台面上的台式仪表。')
          const prefix = `${instanceId}.`
          const wires = state.wires.filter((wire) => !wire.a.startsWith(prefix) && !wire.b.startsWith(prefix))
          set({
            placedInstruments: state.placedInstruments.filter((item) => item.instanceId !== instanceId),
            wires,
            selectedWireId: wires.some((wire) => wire.id === state.selectedWireId) ? state.selectedWireId : null,
            pendingJack: null,
            pendingRewire: null,
            notice: null,
          })
          return true
        },
        moveModuleSlot: (instanceId, targetSlot) => {
          if (!instrumentEditable()) return false
          if (!/^SLOT_[A-Z0-9_]+$/.test(targetSlot)) return reject('目标位置不是有效的模块挂箱位。')
          const state = get()
          let nextSlots: Record<string, string> | undefined
          if (options.resolveModuleSlotMove) {
            const resolved = options.resolveModuleSlotMove(
              instanceId,
              targetSlot,
              state.moduleSlots,
              state.placedInstruments,
            )
            if (!resolved.ok) return reject(resolved.message)
            nextSlots = resolved.moduleSlots
          } else {
            if (!reservedIds.has(instanceId)) return reject('只能移动当前实训项目中的实训模块。')
            nextSlots = { ...(state.moduleSlots ?? {}), [instanceId]: targetSlot }
          }
          if (sameModuleSlots(state.moduleSlots, nextSlots)) return false
          set({
            moduleSlots: nextSlots,
            pendingJack: null,
            pendingRewire: null,
            notice: null,
          })
          return true
        },
        moveInstrument: (instanceId, targetSlot, offsetXZ) => {
          if (!instrumentEditable()) return false
          if (!/^SLOT_[A-Z0-9_]+$/.test(targetSlot)) return reject('目标位置不是有效的台面安装位。')
          const state = get()
          const current = state.placedInstruments.find((item) => item.instanceId === instanceId)
          if (!current) return reject('只能移动台面上的台式仪表。')
          const definition = definitions.get(current.instrumentId)
          if (definition && !definition.slots.includes(targetSlot)) return reject('该安装位不能放置这台仪表。')
          let nextPlaced: InstrumentPlacement[]
          if (options.resolveInstrumentMove) {
            const resolved = options.resolveInstrumentMove(
              instanceId,
              targetSlot,
              offsetXZ,
              state.placedInstruments,
              state.moduleSlots,
            )
            if (!resolved.ok) return reject(resolved.message)
            nextPlaced = resolved.placedInstruments
          } else {
            const occupant = state.placedInstruments.find(
              (item) => item.instanceId !== instanceId && item.slot === targetSlot,
            )
            if (occupant && offsetXZ) return reject('该安装位已有其他仪表，请直接拖至其位置互换或放到空闲区域。')
            nextPlaced = state.placedInstruments.map((item) => {
              if (item.instanceId === instanceId) {
                const updated: InstrumentPlacement = { ...item, slot: targetSlot }
                if (offsetXZ) updated.offsetXZ = offsetXZ
                else delete updated.offsetXZ
                return updated
              }
              if (occupant && item.instanceId === occupant.instanceId) {
                const swapped: InstrumentPlacement = { ...item, slot: current.slot }
                delete swapped.offsetXZ
                return swapped
              }
              return item
            })
          }
          if (!nextPlaced.every((entry) => PlacedInstrument.safeParse(entry).success)) {
            return reject('仪表移动参数无效。')
          }
          if (samePlacedLayout(state.placedInstruments, nextPlaced)) return false
          set({
            placedInstruments: nextPlaced,
            pendingJack: null,
            pendingRewire: null,
            notice: null,
          })
          return true
        },
        setInstrumentSettings: (instanceId, patch) => {
          if (!validSettings(patch)) return reject('仪表设置无效，请检查档位和参数。')
          const state = get()
          const instrument = state.placedInstruments.find((item) => item.instanceId === instanceId)
          if (!instrument) return reject('仪表尚未放置到台面。')
          if (Object.entries(patch).every(([id, value]) => instrument.settings[id] === value)) return false
          set({
            placedInstruments: state.placedInstruments.map((item) =>
              item === instrument ? { ...item, settings: { ...item.settings, ...patch } } : item,
            ),
            pendingJack: null,
            pendingRewire: null,
            notice: null,
          })
          return true
        },
        setControlValue: (id, value) => setControlValues({ [id]: value }),
        setControlValues,
        resetScene,
        restoreState,
        undo: () => moveHistory('undo'),
        redo: () => moveHistory('redo'),
      }),
      {
        partialize: historyState,
        equality: (a, b) =>
          a.wires === b.wires &&
          a.placedInstruments === b.placedInstruments &&
          a.controlValues === b.controlValues &&
          a.moduleSlots === b.moduleSlots,
        limit: 100,
      },
    ),
  )
  const originalHistory = { undo: store.temporal.getState().undo, redo: store.temporal.getState().redo }
  // The exposed temporal controls use the same power guard as toolbar and keyboard actions.
  store.temporal.setState({
    undo: (steps) => {
      moveHistory('undo', steps)
    },
    redo: (steps) => {
      moveHistory('redo', steps)
    },
  })
  return store
}

export type CircuitStore = ReturnType<typeof createCircuitStore>
