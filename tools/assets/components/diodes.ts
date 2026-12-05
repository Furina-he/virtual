import { type ComponentAssembly, type ComponentBuilderFn, PALETTE } from './primitives.ts'

/** 1. 硅整流二极管（1N4007）：哑黑 DO-41 圆柱 + 银白阴极环 + 1N4007 丝印 + 内部硅 PN 结 + 轴向粗引线 */
function buildDiode1N4007(a: ComponentAssembly): void {
  const y = 2.0
  a.part(
    { id: 'epoxy_body', label: 'DO-41 黑色环氧树脂封装体（1N4007）', explodeAxis: [0, 1, 0], explodeDistance: 0.48 },
    (p) => {
      p.cylinder(1.5, 5.4, [0, y, 0], PALETTE.blackEpoxy, 'matte', [0, 0, Math.PI / 2], 16)
      p.label({
        widthMm: 3.0,
        heightMm: 1.4,
        pos: [-0.4, y, 1.56],
        bg: 'hsl(215, 10%, 15%)',
        fg: 'hsl(0, 0%, 88%)',
        lines: ['1N4007'],
        fontSize: 40,
        pixelWidth: 160,
        pixelHeight: 64,
      })
    },
  )
    .part(
      { id: 'cathode_band', label: '阴极银白色极性色环', explodeAxis: [0.3, 1, 0.3], explodeDistance: 0.58 },
      (p) => {
        p.cylinder(1.56, 0.9, [1.8, y, 0], PALETTE.lightGray, 'matte', [0, 0, Math.PI / 2], 16)
      },
    )
    .part({ id: 'pn_die', label: '内部硅 PN 结芯片与铜焊柱', explodeAxis: [0, 0, 1], explodeDistance: 0.42 }, (p) => {
      p.cylinder(0.85, 1.2, [0, y, 0], PALETTE.copper, 'copper', [0, 0, Math.PI / 2], 12)
      p.box([0.28, 1.1, 1.1], [0, y, 0], PALETTE.gold, 'gold')
    })
    .part({ id: 'lead_anode', label: '阳极引线（+）', explodeAxis: [-1, 0, 0], explodeDistance: 0.48 }, (p) => {
      p.rod([-12.5, y, 0], [-2.7, y, 0], 0.4, PALETTE.tin, 'metal', 8)
    })
    .part({ id: 'lead_cathode', label: '阴极引线（−）', explodeAxis: [1, 0, 0], explodeDistance: 0.48 }, (p) => {
      p.rod([2.7, y, 0], [12.5, y, 0], 0.4, PALETTE.tin, 'metal', 8)
    })
}

/** 2. 快恢复二极管（FRD）：TO-220 2 脚功率二极管（SF10A600H 实物照：亮银散热背耳 + 圆孔 + 双粗脚） */
function buildFastRecoveryDiode(a: ComponentAssembly): void {
  a.part(
    { id: 'heatsink_tab', label: 'TO-220 镀镍铜散热背板与安装孔', explodeAxis: [0, 0.4, -0.92], explodeDistance: 0.5 },
    (p) => {
      const tabOuter: [number, number][] = [
        [-5.1, -6.5],
        [5.1, -6.5],
        [5.1, 5.2],
        [3.8, 6.5],
        [-3.8, 6.5],
        [-5.1, 5.2],
      ]
      const hole: [number, number][] = []
      for (let i = 0; i < 12; i++) {
        const a0 = (i / 12) * Math.PI * 2
        hole.push([Math.cos(a0) * 1.85, 3.0 + Math.sin(a0) * 1.85])
      }
      p.extrude(tabOuter, 1.3, [0, 21.0, -1.6], PALETTE.aluminum, 'chrome', [0, 0, 0], [hole])
    },
  )
    .part(
      { id: 'epoxy_body', label: '黑色功率环氧塑封体（SF10A600H）', explodeAxis: [0, 0.2, 1], explodeDistance: 0.48 },
      (p) => {
        p.roundedBox([10.2, 9.2, 4.4], 0.3, [0, 14.8, 0.2], PALETTE.blackEpoxy, 'matte')
        p.label({
          widthMm: 8.4,
          heightMm: 6.4,
          pos: [0, 14.8, 2.48],
          bg: 'hsl(215, 10%, 15%)',
          fg: 'hsl(210, 8%, 78%)',
          lines: ['AUK', 'B6B16', 'SF10A600H'],
          fontSize: 28,
          pixelWidth: 192,
          pixelHeight: 144,
        })
      },
    )
    .part(
      { id: 'frd_die', label: '掺金/铂快速复合硅 PN 结芯片', explodeAxis: [0, 0.65, 0.2], explodeDistance: 0.28 },
      (p) => {
        p.box([4.2, 4.2, 0.55], [0, 14.8, -0.4], PALETTE.gold, 'gold')
      },
    )
    .part(
      { id: 'pins', label: '两根大电流功率引脚（阳极/阴极）', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (const x of [-2.54, 2.54]) {
          p.box([1.15, 2.6, 0.6], [x, 9.0, 0], PALETTE.tin, 'metal')
          p.box([0.85, 8.2, 0.52], [x, 4.1, 0], PALETTE.tin, 'metal')
        }
      },
    )
}

