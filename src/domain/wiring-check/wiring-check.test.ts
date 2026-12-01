import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Instrument, Module, Project } from '../../shared/schema/index.ts'
import { type CheckInput, checkWiring, detectDanger } from './index.ts'

const load = (p: string) => JSON.parse(readFileSync(p, 'utf8'))
const mod = Module.parse(load('content/modules/mod-dc-circuit/module.json'))
const ins = (id: string) => Instrument.parse(load(`content/instruments/${id}/instrument.json`))
const psu = ins('ins-dc-power')
const am = ins('ins-dc-ammeter')
const vm = ins('ins-dc-voltmeter')
const mm = ins('ins-multimeter')

// DG-05 参考：U1 接 F-E 一侧，U2 接 B-C 一侧；测 I1 与 U_FA
const reference = Project.shape.reference.parse({
  nets: [
    ['ins-dc-power.CH1P', 'dc1.KH_U1P'],
    ['ins-dc-power.CH1N', 'dc1.KH_U1N'],
    ['ins-dc-power.CH2P', 'dc1.KH_U2P'],
    ['ins-dc-power.CH2N', 'dc1.KH_U2N'],
  ],
  measurePoints: [
    { id: 'I1', kind: 'current', branch: ['dc1.KH_I1A', 'dc1.KH_I1B'] },
    { id: 'U_FA', kind: 'voltage', between: ['dc1.KH_F', 'dc1.KH_A'] },
  ],
})

const supplyWires = [
  { a: 'ins-dc-power.CH1P', b: 'dc1.KH_U1P' },
  { a: 'ins-dc-power.CH1N', b: 'dc1.KH_U1N' },
  { a: 'ins-dc-power.CH2P', b: 'dc1.KH_U2P' },
  { a: 'ins-dc-power.CH2N', b: 'dc1.KH_U2N' },
]
const ammeterInI1 = [
  { a: 'ins-dc-ammeter.POS', b: 'dc1.KH_I1A' },
  { a: 'ins-dc-ammeter.NEG', b: 'dc1.KH_I1B' },
]
const voltmeterOnFA = [
  { a: 'ins-dc-voltmeter.POS', b: 'dc1.KH_F' },
  { a: 'ins-dc-voltmeter.NEG', b: 'dc1.KH_A' },
]

const input = (wires: { a: string; b: string }[]): CheckInput => ({
  modules: [{ instanceId: 'dc1', module: mod }],
  instruments: [
    { instanceId: 'ins-dc-power', instrument: psu },
    { instanceId: 'ins-dc-ammeter', instrument: am },
    { instanceId: 'ins-dc-voltmeter', instrument: vm },
    { instanceId: 'mm1', instrument: mm },
  ],
  wires,
})

const codes = (issues: { code: string }[]) => issues.map((i) => i.code)

