import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Instrument, Module, Project } from '../../shared/schema/index.ts'
import { getInstrumentDefaults } from '../instruments/index.ts'
import {
  effectiveStepSettings,
  evaluateTargetSettings,
  explicitStepSettings,
  formatSettingEngineering,
  formatSettingSummary,
  settingValueMatches,
} from './step-settings.ts'

const load = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const dcPower = Instrument.parse(load('content/instruments/ins-dc-power/instrument.json'))
const acPower = Instrument.parse(load('content/instruments/ins-ac-power/instrument.json'))
const funcGen = Instrument.parse(load('content/instruments/ins-func-gen/instrument.json'))
const oaModule = Module.parse(load('content/modules/mod-opamp/module.json'))
const md14 = Project.parse(load('content/projects/MD-14/project.json'))

describe('step-settings pure domain module', () => {
  it('merges step.settings and trial.settings and implies channel output on unless explicitly off', () => {
    const step = {
      id: 's1',
      text: 'Test',
      settings: {
        'ins-dc-power.ch1_v': 12,
        'ins-func-gen.ch1_wave': 'square',
        'ins-func-gen.ch1_amp': 4,
      },
    }
    const merged = effectiveStepSettings(step, { row: 1, label: '2 kHz', settings: { 'ins-func-gen.ch1_freq': 2000 } })
    expect(merged).toEqual({
      'ins-dc-power.ch1_v': 12,
      'ins-func-gen.ch1_wave': 'square',
      'ins-func-gen.ch1_amp': 4,
      'ins-func-gen.ch1_freq': 2000,
      'ins-func-gen.ch1_on': 1,
    })

    const explicitOff = effectiveStepSettings({
      id: 's2',
      text: 'Static',
      settings: { 'ins-func-gen.ch1_on': 0, 'ins-func-gen.ch1_amp': 1 },
    })
    expect(explicitOff['ins-func-gen.ch1_on']).toBe(0)
    expect(explicitStepSettings(step)).toEqual(step.settings)
  })

  it('evaluates MD-14 integrator/differentiator diffs grouped by instrument & channel and matches wave strings/indices', () => {
    const integrator = md14.steps.find((s) => s.id === 'integrator')
    expect(integrator).toBeDefined()
    const targetSettings = effectiveStepSettings(integrator)
    const explicitKeys = new Set(Object.keys(explicitStepSettings(integrator)))

    const checkInput = {
      modules: [{ instanceId: 'oa1', module: oaModule }],
      instruments: [
        { instanceId: 'ins-dc-power', instrument: dcPower },
        { instanceId: 'generator1', instrument: funcGen },
      ],
      wires: [],
    }
    const groups = evaluateTargetSettings({
      targetSettings,
      explicitKeys,
      checkInput,
      instrumentSettings: {
        'ins-dc-power': getInstrumentDefaults(dcPower),
        generator1: getInstrumentDefaults(funcGen),
      },
    })

    expect(groups.map((g) => g.key)).toEqual(['instrument:ins-dc-power', 'instrument:generator1:CH1'])
    expect(groups[0]?.diffs.map((d) => [d.key, d.currentText, d.targetText])).toEqual([['ch1_v', '6 V', '12 V']])
    expect(groups[1]?.channelIndex).toBe(0)
    expect(groups[1]?.diffs.map((d) => [d.key, d.currentText, d.targetText])).toEqual([
      ['ch1_wave', '正弦波', '方波'],
      ['ch1_amp', '2 Vpp', '4 Vpp'],
    ])

    // 调准后全部清零（支持数字波形索引 1 与字符串 'square' 等价匹配）
    const cleared = evaluateTargetSettings({
      targetSettings,
      explicitKeys,
      checkInput,
      instrumentSettings: {
        'ins-dc-power': { ...getInstrumentDefaults(dcPower), ch1_v: 12, ch2_v: 12 },
        generator1: { ...getInstrumentDefaults(funcGen), ch1_wave: 1, ch1_freq: 1000, ch1_amp: 4, ch1_offset: 0 },
      },
    })
    expect(cleared).toEqual([])
  })

  it('handles dcSupply tracking mirroring and is_range index normalization', () => {
    const checkInput = {
      modules: [],
      instruments: [{ instanceId: 'ins-dc-power', instrument: dcPower }],
      wires: [],
    }
    // tracking=1 时 CH2 自动跟随 CH1=12 V，无需再提示调 CH2
    const tracked = evaluateTargetSettings({
      targetSettings: { 'ins-dc-power.ch1_v': 12, 'ins-dc-power.ch2_v': 12 },
      checkInput,
      instrumentSettings: {
        'ins-dc-power': { ...getInstrumentDefaults(dcPower), tracking: 1, ch1_v: 12, ch2_v: 5 },
      },
    })
    expect(tracked).toEqual([])

    // 恒流源 500 mA 档位索引 2 与默认 20 mA 档位索引 1 正确识别差异
    const ccGroups = evaluateTargetSettings({
      targetSettings: { 'ins-dc-power.is_range': 2, 'ins-dc-power.is_ma': 100 },
      checkInput,
      instrumentSettings: {
        'ins-dc-power': getInstrumentDefaults(dcPower),
      },
    })
    expect(ccGroups).toHaveLength(1)
    expect(ccGroups[0]?.diffs.map((d) => [d.key, d.currentText, d.targetText])).toEqual([
      ['is_range', '20 mA', '500 mA'],
      ['is_ma', '20 mA', '100 mA'],
    ])
  })

  it('formats clean engineering summaries for MD-14 steps without truncation or stray punctuation', () => {
    const integrator = md14.steps.find((s) => s.id === 'integrator')
    const diffStep = md14.steps.find((s) => s.id === 'differentiator')
    const catalog = [dcPower, acPower, funcGen]
    const s2 = formatSettingSummary({ settings: explicitStepSettings(integrator), instrumentCatalog: catalog })
    const s3 = formatSettingSummary({ settings: explicitStepSettings(diffStep), instrumentCatalog: catalog })
    expect(s2).toContain('直流电源 CH1 12 V')
    expect(s2).toContain('CH2 12 V')
    expect(s2).toContain('信号发生器 CH1 方波 1 kHz 4 Vpp')
    expect(s3).toContain('信号发生器 CH1 三角波 500 Hz 4 Vpp')
    expect(formatSettingEngineering(0.02, 'Vpp')).toBe('0.02 Vpp')
    expect(formatSettingEngineering(22000, 'Ω')).toBe('22 kΩ')
    expect(formatSettingEngineering(5033, 'Hz')).toBe('5.033 kHz')
  })

  it('matches settingValueMatches across wave names and numeric indices', () => {
    expect(settingValueMatches('ins-func-gen.ch1_wave', 1, 'square')).toBe(true)
    expect(settingValueMatches('ins-func-gen.ch1_wave', 2, 'triangle')).toBe(true)
    expect(settingValueMatches('ins-func-gen.ch1_wave', 0, 'square')).toBe(false)
    expect(settingValueMatches('ins-dc-power.ch1_v', 12.005, 12, { instruments: [dcPower] })).toBe(true)
    expect(settingValueMatches('ins-dc-power.ch1_v', 12.001, 12)).toBe(true)
    expect(settingValueMatches('ins-dc-power.is_range', 2, '500 mA')).toBe(true)
  })
})
