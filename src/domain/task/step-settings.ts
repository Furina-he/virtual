import type { Instrument, SignalSource } from '../../shared/schema/instrument.ts'
import type { Module } from '../../shared/schema/module.ts'
import type { Step } from '../../shared/schema/project.ts'
import {
  adjustableSources,
  DC_CURRENT_SOURCE_RANGES,
  formatSeconds,
  getInstrumentDefaults,
  normalizeSignalWaveIndex,
  resolveSource,
  WAVEFORM_LABEL,
} from '../instruments/index.ts'
import type { CheckInput } from '../wiring-check/index.ts'

export type StepSettingMap = Readonly<Record<string, number | string>>

export type SettingDiffItem = {
  ref: string
  key: string
  label: string
  currentText: string
  targetText: string
  targetValue: number | string
  channelId?: string
}

export type TargetSettingGroupIssue = {
  key: string
  ownerKind: 'instrument' | 'module'
  /** Instrument catalog ID (e.g. ins-func-gen) or module instanceId (e.g. oa1). */
  ownerId: string
  /** Placed bench instanceId (e.g. generator1 / ins-dc-power / oa1). */
  instanceId: string
  ownerName: string
  shortName: string
  channelId?: string
  channelIndex?: number
  diffs: SettingDiffItem[]
  summary: string
}

const COMPACT_DEVICE_NAMES: Readonly<Record<string, string>> = {
  直流稳压电源: '直流电源',
  三相调压交流电源: '交流电源',
  双通道函数信号发生器: '信号发生器',
  双通道数字示波器: '示波器',
  双通道交流毫伏表: '交流毫伏表',
  直流数字电压表: '直流电压表',
  直流数字毫安表: '直流毫安表',
  交流数字电压表: '交流电压表',
  交流数字电流表: '交流电流表',
  单相功率与功率因数表: '功率表',
  指针式检流计: '检流计',
  '电路基础实验挂箱（一）': '电路挂箱(一)',
  '电路基础实验挂箱（二）/元件箱': '元件箱',
  '动态电路与 RLC 综合实验挂箱': 'RLC 挂箱',
  基本逻辑门与译码显示实验箱: '逻辑门实验箱',
  编码译码与数据选择实验箱: '编解码实验箱',
  全加器与数值比较器实验箱: '全加器/比较器箱',
  触发器功能实验箱: '触发器实验箱',
  双向移位寄存器实验箱: '移位寄存器箱',
  计数与译码显示实验箱: '计数器实验箱',
  数字电路综合实验挂箱: '数字综合挂箱',
  共射极单管放大器实验板: '单管放大板',
}

export function compactDeviceName(name: string): string {
  const mapped = COMPACT_DEVICE_NAMES[name]
  if (mapped) return mapped
  if (name.length <= 8) return name
  return name
    .replace(/综合实验挂箱$/, '挂箱')
    .replace(/实验挂箱$/, '挂箱')
    .replace(/实验箱$/, '箱')
    .replace(/实验板$/, '板')
}

function trimNumber(value: number, maxSig = 6): string {
  if (!Number.isFinite(value)) return '—'
  if (Math.abs(value) < 1e-12) return '0'
  return String(Number(value.toPrecision(maxSig)))
}

export function formatSettingEngineering(value: number, unit: string): string {
  if (!Number.isFinite(value)) return unit ? `— ${unit}` : '—'
  const abs = Math.abs(value)
  if (unit === 'Hz') {
    if (abs >= 1e6) return `${trimNumber(value / 1e6, 5)} MHz`
    if (abs >= 1e3) return `${trimNumber(value / 1e3, 5)} kHz`
    return `${trimNumber(value, 5)} Hz`
  }
  if (unit === 'Ω') {
    if (abs >= 1e6) return `${trimNumber(value / 1e6, 5)} MΩ`
    if (abs >= 1e3) return `${trimNumber(value / 1e3, 5)} kΩ`
    return `${trimNumber(value, 5)} Ω`
  }
  if (unit === 'F') {
    if (abs >= 1e-6) return `${trimNumber(value * 1e6, 4)} µF`
    if (abs >= 1e-9) return `${trimNumber(value * 1e9, 4)} nF`
    return `${trimNumber(value * 1e12, 4)} pF`
  }
  if (unit === 's') return formatSeconds(value)
  return unit ? `${trimNumber(value, 5)} ${unit}` : trimNumber(value, 5)
}

