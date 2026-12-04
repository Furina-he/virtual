import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createTaskState } from '../../../domain/task/progress'
import { deriveStepGuide } from '../../../domain/task/step-guide'
import { Instrument, Module, Project } from '../../../shared/schema/index'
import {
  buildBidirectionalJackMap,
  extractSchematicJackLinks,
  findMatchingSchematicLinks,
  resolveJackRefFromElement,
  resolveSchematicJackClick,
} from './schematic-link'
import { buildReferenceWiringGuide, buildTerminalGroups, filterRenderableWiredPairs } from './wiring-reference'

function loadInstrumentCatalog(): Instrument[] {
  return readdirSync('content/instruments')
    .sort()
    .map((dir) =>
      Instrument.parse(JSON.parse(readFileSync(join('content/instruments', dir, 'instrument.json'), 'utf8'))),
    )
}

function loadModule(id: string): Module {
  return Module.parse(JSON.parse(readFileSync(join('content/modules', id, 'module.json'), 'utf8')))
}

function loadProject(id: string): Project {
  return Project.parse(JSON.parse(readFileSync(join('content/projects', id, 'project.json'), 'utf8')))
}

describe('T1.8 TSK-02 原理图插孔标识解析与双向高亮映射', () => {
  const dcJacks = ['dc1.KH_I1A', 'dc1.KH_I1B', 'dc1.KH_U1P', 'dc1.KH_U1N', 'dc1.KH_F', 'dc1.KH_A', 'ins-dc-power.CH1P']

  it('TSK-02 支持 data-jack、data-jack-id 与 JACK_* id 三种原理图插孔声明格式', () => {
    const svg = `
      <svg viewBox="0 0 200 100">
        <circle id="JACK_KH_I1A" data-jack="dc1.KH_I1A" cx="20" cy="20" r="4"/>
        <g data-jack-id="KH_U1P"><circle cx="50" cy="20" r="4"/></g>
        <circle id="JACK_KH_F" cx="80" cy="20" r="4"/>
        <circle id="JACK_UNKNOWN" cx="110" cy="20" r="4"/>
      </svg>
    `
    const links = extractSchematicJackLinks(svg, dcJacks)
    expect(links.map((item) => [item.attrName, item.attrValue, item.jackRef])).toEqual([
      ['data-jack', 'dc1.KH_I1A', 'dc1.KH_I1A'],
      ['data-jack-id', 'KH_U1P', 'dc1.KH_U1P'],
      ['id', 'JACK_KH_F', 'dc1.KH_F'],
    ])

    const map = buildBidirectionalJackMap(links)
    expect(map.toJackRef.get('data-jack=dc1.KH_I1A')).toBe('dc1.KH_I1A')
    expect(map.toJackRef.get('data-jack-id=KH_U1P')).toBe('dc1.KH_U1P')
    expect(map.toSchematicKeys.get('dc1.KH_F')).toEqual(['id=JACK_KH_F'])
    expect(findMatchingSchematicLinks('dc1.KH_U1P', links)).toHaveLength(1)
    expect(findMatchingSchematicLinks('dc1.NON_EXISTENT', links)).toEqual([])
  })

  it('TSK-02 歧义短插孔名不误匹配，显式 data-jack 优先精确匹配', () => {
    const multiBoardJacks = ['board1.VCC', 'board2.VCC', 'board1.OUT']
    expect(resolveJackRefFromElement({ dataJackId: 'VCC' }, multiBoardJacks)).toBeNull()
    expect(resolveJackRefFromElement({ dataJack: 'board2.VCC', dataJackId: 'VCC' }, multiBoardJacks)?.jackRef).toBe(
      'board2.VCC',
    )
    expect(resolveJackRefFromElement({ dataModuleId: 'board1', dataJackId: 'VCC' }, multiBoardJacks)?.jackRef).toBe(
      'board1.VCC',
    )
    expect(resolveJackRefFromElement({ dataJackId: 'OUT' }, multiBoardJacks)?.jackRef).toBe('board1.OUT')
  })

  it('TSK-02 真实 DG-05、MD-03、MD-07、SD-22 原理图 SVG 插孔（含外接电源与信号源）全部正确映射到台面全局 JackRef', () => {
    const dg05Svg = readFileSync(resolve('content/projects/DG-05/schematic.svg'), 'utf8')
    const dg05Jacks = [
      'ins-dc-power.CH1P',
      'ins-dc-power.CH1N',
      'ins-dc-power.CH2P',
      'ins-dc-power.CH2N',
      'dc1.KH_I1A',
      'dc1.KH_I1B',
      'dc1.KH_I2A',
      'dc1.KH_I2B',
      'dc1.KH_I3A',
      'dc1.KH_I3B',
      'dc1.KH_U1P',
      'dc1.KH_U1N',
      'dc1.KH_U2P',
      'dc1.KH_U2N',
      'dc1.KH_F',
      'dc1.KH_A',
      'dc1.KH_B',
      'dc1.KH_E',
      'dc1.KH_D',
      'dc1.KH_C',
    ]
    const dg05Links = extractSchematicJackLinks(dg05Svg, dg05Jacks)
    expect(dg05Links.map((item) => item.jackRef)).toEqual(expect.arrayContaining(dg05Jacks))
    expect(dg05Links).toHaveLength(20)

    const md03Svg = readFileSync(resolve('content/projects/MD-03/schematic.svg'), 'utf8')
    const md03Jacks = [
      'ins-dc-power.CH1P',
      'ins-dc-power.CH1N',
      'generator1.CH1',
      'generator1.GND',
      'amp1.AMP_US',
      'amp1.AMP_UI',
      'amp1.AMP_UB',
      'amp1.AMP_UC',
      'amp1.AMP_UE',
      'amp1.AMP_UO',
      'amp1.AMP_RL',
      'amp1.AMP_VCC',
      'amp1.AMP_GND2',
      'amp1.AMP_GND1',
    ]
    const md03Links = extractSchematicJackLinks(md03Svg, md03Jacks)
    expect(md03Links.map((item) => item.jackRef)).toEqual(expect.arrayContaining(md03Jacks))
    expect(md03Links).toHaveLength(14)

    const md07Svg = readFileSync(resolve('content/projects/MD-07/schematic.svg'), 'utf8')
    const ampJacks = [
      'ins-dc-power.CH1P',
      'ins-dc-power.CH1N',
      'amp1.AMP_US',
      'amp1.AMP_UI',
      'amp1.AMP_UB',
      'amp1.AMP_UC',
      'amp1.AMP_UE',
      'amp1.AMP_UO',
      'amp1.AMP_RL',
      'amp1.AMP_VCC',
      'amp1.AMP_GND2',
      'amp1.AMP_GND1',
    ]
    const md07Links = extractSchematicJackLinks(md07Svg, ampJacks)
    expect(md07Links.map((item) => item.jackRef)).toEqual(expect.arrayContaining(ampJacks))
    expect(md07Links).toHaveLength(12)

    const sd22Svg = readFileSync(resolve('content/projects/SD-22/schematic.svg'), 'utf8')
    const sd22SampleJacks = [
      'ins-dc-power.CH1P',
      'ins-dc-power.CH1N',
      'timer1.VCC1',
      'timer1.GND1',
      'timer1.T1_TH',
      'timer1.T2_CV',
      'timer1.SPK_P',
      'follower1.IN',
      'follower1.OUT',
    ]
    const sd22Links = extractSchematicJackLinks(sd22Svg, sd22SampleJacks)
    expect(sd22Links.map((item) => item.jackRef)).toEqual(expect.arrayContaining(sd22SampleJacks))
  })

  it('T1.9B 原理图两点直连契约：首点设起点、次点直连、复点同孔取消', () => {
    expect(resolveSchematicJackClick(null, 'dc1.KH_U1P')).toEqual({ action: 'start', source: 'dc1.KH_U1P' })
    expect(resolveSchematicJackClick('dc1.KH_U1P', 'dc1.KH_I1A')).toEqual({
      action: 'complete',
      source: 'dc1.KH_U1P',
      target: 'dc1.KH_I1A',
    })
    expect(resolveSchematicJackClick('dc1.KH_U1P', 'dc1.KH_U1P')).toEqual({ action: 'cancel', source: 'dc1.KH_U1P' })
  })

  it('TSK-02 MD-08/MD-02/DG-17 原理图对照与 stepGuide 单一真源一致：不提示旁路电流表、不催冗余共地、测点按步过滤（审查 #1/#4）', () => {
    const instrumentCatalog = loadInstrumentCatalog()
    const fixedInstruments = instrumentCatalog
      .filter((ins) => ins.mounting === 'fixed')
      .map((instrument) => ({ instanceId: instrument.id, instrument }))

    // 1. MD-08：板内 REG_GND 与 REG_GND2 共地，主电路总计 7 根而非 8 根，且 wire 步骤仅显示该步 2 项测点
    const md08Proj = loadProject('MD-08')
    const md08Svg = readFileSync(resolve('content/projects/MD-08/schematic.svg'), 'utf8')
    const md08ExpectedJacks = [
      'ins-ac-power.U',
      'ins-ac-power.N',
      'ab1.AC_P1',
      'ab1.AC_P2',
      'ab1.AC_S1',
      'ab1.AC_CT',
      'reg1.AC_1',
      'reg1.AC_2',
      'reg1.HW_OUT',
      'reg1.RECT_P',
      'reg1.RECT_N',
      'reg1.REG317_IN',
      'reg1.REG317_OUT',
      'reg1.LOAD_IN',
      'reg1.REG_GND',
      'reg1.REG_GND2',
    ]
    const md08Links = extractSchematicJackLinks(md08Svg, md08ExpectedJacks)
    expect(md08Links.map((item) => item.jackRef)).toEqual(expect.arrayContaining(md08ExpectedJacks))

    const md08Task = createTaskState(md08Proj)
    md08Task.completedSteps.push('prepare') // 进入 wire 步骤
    const md08Modules = md08Proj.modules.map((m) => ({ instanceId: m.instanceId, module: loadModule(m.moduleId) }))
    const md08Wires = [
      { id: 'w1', a: 'ins-ac-power.U', b: 'ab1.AC_P1', color: 'red' as const },
      { id: 'w2', a: 'ins-ac-power.N', b: 'ab1.AC_P2', color: 'black' as const },
      { id: 'w3', a: 'ab1.AC_S1', b: 'reg1.AC_1', color: 'red' as const },
      { id: 'w4', a: 'ab1.AC_CT', b: 'reg1.AC_2', color: 'black' as const },
      { id: 'w5', a: 'reg1.RECT_N', b: 'reg1.REG_GND', color: 'black' as const },
      { id: 'w6', a: 'reg1.RECT_P', b: 'reg1.REG317_IN', color: 'red' as const },
      { id: 'w7', a: 'reg1.REG317_OUT', b: 'reg1.LOAD_IN', color: 'red' as const },
    ]
    const md08StepGuide = deriveStepGuide({
      project: md08Proj,
      taskState: md08Task,
      checkInput: { modules: md08Modules, instruments: fixedInstruments, wires: md08Wires },
      instrumentCatalog,
      powered: false,
    })
    const md08Guide = buildReferenceWiringGuide(md08StepGuide)
    expect(md08Guide.showWires).toBe(true)
    expect(md08Guide.totalCount).toBe(7)
    expect(md08Guide.connectedCount).toBe(7)
    expect(md08Guide.wireRows).toHaveLength(7)
    expect(md08Guide.wireRows.every((row) => row.connected)).toBe(true)
    expect(md08Guide.measureRows).toHaveLength(2)

    // 2. MD-02：三极管/JFET/MOSFET 三个阶段严禁把 CH2+ ↔ C/D 电流表支路列为主电路直连线，且每阶段仅列该步 2 项测点
    const md02Proj = loadProject('MD-02')
    const md02Modules = md02Proj.modules.map((m) => ({ instanceId: m.instanceId, module: loadModule(m.moduleId) }))
    const md02Stages: { completed: string[]; forbiddenTarget: string }[] = [
      { completed: ['prepare'], forbiddenTarget: 'ab1.BJT_C' },
      { completed: ['prepare', 'bjt_out'], forbiddenTarget: 'ab1.JFET_D' },
      { completed: ['prepare', 'bjt_out', 'jfet_out'], forbiddenTarget: 'ab1.MOS_D' },
    ]
    for (const stage of md02Stages) {
      const taskState = createTaskState(md02Proj)
      taskState.completedSteps.push(...stage.completed)
      const sg = deriveStepGuide({
        project: md02Proj,
        taskState,
        checkInput: { modules: md02Modules, instruments: fixedInstruments, wires: [] },
        instrumentCatalog,
        powered: false,
      })
      const guide = buildReferenceWiringGuide(sg)
      expect(guide.showWires).toBe(true)
      const hasBypassRow = guide.wireRows.some(
        (r) =>
          (r.a === 'ins-dc-power.CH2P' && r.b === stage.forbiddenTarget) ||
          (r.b === 'ins-dc-power.CH2P' && r.a === stage.forbiddenTarget),
      )
      expect(hasBypassRow, `MD-02 不得提示直连 CH2+ 与 ${stage.forbiddenTarget} 旁路毫安表`).toBe(false)
      expect(guide.measureRows).toHaveLength(2)
    }

    // 3. DG-17 自感测量阶段：交流电源 U 须经电流表串入 IND_1，主电路清单不得提示直连 ins-ac-power.U ↔ rlc1.IND_1
    const dg17Proj = loadProject('DG-17')
    const dg17Modules = dg17Proj.modules.map((m) => ({ instanceId: m.instanceId, module: loadModule(m.moduleId) }))
    const dg17Task = createTaskState(dg17Proj)
    dg17Task.completedSteps.push('prepare')
    const dg17Guide = buildReferenceWiringGuide(
      deriveStepGuide({
        project: dg17Proj,
        taskState: dg17Task,
        checkInput: { modules: dg17Modules, instruments: fixedInstruments, wires: [] },
        instrumentCatalog,
        powered: false,
      }),
    )
    expect(dg17Guide.wireRows.some((r) => r.a === 'ins-ac-power.U' || r.b === 'ins-ac-power.U')).toBe(false)
    expect(dg17Guide.wireRows).toHaveLength(1)
    expect(dg17Guide.measureRows).toHaveLength(2)

    const jackInfos = [
      { ref: 'ins-ac-power.U', instanceId: 'ins-ac-power', deviceName: '三相调压交流电源', label: 'U' },
      { ref: 'ab1.AC_P1', instanceId: 'ab1', deviceName: '模拟电路综合实验挂箱', label: '变压器原边 220V+' },
      { ref: 'reg1.AC_1', instanceId: 'reg1', deviceName: '整流滤波稳压实验板', label: '交流输入 ~1' },
    ]
    const groups = buildTerminalGroups(md08Links, jackInfos, [
      { id: 'w1', a: 'ins-ac-power.U', b: 'ab1.AC_P1', color: 'red' },
    ])
    expect(groups.map((g) => g.deviceName)).toEqual(['三相调压交流电源', '模拟电路综合实验挂箱', '整流滤波稳压实验板'])
  })

  it('审查 #2/#3/#7：MD-02 CH1+/CH2+ 不重叠、自主模式隐藏 SVG 参考接线层、已接线计数仅统计图中可绘制导线', () => {
    // #2 MD-02：CH1+ 与 CH2+ 分别走独立水平通道（y=126 与 y=98）且 CH2+ 经毫安表接入，不存在共线重合
    const md02Svg = readFileSync(resolve('content/projects/MD-02/schematic.svg'), 'utf8')
    expect(md02Svg).not.toContain('M146 316 H184 V126 H442')
    expect(md02Svg).toContain('V98 H442 V140')

    // #3 WIR-08：DG-05 四根电源参考线位于 .ext 层，且 globals.css 在自主模式 data-hide-reference-wiring="true" 下隐藏全部参考线
    const dg05Svg = readFileSync(resolve('content/projects/DG-05/schematic.svg'), 'utf8')
    expect(dg05Svg).toContain('class="ext" d="M130 216 H226 M130 344 H226"')
    expect(dg05Svg).toContain('class="ext" d="M850 216 H754 M850 344 H754"')
    const css = readFileSync(resolve('src/renderer/styles/globals.css'), 'utf8')
    expect(css).toContain('[data-hide-reference-wiring="true"] .ext')
    expect(css).toContain('[data-hide-reference-wiring="true"] .external')
    expect(css).toContain('[data-hide-reference-wiring="true"] .probe')

    // #7 已接线计数：DG-05 接好 4 根电源线 + 2 根固定毫安表线后，图中可绘制叠加线严格为 4 根（不含 SVG 未绑定的毫安表线）
    const dg05Jacks = [
      'ins-dc-power.CH1P',
      'ins-dc-power.CH1N',
      'ins-dc-power.CH2P',
      'ins-dc-power.CH2N',
      'dc1.KH_U1P',
      'dc1.KH_U1N',
      'dc1.KH_U2P',
      'dc1.KH_U2N',
      'dc1.KH_I1A',
      'dc1.KH_I1B',
    ]
    const linkedSet = new Set(extractSchematicJackLinks(dg05Svg, dg05Jacks).map((l) => l.jackRef))
    const allSixWires = [
      { id: 'w1', a: 'ins-dc-power.CH1P', b: 'dc1.KH_U1P', color: 'red' as const },
      { id: 'w2', a: 'ins-dc-power.CH1N', b: 'dc1.KH_U1N', color: 'black' as const },
      { id: 'w3', a: 'ins-dc-power.CH2P', b: 'dc1.KH_U2P', color: 'red' as const },
      { id: 'w4', a: 'ins-dc-power.CH2N', b: 'dc1.KH_U2N', color: 'black' as const },
      { id: 'w5', a: 'dc1.KH_I1A', b: 'ins-dc-ammeter.P', color: 'red' as const },
      { id: 'w6', a: 'ins-dc-ammeter.N', b: 'dc1.KH_I1B', color: 'black' as const },
    ]
    const renderable = filterRenderableWiredPairs(allSixWires, linkedSet)
    expect(renderable).toHaveLength(4)
    expect(renderable.map((w) => w.id)).toEqual(['w1', 'w2', 'w3', 'w4'])
  })
})