/** 3. 开关二极管（1N4148）：透明橙红色玻璃壳 DO-35 + 黑色阴极环 + 可见内部红铜极柱（匹配照片） */
function buildSwitchingDiode(a: ComponentAssembly): void {
  const y = 1.4
  a.part(
    { id: 'glass_tube', label: 'DO-35 透明橙红玻璃密封外壳', explodeAxis: [0, 1, 0], explodeDistance: 0.5 },
    (p) => {
      p.cylinder(1.05, 3.8, [0, y, 0], PALETTE.amberGlass, 'glassTinted', [0, 0, Math.PI / 2], 16)
    },
  )
    .part(
      { id: 'cathode_band', label: '黑色阴极极性色环', explodeAxis: [0.35, 1, 0.3], explodeDistance: 0.58 },
      (p) => {
        p.cylinder(1.09, 0.65, [1.25, y, 0], PALETTE.blackEpoxy, 'matte', [0, 0, Math.PI / 2], 16)
      },
    )
    .part(
      { id: 'copper_slugs', label: '内部铜焊柱与点接触高速硅芯片', explodeAxis: [0, 0, 1], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(0.62, 1.0, [-0.85, y, 0], PALETTE.copperBright, 'copper', [0, 0, Math.PI / 2], 12)
        p.cylinder(0.62, 1.0, [0.85, y, 0], PALETTE.copperBright, 'copper', [0, 0, Math.PI / 2], 12)
        p.box([0.35, 0.55, 0.55], [0, y, 0], PALETTE.gold, 'gold')
      },
    )
    .part({ id: 'leads', label: '轴向镀锡细引线', explodeAxis: [0, -1, 0], explodeDistance: 0.44 }, (p) => {
      p.rod([-12.5, y, 0], [-1.9, y, 0], 0.25, PALETTE.tin, 'metal', 8)
      p.rod([1.9, y, 0], [12.5, y, 0], 0.25, PALETTE.tin, 'metal', 8)
    })
}

