import type { HighlightSpec, StepGuide } from '@domain/task'
import {
  Cable,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ExternalLink,
  Maximize2,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { projectSchematic, projectSchematicSvg } from '@/features/practice/practice-content'
import { circuitStore, jackName, useCircuit, useWiringJacks } from '@/features/practice/wiring-state'
import { cn } from '@/lib/utils'
import { useTask } from '@/stores/task'
import { useBenchView } from '@/three/bench-view'
import type { Project } from '../../../shared/schema/project'
import { extractSchematicJackLinks, resolveJackRefFromElement, resolveSchematicJackClick } from './schematic-link'
import {
  buildReferenceWiringGuide,
  buildTerminalGroups,
  filterRenderableWiredPairs,
  type SchematicWiredPair,
} from './wiring-reference'

const MIN_ZOOM = 0.5
const MAX_ZOOM = 3
const ZOOM_STEP = 0.25
const PAN_SLOP_PX = 4

function clampZoom(next: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(next * 100) / 100))
}

function parseSvgAspectRatio(svgText: string): number {
  const vbMatch = /\bviewBox\s*=\s*"([^"]+)"/i.exec(svgText)
  if (vbMatch?.[1]) {
    const parts = vbMatch[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    const vbW = parts[2]
    const vbH = parts[3]
    if (
      parts.length === 4 &&
      vbW !== undefined &&
      vbH !== undefined &&
      Number.isFinite(vbW) &&
      Number.isFinite(vbH) &&
      vbW > 0 &&
      vbH > 0
    ) {
      return vbW / vbH
    }
  }
  const wMatch = /\bwidth\s*=\s*"([0-9.]+)(?:px)?"/i.exec(svgText)
  const hMatch = /\bheight\s*=\s*"([0-9.]+)(?:px)?"/i.exec(svgText)
  const w = wMatch?.[1] ? Number(wMatch[1]) : Number.NaN
  const h = hMatch?.[1] ? Number(hMatch[1]) : Number.NaN
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return w / h
  return 840 / 560
}

function resolveSvgElementCenter(element: Element): { x: number; y: number } | null {
  const circle = element.tagName.toLowerCase() === 'circle' ? element : element.querySelector('circle')
  if (circle) {
    const cx = Number(circle.getAttribute('cx'))
    const cy = Number(circle.getAttribute('cy'))
    if (Number.isFinite(cx) && Number.isFinite(cy)) return { x: cx, y: cy }
  }
  if (typeof (element as SVGGraphicsElement).getBBox === 'function') {
    try {
      const box = (element as SVGGraphicsElement).getBBox()
      if (Number.isFinite(box.x) && Number.isFinite(box.y)) {
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
      }
    } catch {
      return null
    }
  }
  return null
}

function curvedOverlayPath(pa: { x: number; y: number }, pb: { x: number; y: number }, index: number): string {
  const dx = pb.x - pa.x
  const dy = pb.y - pa.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-3) return `M${pa.x} ${pa.y} L${pb.x} ${pb.y}`
  const nx = -dy / len
  const ny = dx / len
  const sign = index % 2 === 0 ? 1 : -1
  const offset = Math.min(34, Math.max(12, len * 0.12)) * sign * (1 + Math.floor(index / 2) * 0.25)
  const cx = (pa.x + pb.x) / 2 + nx * offset
  const cy = (pa.y + pb.y) / 2 + ny * offset
  return `M${pa.x.toFixed(1)} ${pa.y.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${pb.x.toFixed(1)} ${pb.y.toFixed(1)}`
}