function numericTolerance(target: number, step?: number): number {
  const stepTol = step && step > 0 ? step * 0.25 : 0
  return Math.max(stepTol, Math.abs(target) * 1e-4, 1e-6)
}

function isNearlyEqual(actual: number, target: number, step?: number): boolean {
  return (
    Number.isFinite(actual) && Number.isFinite(target) && Math.abs(actual - target) <= numericTolerance(target, step)
  )
}

/**
 * 合并当前步骤的前置设定与当前待记录工况行设定（后者覆盖前者）。
 * 对声明了信号源通道参数但未显式指定 `<ch>_on` 的情形，默认隐含要求该通道处于「输出开」（1）。
 */
export function effectiveStepSettings(
  step?: Step,
  trial?: NonNullable<Step['trials']>[number],
): Record<string, number | string> {
  const merged: Record<string, number | string> = {
    ...(step?.settings ?? {}),
    ...(trial?.settings ?? {}),
  }
  const implicitOnChannels = new Set<string>()
  for (const ref of Object.keys(merged)) {
    const match = /^(ins-func-gen)\.(ch[12])_(?:wave|freq|amp|offset|duty)$/.exec(ref)
    if (match?.[1] && match[2]) {
      implicitOnChannels.add(`${match[1]}.${match[2]}_on`)
    }
  }
  for (const onRef of implicitOnChannels) {
    if (merged[onRef] === undefined) {
      merged[onRef] = 1
    }
  }
  return merged
}

/** 仅返回显式声明在 step.settings / trial.settings 中的键（不含隐含推导的 _on），供简洁摘要使用。 */
export function explicitStepSettings(
  step?: Step,
  trial?: NonNullable<Step['trials']>[number],
): Record<string, number | string> {
  return {
    ...(step?.settings ?? {}),
    ...(trial?.settings ?? {}),
  }
}

type SignalKeyMeta = {
  source: SignalSource
  channelIndex: number
  field: 'wave' | 'freq' | 'amp' | 'offset' | 'duty' | 'on'
}

function parseSignalKey(instrument: Instrument, key: string): SignalKeyMeta | undefined {
  const sources = adjustableSources(instrument)
  for (let index = 0; index < sources.length; index++) {
    const source = sources[index]
    if (!source) continue
    const prefix = `${source.id.toLowerCase()}_`
    if (!key.startsWith(prefix)) continue
    const field = key.slice(prefix.length)
    if (
      field === 'wave' ||
      field === 'freq' ||
      field === 'amp' ||
      field === 'offset' ||
      field === 'duty' ||
      field === 'on'
    ) {
      return { source, channelIndex: index, field }
    }
  }
  return undefined
}

function resolveIsRangeIndex(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value)) {
    if (value >= 0 && value < DC_CURRENT_SOURCE_RANGES.length) return value
    const byVal = (DC_CURRENT_SOURCE_RANGES as readonly number[]).indexOf(value)
    if (byVal >= 0) return byVal
  }
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/mA$/i, ''))
    const byVal = (DC_CURRENT_SOURCE_RANGES as readonly number[]).indexOf(parsed)
    if (byVal >= 0) return byVal
  }
  return undefined
}

type DescribedSetting = {
  label: string
  channelId?: string
  channelIndex?: number
  currentText: string
  targetText: string
  targetValue: number | string
  matches: boolean
  isImplicitOn?: boolean
}

