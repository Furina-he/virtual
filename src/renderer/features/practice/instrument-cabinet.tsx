import { useDraggable } from '@dnd-kit/react'
import type { Instrument } from '@shared/schema/instrument'
import { ChevronDown, ChevronRight, GripVertical, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { useBenchView } from '@/three/bench-view'
import { INSTRUMENT_DRAG_TYPE, useInstrumentPlacement } from './instrument-placement'
import { instrumentCatalog } from './practice-content'
import { circuitStore, desktopSlots, placeInstrumentInFirstSlot, slotDisplayName, useCircuit } from './wiring-state'

function CabinetInstrument({
  instrument,
  disabled,
  recommended = false,
  highlighted = false,
}: {
  instrument: Instrument
  disabled: boolean
  recommended?: boolean
  highlighted?: boolean
}) {
  const { ref, isDragging } = useDraggable({
    id: `cabinet-${instrument.id}`,
    type: INSTRUMENT_DRAG_TYPE,
    data: { instrumentId: instrument.id },
    disabled,
  })
  return (
    <div
      data-cabinet-recommended={recommended ? 'true' : undefined}
      data-cabinet-highlighted={highlighted ? 'true' : undefined}
      className={cn(
        'flex items-stretch gap-1 rounded-md',
        highlighted && 'ring-2 ring-primary ring-offset-1',
        !highlighted && recommended && 'ring-1 ring-warning/60',
      )}
    >
      <Button
        ref={ref}
        variant="outline"
        className="h-auto min-w-0 flex-1 justify-start gap-2 whitespace-normal py-2 text-left"
        aria-label={`拖放 ${instrument.name}`}
        aria-describedby="cabinet-instructions"
        disabled={disabled}
        data-instrument-id={instrument.id}
        data-dragging={isDragging}
      >
        <GripVertical className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block">{instrument.name}</span>
          {recommended && <span className="block text-xs font-normal text-warning">本步需要</span>}
        </span>
      </Button>
      <Button
        size="sm"
        variant={highlighted || recommended ? 'default' : 'secondary'}
        className="h-auto shrink-0 px-2"
        aria-label={`放置 ${instrument.name}`}
        title={`一键放置 ${instrument.name} 到首个空闲台面安装位`}
        onClick={() => {
          const ok = placeInstrumentInFirstSlot(instrument.id)
          if (ok && useBenchView.getState().highlightedCabinetInstrumentId === instrument.id) {
            useBenchView.getState().highlightCabinetInstrument(null)
          }
        }}
      >
        <Plus />
        上台
      </Button>
    </div>
  )
}

export function InstrumentCabinet({
  collapsed = false,
  onToggleCollapse,
  recommendedInstrumentIds,
}: {
  collapsed?: boolean
  onToggleCollapse?: (collapsed: boolean) => void
  /** 引导模式下当前步骤尚待上台的台式仪表 ID 列表；自主模式传空。 */
  recommendedInstrumentIds?: readonly string[]
}) {
  const { allowedInstruments } = useInstrumentPlacement()
  const powered = useCircuit((state) => state.powered)
  const placed = useCircuit((state) => state.placedInstruments)
  const highlightedInstrumentId = useBenchView((state) => state.highlightedCabinetInstrumentId)
  const placedIds = new Set(placed.map((item) => item.instrumentId))
  const recommendedSet = new Set(recommendedInstrumentIds ?? [])
  const available = instrumentCatalog.filter(
    (instrument) => instrument.mounting === 'desktop' && allowedInstruments.includes(instrument.id),
  )
  return (
    <Collapsible
      open={!collapsed}
      onOpenChange={(open) => onToggleCollapse?.(!open)}
      className="flex h-full min-h-0 flex-col"
    >
      <section
        aria-label="仪表柜"
        className="flex h-full min-h-0 flex-col"
        data-placed-count={placed.length}
        data-cabinet-collapsed={collapsed ? 'true' : 'false'}
      >
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b px-3">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-sm font-medium">仪表柜</h2>
            <span className="font-mono text-xs text-muted-foreground">已放 {placed.length} 台</span>
          </div>
          {onToggleCollapse && (
            <CollapsibleTrigger asChild>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={collapsed ? '展开仪表柜' : '收起仪表柜'}
                title={collapsed ? '展开仪表柜' : '收起仪表柜为单行摘要'}
              >
                {collapsed ? <ChevronRight /> : <ChevronDown />}
              </Button>
            </CollapsibleTrigger>
          )}
        </div>
        <CollapsibleContent className="min-h-0 flex-1 overflow-auto">
          <div className="space-y-3 p-3">
            <p id="cabinet-instructions" className="text-xs text-muted-foreground">
              拖动仪表到台面安装位或点击“上台”自动入位，并自行连接表笔。固定仪表保留在控制屏。
            </p>
            {powered && <p className="text-xs text-warning">请先断电，再放置或移除仪表。</p>}
            <div className="space-y-2">
              {available.map((instrument) => (
                <CabinetInstrument
                  key={instrument.id}
                  instrument={instrument}
                  disabled={powered}
                  recommended={recommendedSet.has(instrument.id) && !placedIds.has(instrument.id)}
                  highlighted={highlightedInstrumentId === instrument.id}
                />
              ))}
              {!available.length && <p className="text-xs text-muted-foreground">当前任务没有可选的台式仪表。</p>}
            </div>
            <div className="border-t pt-3">
              <h3 className="mb-2 text-xs font-medium">台面仪表 · {placed.length}</h3>
              {placed.length ? (
                <ul className="divide-y">
                  {placed.map((instrument) => {
                    const displayName =
                      instrumentCatalog.find((item) => item.id === instrument.instrumentId)?.name ??
                      instrument.instrumentId
                    const slotLabel = slotDisplayName(instrument.slot)
                    return (
                      <li
                        key={instrument.instanceId}
                        className="flex items-center gap-1.5 py-1.5"
                        data-placed-instrument={instrument.instanceId}
                        data-instance-id={instrument.instanceId}
                        data-slot-id={instrument.slot}
                        title={`${displayName} · ${slotLabel}${instrument.offsetXZ ? '（已微调）' : ''}`}
                      >
                        <span className="min-w-0 flex-1 truncate text-xs">{displayName}</span>
                        <Select
                          value={instrument.slot}
                          disabled={powered}
                          onValueChange={(nextSlot) =>
                            circuitStore.getState().moveInstrument(instrument.instanceId, nextSlot)
                          }
                        >
                          <SelectTrigger
                            size="sm"
                            aria-label={`调整 ${displayName} 台面位置`}
                            className="h-6 w-24 shrink-0 px-1.5 text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {desktopSlots.map((slot) => {
                              const occupiedBy = placed.find(
                                (other) => other.instanceId !== instrument.instanceId && other.slot === slot.id,
                              )
                              return (
                                <SelectItem key={slot.id} value={slot.id}>
                                  {slotDisplayName(slot.id)}
                                  {occupiedBy ? '（互换）' : ''}
                                </SelectItem>
                              )
                            })}
                          </SelectContent>
                        </Select>
                        {instrument.offsetXZ && (
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={`归位 ${instrument.instanceId}`}
                            title="恢复到当前台面标准安装位（保持接线）"
                            disabled={powered}
                            onClick={() =>
                              circuitStore.getState().moveInstrument(instrument.instanceId, instrument.slot)
                            }
                          >
                            <RotateCcw className="size-3" />
                          </Button>
                        )}
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={`移除 ${instrument.instanceId}`}
                          disabled={powered}
                          onClick={() => circuitStore.getState().removeInstrument(instrument.instanceId)}
                        >
                          <Trash2 />
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">台面尚未放置仪表。选表不会自动接线。</p>
              )}
              <p className="mt-2 text-xs text-muted-foreground">移除仪表会同时移除其外部接线，可用 Ctrl+Z 一并撤销。</p>
            </div>
          </div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}
