import * as THREE from 'three'
import { type ComponentAssembly, type ComponentBuilderFn, PALETTE } from './primitives.ts'

function to92OuterShape(): [number, number][] {
  const pts: [number, number][] = [
    [-2.4, -1.3],
    [2.4, -1.3],
  ]
  const segs = 10
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI
    pts.push([Math.cos(a) * 2.4, Math.sin(a) * 2.3])
  }
  return pts
}

function to220Tab(
  p: Parameters<Parameters<ComponentAssembly['part']>[1]>[0],
  yCenter: number,
  zPos: number,
  color: string,
  finish: 'chrome' | 'matte',
): void {
  const outer: [number, number][] = [
    [-5.1, -6.4],
    [5.1, -6.4],
    [5.1, 5.1],
    [3.8, 6.4],
    [-3.8, 6.4],
    [-5.1, 5.1],
  ]
  const hole: [number, number][] = []
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    hole.push([Math.cos(a) * 1.85, 2.9 + Math.sin(a) * 1.85])
  }
  p.extrude(outer, finish === 'chrome' ? 1.3 : 2.6, [0, yCenter, zPos], color, finish, [0, 0, 0], [hole])
}

/** 1. NPN 小功率三极管（TO-92，BC547 照片：D 形黑塑封 + 平面白印 + 3 直脚） */
function buildBjtNpn(a: ComponentAssembly): void {
  a.part(
    {
      id: 'epoxy_case',
      label: 'TO-92 环氧塑封外壳（平面印字 BC547）',
      explodeAxis: [0, 0.85, 0.5],
      explodeDistance: 0.52,
    },
    (p) => {
      p.extrude(to92OuterShape(), 4.8, [0, 10.6, 0], PALETTE.blackEpoxy, 'matte', [-Math.PI / 2, 0, 0])
      p.label({
        widthMm: 4.1,
        heightMm: 3.8,
        pos: [0, 10.6, 1.38],
        bg: 'hsl(215, 10%, 15%)',
        fg: 'hsl(0, 0%, 88%)',
        lines: ['BC547', 'NPN'],
        fontSize: 44,
        pixelWidth: 144,
        pixelHeight: 128,
      })
    },
  )
    .part(
      { id: 'silicon_die', label: 'NPN 硅外延平面芯片与铜引线架', explodeAxis: [0, 0.25, -1], explodeDistance: 0.44 },
      (p) => {
        p.box([2.2, 2.2, 0.45], [0, 10.4, 0], PALETTE.gold, 'gold')
      },
    )
    .part({ id: 'leads', label: 'C / B / E 三极直插镀锡引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      for (const x of [-1.27, 0, 1.27]) {
        p.box([0.45, 8.4, 0.36], [x, 4.2, 0], PALETTE.tin, 'metal')
      }
    })
}

/** 2. PNP 小功率三极管（S9012 / 2N3906，匹配张开三脚 TO-92 实物照） */
function buildBjtPnp(a: ComponentAssembly): void {
  a.part(
    {
      id: 'epoxy_case',
      label: 'TO-92 环氧塑封外壳（2N3906 / S9012）',
      explodeAxis: [0, 0.85, 0.5],
      explodeDistance: 0.52,
    },
    (p) => {
      p.extrude(to92OuterShape(), 4.8, [0, 11.2, 0], PALETTE.blackEpoxy, 'matte', [-Math.PI / 2, 0, 0])
      p.label({
        widthMm: 4.1,
        heightMm: 3.8,
        pos: [0, 11.2, 1.38],
        bg: 'hsl(215, 10%, 15%)',
        fg: 'hsl(0, 0%, 88%)',
        lines: ['S9012', 'PNP'],
        fontSize: 44,
        pixelWidth: 144,
        pixelHeight: 128,
      })
    },
  )
    .part(
      { id: 'silicon_die', label: 'PNP 硅三极管芯片与内部键合丝', explodeAxis: [0, 0.25, -1], explodeDistance: 0.44 },
      (p) => {
        p.box([2.2, 2.2, 0.45], [0, 11.0, 0], PALETTE.brass, 'brass')
      },
    )
    .part({ id: 'leads', label: 'E / B / C 成型展开三极引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.tube(
        [
          [-1.27, 9.0, 0],
          [-1.5, 6.2, 0],
          [-2.6, 0, 0],
        ],
        0.24,
        PALETTE.tin,
        'metal',
        8,
        7,
      )
      p.rod([0, 0, 0], [0, 9.0, 0], 0.24, PALETTE.tin, 'metal', 7)
      p.tube(
        [
          [1.27, 9.0, 0],
          [1.5, 6.2, 0],
          [2.6, 0, 0],
        ],
        0.24,
        PALETTE.tin,
        'metal',
        8,
        7,
      )
    })
}

