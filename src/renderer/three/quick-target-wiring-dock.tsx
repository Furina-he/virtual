import { deriveQuickTargetHints, type GuideMode, type StepGuide } from '@domain/task'
import type { CheckInput } from '@domain/wiring-check'
import { AlertTriangle, Cable, Gauge, PanelRightClose, PanelRightOpen, Search } from 'lucide-react'
import { useEffect, useId, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import {
  circuitStore,
  jackName,
  useActivePlacements,
  useCircuit,
  useWiringJacks,
  type WiringJack,
} from '@/features/practice/wiring-state'
import { cn } from '@/lib/utils'
import { settingsStore, useSettings } from '@/stores/settings'
import { catalog } from './asset-catalog'
import { useBenchView } from './bench-view'

type DeviceCategory = 'power' | 'desktop' | 'fixedMeter' | 'otherModule' | 'sameDevice'

const CATEGORY_ORDER: readonly DeviceCategory[] = ['power', 'desktop', 'fixedMeter', 'otherModule', 'sameDevice']

function classifyDevice(
  instanceId: string,
  assetId: string,
  kind: string,
  sourceInstanceId: string,
  desktopIds: ReadonlySet<string>,
): DeviceCategory {
  if (instanceId === sourceInstanceId) return 'sameDevice'
  if (assetId === 'ins-dc-power' || assetId === 'ins-ac-power') return 'power'
  if (desktopIds.has(instanceId)) return 'desktop'
  if (kind === 'instrument') return 'fixedMeter'
  return 'otherModule'
}

/**
 * 免切镜跨设备快捷落点浮窗（技术设计 §10.3，T1.9B）：
 * - 进入 pendingJack 待接线/改接态时自动从 3D 视口右侧滑出；
 * - 引导模式下置顶当前步骤建议落点/接表端子并提示勿短接测量端；自主模式严格不渲染建议；
 * - 悬停端子芯片时联动 hoveredJack，3D 预览导线实时吸附指向真实目标插孔；
 * - 单击即走 circuitStore.completeConnection 完成真实连线，支持 Shift 或开关连续同源引出。
 */
export function QuickTargetWiringDock({
  stepGuide,
  checkInput,
  guideMode = 'guided',
}: {
  stepGuide?: StepGuide
  checkInput?: CheckInput
  guideMode?: GuideMode
}) {
  const pending = useCircuit((state) => state.pendingJack)
  const pendingRewire = useCircuit((state) => state.pendingRewire)
  const wires = useCircuit((state) => state.wires)
  const placed = useCircuit((state) => state.placedInstruments)
  const autoOpen = useSettings((state) => state.settings.autoOpenQuickTargetDock)
  const manualOpen = useBenchView((state) => state.quickTargetDockManualOpen)
  const isDraggingWire = useBenchView((state) => state.isDraggingWire)
  const placements = useActivePlacements()
  const jacks = useWiringJacks()
  const [query, setQuery] = useState('')
  const [continuous, setContinuous] = useState(false)
  const switchId = useId()
  const autoOpenSwitchId = useId()

  useEffect(() => {
    if (!pending) {
      setQuery('')
      setContinuous(false)
      useBenchView.getState().setQuickTargetDockManualOpen(null)
    }
  }, [pending])

  const desktopIds = useMemo(() => new Set(placed.map((item) => item.instanceId)), [placed])
  const placementInfo = useMemo(() => {
    const map = new Map<string, { assetId: string; kind: string }>()
    for (const placement of placements) {
      const asset = catalog.assets.find((entry) => entry.id === placement.assetId)
      if (asset) map.set(placement.instanceId, { assetId: asset.id, kind: asset.kind })
    }
    return map
  }, [placements])

  const alreadyLinkedToSource = useMemo(() => {
    const set = new Set<string>()
    if (!pending) return set
    for (const wire of wires) {
      if (pendingRewire && wire.id === pendingRewire.wireId) continue
      if (wire.a === pending) set.add(wire.b)
      if (wire.b === pending) set.add(wire.a)
    }
    return set
  }, [wires, pending, pendingRewire])

  const quickHints = useMemo(() => {
    if (guideMode !== 'guided' || !stepGuide || !checkInput || !pending) {
      return { recommended: [], avoid: [] }
    }
    return deriveQuickTargetHints(stepGuide, pending, checkInput)
  }, [guideMode, stepGuide, checkInput, pending])

  const avoidMap = useMemo(
    () => new Map(quickHints.avoid.map((item) => [item.jackRef, item.reason])),
    [quickHints.avoid],
  )

  const recommendedEntries = useMemo(() => {
    if (!quickHints.recommended.length) return []
    const needle = query.trim().toLowerCase()
    const jackByRef = new Map(jacks.map((jack) => [jack.ref, jack]))
    return quickHints.recommended.flatMap((suggestion) => {
      const jack = jackByRef.get(suggestion.jackRef)
      if (!jack) return []
      if (pendingRewire && jack.ref === pendingRewire.fixedJack) return []
      if (needle) {
        const haystack = `${jack.deviceName} ${jack.label} ${jack.id} ${jack.ref} ${suggestion.reason}`.toLowerCase()
        if (!haystack.includes(needle)) return []
      }
      return [{ jack, suggestion }]
    })
  }, [quickHints.recommended, jacks, pendingRewire, query])

  const grouped = useMemo(() => {
    if (!pending) return []
    const sourceInstance = pending.slice(0, pending.indexOf('.'))
    const needle = query.trim().toLowerCase()
    const byDevice = new Map<
      string,
      { instanceId: string; deviceName: string; category: DeviceCategory; jacks: WiringJack[] }
    >()

    for (const jack of jacks) {
      if (jack.ref === pending) continue
      if (pendingRewire && jack.ref === pendingRewire.fixedJack) continue
      if (needle) {
        const haystack = `${jack.deviceName} ${jack.label} ${jack.id} ${jack.ref}`.toLowerCase()
        if (!haystack.includes(needle)) continue
      }
      const existing = byDevice.get(jack.instanceId)
      if (existing) {
        existing.jacks.push(jack)
        continue
      }
      const info = placementInfo.get(jack.instanceId)
      const category = classifyDevice(
        jack.instanceId,
        info?.assetId ?? '',
        info?.kind ?? 'module',
        sourceInstance,
        desktopIds,
      )
      byDevice.set(jack.instanceId, {
        instanceId: jack.instanceId,
        deviceName: jack.deviceName,
        category,
        jacks: [jack],
      })
    }

    return [...byDevice.values()].sort((a, b) => {
      const catDiff = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)
      if (catDiff !== 0) return catDiff
      return a.deviceName.localeCompare(b.deviceName, 'zh-CN')
    })
  }, [pending, pendingRewire, jacks, query, placementInfo, desktopIds])

  if (!pending || isDraggingWire) return null

  const expanded = manualOpen !== null ? manualOpen : autoOpen
  if (!expanded) {
    return (
      <Button
        size="xs"
        variant="outline"
        data-quick-target-expand
        aria-label="展开快捷接线落点"
        title="展开快捷接线落点面板（保持当前拉线）"
        className="absolute top-11 right-2.5 z-20 gap-1 bg-background/95 shadow-sm"
        onClick={() => useBenchView.getState().setQuickTargetDockManualOpen(true)}
      >
        <PanelRightOpen className="size-3.5" />
        <span>快捷落点</span>
      </Button>
    )
  }

  return (
    <aside
      aria-label="快捷接线落点"
      data-quick-target-dock
      data-source-jack={pending}
      className="absolute top-11 right-2.5 bottom-2.5 z-20 flex w-56 xl:w-64 flex-col rounded-md border bg-background/95 shadow-md"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b px-2.5 py-2">
        <div className="min-w-0">
          <h3 className="text-xs font-medium text-foreground">{pendingRewire ? '快捷改接落点' : '快捷接线落点'}</h3>
          <p className="truncate text-xs text-primary" title={jackName(pending)}>
            {pendingRewire ? `固定端：${jackName(pending)}` : `起点：${jackName(pending)}`}
          </p>
        </div>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="收起快捷落点"
          title="收起快捷落点面板（保持当前拉线，按 Esc 或点左上角 × 取消）"
          data-quick-target-collapse
          onClick={() => useBenchView.getState().setQuickTargetDockManualOpen(false)}
        >
          <PanelRightClose />
        </Button>
      </div>
      <div className="shrink-0 space-y-2 border-b p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索设备或插孔…"
            aria-label="搜索快捷落点"
            data-quick-target-search
            className="h-7 pl-7 text-xs"
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={autoOpenSwitchId} className="truncate text-xs text-muted-foreground">
            接线时自动弹出
          </label>
          <Switch
            id={autoOpenSwitchId}
            size="sm"
            aria-label="接线时自动弹出快捷落点"
            data-auto-quick-target-switch
            checked={autoOpen}
            onCheckedChange={(checked) => {
              useBenchView.getState().setQuickTargetDockManualOpen(null)
              void settingsStore.getState().updateSettings({ autoOpenQuickTargetDock: checked })
            }}
          />
        </div>
        {!pendingRewire && (
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={switchId} className="truncate text-xs text-muted-foreground">
              连续从此孔引出（或按 Shift）
            </label>
            <Switch
              id={switchId}
              size="sm"
              aria-label="连续从此孔引出"
              data-continuous-wiring-switch
              checked={continuous}
              onCheckedChange={setContinuous}
            />
          </div>
        )}
      </div>
      <ScrollArea type="auto" className="min-h-0 flex-1">
        <div className="space-y-3 p-2">
          {recommendedEntries.length > 0 && (
            <div data-quick-target-recommended className="space-y-1.5 rounded-sm border bg-muted/40 p-2">
              <div className="text-xs font-medium text-foreground">当前步骤建议落点</div>
              <div className="space-y-1">
                {recommendedEntries.map(({ jack, suggestion }) => {
                  const linked = alreadyLinkedToSource.has(jack.ref)
                  const isMeasure = suggestion.kind === 'measure'
                  return (
                    <Button
                      key={`rec:${jack.ref}`}
                      size="xs"
                      variant="outline"
                      disabled={linked}
                      data-quick-target-rec-jack={jack.ref}
                      title={`${jack.deviceName} · ${jack.label}（${jack.id}）· ${suggestion.reason}`}
                      className={cn(
                        'h-auto w-full justify-start gap-1.5 px-2 py-1.5 text-left text-xs',
                        suggestion.primary
                          ? isMeasure
                            ? 'border-warning bg-warning/10'
                            : 'border-primary bg-primary/10'
                          : isMeasure
                            ? 'border-warning/60'
                            : 'border-primary/50',
                      )}
                      onMouseEnter={() => useBenchView.getState().setHover({ hoveredJack: jack.ref })}
                      onFocus={() => useBenchView.getState().setHover({ hoveredJack: jack.ref })}
                      onMouseLeave={() => {
                        if (useBenchView.getState().hoveredJack === jack.ref) {
                          useBenchView.getState().setHover({ hoveredJack: null })
                        }
                      }}
                      onBlur={() => {
                        if (useBenchView.getState().hoveredJack === jack.ref) {
                          useBenchView.getState().setHover({ hoveredJack: null })
                        }
                      }}
                      onClick={(event) => {
                        const keepSource = !pendingRewire && (continuous || event.shiftKey)
                        const ok = circuitStore.getState().completeConnection(jack.ref, { keepSource })
                        if (ok && useBenchView.getState().hoveredJack === jack.ref) {
                          useBenchView.getState().setHover({ hoveredJack: null })
                        }
                      }}
                    >
                      {isMeasure ? (
                        <Gauge className="size-3 shrink-0 text-warning" />
                      ) : (
                        <Cable className="size-3 shrink-0 text-primary" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1 font-medium text-foreground">
                          <span className="truncate">
                            {jack.deviceName} · {jack.label}
                          </span>
                          {suggestion.primary && (
                            <span
                              className={cn(
                                'shrink-0 rounded-sm px-1 py-0.5 text-xs leading-none font-medium',
                                isMeasure ? 'bg-warning/20 text-warning' : 'bg-primary text-primary-foreground',
                              )}
                            >
                              目标
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-muted-foreground">{suggestion.reason}</span>
                      </span>
                    </Button>
                  )
                })}
              </div>
            </div>
          )}
          {quickHints.avoid.length > 0 && (
            <div
              data-quick-target-avoid
              className="flex items-start gap-1.5 rounded-sm border border-warning/40 bg-muted/30 px-2 py-1.5 text-xs text-muted-foreground"
            >
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
              <span>当前起点是测量点，请接入对应电表端子，不要直接用导线短接另一测量端。</span>
            </div>
          )}
          {grouped.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">未找到匹配的端子。</p>
          ) : (
            grouped.map((group) => (
              <div key={group.instanceId} className="space-y-1.5" data-quick-target-group={group.instanceId}>
                <div className="flex items-center justify-between gap-1 text-xs font-medium text-muted-foreground">
                  <span className="truncate">{group.deviceName}</span>
                  {group.category === 'sameDevice' && <span className="shrink-0 font-normal">本设备</span>}
                </div>
                <div className="flex flex-wrap gap-1">
                  {group.jacks.map((jack) => {
                    const linked = alreadyLinkedToSource.has(jack.ref)
                    const isOriginal = pendingRewire?.originalJack === jack.ref
                    const avoidReason = avoidMap.get(jack.ref)
                    return (
                      <Button
                        key={jack.ref}
                        size="xs"
                        variant="outline"
                        disabled={linked}
                        data-quick-target-jack={jack.ref}
                        title={`${jack.deviceName} · ${jack.label}（${jack.id}）${linked ? ' · 已连接' : ''}${avoidReason ? ` · ${avoidReason}` : ''}`}
                        className={cn(
                          'h-6 max-w-full px-2 text-xs',
                          isOriginal && 'border-primary/50 text-primary',
                          avoidReason && !linked && 'border-warning/60 text-muted-foreground',
                        )}
                        onMouseEnter={() => useBenchView.getState().setHover({ hoveredJack: jack.ref })}
                        onFocus={() => useBenchView.getState().setHover({ hoveredJack: jack.ref })}
                        onMouseLeave={() => {
                          if (useBenchView.getState().hoveredJack === jack.ref) {
                            useBenchView.getState().setHover({ hoveredJack: null })
                          }
                        }}
                        onBlur={() => {
                          if (useBenchView.getState().hoveredJack === jack.ref) {
                            useBenchView.getState().setHover({ hoveredJack: null })
                          }
                        }}
                        onClick={(event) => {
                          const keepSource = !pendingRewire && (continuous || event.shiftKey)
                          const ok = circuitStore.getState().completeConnection(jack.ref, { keepSource })
                          if (ok && useBenchView.getState().hoveredJack === jack.ref) {
                            useBenchView.getState().setHover({ hoveredJack: null })
                          }
                        }}
                      >
                        <span className="truncate">{jack.label}</span>
                        {linked && <span className="text-muted-foreground">已连</span>}
                        {!linked && avoidReason && <span className="text-warning">勿短接</span>}
                      </Button>
                    )
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </ScrollArea>
    </aside>
  )
}