describe('接线检查', () => {
  it('参考接法：电路与测量点都正确', () => {
    const r = checkWiring(input([...supplyWires, ...ammeterInI1, ...voltmeterOnFA]), reference)
    expect(r.issues).toEqual([])
    expect(r.circuitOk).toBe(true)
    expect(r.measurementsOk).toBe(true)
  })

  it('等效接法：负端接到同一铜箔上的 E、正端叠插在电源插孔上，均判对', () => {
    const r = checkWiring(
      input([
        { a: 'dc1.KH_U1P', b: 'ins-dc-power.CH1P' },
        { a: 'ins-dc-power.CH1N', b: 'dc1.KH_E' },
        { a: 'ins-dc-power.CH2P', b: 'dc1.KH_U2P' },
        { a: 'dc1.KH_C', b: 'ins-dc-power.CH2N' },
        ...ammeterInI1,
        // 电压表 + 端接到电压表另一根导线上（叠插）
        { a: 'ins-dc-voltmeter.POS', b: 'dc1.KH_F' },
        { a: 'ins-dc-voltmeter.NEG', b: 'dc1.KH_I2A' },
      ]),
      reference,
    )
    expect(r.issues).toEqual([])
  })

  it('仪表接法不同不影响电路判定：用万用表代替、或电流表接在别处', () => {
    const withMultimeter = checkWiring(
      input([
        ...supplyWires,
        { a: 'mm1.MA', b: 'dc1.KH_I1A' },
        { a: 'mm1.COM', b: 'dc1.KH_I1B' },
        { a: 'mm1.VOHM', b: 'dc1.KH_I2B' },
      ]),
      reference,
    )
    expect(withMultimeter.circuitOk).toBe(true)
    expect(codes(withMultimeter.issues)).not.toContain('extra-connection')

    const wrongMeters = checkWiring(
      input([
        ...supplyWires,
        { a: 'ins-dc-ammeter.POS', b: 'dc1.KH_I2A' },
        { a: 'ins-dc-ammeter.NEG', b: 'dc1.KH_I2B' },
      ]),
      reference,
    )
    expect(wrongMeters.circuitOk).toBe(true)
    expect(wrongMeters.measurementsOk).toBe(false)
    expect(wrongMeters.issues.map((i) => i.message)).toEqual([
      '测量 I1 需要把电流表串入 电路基础实验挂箱（一）的 I1 与 电路基础实验挂箱（一）的 I1 右 之间。',
      '测量 U_FA 需要把电压表接在 电路基础实验挂箱（一）的 F 与 电路基础实验挂箱（一）的 A 两端。',
    ])
  })

  it('少接、多接导线给出可读提示', () => {
    const missing = checkWiring(input(supplyWires.slice(1)), reference)
    expect(missing.circuitOk).toBe(false)
    expect(missing.issues[0]?.message).toBe('电路基础实验挂箱（一）的 U1+ 应与 直流稳压电源的 CH1 + 相连。')

    const extra = checkWiring(input([...supplyWires, { a: 'dc1.KH_F', b: 'dc1.KH_D' }]), reference)
    expect(codes(extra.issues)).toContain('extra-connection')
    expect(extra.issues.find((i) => i.code === 'extra-connection')?.message).toBe(
      '电路基础实验挂箱（一）的 F 与 电路基础实验挂箱（一）的 D 之间多了连线，这两点不应相连。',
    )
  })

  it('电表极性接反给警告，不判电路错误', () => {
    const r = checkWiring(
      input([
        ...supplyWires,
        { a: 'ins-dc-ammeter.POS', b: 'dc1.KH_I1B' },
        { a: 'ins-dc-ammeter.NEG', b: 'dc1.KH_I1A' },
        { a: 'ins-dc-voltmeter.POS', b: 'dc1.KH_A' },
        { a: 'ins-dc-voltmeter.NEG', b: 'dc1.KH_F' },
      ]),
      reference,
    )
    expect(r.circuitOk).toBe(true)
    expect(r.measurementsOk).toBe(true)
    expect(codes(r.issues)).toEqual(['measure-polarity', 'measure-polarity'])
  })

  it('电流插座未插电流表时测量点不成立', () => {
    const r = checkWiring(input([...supplyWires, { a: 'ins-dc-ammeter.POS', b: 'dc1.KH_I1A' }]), reference)
    expect(codes(r.issues)).toContain('measure-missing')
  })

  it('用普通导线直接短接电压测点或电流插座时给出专属拆线改表提示并支持中文测项名', () => {
    const shortedVoltage = checkWiring(input([...supplyWires, { a: 'dc1.KH_F', b: 'dc1.KH_A' }]), reference, {
      measurePointLabels: { I1: '支路电流 I1', U_FA: '电压 U_FA' },
    })
    const extraIssue = shortedVoltage.issues.find((i) => i.code === 'extra-connection')
    const mpIssue = shortedVoltage.issues.find((i) => i.code === 'measure-missing' && i.measurePointId === 'U_FA')
    expect(extraIssue?.shortedMeasurePointId).toBe('U_FA')
    expect(extraIssue?.message).toContain('电压 U_FA')
    expect(extraIssue?.message).toContain('拆除短接导线')
    expect(mpIssue?.shortedMeasurePointId).toBe('U_FA')
    expect(mpIssue?.message).toContain('拆除短接导线')

    const shortedCurrent = checkWiring(input([...supplyWires, { a: 'dc1.KH_I1A', b: 'dc1.KH_I1B' }]), reference, {
      measurePointLabels: { I1: '支路电流 I1', U_FA: '电压 U_FA' },
    })
    const iIssue = shortedCurrent.issues.find((i) => i.code === 'measure-missing' && i.measurePointId === 'I1')
    expect(iIssue?.shortedMeasurePointId).toBe('I1')
    expect(iIssue?.message).toContain('支路电流 I1')
    expect(iIssue?.message).toContain('拆除短接导线')
  })

  it('桥路检流计跨接在两个独立节点间时不误判为多余短接', () => {
    const comp = Module.parse(load('content/modules/mod-dc-components/module.json'))
    const galv = Instrument.parse(load('content/instruments/ins-galvanometer/instrument.json'))
    const bridgeRef: Project['reference'] = {
      nets: [
        ['ins-dc-power.CH1P', 'comp1.BR_P'],
        ['comp1.BR_L', 'comp1.RX_1'],
        ['comp1.BR_R', 'comp1.RBOX_1'],
        ['comp1.RX_2', 'comp1.RBOX_2', 'comp1.BR_N', 'ins-dc-power.CH1N'],
      ],
      measurePoints: [{ id: 'i_g', kind: 'current', mode: 'dca', branch: ['comp1.BR_L', 'comp1.BR_R'] }],
    }
    const r = checkWiring(
      {
        modules: [{ instanceId: 'comp1', module: comp }],
        instruments: [
          { instanceId: 'ins-dc-power', instrument: psu },
          { instanceId: 'g1', instrument: galv },
        ],
        wires: [
          { a: 'ins-dc-power.CH1P', b: 'comp1.BR_P' },
          { a: 'comp1.BR_L', b: 'comp1.RX_1' },
          { a: 'comp1.BR_R', b: 'comp1.RBOX_1' },
          { a: 'comp1.RX_2', b: 'comp1.BR_N' },
          { a: 'comp1.RBOX_2', b: 'comp1.BR_N' },
          { a: 'comp1.BR_N', b: 'ins-dc-power.CH1N' },
          { a: 'g1.POS', b: 'comp1.BR_L' },
          { a: 'g1.NEG', b: 'comp1.BR_R' },
        ],
      },
      bridgeRef,
    )
    expect(r.circuitOk).toBe(true)
    expect(r.measurementsOk).toBe(true)
    expect(r.issues).toEqual([])
  })

  it('双通道示波器差分测量（CH1/CH2 接被测两端且 GND 接地）通过校验，未接地时报错', () => {
    const amp = Module.parse(load('content/modules/mod-analog-amp/module.json'))
    const fg = ins('ins-func-gen')
    const scope = ins('ins-oscilloscope')
    const md03 = Project.parse(load('content/projects/MD-03/project.json'))
    const cutoffStep = md03.steps.find((s) => s.id === 'cutoff')
    expect(cutoffStep).toBeDefined()
    const diffRef: Project['reference'] = {
      nets: cutoffStep?.referenceNets ?? md03.reference.nets,
      measurePoints: md03.reference.measurePoints.filter((mp) => cutoffStep?.measurePoints?.includes(mp.id)),
    }
    const baseWires = [
      { a: 'ins-dc-power.CH1P', b: 'amp1.AMP_VCC' },
      { a: 'ins-dc-power.CH1N', b: 'amp1.AMP_GND1' },
      { a: 'fg1.GND', b: 'amp1.AMP_GND2' },
      { a: 'fg1.CH1', b: 'amp1.AMP_US' },
      { a: 'amp1.AMP_UO', b: 'amp1.AMP_RL' },
      { a: 'scope1.CH1', b: 'amp1.AMP_UC' },
      { a: 'scope1.CH2', b: 'amp1.AMP_UE' },
    ]
    const makeDiffInput = (wires: { a: string; b: string }[]): CheckInput => ({
      modules: [{ instanceId: 'amp1', module: amp }],
      instruments: [
        { instanceId: 'ins-dc-power', instrument: psu },
        { instanceId: 'fg1', instrument: fg },
        { instanceId: 'scope1', instrument: scope },
      ],
      wires,
    })

    const ok = checkWiring(makeDiffInput([...baseWires, { a: 'scope1.GND', b: 'amp1.AMP_GND2' }]), diffRef)
    expect(ok.issues).toEqual([])
    expect(ok.measurementsOk).toBe(true)

    const missingGnd = checkWiring(makeDiffInput(baseWires), diffRef)
    expect(missingGnd.measurementsOk).toBe(false)
    expect(codes(missingGnd.issues)).toContain('measure-missing')

    // 地夹仅接到闲置电压表的悬空插孔上（未连通本阶段参考地）不能误判通过
    const floatingGnd = checkWiring(
      {
        modules: [{ instanceId: 'amp1', module: amp }],
        instruments: [
          { instanceId: 'ins-dc-power', instrument: psu },
          { instanceId: 'ins-dc-voltmeter', instrument: vm },
          { instanceId: 'fg1', instrument: fg },
          { instanceId: 'scope1', instrument: scope },
        ],
        wires: [...baseWires, { a: 'scope1.GND', b: 'ins-dc-voltmeter.POS' }],
      },
      diffRef,
    )
    expect(floatingGnd.measurementsOk).toBe(false)
    expect(codes(floatingGnd.issues)).toContain('measure-missing')
  })

  it('DG-17 差分接法下示波器地夹接悬空闲置表孔必报错，改接参考地后通过（P2-05）', () => {
    const rlc = Module.parse(load('content/modules/mod-rlc-transient/module.json'))
    const scope = ins('ins-oscilloscope')
    const dg17 = Project.parse(load('content/projects/DG-17/project.json'))
    const spikeStep = dg17.steps.find((s) => s.id === 'turnoff_spike')
    expect(spikeStep).toBeDefined()
    const spikeRef: Project['reference'] = {
      nets: spikeStep?.referenceNets ?? dg17.reference.nets,
      measurePoints: dg17.reference.measurePoints.filter((mp) => spikeStep?.measurePoints?.includes(mp.id)),
    }
    const baseWires = [
      { a: 'ins-dc-power.CH1P', b: 'rlc1.IND_IN' },
      { a: 'rlc1.IND_2', b: 'ins-dc-power.CH1N' },
      { a: 'scope1.CH1', b: 'rlc1.IND_1' },
      { a: 'scope1.CH2', b: 'rlc1.IND_2' },
    ]
    const makeSpikeInput = (wires: { a: string; b: string }[]): CheckInput => ({
      modules: [{ instanceId: 'rlc1', module: rlc }],
      instruments: [
        { instanceId: 'ins-dc-power', instrument: psu },
        { instanceId: 'ins-dc-voltmeter', instrument: vm },
        { instanceId: 'scope1', instrument: scope },
      ],
      wires,
    })

    // 地夹接在闲置电压表悬空正端 -> 必须报 measure-missing
    const floating = checkWiring(
      makeSpikeInput([...baseWires, { a: 'scope1.GND', b: 'ins-dc-voltmeter.POS' }]),
      spikeRef,
    )
    expect(floating.measurementsOk).toBe(false)
    expect(codes(floating.issues)).toContain('measure-missing')

    // 地夹改接本阶段参考地（CH1N） -> 通过校验
    const grounded = checkWiring(makeSpikeInput([...baseWires, { a: 'scope1.GND', b: 'ins-dc-power.CH1N' }]), spikeRef)
    expect(grounded.issues).toEqual([])
    expect(grounded.measurementsOk).toBe(true)
  })
})