/** 3. 中功率三极管（BD139 / SD339，TO-126 全塑封扁平带中心安装孔，无外露金属耳，匹配照片） */
function buildBjtMediumPower(a: ComponentAssembly): void {
  a.part(
    { id: 'to126_body', label: 'TO-126 全塑封扁壳与中心固定孔', explodeAxis: [0, 0.5, 0.85], explodeDistance: 0.5 },
    (p) => {
      const outer: [number, number][] = [
        [-4.0, -5.5],
        [4.0, -5.5],
        [4.0, 5.5],
        [-4.0, 5.5],
      ]
      const hole: [number, number][] = []
      for (let i = 0; i < 12; i++) {
        const a0 = (i / 12) * Math.PI * 2
        hole.push([Math.cos(a0) * 1.55, 1.4 + Math.sin(a0) * 1.55])
      }
      p.extrude(outer, 2.7, [0, 17.5, 0], PALETTE.charcoal, 'matte', [0, 0, 0], [hole])
      p.label({
        widthMm: 6.8,
        heightMm: 4.4,
        pos: [0, 14.8, 1.42],
        bg: 'hsl(215, 8%, 22%)',
        fg: 'hsl(210, 8%, 82%)',
        lines: ['BD139', 'SD339'],
        fontSize: 38,
        pixelWidth: 160,
        pixelHeight: 96,
      })
    },
  )
    .part(
      { id: 'back_slug', label: '背面外露铜质集电极散热面', explodeAxis: [0, 0.3, -1], explodeDistance: 0.48 },
      (p) => {
        p.box([5.4, 5.0, 0.5], [0, 15.6, -1.25], PALETTE.aluminum, 'metal')
      },
    )
    .part({ id: 'die', label: '中功率硅双极芯片', explodeAxis: [0, 0.75, 0], explodeDistance: 0.36 }, (p) => {
      p.box([2.6, 2.6, 0.45], [0, 14.8, 0], PALETTE.gold, 'gold')
    })
    .part({ id: 'leads', label: 'E / C / B 三根扁平直插引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      for (const x of [-2.28, 0, 2.28]) {
        p.box([0.75, 12.2, 0.48], [x, 6.1, 0], PALETTE.tin, 'metal')
      }
    })
}

/** 4. 大功率三极管（TIP41C / TIP42C，TO-220 功率封装，匹配新 Motorola TIP42C 实物照） */
function buildBjtHighPower(a: ComponentAssembly): void {
  a.part(
    {
      id: 'heatsink_tab',
      label: 'TO-220 金属散热背板（直连集电极 C）',
      explodeAxis: [0, 0.4, -0.92],
      explodeDistance: 0.52,
    },
    (p) => {
      to220Tab(p, 21.0, -1.6, PALETTE.aluminum, 'chrome')
    },
  )
    .part(
      {
        id: 'epoxy_body',
        label: 'TO-220 黑色功率环氧塑封体（TIP42C）',
        explodeAxis: [0, 0.2, 1],
        explodeDistance: 0.48,
      },
      (p) => {
        p.roundedBox([10.2, 9.2, 4.4], 0.3, [0, 14.8, 0.2], PALETTE.blackEpoxy, 'matte')
        p.label({
          widthMm: 8.6,
          heightMm: 6.4,
          pos: [0, 14.8, 2.48],
          bg: 'hsl(215, 10%, 15%)',
          fg: 'hsl(210, 8%, 82%)',
          lines: ['TIP42C', '6 A  100 V', 'B   C   E'],
          fontSize: 30,
          pixelWidth: 192,
          pixelHeight: 144,
        })
      },
    )
    .part(
      { id: 'power_die', label: '大面积硅外延功率管芯', explodeAxis: [0, 0.65, 0.2], explodeDistance: 0.3 },
      (p) => {
        p.box([4.6, 4.6, 0.55], [0, 14.8, -0.35], PALETTE.gold, 'gold')
      },
    )
    .part(
      { id: 'pins', label: 'B / C / E 三根大电流功率引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (const x of [-2.54, 0, 2.54]) {
          p.box([1.2, 2.6, 0.58], [x, 9.0, 0], PALETTE.tin, 'metal')
          p.box([0.82, 8.2, 0.5], [x, 4.1, 0], PALETTE.tin, 'metal')
        }
      },
    )
}

