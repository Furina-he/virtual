import { type ComponentAssembly, type ComponentBuilderFn, PALETTE } from './primitives.ts'

/** 1. 气敏传感器（MQ-2）：圆柱形不锈钢探头外壳 + 顶面细金属防爆透气网罩 + 内部 SnO₂ 加热瓷管 + 6 脚（匹配照片） */
function buildGasSensor(a: ComponentAssembly): void {
  a.part(
    { id: 'mesh_cap', label: '顶面双层不锈钢防爆透气金属网罩', explodeAxis: [0, 1, 0], explodeDistance: 0.68 },
    (p) => {
      p.cylinder(6.6, 0.8, [0, 21.8, 0], PALETTE.darkSteel, 'metal', [0, 0, 0], 20)
      // Woven mesh grid texture effect on top sensing face
      for (let i = -3; i <= 3; i++) {
        const len = Math.sqrt(Math.max(0, 6.2 * 6.2 - i * 1.6 * (i * 1.6))) * 2
        if (len > 1) {
          p.box([len, 0.25, 0.25], [0, 22.25, i * 1.6], PALETTE.chrome, 'metal')
          p.box([0.25, 0.25, len], [i * 1.6, 22.25, 0], PALETTE.chrome, 'metal')
        }
      }
    },
  )
    .part(
      { id: 'steel_housing', label: '圆柱形不锈钢感测头金属外壳', explodeAxis: [0, 0.65, 0.75], explodeDistance: 0.5 },
      (p) => {
        p.lathe(
          [
            [8.2, 5.2],
            [8.2, 14.8],
            [6.8, 16.0],
            [6.8, 22.0],
            [8.2, 22.0],
            [8.2, 16.6],
            [9.4, 15.2],
            [9.4, 5.6],
            [8.6, 5.2],
          ],
          [0, 0, 0],
          PALETTE.aluminum,
          'chrome',
          [0, 0, 0],
          24,
        )
        p.label({
          widthMm: 9.0,
          heightMm: 4.5,
          pos: [0, 10.6, 9.5],
          bg: 'hsl(210, 7%, 84%)',
          fg: 'hsl(215, 10%, 18%)',
          lines: ['MQ-2'],
          fontSize: 48,
          pixelWidth: 160,
          pixelHeight: 80,
        })
      },
    )
    .part(
      {
        id: 'sno2_heater',
        label: '内部氧化铝加热瓷管、镍铬丝与 SnO₂ 气敏层',
        explodeAxis: [0, 0.2, -1],
        explodeDistance: 0.46,
      },
      (p) => {
        p.cylinder(2.2, 8.4, [0, 13.0, 0], PALETTE.ceramicCream, 'ceramic', [0, 0, 0], 14)
        p.cylinder(2.45, 5.2, [0, 13.0, 0], PALETTE.oliveEnamel, 'matte', [0, 0, 0], 14)
        p.cylinder(1.0, 7.6, [0, 13.0, 0], PALETTE.copper, 'copper', [0, 0, 0], 10)
      },
    )
    .part(
      {
        id: 'base_pins',
        label: '耐高温酚醛底座与 6 脚（H/A/B）电极引脚',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        p.cylinder(8.8, 1.8, [0, 4.6, 0], PALETTE.blackEpoxy, 'matte', [0, 0, 0], 20)
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2
          const x = Math.cos(ang) * 4.8
          const z = Math.sin(ang) * 4.8
          p.rod([x, 0, z], [x, 4.2, z], 0.35, PALETTE.tin, 'metal', 8)
        }
      },
    )
}

