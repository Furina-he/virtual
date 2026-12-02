import { isMeasurementInstrument } from '@domain/instruments'
import {
  buildStepViewList,
  columnPoint,
  compactDeviceName,
  currentTaskStep,
  GUIDE_MODE_LABELS,
  GUIDE_MODES,
  measurementUnit,
  measurePointLabelMap,
  resolveGuideModePolicy,
  type StepGuide,
  type StepMeasureGuideItem,
  type StepPrimaryAction,
  summarizeStepTitle,
} from '@domain/task'
import type { Project } from '@shared/schema/project'
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUpDown,
  Box,
  Cable,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleDot,
  Crosshair,
  Gauge,
  Plus,
  Power,
  Save,
  SlidersHorizontal,
  Table2,
  Trash2,
  Zap,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { formatEngineeringValue } from '@/components/instruments/rotary-knob-values'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { useInstrumentPanels } from '@/stores/instrument-panels'
import {
  completeCurrentTaskStep,
  evaluateTaskCompetition,
  focusTaskStep,
  formatTaskCellValue,
  parseTaskCellDraft,
  recordNextTaskRowReadings,
  recordTaskReadings,
  removeReportScreenshot,
  selectTaskRow,
  selectTaskSource,
  selectTaskTable,
  setTaskGuideMode,
  setTaskQuestionAnswer,
  startTaskCompetition,
  taskCellKey,
  tickTaskCompetition,
  useTask,
  writeTaskCell,
} from '@/stores/task'
import { useBenchView } from '@/three/bench-view'
import type { CapturedMeasurement } from '../../../domain/task'

export { completeCurrentTaskStep, recordTaskReadings } from '@/stores/task'

type TaskColumn = Project['dataTables'][number]['columns'][number]

function formatCountdown(seconds: number): string {
  const mm = Math.floor(seconds / 60)
  const ss = seconds % 60
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
}

