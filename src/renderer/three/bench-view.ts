import type { EndpointBadge, GuideLinkKind, HighlightSpec, ProbeGuidePair } from '@domain/task'
import type { WiringIssue } from '@domain/wiring-check'
import { create } from 'zustand'
import type { CameraPreset } from './asset-catalog'
import type { PlacedJackLabel } from './jack-label-layout'

/** 预设视角或某台设备的正对特写（技术设计 §10.3）。 */
export type ViewPreset = CameraPreset | `focus:${string}`

export interface HighlightedDiagnosticLink {
  kind?: GuideLinkKind
  jacks: readonly string[]
  /** 仅主电路导线引导（kind === 'wire'）使用；测点与拆除项严禁填此字段。 */
  guidePair?: readonly [string, string]
  /** 精确待拆导线 ID（存在时 3D 优先标红这些导线）。 */
  wireIds?: readonly string[]
  /** 双阶段测点引导：推荐仪表已在台面上时，从仪表端子到被测点的独立接表点线。 */
  probeGuides?: readonly ProbeGuidePair[]
  /** 3D 插孔旁语义极性/拆除标牌。 */
  endpointBadges?: readonly EndpointBadge[]
  instrumentId?: string
  instrumentInstanceId?: string
  /** 过程提示类高亮在自主模式下会被严格屏蔽，仅安全告警允许。 */
  source?: 'diagnostic' | 'step' | 'danger'
}

interface BenchViewState {
  preset: ViewPreset | null
  /** Bumped on every request so re-selecting the current preset still moves the camera. */
  request: number
  hoveredJack: string | null
  hoveredWire: string | null
  hoveredControl: string | null
  /** Close-up only: jacks near the pointer that show a small screen label (技术设计 §10.3). */
  nearbyJacks: readonly string[]
  /** Close-up persistent anti-overlap jack labels for the focused device (T1.9B). */
  persistentLabels: readonly PlacedJackLabel[]
  /** Right-click on a wire, in client px. */
  wireMenu: { id: string; x: number; y: number } | null
  /** In-place Popover for clicking a 3D instrument knob (T1.9B, eliminates wheel-zoom conflict). */
  activeKnobPopover: { instanceId: string; anchorName: string; controlKey: string; x: number; y: number } | null
  /** Dashed reference cords for the current step (PRD WIR-08). */
  showGuide: boolean
  /** Translucent non-active cords to uncover silkscreen and lower jacks (T1.9A). */
  wireXRay: boolean
  /** Persistent anti-overlap jack labels in device close-up (T1.9B). */
  showJackLabels: boolean
  /** Alt held for temporary wire X-Ray and plug-end replugging (T1.9A). */
  altHeld: boolean
  /** Manual expand/collapse override for QuickTargetWiringDock during the active pendingJack; null follows Settings. */
  quickTargetDockManualOpen: boolean | null
  /** True while left-dragging a cord directly on the 3D canvas to suppress mid-drag dock popout. */
  isDraggingWire: boolean
  /** Live preview offset while dragging a selected wire's midpoint handle; committed on pointerup. */
  wireBendDraft: { wireId: string; offset: [number, number, number] } | null
  /** Layout arrangement mode: drag modules between rack slots and desktop instruments across worktop (T3.5-UX). */
  arrangeLayout: boolean
  /** Currently dragged device during layout arrangement mode; updates only on drag start/end or slot hover change. */
  draggingLayoutDevice: {
    instanceId: string
    kind: 'module' | 'instrument'
    assetId: string
    hoveredSlotId: string | null
    valid: boolean
    swapTarget: string | null
  } | null
  /** Structured wiring check issues for right-panel locatable diagnostic list (T1.9B). */
  diagnosticIssues: readonly WiringIssue[]
  /** Matches circuitStore.notice when structured diagnosticIssues are the latest message. */
  diagnosticNotice: string | null
  /** Single hovered/located diagnostic or step endpoint pair highlighted in 3D (T1.9B). */
  highlightedLink: HighlightedDiagnosticLink | null
  /** Jack currently pulsing after clicking [定位] (T1.9B). */
  pulsingJack: string | null
  /** Desktop instrument template ID highlighted in the right cabinet when user locates a missing instrument. */
  highlightedCabinetInstrumentId: string | null
  setPreset: (preset: ViewPreset | null) => void
  focus: (instanceId: string) => void
  /** Esc: leave a device close-up for the work view. Returns false when nothing changed. */
  leaveFocus: () => boolean
  setHover: (patch: Partial<Pick<BenchViewState, 'hoveredJack' | 'hoveredWire' | 'hoveredControl'>>) => void
  setNearbyJacks: (ids: readonly string[]) => void
  setPersistentLabels: (labels: readonly PlacedJackLabel[]) => void
  setWireMenu: (menu: BenchViewState['wireMenu']) => void
  setActiveKnobPopover: (popover: BenchViewState['activeKnobPopover']) => void
  toggleGuide: () => void
  setShowGuide: (show: boolean) => void
  toggleWireXRay: () => void
  setWireXRay: (enabled: boolean) => void
  toggleJackLabels: () => void
  setShowJackLabels: (show: boolean) => void
  setAltHeld: (held: boolean) => void
  setQuickTargetDockManualOpen: (open: boolean | null) => void
  setDraggingWire: (dragging: boolean) => void
  setWireBendDraft: (draft: { wireId: string; offset: [number, number, number] } | null) => void
  toggleArrangeLayout: () => void
  setArrangeLayout: (enabled: boolean) => void
  setDraggingLayoutDevice: (device: BenchViewState['draggingLayoutDevice']) => void
  setDiagnosticIssues: (issues: readonly WiringIssue[], notice?: string | null) => void
  setHighlightedLink: (link: HighlightedDiagnosticLink | null) => void
  highlightCabinetInstrument: (instrumentId: string | null) => void
  locateHighlight: (jackRef: string, spec: HighlightSpec | HighlightedDiagnosticLink) => void
  locateJack: (
    jackRef: string,
    guidePair?: readonly [string, string],
    source?: HighlightedDiagnosticLink['source'],
  ) => void
  clearDiagnostics: () => void
}