/** 2. 铜热电阻（Cu50）：工业铠装不锈钢探杆 + 六角安装螺纹 + 深绿防爆铝接线盒与侧出线口（匹配实物照） */
function buildCu50Rtd(a: ComponentAssembly): void {
  a.part(
    { id: 'junction_head', label: '深绿铸铝防水接线盒与侧电缆接头', explodeAxis: [0, 1, 0], explodeDistance: 0.56 },
    (p) => {
      p.cylinder(11.5, 11.0, [0, 68.0, 0], PALETTE.pcbGreen, 'glossy', [0, 0, 0], 18)
      p.cylinder(12.2, 3.0, [0, 74.2, 0], PALETTE.pcbGreen, 'glossy', [0, 0, 0], 18)
      p.cylinder(3.6, 10.0, [13.5, 67.0, 0], PALETTE.pcbGreen, 'glossy', [0, 0, Math.PI / 2], 12)
      p.cylinder(2.8, 3.5, [19.0, 67.0, 0], PALETTE.chrome, 'metal', [0, 0, Math.PI / 2], 12)
    },
  )
    .part(
      {
        id: 'terminal_block',
        label: '盒内三线制陶瓷接线端子排（消引线电阻）',
        explodeAxis: [0, 0.4, 0.9],
        explodeDistance: 0.48,
      },
      (p) => {
        p.cylinder(7.8, 3.2, [0, 67.2, 0], PALETTE.ceramicCream, 'ceramic', [0, 0, 0], 14)
        for (const x of [-3.5, 0, 3.5]) {
          p.cylinder(1.2, 1.4, [x, 69.2, 0], PALETTE.brass, 'brass', [0, 0, 0], 10)
        }
      },
    )
    .part(
      {
        id: 'armored_sheath',
        label: '不锈钢铠装保护套管与六角固定螺母',
        explodeAxis: [0, -0.35, -0.9],
        explodeDistance: 0.44,
      },
      (p) => {
        p.cylinder(5.5, 6.0, [0, 56.5, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 6)
        p.cylinder(3.8, 5.0, [0, 60.5, 0], PALETTE.steel, 'metal', [0, 0, 0], 12)
        p.cylinder(2.6, 54.0, [0, 27.0, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 16)
        p.dome(2.6, [0, 0.1, 0], PALETTE.chrome, 'chrome', [Math.PI, 0, 0], 14, 6)
      },
    )
    .part(
      {
        id: 'cu50_winding',
        label: '探头底部高纯度漆包铜丝感温绕组（50 Ω@0℃）',
        explodeAxis: [0, -1, 0.4],
        explodeDistance: 0.5,
      },
      (p) => {
        p.helix({
          centerMm: [0, 10.0, 0],
          axis: 'y',
          coilRMm: 1.5,
          wireRMm: 0.22,
          turns: 10,
          pitchMm: 0.9,
          color: PALETTE.copperBright,
          finish: 'copper',
          ptsPerTurn: 10,
          radialSegs: 6,
        })
      },
    )
}

/** 3. 铂热电阻（Pt100）：细长不锈钢防水圆柱探头 + 黑热缩套 + 盘绕三线制红/黑导线（匹配 3_wire_PT100 照片） */
function buildPt100Rtd(a: ComponentAssembly): void {
  a.part(
    {
      id: 'steel_probe',
      label: '不锈钢密封防水感温圆柱探头（Ø4×30 mm）',
      explodeAxis: [1, 0.3, 0],
      explodeDistance: 0.52,
    },
    (p) => {
      p.cylinder(2.2, 28.0, [14.0, 3.0, 10.0], PALETTE.chrome, 'chrome', [0, 0, Math.PI / 2], 18)
      p.sphere(2.2, [28.0, 3.0, 10.0], PALETTE.chrome, 'chrome', [0.6, 1, 1], 12, 8)
      p.cylinder(2.4, 5.0, [-1.5, 3.0, 10.0], PALETTE.blackEpoxy, 'rubber', [0, 0, Math.PI / 2], 14)
    },
  )
    .part(
      {
        id: 'pt100_chip',
        label: '内部陶瓷薄膜铂感温电阻芯片（100 Ω@0℃）',
        explodeAxis: [0, 1, 0],
        explodeDistance: 0.52,
      },
      (p) => {
        p.box([4.2, 1.2, 2.0], [21.0, 3.0, 10.0], PALETTE.ceramicCream, 'ceramic')
        p.box([3.2, 0.3, 1.4], [21.0, 3.7, 10.0], PALETTE.chrome, 'chrome')
      },
    )
    .part(
      {
        id: 'three_wires',
        label: '三线制耐高温盘绕引线（红/红/黑防误差）',
        explodeAxis: [-0.8, 0.2, -0.5],
        explodeDistance: 0.48,
      },
      (p) => {
        // Coiled 3-wire bundle lying next to probe
        p.torus(11.5, 0.72, [-6.0, 1.5, -2.0], PALETTE.wireRed, 'glossy', [Math.PI / 2, 0, 0], 7, 24)
        p.torus(10.0, 0.72, [-6.0, 1.5, -2.0], PALETTE.wireBlack, 'glossy', [Math.PI / 2, 0, 0], 7, 24)
        p.torus(13.0, 0.68, [-6.0, 2.6, -2.0], PALETTE.wireRed, 'glossy', [Math.PI / 2, 0, 0], 7, 24)
        p.tube(
          [
            [-3.8, 3.0, 10.0],
            [-10.0, 2.8, 8.0],
            [-16.0, 2.0, 3.0],
          ],
          0.75,
          PALETTE.wireRed,
          'glossy',
          8,
          6,
        )
      },
    )
}

/** 4. 热电偶（K 型）：绿色扁平 K 型微型插头（双扁铜插片）+ 整齐盘绕绿色玻纤补偿导线与焊接感温珠（匹配照片） */
function buildThermocouple(a: ComponentAssembly): void {
  a.part(
    { id: 'k_plug', label: '绿色 K 型标准微型热电偶插头与双扁脚', explodeAxis: [-1, 0.2, 0], explodeDistance: 0.54 },
    (p) => {
      p.roundedBox([15.0, 7.6, 15.0], 1.0, [-19.5, 4.2, 0], PALETTE.greenCap, 'matte')
      p.box([10.5, 1.1, 2.8], [-31.5, 4.2, -3.6], PALETTE.brass, 'brass')
      p.box([10.5, 1.1, 2.0], [-31.5, 4.2, 3.6], PALETTE.aluminum, 'metal')
    },
  )
    .part(
      {
        id: 'coiled_cable',
        label: '绿色玻璃纤维绝缘镍铬-镍硅补偿导线卷',
        explodeAxis: [0.5, 0.7, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        for (let i = 0; i < 4; i++) {
          p.torus(
            12.0 + i * 1.4,
            0.78,
            [8.0, 1.4 + (i % 2) * 1.4, 0],
            PALETTE.greenCap,
            'matte',
            [Math.PI / 2, 0, 0],
            6,
            22,
          )
        }
        p.tube(
          [
            [-12.0, 4.2, 0],
            [-6.0, 3.0, 4.0],
            [-3.5, 2.0, 8.0],
          ],
          0.8,
          PALETTE.greenCap,
          'matte',
          8,
          6,
        )
      },
    )
    .part(
      {
        id: 'hot_junction',
        label: '镍铬（+）/ 镍硅（−）热端焊接感温珠',
        explodeAxis: [1, 0.4, 0.6],
        explodeDistance: 0.52,
      },
      (p) => {
        p.tube(
          [
            [18.0, 2.0, 8.0],
            [24.0, 3.0, 10.0],
            [28.5, 3.2, 10.0],
          ],
          0.55,
          PALETTE.copper,
          'copper',
          8,
          6,
        )
        p.sphere(1.25, [29.0, 3.2, 10.0], PALETTE.steel, 'chrome', [1, 1, 1], 10, 8)
      },
    )
}

/** 5. 霍尔元件（磁敏传感器）：红色 SparkFun ACS712 霍尔传感模块板 + 中央 SOIC-8 霍尔芯片 + 大电流圆焊盘 + 3 排针（匹配照片） */
function buildHallSensor(a: ComponentAssembly): void {
  a.part(
    {
      id: 'hall_ic',
      label: 'SOIC-8 集成线性霍尔效应传感芯片（ACS712）',
      explodeAxis: [0, 1, 0],
      explodeDistance: 0.62,
    },
    (p) => {
      p.roundedBox([5.0, 1.6, 4.0], 0.2, [0, 4.6, 0], PALETTE.blackEpoxy, 'matte')
      for (let i = 0; i < 4; i++) {
        const x = (i - 1.5) * 1.27
        for (const s of [-1, 1]) {
          p.box([0.42, 0.45, 1.2], [x, 3.9, s * 2.5], PALETTE.tin, 'metal')
        }
      }
    },
  )
    .part(
      { id: 'red_pcb', label: '红色双面沉金传感器基板与丝印标识', explodeAxis: [0, 0.1, -0.5], explodeDistance: 0.42 },
      (p) => {
        p.roundedBox([22.0, 1.6, 17.5], 1.2, [0, 3.0, 0], PALETTE.pcbRed, 'pcb')
        p.label({
          widthMm: 18.0,
          heightMm: 5.0,
          pos: [0, 3.88, -5.6],
          rot: [-Math.PI / 2, 0, 0],
          bg: 'hsl(2, 68%, 40%)',
          fg: 'hsl(0, 0%, 96%)',
          lines: ['HALL  ACS712'],
          fontSize: 40,
          pixelWidth: 256,
          pixelHeight: 72,
        })
        // Two corner mounting holes (silver ring)
        for (const sx of [-8.4, 8.4]) {
          p.cylinder(1.5, 1.75, [sx, 3.0, -5.8], PALETTE.tin, 'metal', [0, 0, 0], 10)
        }
      },
    )
    .part(
      {
        id: 'current_pads',
        label: '低阻磁路采样大电流焊盘（IP+ / IP−）',
        explodeAxis: [0, 0.4, 1],
        explodeDistance: 0.46,
      },
      (p) => {
        for (const sx of [-6.0, 6.0]) {
          p.cylinder(2.6, 1.8, [sx, 3.0, 4.6], PALETTE.chrome, 'chrome', [0, 0, 0], 14)
          p.cylinder(1.2, 1.9, [sx, 3.0, 4.6], PALETTE.darkGray, 'matte', [0, 0, 0], 10)
        }
      },
    )
    .part(
      { id: 'header_pins', label: 'VCC / OUT / GND 三针输出排针', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (const x of [-2.54, 0, 2.54]) {
          p.box([0.64, 4.2, 0.64], [x, 1.5, -7.2], PALETTE.gold, 'gold')
        }
      },
    )
}

/** 6. 槽型光电开关（光遮断器）：黑色 U 形双立柱对射槽体 + 狭缝光窗 + 内部红外发射/光敏接收对管 + 4 脚（匹配照片） */
function buildOpticalInterrupter(a: ComponentAssembly): void {
  a.part(
    {
      id: 'u_housing',
      label: '黑色阻光 U 形槽型对射外壳（带光学狭缝）',
      explodeAxis: [0, 1, 0],
      explodeDistance: 0.56,
    },
    (p) => {
      p.roundedBox([12.6, 3.2, 6.2], 0.4, [0, 5.4, 0], PALETTE.blackEpoxy, 'matte')
      p.roundedBox([4.0, 7.6, 6.2], 0.4, [-4.3, 10.6, 0], PALETTE.blackEpoxy, 'matte')
      p.roundedBox([4.0, 7.6, 6.2], 0.4, [4.3, 10.6, 0], PALETTE.blackEpoxy, 'matte')
      // Inner facing optical aperture slits
      p.box([0.3, 3.2, 1.2], [-2.25, 11.0, 0], PALETTE.charcoal, 'glossy')
      p.box([0.3, 3.2, 1.2], [2.25, 11.0, 0], PALETTE.charcoal, 'glossy')
    },
  )
    .part(
      { id: 'ir_emitter', label: '左侧红外发光二极管芯片（发射端）', explodeAxis: [-1, 0.2, 0], explodeDistance: 0.5 },
      (p) => {
        p.cylinder(1.2, 2.2, [-4.1, 11.0, 0], PALETTE.irPurpleGlass, 'glassTinted', [0, 0, Math.PI / 2], 12)
      },
    )
    .part(
      {
        id: 'phototransistor',
        label: '右侧硅光敏三极管芯片（接收端）',
        explodeAxis: [1, 0.2, 0],
        explodeDistance: 0.5,
      },
      (p) => {
        p.cylinder(1.2, 2.2, [4.1, 11.0, 0], PALETTE.amberGlass, 'glassTinted', [0, 0, Math.PI / 2], 12)
      },
    )
    .part({ id: 'pins', label: '发射/接收 4 脚直插引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      for (const [x, z] of [
        [-4.2, -1.27],
        [-4.2, 1.27],
        [4.2, -1.27],
        [4.2, 1.27],
      ] as const) {
        p.box([0.5, 4.2, 0.4], [x, 2.1, z], PALETTE.tin, 'metal')
      }
    })
}

/** 7. 湿敏传感器（HR202 / DHT11）：蓝色网格透气方壳（DHT11）+ 哑黑转接 PCB + 3 脚金排针（匹配 Dht11.jpg） */
function buildHumiditySensor(a: ComponentAssembly): void {
  a.part(
    {
      id: 'blue_grid_shell',
      label: '蓝色多孔透气网格外壳（DHT11）',
      explodeAxis: [0, 0.35, 0.92],
      explodeDistance: 0.56,
    },
    (p) => {
      p.roundedBox([12.6, 15.6, 5.6], 0.6, [0, 17.5, 3.8], PALETTE.skyBlueCap, 'matte')
      // Perforated vent slots on front face
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 3; c++) {
          p.box([2.4, 2.0, 0.5], [(c - 1) * 3.4, 13.0 + r * 3.0, 6.55], PALETTE.blueCap, 'matte')
        }
      }
    },
  )
    .part(
      {
        id: 'sensing_element',
        label: '内部高分子湿敏电阻片与 8 位校准芯片',
        explodeAxis: [0, 0.8, 0.2],
        explodeDistance: 0.48,
      },
      (p) => {
        p.box([9.2, 11.4, 1.2], [0, 17.5, 2.6], PALETTE.pcbGreen, 'pcb')
        p.box([5.2, 5.2, 0.5], [0, 19.2, 3.4], PALETTE.ceramicCream, 'ceramic')
        p.box([3.4, 3.4, 0.7], [0, 14.0, 3.4], PALETTE.blackEpoxy, 'matte')
      },
    )
    .part(
      {
        id: 'carrier_pcb',
        label: '黑色转接载板（含上拉电阻与指示 LED）',
        explodeAxis: [0, 0, -0.8],
        explodeDistance: 0.46,
      },
      (p) => {
        p.roundedBox([14.4, 28.0, 1.6], 0.8, [0, 15.0, 0], PALETTE.pcbBlack, 'pcb')
        p.cylinder(1.5, 1.8, [0, 26.2, 0], PALETTE.gold, 'gold', [Math.PI / 2, 0, 0], 10)
        p.box([2.2, 1.2, 0.8], [-3.2, 6.2, 1.1], PALETTE.redLed, 'glossy')
        p.box([2.2, 1.2, 0.7], [3.2, 6.2, 1.0], PALETTE.charcoal, 'matte')
      },
    )
    .part(
      { id: 'pins', label: 'VCC / DATA / GND 单总线三针排针', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.box([8.4, 2.5, 2.5], [0, 3.2, 1.4], PALETTE.blackEpoxy, 'matte')
        for (const x of [-2.54, 0, 2.54]) {
          p.box([0.64, 5.0, 0.64], [x, 1.2, 1.4], PALETTE.gold, 'gold')
        }
      },
    )
}

export const SENSOR_BUILDERS: Record<string, ComponentBuilderFn> = {
  'cmp-gas-sensor': buildGasSensor,
  'cmp-cu50-rtd': buildCu50Rtd,
  'cmp-pt100-rtd': buildPt100Rtd,
  'cmp-thermocouple': buildThermocouple,
  'cmp-hall-sensor': buildHallSensor,
  'cmp-optical-interrupter': buildOpticalInterrupter,
  'cmp-humidity-sensor': buildHumiditySensor,
}