export function InteractiveSvgCanvas({
  schematicUrl,
  svgText,
  imageAlt,
  hideReferenceWiring = false,
  availableJackRefs,
  wiredJacks,
  wiredPairs,
  activeJack,
  pendingJack,
  guideHighlightedJacks,
  guidePair,
  guideTone,
  syncBenchHover = true,
  zoomable = false,
  enableWheelZoom = false,
  fitToViewport = false,
  className,
  viewportClassName,
  onHoverJack,
  onClickJack,
}: {
  schematicUrl: string
  svgText: string
  imageAlt: string
  hideReferenceWiring?: boolean
  availableJackRefs: readonly string[]
  wiredJacks?: ReadonlySet<string>
  wiredPairs?: readonly SchematicWiredPair[]
  activeJack: string | null
  pendingJack: string | null
  guideHighlightedJacks: ReadonlySet<string>
  guidePair?: readonly [string, string] | null
  guideTone: 'primary' | 'warning' | 'destructive'
  syncBenchHover?: boolean
  zoomable?: boolean
  enableWheelZoom?: boolean
  fitToViewport?: boolean
  className?: string
  viewportClassName?: string
  onHoverJack: (jackRef: string | null) => void
  onClickJack: (jackRef: string, options: { shiftKey: boolean; focusBench: boolean }) => void
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const svgRootRef = useRef<SVGSVGElement | null>(null)
  const linkedElementsRef = useRef<Map<string, Element[]>>(new Map())
  const dragMovedRef = useRef(false)
  const panStartRef = useRef<{ x: number; y: number; originX: number; originY: number; pointerId: number } | null>(null)
  const onHoverRef = useRef(onHoverJack)
  onHoverRef.current = onHoverJack
  const onClickRef = useRef(onClickJack)
  onClickRef.current = onClickJack
  const [lastSvgText, setLastSvgText] = useState(svgText)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [panning, setPanning] = useState(false)
  const [showWiredLines, setShowWiredLines] = useState(true)
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number } | null>(null)

  if (lastSvgText !== svgText) {
    setLastSvgText(svgText)
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  const availableJacksKey = availableJackRefs.join('\n')
  const svgAspect = useMemo(() => parseSvgAspectRatio(svgText), [svgText])
  const linkedJackSet = useMemo(() => {
    const refs = availableJacksKey ? availableJacksKey.split('\n') : []
    return new Set(extractSchematicJackLinks(svgText, refs).map((link) => link.jackRef))
  }, [svgText, availableJacksKey])
  const renderableWiredPairs = useMemo(
    () => filterRenderableWiredPairs(wiredPairs, linkedJackSet),
    [wiredPairs, linkedJackSet],
  )
  const hiddenMeterWireCount = Math.max(0, (wiredPairs?.length ?? 0) - renderableWiredPairs.length)

  useEffect(() => {
    if (!fitToViewport) {
      setViewportSize(null)
      return
    }
    const el = viewportRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (w <= 0 || h <= 0) return
      setViewportSize((prev) => (prev && prev.width === w && prev.height === h ? prev : { width: w, height: h }))
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [fitToViewport])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const parser = new DOMParser()
    const doc = parser.parseFromString(svgText, 'image/svg+xml')
    const svg = doc.documentElement
    if (svg.tagName.toLowerCase() !== 'svg') return

    // 防御性移除潜在脚本；移除标题/描述避免与底图 <img> 在无障碍树中重复暴露为第二张图片
    for (const bad of Array.from(svg.querySelectorAll('script, title, desc'))) bad.remove()
    svg.removeAttribute('role')
    svg.removeAttribute('aria-label')
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')

    const imported = document.importNode(svg, true) as unknown as SVGSVGElement
    container.replaceChildren(imported)
    svgRootRef.current = imported

    const refs = availableJacksKey ? availableJacksKey.split('\n') : []
    const map = new Map<string, Element[]>()
    const cleanups: (() => void)[] = []

    const candidates = Array.from(imported.querySelectorAll('[data-jack], [data-jack-id], [id^="JACK_"]'))
    for (const element of candidates) {
      const resolved = resolveJackRefFromElement(
        {
          dataJack: element.getAttribute('data-jack'),
          dataJackId: element.getAttribute('data-jack-id'),
          dataModuleId: element.getAttribute('data-module-id'),
          id: element.getAttribute('id'),
        },
        refs,
      )
      if (!resolved) continue
      const jackRef = resolved.jackRef
      element.setAttribute('data-linked-jack', jackRef)
      element.setAttribute('role', 'button')
      element.setAttribute('tabindex', '0')
      element.setAttribute('aria-label', `原理图插孔 ${jackRef}`)

      const group = map.get(jackRef) ?? []
      group.push(element)
      map.set(jackRef, group)

      const onEnter = () => {
        onHoverRef.current(jackRef)
        if (syncBenchHover) {
          useBenchView.getState().setHover({ hoveredJack: jackRef })
        }
      }
      const onLeave = () => {
        onHoverRef.current(null)
        if (syncBenchHover && useBenchView.getState().hoveredJack === jackRef) {
          useBenchView.getState().setHover({ hoveredJack: null })
        }
      }
      const onActivate = (event: Event) => {
        if (dragMovedRef.current) {
          dragMovedRef.current = false
          return
        }
        event.stopPropagation()
        const shiftKey = 'shiftKey' in event ? Boolean((event as MouseEvent | KeyboardEvent).shiftKey) : false
        if (syncBenchHover) {
          useBenchView.getState().setHover({ hoveredJack: jackRef })
        }
        onClickRef.current(jackRef, { shiftKey, focusBench: syncBenchHover })
      }
      const onKeyDown = (event: Event) => {
        const keyEvent = event as KeyboardEvent
        if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
          keyEvent.preventDefault()
          onActivate(event)
        }
      }

      element.addEventListener('mouseenter', onEnter)
      element.addEventListener('mouseleave', onLeave)
      element.addEventListener('focus', onEnter)
      element.addEventListener('blur', onLeave)
      element.addEventListener('click', onActivate)
      element.addEventListener('keydown', onKeyDown)
      cleanups.push(() => {
        element.removeEventListener('mouseenter', onEnter)
        element.removeEventListener('mouseleave', onLeave)
        element.removeEventListener('focus', onEnter)
        element.removeEventListener('blur', onLeave)
        element.removeEventListener('click', onActivate)
        element.removeEventListener('keydown', onKeyDown)
      })
    }

    linkedElementsRef.current = map
    return () => {
      for (const cleanup of cleanups) cleanup()
      linkedElementsRef.current = new Map()
      svgRootRef.current = null
    }
  }, [svgText, availableJacksKey, syncBenchHover])

  useEffect(() => {
    void svgText
    void availableJacksKey
    for (const [jackRef, elements] of linkedElementsRef.current.entries()) {
      const highlighted = activeJack === jackRef
      const isPending = pendingJack === jackRef
      const isWired = wiredJacks?.has(jackRef) ?? false
      const isGuideHighlighted = guideHighlightedJacks.has(jackRef)
      for (const element of elements) {
        if (highlighted) element.setAttribute('data-schematic-highlighted', 'true')
        else element.removeAttribute('data-schematic-highlighted')
        if (isPending) element.setAttribute('data-schematic-pending', 'true')
        else element.removeAttribute('data-schematic-pending')
        if (isWired) element.setAttribute('data-schematic-wired', 'true')
        else element.removeAttribute('data-schematic-wired')
        if (isGuideHighlighted) {
          element.setAttribute('data-schematic-guide-highlighted', 'true')
          element.setAttribute('data-schematic-guide-tone', guideTone)
        } else {
          element.removeAttribute('data-schematic-guide-highlighted')
          element.removeAttribute('data-schematic-guide-tone')
        }
      }
    }

    const svg = svgRootRef.current
    if (!svg) return
    for (const old of Array.from(
      svg.querySelectorAll('[data-schematic-guide-line="true"], [data-schematic-wired-line="true"]'),
    )) {
      old.remove()
    }
    if (showWiredLines && renderableWiredPairs.length) {
      renderableWiredPairs.forEach((pair, idx) => {
        const aEl = linkedElementsRef.current.get(pair.a)?.[0]
        const bEl = linkedElementsRef.current.get(pair.b)?.[0]
        const pa = aEl ? resolveSvgElementCenter(aEl) : null
        const pb = bEl ? resolveSvgElementCenter(bEl) : null
        if (!pa || !pb) return
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        path.setAttribute('d', curvedOverlayPath(pa, pb, idx))
        path.setAttribute('data-schematic-wired-line', 'true')
        path.setAttribute('data-wire-id', pair.id)
        path.setAttribute('data-wire-color', pair.color)
        if (activeJack && (pair.a === activeJack || pair.b === activeJack)) {
          path.setAttribute('data-wire-active', 'true')
        }
        svg.appendChild(path)
      })
    }
    if (guidePair) {
      const aEl = linkedElementsRef.current.get(guidePair[0])?.[0]
      const bEl = linkedElementsRef.current.get(guidePair[1])?.[0]
      const pa = aEl ? resolveSvgElementCenter(aEl) : null
      const pb = bEl ? resolveSvgElementCenter(bEl) : null
      if (pa && pb) {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line')
        line.setAttribute('x1', String(pa.x))
        line.setAttribute('y1', String(pa.y))
        line.setAttribute('x2', String(pb.x))
        line.setAttribute('y2', String(pb.y))
        line.setAttribute('data-schematic-guide-line', 'true')
        line.setAttribute('data-schematic-guide-tone', guideTone)
        svg.appendChild(line)
      }
    }
  }, [
    svgText,
    availableJacksKey,
    activeJack,
    pendingJack,
    wiredJacks,
    renderableWiredPairs,
    showWiredLines,
    guideHighlightedJacks,
    guidePair,
    guideTone,
  ])

  const resetView = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [])

  const adjustZoom = useCallback((delta: number) => {
    setZoom((current) => {
      const next = clampZoom(current + delta)
      if (next <= 1) setPan({ x: 0, y: 0 })
      return next
    })
  }, [])

  const handleWheel = useCallback(
    (event: React.WheelEvent<HTMLDivElement>) => {
      if (!zoomable) return
      if (!enableWheelZoom && !event.ctrlKey) return
      event.preventDefault()
      adjustZoom(event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP)
    },
    [zoomable, enableWheelZoom, adjustZoom],
  )

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!zoomable || event.button !== 0) return
      dragMovedRef.current = false
      panStartRef.current = {
        x: event.clientX,
        y: event.clientY,
        originX: pan.x,
        originY: pan.y,
        pointerId: event.pointerId,
      }
    },
    [zoomable, pan.x, pan.y],
  )

  const handlePointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const start = panStartRef.current
    if (!start || start.pointerId !== event.pointerId) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!dragMovedRef.current && Math.hypot(dx, dy) >= PAN_SLOP_PX) {
      dragMovedRef.current = true
      setPanning(true)
    }
    if (dragMovedRef.current) {
      setPan({ x: start.originX + dx, y: start.originY + dy })
    }
  }, [])

  const finishPan = useCallback(() => {
    panStartRef.current = null
    setPanning(false)
  }, [])

  const zoomed = zoom !== 1 || pan.x !== 0 || pan.y !== 0
  const fitBox = useMemo(() => {
    if (!fitToViewport || !viewportSize) return null
    const availW = Math.max(120, viewportSize.width - 16)
    const availH = Math.max(120, viewportSize.height - 16)
    let width = availW
    let height = width / svgAspect
    if (height > availH) {
      height = availH
      width = height * svgAspect
    }
    return { width: Math.floor(width), height: Math.floor(height) }
  }, [fitToViewport, viewportSize, svgAspect])

  return (
    <div className={cn('space-y-2', className)}>
      {zoomable && (
        <div
          data-schematic-zoom-controls
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/30 px-2 py-1 text-xs"
        >
          <span className="text-muted-foreground">
            {hideReferenceWiring
              ? '自主模式 · 已隐藏参考连线 · 点击插孔连线'
              : enableWheelZoom
                ? '滚轮缩放 · 拖动平移 · 点击插孔连线'
                : 'Ctrl+滚轮缩放 · 放大可自由平移'}
          </span>
          <div className="flex items-center gap-1">
            {renderableWiredPairs.length > 0 && (
              <Button
                size="xs"
                variant={showWiredLines ? 'secondary' : 'ghost'}
                aria-pressed={showWiredLines}
                aria-label="在原理图叠加显示已接导线"
                title={
                  hiddenMeterWireCount > 0
                    ? `图中可叠加 ${renderableWiredPairs.length} 根已接导线（另有 ${hiddenMeterWireCount} 根连接测量仪表，不在原理图叠加）`
                    : `图中叠加显示全部 ${renderableWiredPairs.length} 根已接导线`
                }
                data-schematic-wired-overlay-toggle
                onClick={() => setShowWiredLines((prev) => !prev)}
              >
                <Cable className="size-3" />
                已接线 ({renderableWiredPairs.length})
              </Button>
            )}
            <Button
              size="icon-xs"
              variant="outline"
              aria-label="缩小原理图"
              disabled={zoom <= MIN_ZOOM}
              onClick={() => adjustZoom(-ZOOM_STEP)}
            >
              <ZoomOut className="size-3.5" />
            </Button>
            <span data-schematic-zoom-level className="w-11 text-center font-mono text-foreground">
              {Math.round(zoom * 100)}%
            </span>
            <Button
              size="icon-xs"
              variant="outline"
              aria-label="放大比例"
              disabled={zoom >= MAX_ZOOM}
              onClick={() => adjustZoom(ZOOM_STEP)}
            >
              <ZoomIn className="size-3.5" />
            </Button>
            <Button size="xs" variant="ghost" aria-label="重置原理图视图" disabled={!zoomed} onClick={resetView}>
              <RotateCcw className="size-3" />
              适应
            </Button>
          </div>
        </div>
      )}
      <div
        ref={viewportRef}
        data-schematic-canvas-viewport
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPan}
        onPointerCancel={finishPan}
        onPointerLeave={finishPan}
        className={cn(
          'relative overflow-hidden rounded-md border bg-background',
          zoomable && (panning ? 'cursor-grabbing select-none' : zoom > 1 ? 'cursor-grab' : ''),
          viewportClassName,
        )}
      >
        <div
          data-schematic-stage
          className="relative shrink-0 origin-center transition-transform duration-75 ease-out"
          style={{
            ...(fitBox ? { width: `${fitBox.width}px`, height: `${fitBox.height}px` } : undefined),
            ...(zoomable && zoomed ? { transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` } : undefined),
          }}
        >
          <img
            src={schematicUrl}
            alt={imageAlt}
            draggable={false}
            className={cn(
              'block select-none object-contain',
              fitBox ? 'h-full w-full' : 'w-full',
              hideReferenceWiring && 'opacity-0',
            )}
          />
          <div
            ref={containerRef}
            data-hide-reference-wiring={hideReferenceWiring ? 'true' : undefined}
            className="schematic-viewer absolute inset-0"
          />
        </div>
      </div>
    </div>
  )
}

/** 交互式原理图查看器（PRD 14.3 #6、TSK-02、T1.9B）：支持缩放/平移/独立弹窗/双向高亮联动与两点直连。 */
export function SchematicViewer({
  project,
  autoHighlight,
  stepGuide,
}: {
  project: Project
  autoHighlight?: HighlightSpec
  stepGuide?: StepGuide
}) {
  const schematicUrl = projectSchematic(project)
  const svgText = projectSchematicSvg(project)
  const jacks = useWiringJacks()
  const hoveredJack = useBenchView((s) => s.hoveredJack)
  const highlightedLink = useBenchView((s) => s.highlightedLink)
  const guideMode = useTask((s) => s.guideMode)
  const pendingJack = useCircuit((s) => s.pendingJack)
  const pendingRewire = useCircuit((s) => s.pendingRewire)
  const wires = useCircuit((s) => s.wires)
  const [localHover, setLocalHover] = useState<string | null>(null)
  const [selectedJack, setSelectedJack] = useState<string | null>(null)
  const [referenceOpen, setReferenceOpen] = useState(false)
  const [referenceSection, setReferenceSection] = useState<'wires' | 'measures' | 'terminals'>('wires')

  const wiredJacks = useMemo(() => {
    const set = new Set<string>()
    for (const wire of wires) {
      set.add(wire.a)
      set.add(wire.b)
    }
    return set
  }, [wires])

  const wiredPairs = useMemo<SchematicWiredPair[]>(
    () => wires.map((wire) => ({ id: wire.id, a: wire.a, b: wire.b, color: wire.color })),
    [wires],
  )

  const effectiveGuideLink =
    highlightedLink && !(guideMode === 'free' && highlightedLink.source === 'step')
      ? highlightedLink
      : guideMode === 'guided'
        ? (autoHighlight ?? null)
        : null

  const guideHighlightedJacks = useMemo(() => {
    if (!effectiveGuideLink) {
      return new Set<string>()
    }
    return new Set([...effectiveGuideLink.jacks, ...(effectiveGuideLink.probeGuides?.map((p) => p.targetJack) ?? [])])
  }, [effectiveGuideLink])
  const guidePair = effectiveGuideLink?.kind === 'wire' ? (effectiveGuideLink.guidePair ?? null) : null
  const guideTone: 'primary' | 'warning' | 'destructive' =
    effectiveGuideLink?.kind === 'wire-remove'
      ? 'destructive'
      : effectiveGuideLink?.kind?.startsWith('measure-')
        ? 'warning'
        : 'primary'

  const availableJackRefs = useMemo(() => jacks.map((jack) => jack.ref), [jacks])
  const links = useMemo(
    () => (svgText ? extractSchematicJackLinks(svgText, availableJackRefs) : []),
    [svgText, availableJackRefs],
  )
  const terminalGroups = useMemo(() => buildTerminalGroups(links, jacks, wires), [links, jacks, wires])
  const referenceGuide = useMemo(
    () => (guideMode === 'guided' ? buildReferenceWiringGuide(stepGuide) : null),
    [guideMode, stepGuide],
  )
  const activeJack = hoveredJack ?? localHover ?? pendingJack ?? selectedJack

  const locateTerminal = useCallback((jackRef: string) => {
    setSelectedJack(jackRef)
    useBenchView.getState().setHover({ hoveredJack: jackRef })
    const [instanceId] = jackRef.split('.')
    if (instanceId) useBenchView.getState().focus(instanceId)
  }, [])

  const previewHighlight = useCallback((highlight: HighlightSpec | null) => {
    useBenchView.getState().setHighlightedLink(highlight)
  }, [])

  const handleJackClick = useCallback((jackRef: string, options: { shiftKey: boolean; focusBench: boolean }) => {
    setSelectedJack(jackRef)
    const state = circuitStore.getState()
    if (state.pendingRewire) {
      state.completeConnection(jackRef)
      return
    }
    const decision = resolveSchematicJackClick(state.pendingJack, jackRef)
    if (decision.action === 'start') {
      if (state.setPendingJack(decision.source) && options.focusBench) {
        const [instanceId] = jackRef.split('.')
        if (instanceId) useBenchView.getState().focus(instanceId)
      }
      return
    }
    if (decision.action === 'cancel') {
      state.cancelConnection()
      return
    }
    state.completeConnection(decision.target, { keepSource: options.shiftKey })
  }, [])

  if (!svgText || !schematicUrl) return <p className="p-3 text-muted-foreground">该项目的原理图尚未交付。</p>

  const activeWireCount = activeJack ? wires.filter((wire) => wire.a === activeJack || wire.b === activeJack).length : 0

  return (
    <section
      aria-label="交互式原理图"
      data-schematic-project={project.id}
      data-schematic-linked-count={links.length}
      data-schematic-active-jack={activeJack ?? ''}
      data-schematic-pending-jack={pendingJack ?? ''}
      className="space-y-3 p-3"
    >
      <InteractiveSvgCanvas
        schematicUrl={schematicUrl}
        svgText={svgText}
        imageAlt={`${project.id} 原理图`}
        hideReferenceWiring={guideMode === 'free'}
        availableJackRefs={availableJackRefs}
        wiredJacks={wiredJacks}
        wiredPairs={wiredPairs}
        activeJack={activeJack}
        pendingJack={pendingJack}
        guideHighlightedJacks={guideHighlightedJacks}
        guidePair={guidePair}
        guideTone={guideTone}
        zoomable
        onHoverJack={setLocalHover}
        onClickJack={handleJackClick}
      />

      <div className="space-y-2 rounded-md border bg-muted/30 p-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">
            已关联插孔：<span className="font-mono text-foreground">{links.length}</span>
          </span>
          {pendingJack ? (
            <Button
              size="xs"
              variant="ghost"
              aria-label="取消原理图待接线"
              onClick={() => circuitStore.getState().cancelConnection()}
            >
              <X className="size-3" />
              取消待接线
            </Button>
          ) : (
            activeJack && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  circuitStore.getState().setPendingJack(activeJack)
                }}
              >
                设为接线起点
              </Button>
            )
          )}
        </div>
        <p data-schematic-status className="font-mono text-xs text-muted-foreground">
          {pendingJack
            ? `${pendingRewire ? '待改接固定端' : '待接线起点'}：${jackName(pendingJack)}（${pendingJack}）· 点击另一插孔直接连线`
            : activeJack
              ? `高亮插孔：${jackName(activeJack)}（${activeJack}）· 已连导线 ${activeWireCount} 根`
              : '点击原理图上任意两个插孔可直接连线；图中同步叠加已接导线，悬停可与 3D 实训台双向高亮。'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Dialog
          onOpenChange={(open) => {
            if (open) useBenchView.getState().setHover({ hoveredJack: null })
          }}
        >
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              <Maximize2 />
              放大原理图
            </Button>
          </DialogTrigger>
          <DialogContent
            className="sm:max-w-5xl"
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              ;(event.currentTarget as HTMLElement).focus()
            }}
          >
            <DialogHeader>
              <DialogTitle>{project.title}：原理图与接线示意</DialogTitle>
              <DialogDescription>
                {pendingJack
                  ? `当前起点：${jackName(pendingJack)} — 点击另一插孔直接完成真实接线，再次点击同孔或按 Esc 取消。`
                  : '支持滚轮缩放与拖动平移；图中实时叠加已接导线，依次点击两个插孔可直接完成真实接线。'}
              </DialogDescription>
            </DialogHeader>
            <InteractiveSvgCanvas
              schematicUrl={schematicUrl}
              svgText={svgText}
              imageAlt={`${project.id} 放大原理图`}
              hideReferenceWiring={guideMode === 'free'}
              availableJackRefs={availableJackRefs}
              wiredJacks={wiredJacks}
              wiredPairs={wiredPairs}
              activeJack={activeJack}
              pendingJack={pendingJack}
              guideHighlightedJacks={guideHighlightedJacks}
              guidePair={guidePair}
              guideTone={guideTone}
              syncBenchHover={false}
              zoomable
              enableWheelZoom
              fitToViewport
              viewportClassName="schematic-enlarged-viewport flex items-center justify-center"
              onHoverJack={setLocalHover}
              onClickJack={handleJackClick}
            />
          </DialogContent>
        </Dialog>
        <Button
          variant="outline"
          size="sm"
          data-schematic-popout
          title="在独立窗口中打开原理图，便于与 3D 实训台并排对照接线"
          onClick={() => void window.api?.panels?.popout('schematic', `${project.id} ${project.title} — 原理图`)}
        >
          <ExternalLink />
          弹出窗口
        </Button>
      </div>

      <Collapsible
        open={referenceOpen}
        onOpenChange={setReferenceOpen}
        className="rounded-md border bg-background"
        data-schematic-wiring-guide
      >
        <CollapsibleTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-muted/40"
          >
            <span className="flex items-center gap-1.5">
              {referenceOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
              {guideMode === 'guided' ? '接线示意图对照' : '面板端子丝印对照'}
            </span>
            {guideMode === 'guided' && referenceGuide ? (
              referenceGuide.showWires ? (
                <Badge
                  variant={
                    referenceGuide.totalCount > 0 && referenceGuide.connectedCount === referenceGuide.totalCount
                      ? 'default'
                      : 'secondary'
                  }
                >
                  已接 {referenceGuide.connectedCount}/{referenceGuide.totalCount}
                </Badge>
              ) : (
                <span className="font-mono text-muted-foreground">{links.length} 孔</span>
              )
            ) : (
              <span className="font-mono text-muted-foreground">{links.length} 孔</span>
            )}
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="border-t px-2.5 py-2 text-xs">
          {guideMode === 'guided' && referenceGuide ? (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1">
                <Button
                  size="xs"
                  variant={referenceSection === 'wires' ? 'secondary' : 'ghost'}
                  onClick={() => setReferenceSection('wires')}
                >
                  主电路接线 ({referenceGuide.totalCount})
                </Button>
                {referenceGuide.measureRows.length > 0 && (
                  <Button
                    size="xs"
                    variant={referenceSection === 'measures' ? 'secondary' : 'ghost'}
                    onClick={() => setReferenceSection('measures')}
                  >
                    本步测点 ({referenceGuide.measureRows.length})
                  </Button>
                )}
                <Button
                  size="xs"
                  variant={referenceSection === 'terminals' ? 'secondary' : 'ghost'}
                  onClick={() => setReferenceSection('terminals')}
                >
                  面板端子
                </Button>
              </div>

              {referenceSection === 'wires' &&
                (referenceGuide.showWires && referenceGuide.wireRows.length > 0 ? (
                  <ul className="space-y-1">
                    {referenceGuide.wireRows.map((row) => (
                      <li key={row.key}>
                        <button
                          type="button"
                          className="flex w-full items-start gap-1.5 rounded-sm px-1.5 py-1 text-left hover:bg-muted/60"
                          onMouseEnter={() => previewHighlight(row.highlight)}
                          onMouseLeave={() => previewHighlight(null)}
                          onClick={() => {
                            previewHighlight(row.highlight)
                            if (!row.missingInstrumentId) locateTerminal(row.a)
                          }}
                        >
                          {row.connected ? (
                            <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />
                          ) : (
                            <Circle className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                          )}
                          <span className="leading-snug text-foreground">
                            {row.aLabel} <span className="text-muted-foreground">↔</span> {row.bLabel}
                            {row.missingInstrumentName && (
                              <span className="ml-1 text-warning">（需先上台：{row.missingInstrumentName}）</span>
                            )}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground">
                    {referenceGuide.phase === 'prepare'
                      ? '当前处于准备步骤，请先确认器材与初始设定，进入接线步骤后显示主电路连线清单。'
                      : referenceGuide.phase === 'analyse' || referenceGuide.phase === 'completed'
                        ? '当前处于数据分析或完成阶段，无需继续主电路连线；可切换「面板端子」查看丝印定位。'
                        : '当前步骤所有主电路支路已由测量仪表串联闭合，请切换「本步测点」按表笔极性接入仪表。'}
                  </p>
                ))}

              {referenceSection === 'measures' &&
                (referenceGuide.measureRows.length > 0 ? (
                  <ul className="space-y-1.5">
                    {referenceGuide.measureRows.map((row) => (
                      <li key={row.key}>
                        <button
                          type="button"
                          className="w-full rounded-sm border bg-muted/20 px-2 py-1 text-left hover:bg-muted/50"
                          onMouseEnter={() => previewHighlight(row.highlight)}
                          onMouseLeave={() => previewHighlight(null)}
                          onClick={() => {
                            previewHighlight(row.highlight)
                            if (row.endpoints[0]) locateTerminal(row.endpoints[0])
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-foreground">{row.title}</span>
                            <span className="shrink-0 font-mono text-muted-foreground">{row.statusText}</span>
                          </div>
                          <div className="text-muted-foreground">{row.connectionSummary}</div>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground">当前步骤暂无待接入的测量仪表测点。</p>
                ))}

              {referenceSection === 'terminals' && (
                <div className="space-y-2">
                  {terminalGroups.map((group) => (
                    <div key={group.instanceId} className="space-y-1">
                      <div className="font-medium text-muted-foreground">{group.deviceName}</div>
                      <div className="flex flex-wrap gap-1">
                        {group.terminals.map((term) => (
                          <Button
                            key={term.jackRef}
                            size="xs"
                            variant={term.wireCount > 0 ? 'secondary' : 'outline'}
                            onMouseEnter={() => {
                              setLocalHover(term.jackRef)
                              useBenchView.getState().setHover({ hoveredJack: term.jackRef })
                            }}
                            onMouseLeave={() => {
                              setLocalHover(null)
                              useBenchView.getState().setHover({ hoveredJack: null })
                            }}
                            onClick={() => locateTerminal(term.jackRef)}
                          >
                            {term.label}
                            {term.wireCount > 0 && (
                              <span className="font-mono text-muted-foreground">({term.wireCount})</span>
                            )}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-muted-foreground">自主模式仅提供面板端子丝印定位，点击端子可与 3D 实训台双向聚焦。</p>
              {terminalGroups.map((group) => (
                <div key={group.instanceId} className="space-y-1">
                  <div className="font-medium text-muted-foreground">{group.deviceName}</div>
                  <div className="flex flex-wrap gap-1">
                    {group.terminals.map((term) => (
                      <Button
                        key={term.jackRef}
                        size="xs"
                        variant={term.wireCount > 0 ? 'secondary' : 'outline'}
                        onMouseEnter={() => {
                          setLocalHover(term.jackRef)
                          useBenchView.getState().setHover({ hoveredJack: term.jackRef })
                        }}
                        onMouseLeave={() => {
                          setLocalHover(null)
                          useBenchView.getState().setHover({ hoveredJack: null })
                        }}
                        onClick={() => locateTerminal(term.jackRef)}
                      >
                        {term.label}
                        {term.wireCount > 0 && (
                          <span className="font-mono text-muted-foreground">({term.wireCount})</span>
                        )}
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