function describeInstrumentSetting(
  instrument: Instrument,
  key: string,
  targetRaw: number | string,
  actualSettings: Record<string, unknown>,
  isImplicitOn = false,
): DescribedSetting | undefined {
  const defaults = getInstrumentDefaults(instrument)
  const mergedActual = { ...defaults, ...actualSettings }

  const sig = parseSignalKey(instrument, key)
  if (sig) {
    const { source, channelIndex, field } = sig
    const resolved = resolveSource(instrument, mergedActual, source)
    if (field === 'wave') {
      const targetIdx = normalizeSignalWaveIndex(source, targetRaw)
      if (targetIdx === undefined) return undefined
      const actualIdx = source.waveforms.indexOf(resolved.waveform)
      const targetWave = source.waveforms[targetIdx]
      if (!targetWave) return undefined
      return {
        label: `${source.label} 波形`,
        channelId: source.id,
        channelIndex,
        currentText: WAVEFORM_LABEL[resolved.waveform],
        targetText: WAVEFORM_LABEL[targetWave],
        targetValue: targetIdx,
        matches: actualIdx === targetIdx,
      }
    }
    if (field === 'on') {
      const targetOn = Number(targetRaw) === 1 ? 1 : 0
      const actualOn = resolved.enabled ? 1 : 0
      return {
        label: `${source.label} 输出`,
        channelId: source.id,
        channelIndex,
        currentText: actualOn === 1 ? '输出开' : '输出关',
        targetText: targetOn === 1 ? '输出开' : '输出关',
        targetValue: targetOn,
        matches: actualOn === targetOn,
        isImplicitOn,
      }
    }
    if (typeof targetRaw !== 'number' || !Number.isFinite(targetRaw)) return undefined
    if (field === 'freq') {
      return {
        label: `${source.label} 频率`,
        channelId: source.id,
        channelIndex,
        currentText: formatSettingEngineering(resolved.frequency, 'Hz'),
        targetText: formatSettingEngineering(targetRaw, 'Hz'),
        targetValue: targetRaw,
        matches: isNearlyEqual(resolved.frequency, targetRaw, 0.1),
      }
    }
    if (field === 'amp') {
      return {
        label: `${source.label} 幅值`,
        channelId: source.id,
        channelIndex,
        currentText: `${trimNumber(resolved.amplitude, 5)} Vpp`,
        targetText: `${trimNumber(targetRaw, 5)} Vpp`,
        targetValue: targetRaw,
        matches: isNearlyEqual(resolved.amplitude, targetRaw, 0.01),
      }
    }
    if (field === 'offset') {
      return {
        label: `${source.label} 直流偏置`,
        channelId: source.id,
        channelIndex,
        currentText: `${trimNumber(resolved.offset, 5)} V`,
        targetText: `${trimNumber(targetRaw, 5)} V`,
        targetValue: targetRaw,
        matches: isNearlyEqual(resolved.offset, targetRaw, 0.01),
      }
    }
    if (field === 'duty') {
      const actualPct = resolved.duty * 100
      return {
        label: `${source.label} 占空比`,
        channelId: source.id,
        channelIndex,
        currentText: `${trimNumber(actualPct, 4)} %`,
        targetText: `${trimNumber(targetRaw, 4)} %`,
        targetValue: targetRaw,
        matches: isNearlyEqual(actualPct, targetRaw, 1),
      }
    }
  }

  // 直流电源特殊项：串联跟踪、恒流源档位、跟踪态下的 CH2 电压
  if (instrument.kind === 'dcSupply') {
    if (key === 'tracking') {
      const targetTrack = Number(targetRaw) === 1 ? 1 : 0
      const actualTrack = mergedActual.tracking === 1 || mergedActual.tracking === true ? 1 : 0
      return {
        label: '双路模式',
        currentText: actualTrack === 1 ? '串联跟踪 ±V' : '独立双路',
        targetText: targetTrack === 1 ? '串联跟踪 ±V' : '独立双路',
        targetValue: targetTrack,
        matches: actualTrack === targetTrack,
      }
    }
    if (key === 'is_range') {
      const targetIdx = resolveIsRangeIndex(targetRaw)
      const actualIdx = resolveIsRangeIndex(mergedActual.is_range) ?? 1
      if (targetIdx === undefined) return undefined
      return {
        label: '恒流源档位',
        currentText: `${DC_CURRENT_SOURCE_RANGES[actualIdx]} mA`,
        targetText: `${DC_CURRENT_SOURCE_RANGES[targetIdx]} mA`,
        targetValue: targetIdx,
        matches: actualIdx === targetIdx,
      }
    }
  }

  const control = instrument.settingsControls?.find((entry) => entry.id === key)
  if (control && typeof targetRaw === 'number' && Number.isFinite(targetRaw)) {
    const tracking = instrument.kind === 'dcSupply' && (mergedActual.tracking === 1 || mergedActual.tracking === true)
    const rawActual =
      tracking && key === 'ch2_v'
        ? mergedActual.ch1_v
        : tracking && key === 'ch2_i'
          ? mergedActual.ch1_i
          : mergedActual[key]
    const actualVal = typeof rawActual === 'number' && Number.isFinite(rawActual) ? rawActual : control.default
    return {
      label: control.label,
      currentText: formatSettingEngineering(actualVal, control.unit),
      targetText: formatSettingEngineering(targetRaw, control.unit),
      targetValue: targetRaw,
      matches: isNearlyEqual(actualVal, targetRaw, control.step),
    }
  }

  if (key === 'range' && typeof targetRaw === 'string') {
    const targetRange = instrument.ranges.find((r) => r.id === targetRaw)
    const actualRangeId = typeof mergedActual.range === 'string' ? mergedActual.range : instrument.defaultRange
    const actualRange = instrument.ranges.find((r) => r.id === actualRangeId)
    if (!targetRange) return undefined
    return {
      label: instrument.kind === 'multimeter' ? '档位' : '量程',
      currentText: actualRange?.label ?? actualRange?.id ?? String(actualRangeId ?? '—'),
      targetText: targetRange.label ?? targetRange.id,
      targetValue: targetRange.id,
      matches: actualRange?.id === targetRange.id,
    }
  }

  if (key === 'channel' && typeof targetRaw === 'string') {
    const targetCh = instrument.inputChannels?.find((ch) => ch.id === targetRaw)
    const actualChId =
      typeof mergedActual.channel === 'string' ? mergedActual.channel : instrument.inputChannels?.[0]?.id
    const actualCh = instrument.inputChannels?.find((ch) => ch.id === actualChId)
    if (!targetCh) return undefined
    return {
      label: '输入通道',
      currentText: actualCh?.label ?? String(actualChId ?? '—'),
      targetText: targetCh.label,
      targetValue: targetCh.id,
      matches: actualCh?.id === targetCh.id,
    }
  }

  if (key === 'internalR' && typeof targetRaw === 'number' && Number.isFinite(targetRaw)) {
    const actualRangeId = typeof mergedActual.range === 'string' ? mergedActual.range : instrument.defaultRange
    const actualRange = instrument.ranges.find((r) => r.id === actualRangeId) ?? instrument.ranges[0]
    const actualR =
      typeof mergedActual.internalR === 'number' && Number.isFinite(mergedActual.internalR)
        ? mergedActual.internalR
        : (actualRange?.internalR ?? 0)
    return {
      label: '输入内阻',
      currentText: formatSettingEngineering(actualR, 'Ω'),
      targetText: formatSettingEngineering(targetRaw, 'Ω'),
      targetValue: targetRaw,
      matches: isNearlyEqual(actualR, targetRaw),
    }
  }

  if (instrument.scope && key === 'tdiv' && typeof targetRaw === 'number' && Number.isFinite(targetRaw)) {
    const actualTdiv =
      typeof mergedActual.tdiv === 'number' && Number.isFinite(mergedActual.tdiv)
        ? mergedActual.tdiv
        : instrument.scope.defaultSecondsPerDiv
    return {
      label: '时基 s/div',
      currentText: `${formatSeconds(actualTdiv)}/div`,
      targetText: `${formatSeconds(targetRaw)}/div`,
      targetValue: targetRaw,
      matches: isNearlyEqual(actualTdiv, targetRaw),
    }
  }

  return undefined
}

