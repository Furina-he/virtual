import { X } from 'lucide-react'
import { useCallback, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { findProject, projectSchematic, projectSchematicSvg } from '@/features/practice/practice-content'
import { publishSchematicAction, useSchematicPopoutState } from './schematic-sync'
import { InteractiveSvgCanvas } from './schematic-viewer'

/** 独立原理图对照窗口（可与主窗口 3D 台面并排对照、双向高亮与直接点击连线）。 */
export function SchematicPopoutWindow() {
  const synced = useSchematicPopoutState()
  const project = useMemo(() => findProject(synced?.projectId ?? undefined), [synced?.projectId])
  const schematicUrl = project ? projectSchematic(project) : undefined
  const svgText = project ? projectSchematicSvg(project) : undefined

  const wiredSet = useMemo(() => new Set(synced?.wiredJacks ?? []), [synced?.wiredJacks])
  const guideSet = useMemo(() => new Set(synced?.guideHighlightedJacks ?? []), [synced?.guideHighlightedJacks])
  const availableJacksKey = (synced?.availableJackRefs ?? []).join('\n')
  const stableAvailableJackRefs = useMemo(
    () => (availableJacksKey ? availableJacksKey.split('\n') : []),
    [availableJacksKey],
  )

  const handleHover = useCallback((jackRef: string | null) => {
    publishSchematicAction({ kind: 'hover', jackRef })
  }, [])

  const handleClick = useCallback((jackRef: string, options: { shiftKey: boolean }) => {
    publishSchematicAction({ kind: 'click', jackRef, shiftKey: options.shiftKey })
  }, [])

  if (!project || !schematicUrl || !svgText || !synced) {
    return (
      <main className="flex h-screen items-center justify-center p-6 text-sm text-muted-foreground">
        等待主工作台同步当前项目原理图…
      </main>
    )
  }

  return (
    <main className="flex h-screen flex-col bg-background text-foreground">
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b px-3">
        <h1 className="truncate text-sm font-medium">
          {project.id} {project.title} · 交互式原理图
        </h1>
        {synced.pendingJack && (
          <div className="flex shrink-0 items-center gap-1.5 text-xs">
            <span className="font-mono text-primary" title={synced.pendingJack}>
              {synced.pendingRewire ? '改接固定端' : '待接线起点'}：{synced.pendingJackLabel ?? synced.pendingJack}
            </span>
            <Button
              size="xs"
              variant="ghost"
              aria-label="取消待接线"
              onClick={() => publishSchematicAction({ kind: 'cancel', jackRef: null })}
            >
              <X className="size-3" />
              取消
            </Button>
          </div>
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col p-3">
        <InteractiveSvgCanvas
          schematicUrl={schematicUrl}
          svgText={svgText}
          imageAlt={`${project.id} 独立窗口原理图`}
          hideReferenceWiring={Boolean(synced.hideReferenceWiring)}
          availableJackRefs={stableAvailableJackRefs}
          wiredJacks={wiredSet}
          wiredPairs={synced.wiredPairs}
          activeJack={synced.activeJack}
          pendingJack={synced.pendingJack}
          guideHighlightedJacks={guideSet}
          guidePair={synced.guidePair}
          guideTone={synced.guideTone}
          syncBenchHover={false}
          zoomable
          enableWheelZoom
          fitToViewport
          className="flex min-h-0 flex-1 flex-col"
          viewportClassName="flex min-h-0 flex-1 items-center justify-center"
          onHoverJack={handleHover}
          onClickJack={handleClick}
        />
      </div>
    </main>
  )
}
