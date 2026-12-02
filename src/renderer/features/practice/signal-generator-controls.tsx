import { adjustableSources, resolveSource, sourceKey, WAVEFORM_LABEL } from '@domain/instruments'
import type { SettingDiffItem } from '@domain/task'
import type { Instrument, SignalSource } from '@shared/schema/instrument'
import { useId } from 'react'
import { RotaryKnob } from '@/components/instruments/rotary-knob'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

type Settings = Record<string, unknown>
type Change = (patch: Record<string, number>) => void

export function SettingSelect({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string
  value: number
  options: string[]
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const id = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      <Select value={String(value)} onValueChange={(next) => onChange(Number(next))} disabled={disabled}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option, index) => (
            <SelectItem key={option} value={String(index)}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** 一路信号源的设置：波形、频率、幅值（峰峰值）、偏置、占空比、输出开关 */
export function SignalSourceControls({
  instrument,
  source,
  settings,
  onChange,
  unwired = false,
  guidedDiffs,
}: {
  instrument: Instrument
  source: SignalSource
  settings: Settings
  onChange: Change
  unwired?: boolean
  guidedDiffs?: readonly SettingDiffItem[]
}) {
  const resolved = resolveSource(instrument, settings, source)
  const ttl = resolved.waveform === 'ttl'
  const dutyApplies = resolved.waveform === 'square' || ttl
  const diffFor = (field: string) => guidedDiffs?.find((d) => d.key === sourceKey(source, field))
  const waveDiff = diffFor('wave')
  const onDiff = diffFor('on')
  const freqDiff = diffFor('freq')
  const ampDiff = diffFor('amp')
  const offsetDiff = diffFor('offset')
  const dutyDiff = diffFor('duty')

  const baseFreqPresets = [
    { value: 100, label: '100 Hz' },
    { value: 1000, label: '1 kHz' },
    { value: 10_000, label: '10 kHz' },
  ].filter((preset) => source.frequency && preset.value >= source.frequency.min && preset.value <= source.frequency.max)
  const extraFreqTarget =
    freqDiff &&
    typeof freqDiff.targetValue === 'number' &&
    !baseFreqPresets.some((p) => Math.abs(p.value - (freqDiff.targetValue as number)) < 1e-6)
      ? { value: freqDiff.targetValue, label: `目标 ${freqDiff.targetText}` }
      : undefined

  return (
    <div
      className={cn('grid grid-cols-1 gap-3 @sm:grid-cols-2', unwired && 'opacity-75')}
      data-source-id={source.id}
      data-source-unwired={unwired ? 'true' : undefined}
    >
      <div
        className={cn(
          'flex min-w-0 flex-col gap-1',
          waveDiff && 'rounded-sm bg-primary/5 p-1.5 ring-1 ring-primary/60',
        )}
      >
        {waveDiff && (
          <span className="text-xs font-medium text-primary" data-guided-target-hint={waveDiff.key}>
            本步目标：{waveDiff.targetText}
          </span>
        )}
        <SettingSelect
          label={`${source.label} 波形`}
          value={source.waveforms.indexOf(resolved.waveform)}
          options={source.waveforms.map((wave) => WAVEFORM_LABEL[wave])}
          onChange={(index) => onChange({ [sourceKey(source, 'wave')]: index })}
        />
      </div>
      <div className={cn('flex flex-col gap-1', onDiff && 'rounded-sm bg-primary/5 p-1.5 ring-1 ring-primary/60')}>
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs text-muted-foreground">{source.label} 输出</span>
          {onDiff && (
            <span className="text-xs font-medium text-primary" data-guided-target-hint={onDiff.key}>
              目标：{onDiff.targetText}
            </span>
          )}
        </div>
        <Button
          variant={resolved.enabled && !unwired ? 'default' : 'outline'}
          aria-pressed={resolved.enabled}
          className={cn(unwired && 'text-muted-foreground')}
          onClick={() => onChange({ [sourceKey(source, 'on')]: resolved.enabled ? 0 : 1 })}
        >
          {resolved.enabled ? '输出开' : '输出关'}
        </Button>
      </div>
      {source.frequency && (
        <div
          className={cn('flex flex-col gap-1.5', freqDiff && 'rounded-sm bg-primary/5 p-1.5 ring-1 ring-primary/60')}
        >
          {freqDiff && (
            <span className="text-xs font-medium text-primary" data-guided-target-hint={freqDiff.key}>
              本步目标：{freqDiff.targetText}
            </span>
          )}
          <RotaryKnob
            label={`${source.label} 频率`}
            value={resolved.frequency}
            min={source.frequency.min}
            max={source.frequency.max}
            step={0.1}
            unit="Hz"
            onChange={(value) => onChange({ [sourceKey(source, 'freq')]: value })}
          />
          <fieldset aria-label={`${source.label} 常用频率预设`} className="flex flex-wrap gap-1 border-0 p-0">
            {baseFreqPresets.map((preset) => (
              <Button
                key={preset.value}
                size="xs"
                variant={Math.abs(resolved.frequency - preset.value) < 1e-6 ? 'default' : 'outline'}
                onClick={() => onChange({ [sourceKey(source, 'freq')]: preset.value })}
              >
                {preset.label}
              </Button>
            ))}
            {extraFreqTarget && (
              <Button
                size="xs"
                variant="secondary"
                data-guided-preset={freqDiff?.key}
                onClick={() => onChange({ [sourceKey(source, 'freq')]: extraFreqTarget.value })}
              >
                {extraFreqTarget.label}
              </Button>
            )}
          </fieldset>
        </div>
      )}
      {source.amplitude && (
        <div className={cn('flex flex-col gap-1.5', ampDiff && 'rounded-sm bg-primary/5 p-1.5 ring-1 ring-primary/60')}>
          {ampDiff && (
            <span className="text-xs font-medium text-primary" data-guided-target-hint={ampDiff.key}>
              本步目标：{ampDiff.targetText}
            </span>
          )}
          <RotaryKnob
            label={`${source.label} 幅值`}
            value={ttl ? source.ttlHigh : resolved.amplitude}
            min={source.amplitude.min}
            max={source.amplitude.max}
            step={0.01}
            unit="Vpp"
            disabled={ttl}
            onChange={(value) => onChange({ [sourceKey(source, 'amp')]: value })}
          />
          {ampDiff && typeof ampDiff.targetValue === 'number' && !ttl && (
            <Button
              size="xs"
              variant="secondary"
              className="w-fit"
              data-guided-preset={ampDiff.key}
              onClick={() => onChange({ [sourceKey(source, 'amp')]: ampDiff.targetValue as number })}
            >
              设为 {ampDiff.targetText}
            </Button>
          )}
        </div>
      )}
      {source.offset && (
        <div
          className={cn('flex flex-col gap-1.5', offsetDiff && 'rounded-sm bg-primary/5 p-1.5 ring-1 ring-primary/60')}
        >
          {offsetDiff && (
            <span className="text-xs font-medium text-primary" data-guided-target-hint={offsetDiff.key}>
              本步目标：{offsetDiff.targetText}
            </span>
          )}
          <RotaryKnob
            label={`${source.label} 直流偏置`}
            value={ttl ? source.ttlHigh / 2 : resolved.offset}
            min={source.offset.min}
            max={source.offset.max}
            step={0.01}
            unit="V"
            disabled={ttl}
            onChange={(value) => onChange({ [sourceKey(source, 'offset')]: value })}
          />
          {offsetDiff && typeof offsetDiff.targetValue === 'number' && !ttl && (
            <Button
              size="xs"
              variant="secondary"
              className="w-fit"
              data-guided-preset={offsetDiff.key}
              onClick={() => onChange({ [sourceKey(source, 'offset')]: offsetDiff.targetValue as number })}
            >
              设为 {offsetDiff.targetText}
            </Button>
          )}
        </div>
      )}
      {source.duty && (
        <div
          className={cn('flex flex-col gap-1.5', dutyDiff && 'rounded-sm bg-primary/5 p-1.5 ring-1 ring-primary/60')}
        >
          {dutyDiff && (
            <span className="text-xs font-medium text-primary" data-guided-target-hint={dutyDiff.key}>
              本步目标：{dutyDiff.targetText}
            </span>
          )}
          <RotaryKnob
            label={`${source.label} 占空比`}
            value={resolved.duty * 100}
            min={source.duty.min}
            max={source.duty.max}
            step={1}
            unit="%"
            disabled={!dutyApplies}
            onChange={(value) => onChange({ [sourceKey(source, 'duty')]: value })}
          />
          {dutyDiff && typeof dutyDiff.targetValue === 'number' && dutyApplies && (
            <Button
              size="xs"
              variant="secondary"
              className="w-fit"
              data-guided-preset={dutyDiff.key}
              onClick={() => onChange({ [sourceKey(source, 'duty')]: dutyDiff.targetValue as number })}
            >
              设为 {dutyDiff.targetText}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** 函数信号发生器（INS-08）：通道切换后编辑该通道；屏幕显示所选通道的设定值 */
export function SignalGeneratorControls({
  instrument,
  settings,
  onChange,
  hideSyncedNotes = false,
  guidedDiffs,
}: {
  instrument: Instrument
  settings: Settings
  onChange: Change
  hideSyncedNotes?: boolean
  guidedDiffs?: readonly SettingDiffItem[]
}) {
  const sources = adjustableSources(instrument)
  const selected = typeof settings.display_ch === 'number' ? settings.display_ch : 0
  const source = sources[selected] ?? sources[0]
  const synced = hideSyncedNotes ? [] : (instrument.signalSources ?? []).filter((entry) => entry.syncTo)
  if (!source) return null
  return (
    <div className="@container flex flex-col gap-3">
      {sources.length > 1 ? (
        <Tabs
          value={String(selected)}
          onValueChange={(next) => onChange({ display_ch: Number(next) })}
          className="gap-3"
        >
          <TabsList aria-label="通道切换">
            {sources.map((entry, index) => {
              const hasDiff = Boolean(guidedDiffs?.some((d) => d.channelId === entry.id))
              return (
                <TabsTrigger key={entry.id} value={String(index)} className="gap-1.5">
                  <span>{entry.label}</span>
                  {hasDiff && <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />}
                </TabsTrigger>
              )
            })}
          </TabsList>
          {sources.map((entry, index) => (
            <TabsContent key={entry.id} value={String(index)} className="min-w-0">
              <SignalSourceControls
                instrument={instrument}
                source={entry}
                settings={settings}
                onChange={onChange}
                guidedDiffs={guidedDiffs?.filter((d) => d.channelId === entry.id)}
              />
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <SignalSourceControls
          instrument={instrument}
          source={source}
          settings={settings}
          onChange={onChange}
          guidedDiffs={guidedDiffs}
        />
      )}
      {synced.map((entry) => (
        <p key={entry.id} className="text-xs text-muted-foreground">
          {entry.label}输出跟随 {entry.syncTo} 的频率与占空比，电平 0~{entry.ttlHigh} V。各路输出内阻 {entry.outputR}{' '}
          Ω，共用 GND。
        </p>
      ))}
    </div>
  )
}