function formatModuleControlValue(control: Module['controls'][number], val: number): string {
  if (control.steps) {
    const idx = control.steps.findIndex((entry) => Math.abs(entry - val) <= 1e-9)
    if (idx >= 0 && control.stepLabels?.[idx]) return control.stepLabels[idx]
  }
  return formatSettingEngineering(val, control.unit)
}

function describeModuleSetting(
  module: Module,
  key: string,
  targetRaw: number | string,
  actualValRaw: number | undefined,
): DescribedSetting | undefined {
  const control = module.controls.find((entry) => entry.id === key)
  if (!control || typeof targetRaw !== 'number' || !Number.isFinite(targetRaw)) return undefined
  const actualVal = typeof actualValRaw === 'number' && Number.isFinite(actualValRaw) ? actualValRaw : control.default
  const matches = control.steps
    ? Math.abs(actualVal - targetRaw) <= 1e-9
    : isNearlyEqual(actualVal, targetRaw, control.step)
  return {
    label: control.label ?? control.id,
    currentText: formatModuleControlValue(control, actualVal),
    targetText: formatModuleControlValue(control, targetRaw),
    targetValue: targetRaw,
    matches,
  }
}

/**
 * 统一比对当前工作台仪表设定 + 模块控件值与步骤/工况目标设定，
 * 按“仪表(+通道) / 模块”分组输出未达标项，零项目编号分支。
 */