/** 5. 达林顿管（复合三极管）：大尺寸 TO-3P 功率复合管（2SD2390 实物照） */
function buildDarlington(a: ComponentAssembly): void {
  a.part(
    { id: 'to3p_body', label: 'TO-3P 大功率塑封主体（2SD2390）', explodeAxis: [0, 0.3, 0.95], explodeDistance: 0.5 },
    (p) => {
      const outer: [number, number][] = [
        [-7.8, -10.0],
        [7.8, -10.0],
        [7.8, 7.6],
        [5.4, 10.0],
        [-5.4, 10.0],
        [-7.8, 7.6],
      ]
      const hole: [number, number][] = []
      for (let i = 0; i < 12; i++) {
        const a0 = (i / 12) * Math.PI * 2
        hole.push([Math.cos(a0) * 1.8, 5.2 + Math.sin(a0) * 1.8])
      }
      p.extrude(outer, 4.8, [0, 25.0, 0], PALETTE.blackEpoxy, 'matte', [0, 0, 0], [hole])
      p.label({
        widthMm: 12.6,
        heightMm: 9.2,
        pos: [0, 22.0, 2.48],
        bg: 'hsl(215, 10%, 15%)',
        fg: 'hsl(210, 8%, 84%)',
        lines: ['D2390', 'DARLINGTON', 'B   C   E'],
        fontSize: 32,
        pixelWidth: 224,
        pixelHeight: 160,
      })
    },
  )
    .part(
      { id: 'copper_base', label: '背面大面积镀镍铜散热底座', explodeAxis: [0, 0.25, -1], explodeDistance: 0.5 },
      (p) => {
        p.box([13.2, 14.0, 1.0], [0, 23.0, -2.2], PALETTE.aluminum, 'chrome')
      },
    )
    .part(
      {
        id: 'dual_dies',
        label: '内部驱动管 + 输出管复合芯片与泄放电阻',
        explodeAxis: [0, 0.75, 0],
        explodeDistance: 0.36,
      },
      (p) => {
        p.box([5.4, 5.4, 0.6], [1.6, 22.0, -0.4], PALETTE.gold, 'gold')
        p.box([2.6, 2.6, 0.6], [-3.4, 22.0, -0.4], PALETTE.brass, 'brass')
      },
    )
    .part(
      { id: 'pins', label: '宽间距 B / C / E 大电流厚引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (const x of [-5.45, 0, 5.45]) {
          p.box([1.8, 3.6, 0.75], [x, 13.4, 0], PALETTE.tin, 'metal')
          p.box([1.0, 12.0, 0.65], [x, 6.0, 0], PALETTE.tin, 'metal')
        }
      },
    )
}