/** 4. 肖特基二极管（SBD）：DO-201AD 粗体黑壳 + 宽银环 + 金属-半导体势垒芯片 + 粗引线 */
function buildSchottkyDiode(a: ComponentAssembly): void {
  const y = 2.5
  a.part(
    { id: 'epoxy_body', label: 'DO-201AD 大电流塑封壳（1N5822）', explodeAxis: [0, 1, 0], explodeDistance: 0.5 },
    (p) => {
      p.cylinder(2.3, 8.6, [0, y, 0], PALETTE.blackEpoxy, 'matte', [0, 0, Math.PI / 2], 18)
      p.label({
        widthMm: 4.8,
        heightMm: 2.0,
        pos: [-0.8, y, 2.38],
        bg: 'hsl(215, 10%, 15%)',
        fg: 'hsl(0, 0%, 88%)',
        lines: ['1N5822'],
        fontSize: 42,
        pixelWidth: 160,
        pixelHeight: 64,
      })
    },
  )
    .part(
      { id: 'cathode_band', label: '阴极银白色宽色环', explodeAxis: [0.35, 1, 0.3], explodeDistance: 0.58 },
      (p) => {
        p.cylinder(2.36, 1.3, [2.8, y, 0], PALETTE.lightGray, 'matte', [0, 0, Math.PI / 2], 18)
      },
    )
    .part(
      { id: 'schottky_die', label: '金属-N 型半导体肖特基势垒芯片', explodeAxis: [0, 0, 1], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(1.3, 2.2, [0, y, 0], PALETTE.brass, 'brass', [0, 0, Math.PI / 2], 12)
        p.cylinder(1.35, 0.35, [0.3, y, 0], PALETTE.chrome, 'chrome', [0, 0, Math.PI / 2], 12)
      },
    )
    .part({ id: 'leads', label: '粗镀锡大电流轴向引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.44 }, (p) => {
      p.rod([-15.0, y, 0], [-4.3, y, 0], 0.55, PALETTE.tin, 'metal', 8)
      p.rod([4.3, y, 0], [15.0, y, 0], 0.55, PALETTE.tin, 'metal', 8)
    })
}

/** 5. 稳压二极管（齐纳二极管）：透明红橙玻璃管 + 黑阴极环 + 可见内部铜座芯片 + 弯折脚（匹配 1N829 照片） */
function buildZenerDiode(a: ComponentAssembly): void {
  const y = 7.4
  a.part(
    { id: 'glass_envelope', label: '透明玻璃密封管壳（DO-35/DO-41）', explodeAxis: [0, 1, 0], explodeDistance: 0.52 },
    (p) => {
      p.cylinder(1.5, 5.6, [0, y, 0], PALETTE.amberGlass, 'glassClear', [0, 0, Math.PI / 2], 18)
    },
  )
    .part(
      {
        id: 'cathode_band',
        label: '阴极黑色极性环（反接稳压正端）',
        explodeAxis: [0.35, 1, 0.3],
        explodeDistance: 0.58,
      },
      (p) => {
        p.cylinder(1.56, 0.9, [1.8, y, 0], PALETTE.blackEpoxy, 'matte', [0, 0, Math.PI / 2], 18)
      },
    )
    .part(
      { id: 'zener_die', label: '重掺杂齐纳硅芯片与紫铜热沉柱', explodeAxis: [0, 0, 1], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(0.95, 1.5, [-1.1, y, 0], PALETTE.copper, 'copper', [0, 0, Math.PI / 2], 14)
        p.cylinder(0.95, 1.5, [1.1, y, 0], PALETTE.copper, 'copper', [0, 0, Math.PI / 2], 14)
        p.box([0.45, 0.85, 0.85], [0, y, 0], PALETTE.darkSteel, 'metal')
      },
    )
    .part({ id: 'bent_leads', label: '卧式插装成型镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.tube(
        [
          [-2.8, y, 0],
          [-6.2, y, 0],
          [-7.2, y - 1.2, 0],
          [-7.2, 0, 0],
        ],
        0.34,
        PALETTE.tin,
        'metal',
        12,
        7,
      )
      p.tube(
        [
          [2.8, y, 0],
          [6.2, y, 0],
          [7.2, y - 1.2, 0],
          [7.2, 0, 0],
        ],
        0.34,
        PALETTE.tin,
        'metal',
        12,
        7,
      )
    })
}