export function evaluateTargetSettings(params: {
  targetSettings: StepSettingMap
  explicitKeys?: ReadonlySet<string>
  checkInput: CheckInput
  instrumentSettings?: Readonly<Record<string, Record<string, unknown>>>
  controlValues?: Readonly<Record<string, number>>
}): TargetSettingGroupIssue[] {
  const { targetSettings, explicitKeys, checkInput, instrumentSettings, controlValues } = params
  const entries = Object.entries(targetSettings)
  if (entries.length === 0) return []

  type GroupBucket = {
    key: string
    ownerKind: 'instrument' | 'module'
    ownerId: string
    instanceId: string
    ownerName: string
    shortName: string
    channelId?: string
    channelIndex?: number
    diffs: SettingDiffItem[]
  }
  const buckets = new Map<string, GroupBucket>()

  for (const [ref, targetRaw] of entries) {
    const dot = ref.indexOf('.')
    if (dot <= 0) continue
    const owner = ref.slice(0, dot)
    const key = ref.slice(dot + 1)

    const modEntry = checkInput.modules.find((m) => m.instanceId === owner)
    if (modEntry) {
      const desc = describeModuleSetting(modEntry.module, key, targetRaw, controlValues?.[ref])
      if (!desc || desc.matches) continue
      const groupKey = `module:${modEntry.instanceId}`
      let bucket = buckets.get(groupKey)
      if (!bucket) {
        bucket = {
          key: groupKey,
          ownerKind: 'module',
          ownerId: modEntry.instanceId,
          instanceId: modEntry.instanceId,
          ownerName: modEntry.module.name,
          shortName: compactDeviceName(modEntry.module.name),
          diffs: [],
        }
        buckets.set(groupKey, bucket)
      }
      bucket.diffs.push({
        ref,
        key,
        label: desc.label,
        currentText: desc.currentText,
        targetText: desc.targetText,
        targetValue: desc.targetValue,
      })
      continue
    }

    const insEntry =
      checkInput.instruments.find((entry) => entry.instanceId === owner) ??
      checkInput.instruments.find((entry) => entry.instrument.id === owner)
    if (!insEntry) {
      // 台式表尚未放上台面：交由前置 place-instrument 动作引导上台，此处不重复报错
      continue
    }

    const isImplicitOn = Boolean(explicitKeys && !explicitKeys.has(ref))
    const desc = describeInstrumentSetting(
      insEntry.instrument,
      key,
      targetRaw,
      instrumentSettings?.[insEntry.instanceId] ?? {},
      isImplicitOn,
    )
    if (!desc || desc.matches) continue

    const groupKey = desc.channelId
      ? `instrument:${insEntry.instanceId}:${desc.channelId}`
      : `instrument:${insEntry.instanceId}`
    let bucket = buckets.get(groupKey)
    if (!bucket) {
      bucket = {
        key: groupKey,
        ownerKind: 'instrument',
        ownerId: insEntry.instrument.id,
        instanceId: insEntry.instanceId,
        ownerName: insEntry.instrument.name,
        shortName: compactDeviceName(insEntry.instrument.name),
        ...(desc.channelId ? { channelId: desc.channelId } : {}),
        ...(desc.channelIndex !== undefined ? { channelIndex: desc.channelIndex } : {}),
        diffs: [],
      }
      buckets.set(groupKey, bucket)
    }
    bucket.diffs.push({
      ref,
      key,
      label: desc.label,
      currentText: desc.currentText,
      targetText: desc.targetText,
      targetValue: desc.targetValue,
      ...(desc.channelId ? { channelId: desc.channelId } : {}),
    })
  }

  return [...buckets.values()].map((bucket) => {
    const scopeTitle = bucket.channelId ? `${bucket.shortName} ${bucket.channelId}` : bucket.shortName
    const targetList = bucket.diffs
      .map((d) => {
        const cleanLabel =
          bucket.channelId && d.label.startsWith(`${bucket.channelId} `)
            ? d.label.slice(bucket.channelId.length + 1)
            : d.label
        return `${cleanLabel} ${d.targetText}`
      })
      .join('、')
    return {
      ...bucket,
      summary: `请将${scopeTitle}设为：${targetList}`,
    }
  })
}