/** 6. 光敏三极管：金色 TO-18 环形通光金属圆壳 + 顶部凸透镜玻璃窗 + 侧定位耳 + 3 根金色细脚（匹配 Fototranzystor.jpg） */
function buildPhototransistor(a: ComponentAssembly): void {
  a.part(
    {
      id: 'gold_can',
      label: '镀金 TO-18 金属密封遮光壳（顶部通光孔与定位耳）',
      explodeAxis: [0, 0.85, -0.45],
      explodeDistance: 0.54,
    },
    (p) => {
      // Open-top hollow TO-18 annular can (aperture r = 1.75 mm) so incident light reaches photo_die unobstructed
      p.lathe(
        [
          [2.05, 10.0],
          [2.4, 10.0],
          [2.4, 14.4],
          [1.75, 14.4],
          [1.75, 10.3],
          [2.05, 10.3],
        ],
        [0, 0, 0],
        PALETTE.brass,
        'gold',
        [0, 0, 0],
        20,
      )
      p.cylinder(2.75, 0.65, [0, 10.0, 0], PALETTE.brass, 'gold', [0, 0, 0], 20)
      p.box([1.2, 0.65, 0.85], [2.9, 10.0, 0], PALETTE.brass, 'gold')
    },
  )
    .part(
      { id: 'optical_lens', label: '顶部玻璃聚光窗口（聚焦入射光线）', explodeAxis: [0, 1, 0], explodeDistance: 0.72 },
      (p) => {
        p.cylinder(1.8, 0.3, [0, 14.18, 0], PALETTE.clearGlass, 'glassClear', [0, 0, 0], 18)
        p.dome(1.76, [0, 14.3, 0], PALETTE.clearGlass, 'glassClear', [0, 0, 0], 18, 8)
      },
    )
    .part(
      { id: 'photo_die', label: '硅光敏集电结与内建放大基区芯片', explodeAxis: [0, 0.25, 1], explodeDistance: 0.46 },
      (p) => {
        p.box([2.1, 0.45, 2.1], [0, 12.4, 0], PALETTE.blueCap, 'glossy')
        p.box([2.4, 0.35, 2.4], [0, 12.0, 0], PALETTE.gold, 'gold')
      },
    )
    .part(
      { id: 'leads', label: '玻璃绝缘底座与 C / E（/ B）镀金引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.cylinder(2.3, 0.55, [0, 9.6, 0], PALETTE.darkGray, 'matte', [0, 0, 0], 16)
        for (const [x, z] of [
          [-1.27, 0],
          [1.27, 0],
          [0, 1.27],
        ] as const) {
          p.rod([x, 0, z], [x, 9.8, z], 0.22, PALETTE.gold, 'gold', 8)
        }
      },
    )
}

/** 7. 结型场效应管（JFET / 3DJ6）：经典镀金 TO-72 / TO-18 四脚金属圆壳 + 定位耳 + D/G/S/外壳屏蔽 4 脚 */
function buildJfet(a: ComponentAssembly): void {
  a.part(
    {
      id: 'to18_can',
      label: 'TO-72 / TO-18 金属密封抗干扰屏蔽壳（3DJ6，带定位耳）',
      explodeAxis: [0, 1, 0],
      explodeDistance: 0.58,
    },
    (p) => {
      p.cylinder(2.35, 4.6, [0, 12.8, 0], PALETTE.brass, 'gold', [0, 0, 0], 20)
      p.cylinder(2.75, 0.65, [0, 10.5, 0], PALETTE.brass, 'gold', [0, 0, 0], 20)
      p.box([1.15, 0.65, 0.85], [2.85, 10.5, 0], PALETTE.brass, 'gold')
      p.label({
        widthMm: 3.2,
        heightMm: 2.0,
        pos: [0, 15.16, 0],
        rot: [-Math.PI / 2, 0, 0],
        bg: 'hsl(43, 56%, 52%)',
        fg: 'hsl(215, 10%, 15%)',
        lines: ['3DJ6'],
        fontSize: 56,
        pixelWidth: 128,
        pixelHeight: 80,
      })
    },
  )
    .part(
      { id: 'jfet_die', label: 'N 沟道硅扩散栅极 PN 结芯片', explodeAxis: [0, 0.25, 1], explodeDistance: 0.44 },
      (p) => {
        p.box([2.0, 0.55, 2.0], [0, 11.4, 0], PALETTE.darkSteel, 'metal')
        p.box([1.0, 0.25, 1.8], [0, 11.75, 0], PALETTE.copper, 'copper')
      },
    )
    .part(
      {
        id: 'glass_header_pins',
        label: '玻璃烧结底座与 D / G / S + 外壳屏蔽 4 金脚（3DJ6 四脚金属壳）',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        p.cylinder(2.3, 0.7, [0, 10.1, 0], PALETTE.blueCap, 'glossy', [0, 0, 0], 16)
        for (const [x, z] of [
          [-1.1, -1.1],
          [1.1, -1.1],
          [1.1, 1.1],
          [-1.1, 1.1],
        ] as const) {
          p.rod([x, 0, z], [x, 10.2, z], 0.22, PALETTE.gold, 'gold', 8)
        }
      },
    )
}