const none: readonly string[] = []
const noLabels: readonly PlacedJackLabel[] = []
const noIssues: readonly WiringIssue[] = []
let pulseTimer: ReturnType<typeof setTimeout> | null = null
let cabinetTimer: ReturnType<typeof setTimeout> | null = null

/** Transient view state; it never enters the circuit undo history. */
export const useBenchView = create<BenchViewState>()((set, get) => ({
  preset: 'work',
  request: 0,
  hoveredJack: null,
  hoveredWire: null,
  hoveredControl: null,
  nearbyJacks: none,
  persistentLabels: noLabels,
  wireMenu: null,
  activeKnobPopover: null,
  showGuide: false,
  wireXRay: false,
  showJackLabels: true,
  altHeld: false,
  quickTargetDockManualOpen: null,
  isDraggingWire: false,
  wireBendDraft: null,
  arrangeLayout: false,
  draggingLayoutDevice: null,
  diagnosticIssues: noIssues,
  diagnosticNotice: null,
  highlightedLink: null,
  pulsingJack: null,
  highlightedCabinetInstrumentId: null,
  setPreset: (preset) =>
    set({
      preset,
      request: preset ? get().request + 1 : get().request,
      nearbyJacks: preset ? none : get().nearbyJacks,
      persistentLabels: preset && !preset.startsWith('focus:') ? noLabels : get().persistentLabels,
      activeKnobPopover: null,
    }),
  focus: (instanceId) =>
    set({
      preset: `focus:${instanceId}`,
      request: get().request + 1,
      nearbyJacks: none,
      persistentLabels: noLabels,
      activeKnobPopover: null,
    }),
  leaveFocus: () => {
    if (get().preset === 'work') return false
    set({
      preset: 'work',
      request: get().request + 1,
      nearbyJacks: none,
      persistentLabels: noLabels,
      activeKnobPopover: null,
    })
    return true
  },
  setHover: (patch) => {
    const state = get()
    if (Object.entries(patch).every(([key, value]) => state[key as keyof typeof patch] === value)) return
    set(patch)
  },
  setWireMenu: (wireMenu) => set({ wireMenu }),
  setActiveKnobPopover: (activeKnobPopover) => set({ activeKnobPopover }),
  toggleGuide: () => set({ showGuide: !get().showGuide }),
  setShowGuide: (showGuide) => {
    if (get().showGuide === showGuide) return
    set({ showGuide })
  },
  toggleWireXRay: () => set({ wireXRay: !get().wireXRay }),
  setWireXRay: (wireXRay) => {
    if (get().wireXRay === wireXRay) return
    set({ wireXRay })
  },
  toggleJackLabels: () => {
    const next = !get().showJackLabels
    set({ showJackLabels: next, ...(next ? {} : { nearbyJacks: none, persistentLabels: noLabels }) })
  },
  setShowJackLabels: (showJackLabels) => {
    if (get().showJackLabels === showJackLabels) return
    set({ showJackLabels, ...(showJackLabels ? {} : { nearbyJacks: none, persistentLabels: noLabels }) })
  },
  setAltHeld: (altHeld) => {
    if (get().altHeld === altHeld) return
    set({ altHeld })
  },
  setQuickTargetDockManualOpen: (quickTargetDockManualOpen) => {
    if (get().quickTargetDockManualOpen === quickTargetDockManualOpen) return
    set({ quickTargetDockManualOpen })
  },
  setDraggingWire: (isDraggingWire) => {
    if (get().isDraggingWire === isDraggingWire) return
    set({ isDraggingWire })
  },
  setWireBendDraft: (wireBendDraft) => set({ wireBendDraft }),
  toggleArrangeLayout: () => {
    const next = !get().arrangeLayout
    set({
      arrangeLayout: next,
      draggingLayoutDevice: null,
      ...(next ? { wireMenu: null, activeKnobPopover: null } : {}),
    })
  },
  setArrangeLayout: (arrangeLayout) => {
    if (get().arrangeLayout === arrangeLayout && !get().draggingLayoutDevice) return
    set({
      arrangeLayout,
      draggingLayoutDevice: null,
      ...(arrangeLayout ? { wireMenu: null, activeKnobPopover: null } : {}),
    })
  },
  setDraggingLayoutDevice: (draggingLayoutDevice) => set({ draggingLayoutDevice }),
  setDiagnosticIssues: (issues, notice = null) =>
    set({
      diagnosticIssues: issues.length ? issues : noIssues,
      diagnosticNotice: issues.length ? notice : null,
    }),
  setHighlightedLink: (highlightedLink) => set({ highlightedLink }),
  highlightCabinetInstrument: (instrumentId) => {
    if (cabinetTimer) {
      clearTimeout(cabinetTimer)
      cabinetTimer = null
    }
    set({ highlightedCabinetInstrumentId: instrumentId })
    if (instrumentId) {
      cabinetTimer = setTimeout(() => {
        cabinetTimer = null
        if (get().highlightedCabinetInstrumentId === instrumentId) set({ highlightedCabinetInstrumentId: null })
      }, 3600)
    }
  },
  locateHighlight: (jackRef, spec) => {
    const dot = jackRef.indexOf('.')
    const instanceId = dot > 0 ? jackRef.slice(0, dot) : null
    if (pulseTimer) clearTimeout(pulseTimer)
    set({
      ...(instanceId
        ? {
            preset: `focus:${instanceId}` as ViewPreset,
            request: get().request + 1,
            nearbyJacks: none,
            persistentLabels: noLabels,
            activeKnobPopover: null,
          }
        : {}),
      pulsingJack: jackRef,
      highlightedLink: spec,
    })
    if (spec.instrumentId && !spec.instrumentInstanceId) {
      get().highlightCabinetInstrument(spec.instrumentId)
    }
    pulseTimer = setTimeout(() => {
      pulseTimer = null
      if (get().pulsingJack === jackRef) set({ pulsingJack: null })
    }, 2400)
  },
  locateJack: (jackRef, guidePair, source = 'diagnostic') => {
    get().locateHighlight(jackRef, {
      kind: guidePair ? 'wire' : undefined,
      jacks: guidePair ? [...guidePair] : [jackRef],
      guidePair,
      source,
    })
  },
  clearDiagnostics: () => {
    if (pulseTimer) {
      clearTimeout(pulseTimer)
      pulseTimer = null
    }
    if (cabinetTimer) {
      clearTimeout(cabinetTimer)
      cabinetTimer = null
    }
    set({
      diagnosticIssues: noIssues,
      diagnosticNotice: null,
      highlightedLink: null,
      pulsingJack: null,
      highlightedCabinetInstrumentId: null,
    })
  },
  setNearbyJacks: (ids) => {
    const current = get().nearbyJacks
    if (ids.length === current.length && ids.every((id, index) => current[index] === id)) return
    set({ nearbyJacks: ids.length ? ids : none })
  },
  setPersistentLabels: (labels) => {
    const current = get().persistentLabels
    if (
      labels.length === current.length &&
      labels.every(
        (item, index) =>
          current[index]?.id === item.id &&
          current[index]?.offsetX === item.offsetX &&
          current[index]?.offsetY === item.offsetY,
      )
    ) {
      return
    }
    set({ persistentLabels: labels.length ? labels : noLabels })
  },
}))

export function focusedInstance(preset: ViewPreset | null) {
  return preset?.startsWith('focus:') ? preset.slice('focus:'.length) : null
}