/** 6. 发光二极管（LED）：半透明红 5 mm 聚光透镜 + 阴极切平底环 + 内部反射杯/支架 + 长正短负脚 */
function buildLed(a: ComponentAssembly): void {
  a.part(
    { id: 'lens_dome', label: '半透明环氧树脂聚光透镜（5 mm）', explodeAxis: [0, 1, 0], explodeDistance: 0.58 },
    (p) => {
      p.cylinder(2.5, 5.2, [0, 12.2, 0], PALETTE.redLed, 'resinTranslucent', [0, 0, 0], 18)
      p.dome(2.5, [0, 14.8, 0], PALETTE.redLed, 'resinTranslucent', [0, 0, 0], 18, 10)
      p.cylinder(2.95, 1.0, [0, 9.2, 0], PALETTE.redLed, 'resinTranslucent', [0, 0, 0], 18)
    },
  )
    .part(
      { id: 'reflector_die', label: '内部阴极反射碗、LED 芯片与金丝', explodeAxis: [0, 0.2, 1], explodeDistance: 0.42 },
      (p) => {
        // Larger cup = cathode (right, short lead), smaller post = anode (left, long lead)
        p.box([1.3, 2.2, 0.45], [0.85, 11.4, 0], PALETTE.chrome, 'chrome')
        p.box([0.65, 1.7, 0.45], [-0.95, 11.2, 0], PALETTE.chrome, 'chrome')
        p.box([0.45, 0.35, 0.45], [0.75, 12.4, 0], PALETTE.gold, 'gold')
        p.tube(
          [
            [-0.95, 12.0, 0],
            [-0.1, 13.0, 0],
            [0.75, 12.5, 0],
          ],
          0.09,
          PALETTE.gold,
          'gold',
          8,
          5,
        )
      },
    )
    .part(
      { id: 'leads', label: '阳极（长脚）/ 阴极（短脚）引线架', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.box([0.5, 9.8, 0.5], [-1.27, 4.9, 0], PALETTE.tin, 'metal')
        p.box([0.5, 8.2, 0.5], [1.27, 5.7, 0], PALETTE.tin, 'metal')
      },
    )
}