/** 8. MOS 场效应管：TO-220F 全塑封绝缘功率外壳（IRFI9540G 实物照：全黑顶部带圆孔塑封耳 + 3 脚） */
function buildMosfet(a: ComponentAssembly): void {
  a.part(
    {
      id: 'to220f_body',
      label: 'TO-220F 全绝缘黑塑封体（IRFI9540G）',
      explodeAxis: [0, 0.35, 0.92],
      explodeDistance: 0.5,
    },
    (p) => {
      to220Tab(p, 21.0, -0.6, PALETTE.blackEpoxy, 'matte')
      p.roundedBox([10.2, 9.4, 4.6], 0.3, [0, 14.8, 0.2], PALETTE.blackEpoxy, 'matte')
      p.label({
        widthMm: 8.6,
        heightMm: 6.4,
        pos: [0, 14.8, 2.58],
        bg: 'hsl(215, 10%, 15%)',
        fg: 'hsl(210, 8%, 82%)',
        lines: ['IRFI9540G', 'MOSFET', 'G   D   S'],
        fontSize: 28,
        pixelWidth: 192,
        pixelHeight: 144,
      })
    },
  )
    .part(
      {
        id: 'mos_die',
        label: '内部硅栅氧（SiO₂）功率 MOSFET 芯片',
        explodeAxis: [0, 0.5, -0.85],
        explodeDistance: 0.44,
      },
      (p) => {
        p.box([4.6, 4.6, 0.6], [0, 14.8, -0.3], PALETTE.copper, 'copper')
        p.box([3.6, 3.6, 0.25], [0, 14.8, 0.15], PALETTE.chrome, 'chrome')
      },
    )
    .part(
      { id: 'pins', label: 'G（栅）/ D（漏）/ S（源）三极引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (const x of [-2.54, 0, 2.54]) {
          p.box([1.2, 2.6, 0.58], [x, 9.0, 0], PALETTE.tin, 'metal')
          p.box([0.82, 8.2, 0.5], [x, 4.1, 0], PALETTE.tin, 'metal')
        }
      },
    )
}