/**
 * 判断运行态单条 setting 值是否与目标设定值匹配（支持波形枚举与浮点步进容差，供 trialSettingsMatch 共用）。
 */
export function settingValueMatches(
  ref: string,
  expected: number | string,
  actual: unknown,
  context?: {
    instruments?: readonly Instrument[]
    modules?: readonly { instanceId: string; module: Module }[]
    allActual?: Readonly<Record<string, unknown>>
  },
): boolean {
  const dot = ref.indexOf('.')
  if (dot <= 0) return actual === expected
  const owner = ref.slice(0, dot)
  const key = ref.slice(dot + 1)

  const modEntry = context?.modules?.find((m) => m.instanceId === owner)
  if (modEntry) {
    const control = modEntry.module.controls.find((c) => c.id === key)
    if (control && typeof expected === 'number' && typeof actual === 'number') {
      return control.steps ? Math.abs(actual - expected) <= 1e-9 : isNearlyEqual(actual, expected, control.step)
    }
  }

  const ins = context?.instruments?.find((entry) => entry.id === owner)
  if (ins) {
    const sig = parseSignalKey(ins, key)
    if (sig?.field === 'wave') {
      const expIdx = normalizeSignalWaveIndex(sig.source, expected)
      const actIdx = normalizeSignalWaveIndex(sig.source, actual)
      return expIdx !== undefined && expIdx === actIdx
    }
    if (ins.kind === 'dcSupply') {
      if (key === 'is_range') {
        const expIdx = resolveIsRangeIndex(expected)
        const actIdx = resolveIsRangeIndex(actual)
        return expIdx !== undefined && expIdx === actIdx
      }
      if (key === 'tracking') {
        const expTrack = Number(expected) === 1
        const actTrack = actual === 1 || actual === true
        return expTrack === actTrack
      }
      const tracking =
        context?.allActual?.[`${owner}.tracking`] === 1 || context?.allActual?.[`${owner}.tracking`] === true
      if (tracking && (key === 'ch2_v' || key === 'ch2_i')) {
        const mirrored = context?.allActual?.[`${owner}.${key === 'ch2_v' ? 'ch1_v' : 'ch1_i'}`]
        if (typeof mirrored === 'number' && typeof expected === 'number') {
          const ctrl = ins.settingsControls?.find((c) => c.id === key)
          return isNearlyEqual(mirrored, expected, ctrl?.step)
        }
      }
    }
    const ctrl = ins.settingsControls?.find((c) => c.id === key)
    if (ctrl && typeof expected === 'number' && typeof actual === 'number') {
      return isNearlyEqual(actual, expected, ctrl.step)
    }
  } else {
    // 未提供仪器目录上下文（如 progress.ts trialSettingsMatch）时，仍兜底波形字符串/索引与恒流源量程归一化
    if (key.endsWith('_wave')) {
      const waves = ['sine', 'square', 'triangle', 'sawtooth', 'ttl']
      const toIdx = (v: unknown) =>
        typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < waves.length
          ? v
          : typeof v === 'string'
            ? (() => {
                const i = waves.indexOf(v.trim().toLowerCase())
                return i >= 0 ? i : undefined
              })()
            : undefined
      const expIdx = toIdx(expected)
      const actIdx = toIdx(actual)
      if (expIdx !== undefined && actIdx !== undefined) return expIdx === actIdx
    }
    if (key === 'is_range') {
      const expIdx = resolveIsRangeIndex(expected)
      const actIdx = resolveIsRangeIndex(actual)
      if (expIdx !== undefined && actIdx !== undefined) return expIdx === actIdx
    }
  }

  if (typeof expected === 'number' && typeof actual === 'number') {
    return isNearlyEqual(actual, expected)
  }
  return actual === expected
}