/** 7. 光电二极管：金属 TO-18 环形通光圆壳 + 顶部平面透光玻璃窗 + 内部深蓝方光敏面 + 双引线（匹配照片） */
function buildPhotodiode(a: ComponentAssembly): void {
  a.part(
    {
      id: 'metal_can',
      label: 'TO-18 金属密封遮光圆壳（顶部通光孔与定位耳）',
      explodeAxis: [0, 0.9, -0.35],
      explodeDistance: 0.54,
    },
    (p) => {
      // Open-top hollow TO-18 annular can (aperture r = 1.75 mm) so incident light reaches photo_die unobstructed
      p.lathe(
        [
          [2.05, 9.6],
          [2.4, 9.6],
          [2.4, 13.4],
          [1.75, 13.4],
          [1.75, 9.8],
          [2.05, 9.8],
        ],
        [0, 0, 0],
        PALETTE.chrome,
        'chrome',
        [0, 0, 0],
        20,
      )
      p.cylinder(2.75, 0.6, [0, 9.6, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 20)
      p.box([1.1, 0.6, 0.8], [2.8, 9.6, 0], PALETTE.chrome, 'chrome')
    },
  )
    .part(
      { id: 'glass_window', label: '顶部平面光学透光玻璃窗口', explodeAxis: [0, 1, 0], explodeDistance: 0.72 },
      (p) => {
        p.cylinder(1.82, 0.35, [0, 13.25, 0], PALETTE.clearGlass, 'glassClear', [0, 0, 0], 18)
      },
    )
    .part(
      { id: 'photo_die', label: '硅光敏 PN 结芯片（深蓝抗反射层）', explodeAxis: [0, 0.25, 1], explodeDistance: 0.46 },
      (p) => {
        p.box([2.1, 0.4, 2.1], [0, 11.8, 0], PALETTE.blueCap, 'glossy')
        p.box([2.4, 0.3, 2.4], [0, 11.4, 0], PALETTE.gold, 'gold')
      },
    )
    .part({ id: 'leads', label: '玻璃绝缘底座与正负双引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.cylinder(2.3, 0.5, [0, 9.2, 0], PALETTE.darkGray, 'matte', [0, 0, 0], 16)
      p.rod([-1.27, 0, 0], [-1.27, 9.4, 0], 0.24, PALETTE.tin, 'metal', 8)
      p.rod([1.27, 0, 0], [1.27, 9.4, 0], 0.24, PALETTE.tin, 'metal', 8)
    })
}

/** 8. 红外发射管（IR LED）：深紫/透明暗蓝 5 mm 环氧透镜 + 内部支架芯片 + 双脚（匹配 IR_led.jpg） */
function buildIrLed(a: ComponentAssembly): void {
  a.part(
    { id: 'ir_lens', label: '深紫/暗蓝滤可见光红外透镜（940 nm）', explodeAxis: [0, 1, 0], explodeDistance: 0.58 },
    (p) => {
      p.cylinder(2.5, 5.2, [0, 12.2, 0], PALETTE.irPurpleGlass, 'glassTinted', [0, 0, 0], 18)
      p.dome(2.5, [0, 14.8, 0], PALETTE.irPurpleGlass, 'glassTinted', [0, 0, 0], 18, 10)
      p.cylinder(2.95, 1.0, [0, 9.2, 0], PALETTE.irPurpleGlass, 'glassTinted', [0, 0, 0], 18)
    },
  )
    .part(
      { id: 'gaas_die', label: '砷化镓（GaAs）红外发射芯片与反射杯', explodeAxis: [0, 0.2, 1], explodeDistance: 0.42 },
      (p) => {
        p.box([1.3, 2.2, 0.45], [0.85, 11.4, 0], PALETTE.chrome, 'chrome')
        p.box([0.65, 1.7, 0.45], [-0.95, 11.2, 0], PALETTE.chrome, 'chrome')
        p.box([0.45, 0.35, 0.45], [0.75, 12.4, 0], PALETTE.gold, 'gold')
      },
    )
    .part({ id: 'leads', label: '阳极（长）/ 阴极（短）引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.box([0.5, 9.8, 0.5], [-1.27, 4.9, 0], PALETTE.tin, 'metal')
      p.box([0.5, 8.2, 0.5], [1.27, 5.7, 0], PALETTE.tin, 'metal')
    })
}

/** 9. 变容二极管：微型黑色两脚塑封变容管（带白色阴极标识条 + 反向偏置结电容芯片） */
function buildVaractorDiode(a: ComponentAssembly): void {
  a.part(
    { id: 'case_body', label: 'TO-92S 微型黑色塑封变容管壳', explodeAxis: [0, 0.9, 0.4], explodeDistance: 0.52 },
    (p) => {
      p.roundedBox([4.6, 5.0, 3.2], 0.55, [0, 10.0, 0], PALETTE.blackEpoxy, 'matte')
      p.box([4.7, 0.65, 3.3], [0, 11.9, 0], PALETTE.offWhite, 'matte')
      p.label({
        widthMm: 3.8,
        heightMm: 2.6,
        pos: [0, 9.8, 1.66],
        bg: 'hsl(215, 10%, 15%)',
        fg: 'hsl(0, 0%, 90%)',
        lines: ['BB910'],
        fontSize: 44,
        pixelWidth: 144,
        pixelHeight: 80,
      })
    },
  )
    .part(
      { id: 'varicap_die', label: '超突变 PN 结压控可变电容芯片', explodeAxis: [0, 0.2, -1], explodeDistance: 0.44 },
      (p) => {
        p.box([2.0, 2.0, 0.5], [0, 10.0, 0], PALETTE.gold, 'gold')
      },
    )
    .part({ id: 'leads', label: '阳极/阴极双直插镀锡引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.rod([-1.27, 0, 0], [-1.27, 7.8, 0], 0.28, PALETTE.tin, 'metal', 8)
      p.rod([1.27, 0, 0], [1.27, 7.8, 0], 0.28, PALETTE.tin, 'metal', 8)
    })
}

/** 10. 整流桥堆：黑色方形 KBPC/KBU 桥堆（倒角正极 + 中心安装孔 + 顶面 + ~ ~ − 印字 + 4 脚，匹配照片） */
function buildBridgeRectifier(a: ComponentAssembly): void {
  a.part(
    {
      id: 'bridge_housing',
      label: '黑色方形环氧桥堆外壳（倒角为 + 极）',
      explodeAxis: [0, 1, 0],
      explodeDistance: 0.56,
    },
    (p) => {
      const outer: [number, number][] = [
        [-9.5, -9.5],
        [9.5, -9.5],
        [9.5, 6.2],
        [6.2, 9.5],
        [-9.5, 9.5],
      ]
      const hole: [number, number][] = []
      for (let i = 0; i < 12; i++) {
        const a0 = (i / 12) * Math.PI * 2
        hole.push([Math.cos(a0) * 2.1, Math.sin(a0) * 2.1])
      }
      p.extrude(outer, 7.2, [0, 11.6, 0], PALETTE.blackEpoxy, 'matte', [-Math.PI / 2, 0, 0], [hole])
      p.label({
        widthMm: 14.8,
        heightMm: 14.8,
        pos: [0, 15.32, 0],
        rot: [-Math.PI / 2, 0, 0],
        bg: 'hsl(215, 10%, 15%)',
        fg: 'hsl(0, 0%, 92%)',
        lines: ['−        ~', 'KBPC1010', '~        +'],
        fontSize: 32,
        pixelWidth: 224,
        pixelHeight: 224,
      })
    },
  )
    .part(
      { id: 'four_diodes', label: '内部四只桥式互联整流芯片', explodeAxis: [0, 0.2, 1], explodeDistance: 0.44 },
      (p) => {
        for (const [x, z] of [
          [-4.5, -4.5],
          [4.5, -4.5],
          [-4.5, 4.5],
          [4.5, 4.5],
        ] as const) {
          p.box([2.8, 1.2, 2.8], [x, 11.4, z], PALETTE.copper, 'copper')
        }
      },
    )
    .part(
      { id: 'pins', label: '四隅大电流交流/直流引脚（~ / ~ / + / −）', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (const [x, z] of [
          [-5.4, -5.4],
          [5.4, -5.4],
          [-5.4, 5.4],
          [5.4, 5.4],
        ] as const) {
          p.rod([x, 0, z], [x, 8.2, z], 0.55, PALETTE.tin, 'metal', 8)
        }
      },
    )
}

/** 11. 双向触发二极管（DIAC / DB3）：亮蓝色 DO-35 对称轴向体（无极性环，DB3 印字，匹配 Diac_01.jpg） */
function buildDiac(a: ComponentAssembly): void {
  const y = 1.6
  a.part(
    { id: 'blue_body', label: '亮蓝色对称玻璃/环氧管体（DB3 无极性）', explodeAxis: [0, 1, 0], explodeDistance: 0.5 },
    (p) => {
      p.cylinder(1.15, 4.2, [0, y, 0], PALETTE.skyBlueCap, 'glossy', [0, 0, Math.PI / 2], 16)
      p.label({
        widthMm: 2.8,
        heightMm: 1.2,
        pos: [0, y, 1.22],
        bg: 'hsl(202, 74%, 52%)',
        fg: 'hsl(215, 10%, 14%)',
        lines: ['DB3'],
        fontSize: 48,
        pixelWidth: 128,
        pixelHeight: 64,
      })
    },
  )
    .part(
      { id: 'npnp_die', label: '对称五层双向触发硅芯片（±32 V 转折）', explodeAxis: [0, 0, 1], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(0.65, 1.2, [0, y, 0], PALETTE.copper, 'copper', [0, 0, Math.PI / 2], 12)
        p.box([0.36, 0.72, 0.72], [0, y, 0], PALETTE.gold, 'gold')
      },
    )
    .part({ id: 'leads', label: '对称无极性轴向镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.44 }, (p) => {
      p.rod([-13.0, y, 0], [-2.1, y, 0], 0.28, PALETTE.tin, 'metal', 8)
      p.rod([2.1, y, 0], [13.0, y, 0], 0.28, PALETTE.tin, 'metal', 8)
    })
}

export const DIODE_BUILDERS: Record<string, ComponentBuilderFn> = {
  'cmp-diode-1n4007': buildDiode1N4007,
  diode: buildDiode1N4007,
  'cmp-fast-recovery-diode': buildFastRecoveryDiode,
  'cmp-switching-diode': buildSwitchingDiode,
  'cmp-schottky-diode': buildSchottkyDiode,
  'cmp-zener-diode': buildZenerDiode,
  'cmp-led': buildLed,
  led: buildLed,
  'cmp-photodiode': buildPhotodiode,
  'cmp-ir-led': buildIrLed,
  'cmp-varactor-diode': buildVaractorDiode,
  'cmp-bridge-rectifier': buildBridgeRectifier,
  'cmp-diac': buildDiac,
}