function CompetitionBanner({ project }: { project: Project }) {
  const spec = project.competition
  const competition = useTask((state) => state.competition)
  useEffect(() => {
    if (!spec || competition.status !== 'running') return
    const timer = window.setInterval(() => tickTaskCompetition(project), 1000)
    return () => window.clearInterval(timer)
  }, [project, spec, competition.status])
  if (!spec) return null
  const statusLabel =
    competition.status === 'passed'
      ? '已达标'
      : competition.status === 'expired'
        ? '已超时'
        : competition.status === 'running'
          ? '计时中'
          : '未开始'
  return (
    <section
      aria-label="竞赛指标验收"
      data-competition-panel
      data-competition-status={competition.status}
      data-competition-score={competition.scorePct}
      className="space-y-2 rounded-sm border bg-muted/30 p-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium">{spec.title}</span>
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {statusLabel} · {formatCountdown(competition.remainingSec)}
        </span>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{spec.brief}</p>
      <ul className="space-y-1 text-xs">
        {spec.criteria.map((criterion) => {
          const res = competition.results[criterion.id]
          return (
            <li
              key={criterion.id}
              data-criterion-id={criterion.id}
              data-criterion-passed={res?.passed ? 'true' : 'false'}
              className="flex items-center justify-between gap-2"
            >
              <span className="truncate">
                {criterion.label}（{criterion.min}~{criterion.max} {criterion.unit}）
              </span>
              <span
                className={cn(
                  'shrink-0 font-mono tabular-nums',
                  res?.passed ? 'text-success' : res ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                {res?.passed
                  ? `${res.measured?.toFixed(1) ?? ''} ${criterion.unit} ✓`
                  : res?.measured !== null && res?.measured !== undefined
                    ? `${res.measured.toFixed(1)} ${criterion.unit}`
                    : '待核验'}
              </span>
            </li>
          )
        })}
      </ul>
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <span className="font-mono text-xs tabular-nums">
          达成度：{competition.passedCount}/{spec.criteria.length}（{competition.scorePct}%）
        </span>
        <div className="flex items-center gap-1.5">
          {competition.status === 'idle' && (
            <Button size="xs" variant="outline" onClick={() => startTaskCompetition(project)}>
              开始竞赛
            </Button>
          )}
          <Button
            size="xs"
            variant="secondary"
            disabled={competition.status === 'expired'}
            onClick={() => evaluateTaskCompetition(project)}
          >
            核验竞赛指标
          </Button>
        </div>
      </div>
    </section>
  )
}

function TaskFeedback({
  live = true,
  onFocusBenchInstrument,
  onFocusModuleControl,
}: {
  live?: boolean
  onFocusBenchInstrument?: (instanceId: string, options?: { channelIndex?: number }) => void
  onFocusModuleControl?: (controlRef?: string) => void
}) {
  const notice = useTask((state) => state.notice)
  const noticeDetail = useTask((state) => state.noticeDetail)
  const diagnostic = useTask((state) => state.diagnostic)
  const guideMode = useTask((state) => state.guideMode)
  const warnings = useTask((state) => state.warnings)
  const settingGroups = guideMode === 'guided' ? (diagnostic?.settingGroups ?? []) : []
  if (!notice && !warnings.length && !settingGroups.length) return null
  return (
    <div
      role={live ? 'status' : undefined}
      aria-live={live ? 'polite' : undefined}
      aria-atomic="true"
      className="space-y-1.5"
    >
      {notice && (
        <p data-task-notice title={noticeDetail ?? notice} className="text-xs leading-relaxed">
          {notice}
        </p>
      )}
      {settingGroups.length > 0 && (
        <ul data-task-diagnostic-actions className="space-y-1">
          {settingGroups.map((group) => {
            const scopeName = group.channelId ? `${group.shortName} ${group.channelId}` : group.shortName
            return (
              <li
                key={group.key}
                className="flex flex-wrap items-center justify-between gap-1.5 rounded-sm border border-warning/50 bg-warning/5 px-2 py-1 text-xs"
              >
                <span className="min-w-0 flex-1 text-foreground">
                  <span className="font-medium">{scopeName}：</span>
                  {group.diffs
                    .map((d) => {
                      const lbl =
                        group.channelId && d.label.startsWith(`${group.channelId} `)
                          ? d.label.slice(group.channelId.length + 1)
                          : d.label
                      return `${lbl} ${d.currentText} → ${d.targetText}`
                    })
                    .join('，')}
                </span>
                {group.ownerKind === 'instrument' && onFocusBenchInstrument && (
                  <Button
                    size="xs"
                    variant="outline"
                    className="h-5 shrink-0 px-1.5"
                    onClick={() =>
                      onFocusBenchInstrument(group.instanceId, {
                        ...(group.channelIndex !== undefined ? { channelIndex: group.channelIndex } : {}),
                      })
                    }
                  >
                    打开{scopeName}
                  </Button>
                )}
                {group.ownerKind === 'module' && onFocusModuleControl && (
                  <Button
                    size="xs"
                    variant="outline"
                    className="h-5 shrink-0 px-1.5"
                    onClick={() => onFocusModuleControl(group.diffs[0]?.ref)}
                  >
                    打开模块控件
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {!!warnings.length && (
        <ul data-task-warnings className="list-disc space-y-1 pl-4 text-xs text-warning">
          {warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function TaskCellInput({
  project,
  tableId,
  tableTitle,
  row,
  column,
  value,
  capture,
  sourceTitle,
}: {
  project: Project
  tableId: string
  tableTitle: string
  row: number
  column: TaskColumn
  value: number | null
  capture?: CapturedMeasurement
  sourceTitle?: string
}) {
  const [draft, setDraft] = useState(formatTaskCellValue(value))
  const [error, setError] = useState<string | null>(null)
  const editing = useRef(false)
  const dirty = useRef(false)
  const errorId = useId()
  const captureId = useId()
  const point = project.reference.measurePoints.find((item) => item.id === columnPoint(column, row))
  const siUnit = point ? measurementUnit(point) : (column.unit ?? '')
  useEffect(() => {
    if (!editing.current && !dirty.current) {
      setDraft(formatTaskCellValue(value))
      setError(null)
      dirty.current = false
    }
  }, [value])
  const commit = () => {
    editing.current = false
    if (!dirty.current) return
    const parsed = parseTaskCellDraft(draft)
    if (!parsed.ok) {
      setError(parsed.message)
      return
    }
    if (!writeTaskCell(project, tableId, row, column.id, parsed.value)) {
      setError('该单元格未更新，请查看记录反馈。')
      return
    }
    dirty.current = false
    setError(null)
    setDraft(formatTaskCellValue(parsed.value))
  }
  const source =
    point?.indicator && capture && point.indicator === `${capture.instanceId}.${capture.channelId}`
      ? `板载指示 ${column.title}`
      : `${sourceTitle ?? '仪表'}${capture?.channelId ? ` ${capture.channelId}` : ''}`
  const captureLabel = capture ? `来自 ${source} · ${formatEngineeringValue(capture.referenceValueSI, siUnit)}` : ''
  const captureTitle = capture
    ? `来自 ${source} · 原始显示 ${formatTaskCellValue(capture.displayValueSI)} ${siUnit}，参考方向 ${formatTaskCellValue(capture.referenceValueSI)} ${siUnit}`
    : ''
  const describedBy = [error ? errorId : '', capture ? captureId : ''].filter(Boolean).join(' ') || undefined
  return (
    <div className="min-w-20 space-y-1">
      <Input
        type="text"
        inputMode="decimal"
        value={draft}
        disabled={Boolean(column.computed)}
        aria-label={`${tableTitle} 第 ${row + 1} 行 ${column.title}${column.unit ? ` (${column.unit})` : ''}`}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        data-table-id={tableId}
        data-column-id={column.id}
        data-row-index={row}
        data-measure-point={point?.id ?? ''}
        data-captured-from={capture?.instanceId ?? ''}
        data-captured-channel={capture?.channelId ?? ''}
        data-reference-value-si={capture?.referenceValueSI}
        data-requested-window-sec={capture?.requestedWindowSec}
        data-captured-window={capture?.window ? JSON.stringify(capture.window) : ''}
        data-captured-statistics={capture?.statistics ? JSON.stringify(capture.statistics) : ''}
        placeholder={column.computed ? '等待测量数据' : '未记录'}
        className="font-mono text-xs"
        onFocus={() => {
          editing.current = true
        }}
        onChange={(event) => {
          editing.current = true
          dirty.current = true
          setDraft(event.target.value)
          setError(null)
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            editing.current = false
            dirty.current = false
            setError(null)
            setDraft(formatTaskCellValue(value))
          }
        }}
      />
      {error && (
        <p id={errorId} role="alert" className="max-w-48 whitespace-normal text-xs text-destructive">
          {error}
        </p>
      )}
      {capture && (
        <span
          id={captureId}
          title={captureTitle}
          className="block max-w-28 truncate font-mono text-xs text-muted-foreground"
        >
          {captureLabel}
        </span>
      )}
    </div>
  )
}

export function TaskDataPanel({
  project,
  onFocusBenchInstrument,
  onFocusModuleControl,
}: {
  project?: Project
  onFocusBenchInstrument?: (instanceId: string, options?: { channelIndex?: number }) => void
  onFocusModuleControl?: (controlRef?: string) => void
}) {
  const state = useTask((value) => value)
  const panels = useInstrumentPanels((value) => value.panels)
  const tableSelectId = useId()
  const rowSelectId = useId()
  const sourceSelectId = useId()
  const sources = panels.flatMap((panel) =>
    isMeasurementInstrument(panel.instrument)
      ? [{ id: panel.id, title: panel.title }]
      : [
          ...(panel.instrument.scope?.channels ?? []).map((channel) => ({
            id: `${panel.id}.${channel.id}`,
            title: `${panel.title} ${channel.label}`,
          })),
          ...(panel.instrument.scope?.channels ?? []).flatMap((positive) =>
            (panel.instrument.scope?.channels ?? []).flatMap((negative) =>
              positive.id === negative.id
                ? []
                : [
                    {
                      id: `${panel.id}.${positive.id}-${negative.id}`,
                      title: `${panel.title} ${positive.label}−${negative.label}（同步差分）`,
                    },
                  ],
            ),
          ),
        ],
  )
  if (!project) return <p className="p-3 text-sm text-muted-foreground">当前未选择有效实训项目。</p>
  const step = currentTaskStep(project, state.task)
  const table = project.dataTables.find((item) => item.id === state.selectedTable)
  const rows = Array.from({ length: table?.rows ?? 0 }, (_, index) => ({
    index,
    id: JSON.stringify([table?.id, index]),
  }))
  const initialized = state.projectId === project.id
  const sourcePresent = state.selectedSource === 'auto' || sources.some((source) => source.id === state.selectedSource)
  return (
    <section
      aria-label="实训数据记录"
      data-task-project={project.id}
      data-task-table={state.selectedTable}
      data-current-step={initialized ? (step?.id ?? '') : ''}
      data-completed-count={initialized ? state.task.completedSteps.length : 0}
      className="min-w-0 space-y-3 p-3"
    >
      {!initialized ? (
        <p className="text-sm text-muted-foreground">正在初始化项目记录。</p>
      ) : !project.dataTables.length ? (
        <p className="text-sm text-muted-foreground">本项目尚未配置数据记录表。仪表功能验证不替代正式实训记录。</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex w-48 min-w-0 flex-col gap-1">
              <label htmlFor={tableSelectId} className="text-xs text-muted-foreground">
                记录数据表
              </label>
              <Select value={state.selectedTable} onValueChange={(value) => selectTaskTable(project, value)}>
                <SelectTrigger id={tableSelectId} className="w-full">
                  <SelectValue placeholder="选择数据表" />
                </SelectTrigger>
                <SelectContent>
                  {project.dataTables.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex w-24 flex-col gap-1">
              <label htmlFor={rowSelectId} className="text-xs text-muted-foreground">
                记录行
              </label>
              <Select
                value={String(state.selectedRow)}
                onValueChange={(value) => selectTaskRow(project, Number(value))}
                disabled={!table}
              >
                <SelectTrigger id={rowSelectId} className="w-full">
                  <SelectValue placeholder="选择行" />
                </SelectTrigger>
                <SelectContent>
                  {rows.map((row) => (
                    <SelectItem key={row.id} value={String(row.index)}>
                      第 {row.index + 1} 行
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex w-56 min-w-0 flex-col gap-1">
              <label htmlFor={sourceSelectId} className="text-xs text-muted-foreground">
                记录来源仪表
              </label>
              <Select value={state.selectedSource} onValueChange={selectTaskSource}>
                <SelectTrigger id={sourceSelectId} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">自动匹配已接线仪表</SelectItem>
                  {sources.map((source) => {
                    const duplicated = sources.filter((entry) => entry.title === source.title).length > 1
                    return (
                      <SelectItem key={source.id} value={source.id} data-source-id={source.id}>
                        {duplicated ? `${source.title}（${source.id}）` : source.title}
                      </SelectItem>
                    )
                  })}
                  {!sourcePresent && (
                    <SelectItem value={state.selectedSource} disabled>
                      {state.selectedSource}（已移除）
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
            <Button variant="outline" onClick={() => recordTaskReadings(project)} disabled={!table}>
              记录当前行读数
            </Button>
            {table && table.rows > 1 && (
              <Button variant="outline" onClick={() => recordNextTaskRowReadings(project)}>
                记录至下一空行
              </Button>
            )}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            可手填有限数值，留空清除。快捷记录仅写入当前真实仪表所测的绑定列，按测量点参考方向保留符号；未接入的列保持原值。
          </p>
          {table && (
            <Table aria-label={table.title} data-table-id={table.id}>
              <TableCaption>{table.title}</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">行</TableHead>
                  {table.columns.map((column) => (
                    <TableHead key={column.id} scope="col" data-column-id={column.id}>
                      {column.title}
                      {column.unit && (
                        <span className="ml-1 font-mono text-xs text-muted-foreground">({column.unit})</span>
                      )}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow
                    key={row.id}
                    data-row-index={row.index}
                    data-state={row.index === state.selectedRow ? 'selected' : undefined}
                  >
                    <TableCell className="font-mono text-xs">{row.index + 1}</TableCell>
                    {table.columns.map((column) => {
                      const capture = state.captures[taskCellKey(table.id, row.index, column.id)]
                      const sourceTitle = capture
                        ? panels.find((panel) => panel.id === capture.instanceId)?.title
                        : undefined
                      return (
                        <TableCell key={column.id} data-column-id={column.id}>
                          <TaskCellInput
                            key={JSON.stringify([project.id, row.id, column.id, state.resetVersion])}
                            project={project}
                            tableId={table.id}
                            tableTitle={table.title}
                            row={row.index}
                            column={column}
                            value={state.task.tables[table.id]?.[row.index]?.[column.id] ?? null}
                            capture={capture}
                            sourceTitle={sourceTitle}
                          />
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </>
      )}
      <TaskFeedback onFocusBenchInstrument={onFocusBenchInstrument} onFocusModuleControl={onFocusModuleControl} />
      <section aria-label="报告波形截图" data-report-screenshots className="space-y-2 border-t pt-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium">报告波形截图（{state.screenshots.length}）</h3>
        </div>
        {state.screenshots.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            可在示波器面板点击“截图入报告”，将当前波形（含 X-Y 模式或双光标读数）保存为报告附图。
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
            {state.screenshots.map((shot) => (
              <figure
                key={shot.id}
                data-screenshot-id={shot.id}
                data-screenshot-mode={shot.displayMode}
                className="flex flex-col gap-2 rounded-md border p-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <figcaption className="truncate text-xs font-medium">{shot.title}</figcaption>
                  <Button
                    size="xs"
                    variant="ghost"
                    aria-label={`删除 ${shot.title}`}
                    onClick={() => removeReportScreenshot(shot.id)}
                  >
                    删除
                  </Button>
                </div>
                <img
                  src={shot.dataUrl}
                  alt={shot.title}
                  className="aspect-video w-full rounded-sm border object-contain"
                />
                <p className="font-mono text-xs text-muted-foreground">{shot.summaryText}</p>
              </figure>
            ))}
          </div>
        )}
      </section>
    </section>
  )
}

function MeasureKindIcon({ item }: { item: StepMeasureGuideItem }) {
  if (item.status === 'captured' || item.status === 'connected')
    return <CheckCircle2 className="size-3.5 shrink-0 text-success" />
  if (item.status === 'shorted-by-wire' || item.status === 'wrong-setting')
    return <AlertTriangle className="size-3.5 shrink-0 text-destructive" />
  if (item.status === 'reversed') return <AlertTriangle className="size-3.5 shrink-0 text-warning" />
  if (item.status === 'queued') return <Circle className="size-3.5 shrink-0 text-muted-foreground" />
  if (item.kind === 'waveform') return <Activity className="size-3.5 shrink-0 text-warning" />
  if (item.kind === 'current' || item.kind === 'power') return <Zap className="size-3.5 shrink-0 text-warning" />
  return <Gauge className="size-3.5 shrink-0 text-warning" />
}

function ActionIcon({ kind }: { kind: StepPrimaryAction['kind'] }) {
  switch (kind) {
    case 'power-off-first':
    case 'power-on':
      return <Power className="size-4 shrink-0" />
    case 'remove-wire':
      return <Trash2 className="size-4 shrink-0" />
    case 'place-instrument':
      return <Plus className="size-4 shrink-0" />
    case 'connect-wire':
      return <Cable className="size-4 shrink-0" />
    case 'connect-probe':
      return <Gauge className="size-4 shrink-0" />
    case 'adjust-instrument':
      return <SlidersHorizontal className="size-4 shrink-0" />
    case 'record-reading':
      return <Save className="size-4 shrink-0" />
    case 'fill-table':
      return <Table2 className="size-4 shrink-0" />
    default:
      return <CheckCircle2 className="size-4 shrink-0" />
  }
}

function shortMeasureStatusBadge(item: StepMeasureGuideItem): { label: string; className: string } {
  switch (item.status) {
    case 'captured':
      return { label: '已记录', className: 'text-success' }
    case 'connected':
      return { label: '已接好', className: 'text-success' }
    case 'shorted-by-wire':
      return { label: '误短接', className: 'font-medium text-destructive' }
    case 'wrong-setting':
      return { label: '调档位', className: 'font-medium text-destructive' }
    case 'reversed':
      return { label: '反接', className: 'text-warning' }
    case 'need-instrument':
      return { label: '待上台', className: 'text-warning' }
    case 'queued':
      return { label: '待轮测', className: 'text-muted-foreground' }
    default:
      return { label: '待接表', className: 'text-warning' }
  }
}

export function TaskStepsPanel({
  project,
  stepGuide,
  onFocusInstrumentCabinet,
  onFocusBenchInstrument,
  onFocusModuleControl,
  onPlaceInstrument,
  onExecuteGuideAction,
}: {
  project?: Project
  stepGuide?: StepGuide
  onFocusInstrumentCabinet?: (instrumentId: string) => void
  onFocusBenchInstrument?: (instanceId: string, options?: { channelIndex?: number }) => void
  onFocusModuleControl?: (controlRef?: string) => void
  onPlaceInstrument?: (instrumentId: string) => void
  onExecuteGuideAction?: (action: StepPrimaryAction) => void
}) {
  const state = useTask((value) => value)
  const [showStepNotes, setShowStepNotes] = useState(false)
  const [showAllWires, setShowAllWires] = useState(false)
  const initialized = Boolean(project) && state.projectId === project?.id
  const current = project && initialized ? currentTaskStep(project, state.task) : undefined
  const policy = resolveGuideModePolicy(state.guideMode)
  const currentStepKey = project && current ? `${project.id}:${current.id}` : null
  const prevStepKeyRef = useRef(currentStepKey)

  useEffect(() => {
    if (prevStepKeyRef.current !== currentStepKey) {
      prevStepKeyRef.current = currentStepKey
      setShowStepNotes(false)
      setShowAllWires(false)
    }
  }, [currentStepKey])

  if (!project) return <p className="p-3 text-sm text-muted-foreground">当前未选择有效实训项目。</p>
  const completed = initialized ? state.task.completedSteps : []
  const stepViews = initialized ? buildStepViewList(project, state.task, state.focusedStepId) : []

  const activeGuide =
    policy.showProcessHints && current && stepGuide && stepGuide.step?.id === current.id ? stepGuide : undefined
  const action = activeGuide?.action

  const hasLocateContent = Boolean(
    activeGuide &&
      (activeGuide.action.locateTarget ||
        activeGuide.instruments.length > 0 ||
        activeGuide.wires.extra.length > 0 ||
        activeGuide.wires.missing.length > 0 ||
        activeGuide.wires.blocked.length > 0 ||
        activeGuide.measurements.length > 0),
  )

  const toneBorderClass =
    action?.tone === 'destructive'
      ? 'border-destructive/50 bg-destructive/5'
      : action?.tone === 'warning'
        ? 'border-warning/60 bg-warning/5'
        : action?.tone === 'success'
          ? 'border-success/50 bg-success/5'
          : 'border-primary/40 bg-primary/5'

  const toneIconClass =
    action?.tone === 'destructive'
      ? 'text-destructive'
      : action?.tone === 'warning'
        ? 'text-warning'
        : action?.tone === 'success'
          ? 'text-success'
          : 'text-primary'

  const endpointBadgeClass =
    action?.tone === 'destructive'
      ? 'bg-destructive text-primary-foreground'
      : action?.tone === 'warning'
        ? 'bg-warning text-primary-foreground'
        : 'bg-primary text-primary-foreground'

  const primaryCtaVariant =
    action?.tone === 'destructive'
      ? 'destructive'
      : action?.kind === 'connect-wire' || action?.kind === 'connect-probe'
        ? 'secondary'
        : 'default'

  return (
    <section
      aria-label="实训步骤"
      data-task-project={project.id}
      data-current-step={current?.id ?? ''}
      data-focused-step={state.focusedStepId ?? current?.id ?? ''}
      data-completed-count={completed.length}
      data-guide-mode={state.guideMode}
      className="min-w-0"
    >
      {/* 极简吸顶头：单行进度 + 紧凑模式切换，不再堆叠长篇说明 */}
      <div className="sticky top-0 z-10 space-y-2 border-b bg-background px-3 py-2">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="text-sm font-medium">步骤</h2>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {completed.length}/{project.steps.length}
            </span>
          </div>
          <fieldset aria-label="实训引导模式" className="flex shrink-0 items-center gap-1">
            {GUIDE_MODES.map((mode) => (
              <Button
                key={mode}
                size="xs"
                variant={state.guideMode === mode ? 'secondary' : 'ghost'}
                aria-pressed={state.guideMode === mode}
                className="h-6 px-1.5 text-xs"
                onClick={() => {
                  if (mode === 'free') {
                    useBenchView.getState().setShowGuide(false)
                    useBenchView.getState().setHighlightedLink(null)
                    useBenchView.getState().highlightCabinetInstrument(null)
                  }
                  setTaskGuideMode(mode)
                }}
              >
                {GUIDE_MODE_LABELS[mode]}
              </Button>
            ))}
          </fieldset>
        </div>
        {!policy.showProcessHints && (
          <>
            <p data-guide-mode-policy className="text-xs leading-snug text-muted-foreground">
              自主模式：已隐藏引导与 3D 提示，保留安全告警与手动检查。
            </p>
            <Button
              size="sm"
              className="w-full"
              disabled={!initialized || !current}
              onClick={() => completeCurrentTaskStep(project)}
            >
              完成当前步骤
            </Button>
          </>
        )}
        <CompetitionBanner project={project} />
        <TaskFeedback
          live={state.bottomTab !== 'data'}
          onFocusBenchInstrument={onFocusBenchInstrument}
          onFocusModuleControl={onFocusModuleControl}
        />
      </div>

      {/* 引导模式首屏核心：此刻唯一动作导航卡 */}
      {policy.showProcessHints && activeGuide && action && (
        <div data-step-locate-list className="space-y-2.5 border-b p-3">
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="truncate font-medium text-foreground">
              第 {activeGuide.stepIndex + 1} 步 · {activeGuide.stepTitle}
            </span>
            {action.progressText && (
              <span className="shrink-0 font-mono tabular-nums text-foreground">{action.progressText}</span>
            )}
          </div>

          <div
            data-guided-action-card={action.kind}
            className={cn('space-y-2.5 rounded-md border p-2.5', toneBorderClass)}
          >
            <div className="flex items-start gap-2">
              <span className={cn('mt-0.5', toneIconClass)}>
                <ActionIcon kind={action.kind} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium leading-snug text-foreground">{action.title}</p>
                {(!action.from || !action.to || action.kind === 'remove-wire') && !action.settingGroup && (
                  <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{action.detail}</p>
                )}
              </div>
            </div>

            {action.settingGroup && (
              <ul data-guided-setting-diffs className="space-y-1 rounded-sm bg-background px-2.5 py-2 text-xs">
                {action.settingGroup.diffs.map((diff) => {
                  const cleanLabel =
                    action.settingGroup?.channelId && diff.label.startsWith(`${action.settingGroup.channelId} `)
                      ? diff.label.slice(action.settingGroup.channelId.length + 1)
                      : diff.label
                  return (
                    <li key={diff.ref} data-setting-diff={diff.ref} className="flex items-center justify-between gap-2">
                      <span className="truncate text-muted-foreground">{cleanLabel}</span>
                      <span className="shrink-0 font-mono tabular-nums">
                        <span className="text-muted-foreground">{diff.currentText}</span>
                        <span className="mx-1 text-muted-foreground">→</span>
                        <span className="font-medium text-foreground">{diff.targetText}</span>
                      </span>
                    </li>
                  )
                })}
              </ul>
            )}

            {action.from && action.to && (
              <div data-guided-action-endpoints className="space-y-1.5 rounded-sm bg-background px-2.5 py-2 text-xs">
                <div className="flex items-start gap-2">
                  <span
                    className={cn(
                      'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full font-mono text-xs font-medium',
                      endpointBadgeClass,
                    )}
                  >
                    1
                  </span>
                  <div className="min-w-0 flex-1 leading-tight" title={action.from.fullLabel}>
                    {action.from.deviceName && (
                      <div className="truncate text-xs text-muted-foreground">{action.from.deviceName}</div>
                    )}
                    <div className="break-words font-medium text-foreground">{action.from.jackLabel}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 pl-0.5 text-muted-foreground">
                  {action.kind === 'remove-wire' ? (
                    <ArrowUpDown className="size-3 text-destructive" />
                  ) : (
                    <ArrowDown className="size-3" />
                  )}
                  <span className="text-xs">
                    {action.kind === 'remove-wire'
                      ? '拆除两端之间这根导线'
                      : action.kind === 'connect-probe'
                        ? '接表笔线（非导线短接）'
                        : '用导线连接'}
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <span
                    className={cn(
                      'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full font-mono text-xs font-medium',
                      endpointBadgeClass,
                    )}
                  >
                    2
                  </span>
                  <div className="min-w-0 flex-1 leading-tight" title={action.to.fullLabel}>
                    {action.to.deviceName && (
                      <div className="truncate text-xs text-muted-foreground">{action.to.deviceName}</div>
                    )}
                    <div className="break-words font-medium text-foreground">{action.to.jackLabel}</div>
                  </div>
                </div>
              </div>
            )}

            {action.kind === 'complete-step' ? (
              <Button
                size="sm"
                className="w-full"
                disabled={!initialized || !current}
                onClick={() => completeCurrentTaskStep(project)}
              >
                完成当前步骤
              </Button>
            ) : (
              <div className="space-y-1.5">
                <Button
                  size="sm"
                  variant={primaryCtaVariant}
                  className="w-full gap-1.5"
                  data-guided-primary-cta={action.kind}
                  data-step-locate-btn={action.locateTarget ? `action:${action.kind}` : undefined}
                  onMouseEnter={() => {
                    if (action.locateTarget) {
                      useBenchView.getState().setHighlightedLink(action.locateTarget.highlight)
                    }
                  }}
                  onMouseLeave={() => useBenchView.getState().setHighlightedLink(null)}
                  onClick={() => {
                    if (onExecuteGuideAction) {
                      onExecuteGuideAction(action)
                    } else if (action.locateTarget) {
                      useBenchView
                        .getState()
                        .locateHighlight(action.locateTarget.jackRef, action.locateTarget.highlight)
                    } else if (action.instrumentId && action.kind === 'place-instrument') {
                      if (onPlaceInstrument) onPlaceInstrument(action.instrumentId)
                      else onFocusInstrumentCabinet?.(action.instrumentId)
                    }
                  }}
                >
                  {(action.kind === 'connect-wire' ||
                    action.kind === 'connect-probe' ||
                    action.kind === 'remove-wire') && <Crosshair className="size-3.5" />}
                  {action.ctaLabel}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="w-full"
                  disabled={!initialized || !current}
                  onClick={() => completeCurrentTaskStep(project)}
                >
                  完成当前步骤
                </Button>
              </div>
            )}
          </div>

          {/* 紧凑单行状态摘要：仪器 / 测点 / 可展开导线清单（零长句堆砌） */}
          {hasLocateContent && (
            <div className="space-y-1.5">
              {activeGuide.instruments.some((ins) => !ins.placed) && (
                <ul data-step-instruments className="space-y-1">
                  {activeGuide.instruments
                    .filter((ins) => !ins.placed)
                    .map((ins) => (
                      <li
                        key={ins.instrumentId}
                        data-step-instrument={ins.instrumentId}
                        data-placed="false"
                        className="flex items-center justify-between gap-1.5 rounded-sm border bg-background px-2 py-1 text-xs"
                      >
                        <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 truncate">
                          <Box className="size-3 shrink-0 text-warning" />
                          <span className="truncate font-medium">{compactDeviceName(ins.name)}</span>
                        </span>
                        <Button
                          size="xs"
                          variant="outline"
                          className="h-5 shrink-0 px-1.5"
                          onClick={() => {
                            if (onPlaceInstrument) onPlaceInstrument(ins.instrumentId)
                            else onFocusInstrumentCabinet?.(ins.instrumentId)
                          }}
                        >
                          上台
                        </Button>
                      </li>
                    ))}
                </ul>
              )}

              {activeGuide.measurements.length > 0 && (
                <ul data-step-measurements className="space-y-1">
                  {activeGuide.measurements.map((item) => {
                    const firstTarget = item.targetJacks[0]
                    const badge = shortMeasureStatusBadge(item)
                    return (
                      <li
                        key={item.key}
                        data-step-locate-item={item.key}
                        data-step-locate-kind={item.highlight.kind}
                        data-measure-status={item.status}
                        title={item.settingMessage ?? item.connectionSummary}
                        className={cn(
                          'flex items-center justify-between gap-1.5 rounded-sm border bg-background px-2 py-1 text-xs hover:bg-accent/50',
                          item.status === 'shorted-by-wire' && 'border-destructive/60',
                          (item.status === 'connected' || item.status === 'captured') &&
                            'border-success/40 bg-muted/20',
                        )}
                        onMouseEnter={() => {
                          if (!item.deferred) useBenchView.getState().setHighlightedLink(item.highlight)
                        }}
                        onMouseLeave={() => useBenchView.getState().setHighlightedLink(null)}
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-1.5">
                          <MeasureKindIcon item={item} />
                          <span className="truncate font-medium text-foreground">{item.title}</span>
                        </span>
                        <span className={cn('shrink-0 text-xs', badge.className)}>{badge.label}</span>
                        {firstTarget && !item.deferred && !item.captured && (
                          <Button
                            size="xs"
                            variant="ghost"
                            data-step-locate-btn={item.key}
                            aria-label={`定位测点 ${item.title}`}
                            className="h-5 shrink-0 px-1"
                            onClick={() => {
                              useBenchView.getState().locateHighlight(firstTarget, item.highlight)
                              if (!item.instrumentPlaced) {
                                onFocusInstrumentCabinet?.(item.instrumentId)
                              } else if (item.instrumentInstanceId) {
                                onFocusBenchInstrument?.(item.instrumentInstanceId)
                              }
                            }}
                          >
                            <Crosshair className="size-3" />
                          </Button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}

              {activeGuide.wires.show && activeGuide.wires.missing.length > 0 && (
                <div data-step-circuit-wires className="space-y-1">
                  <button
                    type="button"
                    onClick={() => setShowAllWires((prev) => !prev)}
                    className="flex w-full items-center justify-between rounded-sm px-1 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <span className="inline-flex items-center gap-1">
                      {showAllWires ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                      待连导线（剩余 {activeGuide.wires.missing.length} 根）
                    </span>
                    <span className="font-mono tabular-nums">
                      {activeGuide.wires.connected}/{activeGuide.wires.total}
                    </span>
                  </button>
                  {showAllWires && (
                    <ul className="space-y-1">
                      {activeGuide.wires.missing.map((item) => (
                        <li
                          key={item.key}
                          data-step-locate-item={item.key}
                          data-step-locate-kind="wire"
                          className="flex items-center justify-between gap-1.5 rounded-sm border bg-background px-2 py-1 text-xs hover:bg-accent/50"
                          onMouseEnter={() => useBenchView.getState().setHighlightedLink(item.highlight)}
                          onMouseLeave={() => useBenchView.getState().setHighlightedLink(null)}
                        >
                          <span className="min-w-0 flex-1 truncate text-foreground" title={item.label}>
                            {item.label}
                          </span>
                          <Button
                            size="xs"
                            variant="ghost"
                            data-step-locate-btn={item.key}
                            aria-label={`定位导线 ${item.label}`}
                            className="h-5 shrink-0 px-1"
                            onClick={() => useBenchView.getState().locateHighlight(item.a, item.highlight)}
                          >
                            <Crosshair className="size-3" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 按需展开的完整步骤原文，避免窄栏首屏文字墙 */}
          {current && (
            <div className="pt-0.5">
              <button
                type="button"
                aria-expanded={showStepNotes}
                onClick={() => setShowStepNotes((prev) => !prev)}
                className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                {showStepNotes ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                <span>{showStepNotes ? '收起本步说明' : '查看本步完整说明'}</span>
              </button>
              {showStepNotes && (
                <p className="mt-1.5 rounded-sm bg-muted/40 p-2 text-xs leading-relaxed text-foreground">
                  {current.text}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* 全部完成态：保留禁用状态的完成按钮，符合无障碍与自动化契约 */}
      {policy.showProcessHints && !current && initialized && (
        <div className="space-y-2 border-b p-3">
          <div className="flex items-center gap-2 rounded-md border border-success/50 bg-success/5 px-2.5 py-2 text-xs text-success">
            <CheckCircle2 className="size-4 shrink-0" />
            <span className="font-medium">本项目全部步骤已完成</span>
          </div>
          <Button size="sm" variant="outline" className="w-full" disabled>
            完成当前步骤
          </Button>
        </div>
      )}

      {/* 极简折叠式步骤目录：默认每步单行，点击任意步展开回看 */}
      <ol className="divide-y px-3">
        {stepViews.map((step) => {
          const done = step.status === 'completed'
          const active = step.status === 'current'
          const projectStep = project.steps[step.index]
          const shortTitle = projectStep
            ? summarizeStepTitle(
                project,
                projectStep,
                step.index,
                measurePointLabelMap(project, undefined, projectStep),
              )
            : `步骤 ${step.index + 1}`
          const showExpandedText = !policy.showProcessHints ? step.focused || active : step.focused && !active
          return (
            <li
              key={step.id}
              data-step-id={step.id}
              data-step-state={step.status}
              data-step-focused={step.focused ? 'true' : 'false'}
              className={cn('py-2', step.focused && 'bg-muted/40 px-2 -mx-2 rounded-sm')}
            >
              <button
                type="button"
                aria-label={`${step.index + 1}. ${shortTitle}`}
                onClick={() => focusTaskStep(project, step.id)}
                className="flex w-full items-center gap-2 text-left text-xs focus-visible:outline-1"
              >
                {done ? (
                  <CheckCircle2 className="size-3.5 shrink-0 text-success" />
                ) : active ? (
                  <CircleDot className="size-3.5 shrink-0 text-primary" />
                ) : (
                  <Circle className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate',
                    active ? 'font-medium text-foreground' : done ? 'text-muted-foreground' : 'text-foreground/80',
                  )}
                  title={`第 ${step.index + 1} 步：${step.text}`}
                >
                  第 {step.index + 1} 步 · {shortTitle}
                </span>
                <span
                  className={cn(
                    'shrink-0 text-xs',
                    done ? 'text-success' : active ? 'text-primary' : 'text-muted-foreground',
                  )}
                >
                  {done ? '完成' : active ? '进行中' : ''}
                </span>
              </button>
              {showExpandedText && (
                <p className="mt-1.5 pl-5 text-xs leading-relaxed text-muted-foreground">{step.text}</p>
              )}
            </li>
          )
        })}
      </ol>
      {project.questions.length > 0 && (
        <section aria-label="思考题作答" data-task-questions className="space-y-3 border-t p-3">
          <h3 className="text-xs font-medium">思考题作答（{project.questions.length}）</h3>
          <div className="space-y-3">
            {project.questions.map((question, index) => {
              const qKey = String(index)
              const answer = state.answers[qKey] ?? ''
              return (
                <div key={question} className="space-y-1">
                  <label htmlFor={`question-${project.id}-${index}`} className="block text-xs leading-relaxed">
                    {index + 1}. {question}
                  </label>
                  <Input
                    id={`question-${project.id}-${index}`}
                    aria-label={`思考题 ${index + 1} 作答`}
                    data-question-index={index}
                    value={answer}
                    placeholder="输入本题分析与作答（随存档与报告保存）"
                    className="text-xs"
                    onChange={(event) => setTaskQuestionAnswer(project, index, event.target.value)}
                  />
                </div>
              )
            })}
          </div>
        </section>
      )}
    </section>
  )
}