describe('危险接法', () => {
  it('电流表并联在电源两端被识别', () => {
    const issues = detectDanger(
      input([
        { a: 'ins-dc-ammeter.POS', b: 'ins-dc-power.CH1P' },
        { a: 'ins-dc-ammeter.NEG', b: 'ins-dc-power.CH1N' },
      ]),
    )
    expect(codes(issues)).toEqual(['ammeter-across-source'])
    expect(issues[0]?.message).toBe(
      '直流数字毫安表并联在电源两端（直流稳压电源的 CH1 + 与 直流稳压电源的 CH1 −），熔断器已断开。断电后把电流表串入被测支路，再更换熔断器。',
    )
  })

  it('经挂箱导线绕一圈后仍跨在电源两端也能识别', () => {
    const issues = detectDanger(
      input([...supplyWires, { a: 'ins-dc-ammeter.POS', b: 'dc1.KH_U1P' }, { a: 'ins-dc-ammeter.NEG', b: 'dc1.KH_E' }]),
    )
    expect(codes(issues)).toEqual(['ammeter-across-source'])
  })

  it('电流表正常串入支路不报警', () => {
    expect(detectDanger(input([...supplyWires, ...ammeterInI1, ...voltmeterOnFA]))).toEqual([])
  })

  it('电源输出被导线短接', () => {
    const issues = detectDanger(input([{ a: 'ins-dc-power.CH2P', b: 'ins-dc-power.CH2N' }]))
    expect(codes(issues)).toEqual(['source-short'])
  })

  it('提示文案平实：句号结尾、无感叹号（PRD 15.4）', () => {
    const all = [
      ...detectDanger(input([{ a: 'ins-dc-power.CH2P', b: 'ins-dc-power.CH2N' }])),
      ...checkWiring(input([]), reference).issues,
    ]
    expect(all.length).toBeGreaterThan(0)
    for (const i of all) {
      expect(i.message.endsWith('。')).toBe(true)
      expect(i.message).not.toMatch(/[!！]/)
    }
  })
})
