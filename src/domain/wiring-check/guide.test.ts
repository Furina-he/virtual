import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Instrument, Module } from '../../shared/schema/index.ts'
import { analyzeReferenceNets, missingReferenceLinks } from './guide.ts'

describe('missingReferenceLinks', () => {
  it('chains every jack of an unwired net', () => {
    expect(missingReferenceLinks([['p.A', 'm.B', 'm.C']], [])).toEqual([
      ['p.A', 'm.B'],
      ['m.B', 'm.C'],
    ])
  })

  it('skips jacks already connected, directly or through other wires', () => {
    const wires = [
      { a: 'p.A', b: 'x.T' },
      { a: 'x.T', b: 'm.C' },
    ]
    expect(missingReferenceLinks([['p.A', 'm.B', 'm.C']], wires)).toEqual([['p.A', 'm.B']])
  })

  it('returns nothing once each net is connected', () => {
    const nets = [
      ['p.A', 'm.B'],
      ['p.N', 'm.D'],
    ]
    const wires = [
      { a: 'm.B', b: 'p.A' },
      { a: 'p.N', b: 'm.D' },
    ]
    expect(missingReferenceLinks(nets, wires)).toEqual([])
  })

  it('maps desktop instruments via refMapper and respects module commonNets when CheckInput is given', () => {
    const mod = Module.parse(JSON.parse(readFileSync('content/modules/mod-analog-amp/module.json', 'utf8')))
    const psu = Instrument.parse(JSON.parse(readFileSync('content/instruments/ins-dc-power/instrument.json', 'utf8')))
    const gen = Instrument.parse(JSON.parse(readFileSync('content/instruments/ins-func-gen/instrument.json', 'utf8')))
    const nets = [
      ['ins-dc-power.CH1N', 'amp1.AMP_GND1', 'amp1.AMP_GND2', 'ins-func-gen.GND'],
      ['ins-func-gen.CH1', 'amp1.AMP_US'],
    ]

    // 未放信号发生器时明确报告被阻塞项，且不把板内已连通的 AMP_GND1/AMP_GND2 重复列为缺失导线
    const unplaced = analyzeReferenceNets(nets, {
      modules: [{ instanceId: 'amp1', module: mod }],
      instruments: [{ instanceId: 'ins-dc-power', instrument: psu }],
      wires: [],
    })
    expect(unplaced.totalLinks).toBe(3)
    expect(unplaced.missingLinks).toEqual([['ins-dc-power.CH1N', 'amp1.AMP_GND1']])
    expect(unplaced.blockedByInstrument).toHaveLength(2)

    // 放上信号发生器（实例 generator1）并连到等效公共地 AMP_GND2 后，映射并消除地线提示
    const placed = analyzeReferenceNets(nets, {
      modules: [{ instanceId: 'amp1', module: mod }],
      instruments: [
        { instanceId: 'ins-dc-power', instrument: psu },
        { instanceId: 'generator1', instrument: gen },
      ],
      wires: [{ a: 'ins-dc-power.CH1N', b: 'amp1.AMP_GND2' }],
    })
    expect(placed.blockedByInstrument).toEqual([])
    expect(placed.connectedLinks).toBe(1)
    expect(placed.missingLinks).toEqual([
      ['ins-dc-power.CH1N', 'generator1.GND'],
      ['generator1.CH1', 'amp1.AMP_US'],
    ])
  })
})