/** 9. 单向晶闸管（SCR / 可控硅）：工业螺栓型金属晶闸管（六角底座 + 下螺柱 + 瓷绝缘颈 + 粗阴极编织引线与门极，匹配照片） */
function buildScr(a: ComponentAssembly): void {
  a.part(
    { id: 'stud_hex', label: '阳极（A）镀镍六角螺母底座与安装螺柱', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
    (p) => {
      p.cylinder(6.2, 10.0, [0, 5.0, 0], PALETTE.steel, 'metal', [0, 0, 0], 14)
      for (let i = 0; i < 4; i++) {
        p.torus(6.3, 0.35, [0, 2.0 + i * 2.0, 0], PALETTE.darkSteel, 'metal', [Math.PI / 2, 0, 0], 5, 14)
      }
      p.cylinder(11.5, 5.2, [0, 12.6, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 6)
    },
  )
    .part(
      {
        id: 'ceramic_body',
        label: '白色高铝瓷密封绝缘壳体与金属封帽',
        explodeAxis: [0, 0.3, 0.95],
        explodeDistance: 0.5,
      },
      (p) => {
        p.cylinder(9.6, 4.0, [0, 17.2, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 18)
        p.cylinder(8.2, 11.0, [0, 24.7, 0], PALETTE.offWhite, 'ceramic', [0, 0, 0], 18)
        p.cylinder(8.8, 2.4, [0, 31.2, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 18)
      },
    )
    .part(
      { id: 'pnpn_wafer', label: '内部四层 PNPN 功率硅晶圆片', explodeAxis: [0, 0.25, -1], explodeDistance: 0.48 },
      (p) => {
        p.cylinder(6.2, 1.8, [0, 17.4, 0], PALETTE.copper, 'copper', [0, 0, 0], 16)
        p.cylinder(5.2, 0.6, [0, 18.6, 0], PALETTE.gold, 'gold', [0, 0, 0], 16)
      },
    )
    .part(
      {
        id: 'cathode_gate',
        label: '粗铜编织阴极（K）引线与细门极（G）端子',
        explodeAxis: [0, 1, 0],
        explodeDistance: 0.58,
      },
      (p) => {
        p.tube(
          [
            [0, 32.0, 0],
            [0.5, 42.0, 0],
            [4.5, 50.0, 0],
            [11.0, 53.0, 0],
          ],
          1.8,
          PALETTE.copperBright,
          'copper',
          14,
          7,
        )
        p.box([7.5, 4.2, 1.2], [14.5, 53.6, 0], PALETTE.tin, 'metal')
        p.rod([3.8, 31.6, 0], [5.8, 41.0, 0], 0.55, PALETTE.brass, 'brass', 8)
      },
    )
}

/** 10. 双向晶闸管（TRIAC / BT136 / BCR12PM）：TO-220AB 金属背耳封装（匹配 Renesas BCR12PM 照片） */
function buildTriac(a: ComponentAssembly): void {
  a.part(
    {
      id: 'heatsink_tab',
      label: 'TO-220AB 金属散热耳（与 T2 连通）',
      explodeAxis: [0, 0.4, -0.92],
      explodeDistance: 0.52,
    },
    (p) => {
      to220Tab(p, 21.0, -1.6, PALETTE.aluminum, 'chrome')
    },
  )
    .part(
      {
        id: 'epoxy_body',
        label: '黑色环氧塑封主体（BCR12PM / BT136）',
        explodeAxis: [0, 0.2, 1],
        explodeDistance: 0.48,
      },
      (p) => {
        p.roundedBox([10.2, 9.2, 4.4], 0.3, [0, 14.8, 0.2], PALETTE.blackEpoxy, 'matte')
        p.label({
          widthMm: 8.6,
          heightMm: 6.4,
          pos: [0, 14.8, 2.48],
          bg: 'hsl(215, 10%, 15%)',
          fg: 'hsl(210, 8%, 82%)',
          lines: ['BCR12PM', 'TRIAC', 'T1  T2  G'],
          fontSize: 28,
          pixelWidth: 192,
          pixelHeight: 144,
        })
      },
    )
    .part(
      { id: 'triac_die', label: '五层 NPNP/PNPN 双向导通晶圆芯片', explodeAxis: [0, 0.65, 0.2], explodeDistance: 0.3 },
      (p) => {
        p.box([4.4, 4.4, 0.55], [0, 14.8, -0.35], PALETTE.brass, 'brass')
      },
    )
    .part(
      { id: 'pins', label: 'T1 / T2 / G（门极）三端功率引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (const x of [-2.54, 0, 2.54]) {
          p.box([1.15, 2.6, 0.58], [x, 9.0, 0], PALETTE.tin, 'metal')
          p.box([0.82, 8.2, 0.5], [x, 4.1, 0], PALETTE.tin, 'metal')
        }
      },
    )
}

export const TRANSISTOR_BUILDERS: Record<string, ComponentBuilderFn> = {
  'cmp-bjt-npn': buildBjtNpn,
  'transistor-to92': buildBjtNpn,
  'cmp-bjt-pnp': buildBjtPnp,
  'cmp-bjt-medium-power': buildBjtMediumPower,
  'cmp-bjt-high-power': buildBjtHighPower,
  'cmp-darlington': buildDarlington,
  'cmp-phototransistor': buildPhototransistor,
  'cmp-jfet': buildJfet,
  'cmp-mosfet': buildMosfet,
  'cmp-scr': buildScr,
  'cmp-triac': buildTriac,
}

// Keep THREE imported cleanly only if needed later (unused check avoidance)
void THREE