/**
 * 将步骤/工况的结构化设定格式化为简洁、无截断、无残缺标点的面向学生短摘要（取代脆弱正则 extractParamReminder）。
 */
export function formatSettingSummary(params: {
  settings: StepSettingMap
  checkInput?: CheckInput
  instrumentCatalog: readonly Instrument[]
}): string | undefined {
  const { settings, checkInput, instrumentCatalog } = params
  const entries = Object.entries(settings)
  if (entries.length === 0) return undefined

  const partsByGroup = new Map<string, { prefix: string; items: string[] }>()
  const pushPart = (groupKey: string, prefix: string, item: string) => {
    let group = partsByGroup.get(groupKey)
    if (!group) {
      group = { prefix, items: [] }
      partsByGroup.set(groupKey, group)
    }
    group.items.push(item)
  }

  for (const [ref, targetRaw] of entries) {
    const dot = ref.indexOf('.')
    if (dot <= 0) continue
    const owner = ref.slice(0, dot)
    const key = ref.slice(dot + 1)

    const modEntry = checkInput?.modules.find((m) => m.instanceId === owner)
    if (modEntry) {
      const desc = describeModuleSetting(modEntry.module, key, targetRaw, undefined)
      if (!desc) continue
      pushPart(`mod:${owner}`, '', `${desc.label} ${desc.targetText}`)
      continue
    }

    const ins =
      checkInput?.instruments.find((entry) => entry.instanceId === owner || entry.instrument.id === owner)
        ?.instrument ?? instrumentCatalog.find((entry) => entry.id === owner)
    if (!ins) continue

    const desc = describeInstrumentSetting(ins, key, targetRaw, {})
    if (!desc) continue

    const shortIns = compactDeviceName(ins.name)
    if (desc.channelId) {
      const valText = key.endsWith('_on')
        ? desc.targetText
        : key.endsWith('_offset')
          ? `偏置 ${desc.targetText}`
          : key.endsWith('_duty')
            ? `占空比 ${desc.targetText}`
            : desc.targetText
      pushPart(`ins:${ins.id}:${desc.channelId}`, `${shortIns} ${desc.channelId}`, valText)
    } else if (ins.kind === 'dcSupply') {
      const shortLbl = desc.label.replace(/\s*电压$/, '')
      pushPart(`ins:${ins.id}`, shortIns, `${shortLbl} ${desc.targetText}`)
    } else if (ins.kind === 'acSupply') {
      pushPart(`ins:${ins.id}`, shortIns, `相电压 ${desc.targetText}`)
    } else {
      pushPart(`ins:${ins.id}`, shortIns, `${desc.label} ${desc.targetText}`)
    }
  }

  const segments: string[] = []
  for (const group of partsByGroup.values()) {
    if (!group.items.length) continue
    segments.push(group.prefix ? `${group.prefix} ${group.items.join(' ')}` : group.items.join('、'))
  }
  return segments.length > 0 ? segments.join(' · ') : undefined
}
