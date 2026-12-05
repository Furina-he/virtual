import { type ComponentAssembly, type ComponentBuilderFn, PALETTE } from './primitives.ts'

/** 1. 光电耦合器（PC817）：DIP-4 黑色光耦外壳（白点 1 脚 + SHARP PC817 丝印）+ 内部 IR LED 与光敏管隔离腔 + 4 脚 */
function buildOptocoupler(a: ComponentAssembly): void {
  a.part(
    { id: 'dip4_case', label: 'DIP-4 黑色高压绝缘塑封体（PC817）', explodeAxis: [0, 1, 0], explodeDistance: 0.56 },
    (p) => {
      p.roundedBox([4.6, 3.4, 6.5], 0.35, [0, 4.8, 0], PALETTE.blackEpoxy, 'matte')
      p.cylinder(0.45, 0.14, [-1.4, 6.52, 2.0], PALETTE.offWhite, 'matte', [0, 0, 0], 10)
      p.label({
        widthMm: 4.0,
        heightMm: 5.4,
        pos: [0, 6.56, 0],
        rot: [-Math.PI / 2, 0, Math.PI / 2],
        bg: 'hsl(215, 10%, 15%)',
        fg: 'hsl(0, 0%, 88%)',
        lines: ['PC817', 'SHARP'],
        fontSize: 40,
        pixelWidth: 160,
        pixelHeight: 112,
      })
    },
  )
    .part(
      {
        id: 'optical_barrier',
        label: '透明硅胶光耦合隔离介质（≥5000 Vrms）',
        explodeAxis: [0, 0.3, 0.95],
        explodeDistance: 0.44,
      },
      (p) => {
        p.box([2.2, 1.4, 3.2], [0, 4.7, 0], PALETTE.clearGlass, 'glassClear')
      },
    )
    .part(
      {
        id: 'led_and_photo',
        label: '输入侧红外 LED 与输出侧光敏三极管芯片',
        explodeAxis: [0, 0.3, -0.95],
        explodeDistance: 0.46,
      },
      (p) => {
        p.box([1.2, 0.7, 1.4], [-1.2, 4.7, 0], PALETTE.redLed, 'glossy')
        p.box([1.2, 0.7, 1.4], [1.2, 4.7, 0], PALETTE.gold, 'gold')
      },
    )
    .part(
      {
        id: 'dip4_pins',
        label: '双列 4 脚直插金属引脚（1-2 输入 / 3-4 输出）',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        for (const x of [-1.27, 1.27]) {
          for (const sign of [-1, 1]) {
            p.box([0.55, 2.8, 0.35], [x, 1.4, sign * 4.1], PALETTE.tin, 'metal')
            p.box([0.65, 1.4, 1.5], [x, 3.3, sign * 3.5], PALETTE.tin, 'metal')
          }
        }
      },
    )
}

function buildSevenSegCommon(a: ComponentAssembly, variant: 'cc' | 'ca'): void {
  const isCc = variant === 'cc'
  const housingCol = isCc ? 'hsl(2, 62%, 28%)' : PALETTE.lightGray
  const faceCol = isCc ? 'hsl(2, 58%, 20%)' : PALETTE.charcoal
  const segCol = isCc ? PALETTE.redLed : PALETTE.greenCap

  a.part(
    {
      id: 'faceplate',
      label: isCc ? '深红滤光面板与 FND500 壳体' : '灰白外壳与黑色高对比度遮光面板',
      explodeAxis: [0, 0, 1],
      explodeDistance: 0.56,
    },
    (p) => {
      p.box([12.6, 18.8, 1.1], [0, 13.6, 3.6], faceCol, isCc ? 'glossy' : 'matte')
      if (isCc) {
        p.label({
          widthMm: 10.6,
          heightMm: 3.4,
          pos: [0, 5.4, 4.22],
          bg: 'hsl(2, 62%, 26%)',
          fg: 'hsl(0, 0%, 92%)',
          lines: ['FND 500'],
          fontSize: 44,
          pixelWidth: 192,
          pixelHeight: 64,
        })
      }
    },
  )
    .part(
      {
        id: 'led_segments',
        label: 'a ~ g 七段发光导光柱与小数点 dp',
        explodeAxis: [0, 0.25, 1],
        explodeDistance: 0.36,
      },
      (p) => {
        for (const y of [19.4, 13.8, 8.2]) {
          p.box([5.4, 1.1, 0.65], [-0.5, y, 4.25], segCol, 'glossy')
        }
        for (const [x, y] of [
          [-3.4, 16.6],
          [2.4, 16.6],
          [-3.4, 11.0],
          [2.4, 11.0],
        ] as const) {
          p.box([1.1, 4.8, 0.65], [x, y, 4.25], segCol, 'glossy')
        }
        p.cylinder(0.75, 0.65, [4.2, 8.0, 4.25], segCol, 'glossy', [Math.PI / 2, 0, 0], 10)
      },
    )
    .part(
      {
        id: 'reflector_pcb',
        label: isCc ? '内部反射腔与共阴 LED 基板' : '内部反射腔与共阳 LED 基板',
        explodeAxis: [0, 0, -1],
        explodeDistance: 0.44,
      },
      (p) => {
        p.roundedBox([12.8, 19.2, 6.8], 0.4, [0, 13.6, -0.2], housingCol, isCc ? 'glossy' : 'matte')
        p.box([11.4, 17.6, 1.0], [0, 13.6, -2.6], PALETTE.pcbGreen, 'pcb')
      },
    )
    .part(
      { id: 'pins', label: '上下双排 10 脚直插引脚（3 / 8 公共端）', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (let i = 0; i < 5; i++) {
          const x = (i - 2) * 2.54
          for (const z of [-2.8, 2.8]) {
            p.rod([x, 0, z], [x, 4.4, z], 0.26, PALETTE.tin, 'metal', 7)
          }
        }
      },
    )
}

/** 4. LED 点阵模块（8×8）：经典 16 脚直插 8×8 单色点阵模块（1088AS 样式：灰面 64 圆形漫射光点 + 黑侧壁 + 内部行列 PCB + 16 脚 DIP 引脚，匹配 MFrey 8x8 实物照） */
function buildLedMatrix(a: ComponentAssembly): void {
  const pitch = 3.7
  a.part(
    { id: 'led_dots', label: '8×8（64 点）圆形乳白漫反射 LED 像素阵列', explodeAxis: [0, 1, 0], explodeDistance: 0.62 },
    (p) => {
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const x = (c - 3.5) * pitch
          const z = (r - 3.5) * pitch
          p.cylinder(1.52, 0.55, [x, 13.7, z], PALETTE.ceramicCream, 'glossy', [0, 0, 0], 10)
        }
      }
    },
  )
    .part(
      {
        id: 'matrix_housing',
        label: '塑封光学反射腔外壳与灰面防眩光面板（1088AS）',
        explodeAxis: [0, 0.45, 0.85],
        explodeDistance: 0.5,
      },
      (p) => {
        // Dark molded sidewalls + lighter gray matte front faceplate (matches MFrey 8x8 LED Matrix photo)
        p.box([32.0, 6.8, 32.0], [0, 9.8, 0], PALETTE.charcoal, 'matte')
        p.box([32.0, 0.8, 32.0], [0, 13.4, 0], PALETTE.lightGray, 'matte')
        p.label({
          widthMm: 16.0,
          heightMm: 4.0,
          pos: [0, 9.8, 16.08],
          bg: 'hsl(215, 10%, 28%)',
          fg: 'hsl(210, 14%, 88%)',
          lines: ['1088AS  8×8'],
          fontSize: 36,
          pixelWidth: 224,
          pixelHeight: 64,
        })
      },
    )
    .part(
      {
        id: 'matrix_pcb',
        label: '内部 8×8 行列交叉走线 PCB 与发光管芯基底',
        explodeAxis: [0, 0.1, -0.9],
        explodeDistance: 0.44,
      },
      (p) => {
        p.box([29.6, 1.4, 29.6], [0, 7.6, 0], PALETTE.pcbGreen, 'pcb')
        for (let i = 0; i < 8; i++) {
          const offset = (i - 3.5) * pitch
          p.box([27.0, 0.25, 0.45], [0, 8.45, offset], PALETTE.copper, 'copper')
          p.box([0.45, 0.25, 27.0], [offset, 8.72, 0], PALETTE.gold, 'gold')
        }
      },
    )
    .part(
      {
        id: 'dip_pins',
        label: '底部双列 16 脚直插行列扫描引脚（R1~R8 / C1~C8）',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        for (const z of [-11.43, 11.43]) {
          for (let i = 0; i < 8; i++) {
            const x = (i - 3.5) * 2.54
            p.rod([x, 0, z], [x, 6.8, z], 0.3, PALETTE.tin, 'metal', 6)
          }
        }
      },
    )
}

/** 5. 液晶显示屏（LCD1602）：绿色 4 孔 PCB + 顶部 16 脚金焊盘 + 黑色金属框 + 黄绿背光 16×2 字符屏 + 背面牛屎芯片 */
function buildLcdDisplay(a: ComponentAssembly): void {
  a.part(
    { id: 'metal_bezel', label: '黑色冲压金属压框与玻璃固定扣', explodeAxis: [0, 0.25, 1], explodeDistance: 0.6 },
    (p) => {
      // 4 frame bars leaving open central viewing window
      p.box([71.0, 3.6, 5.2], [0, 29.8, 3.8], PALETTE.blackEpoxy, 'metal')
      p.box([71.0, 3.6, 5.2], [0, 6.2, 3.8], PALETTE.blackEpoxy, 'metal')
      p.box([4.2, 20.0, 5.2], [-33.4, 18.0, 3.8], PALETTE.blackEpoxy, 'metal')
      p.box([4.2, 20.0, 5.2], [33.4, 18.0, 3.8], PALETTE.blackEpoxy, 'metal')
    },
  )
    .part(
      {
        id: 'lcd_glass',
        label: '黄绿背光 16×2 字符液晶玻璃屏与导电胶条',
        explodeAxis: [0, 0.1, 0.85],
        explodeDistance: 0.44,
      },
      (p) => {
        p.box([63.0, 20.0, 2.4], [0, 18.0, 3.6], PALETTE.lcdGreen, 'glossy')
        p.label({
          widthMm: 61.0,
          heightMm: 16.5,
          pos: [0, 18.0, 4.92],
          opaqueBg: true,
          bg: 'hsl(78, 54%, 44%)',
          fg: 'hsl(120, 32%, 14%)',
          lines: ['LCD1602  16×2', 'V=5.00V  f=1kHz'],
          fontSize: 38,
          pixelWidth: 384,
          pixelHeight: 112,
        })
        p.box([64.0, 2.2, 2.6], [0, 26.8, 1.8], PALETTE.wireRed, 'rubber')
        p.box([64.0, 2.2, 2.6], [0, 9.2, 1.8], PALETTE.wireRed, 'rubber')
      },
    )
    .part(
      {
        id: 'pcb_board',
        label: '绿色驱动 PCB（4 安装孔与 16 脚接口）',
        explodeAxis: [0, 0, -0.5],
        explodeDistance: 0.36,
      },
      (p) => {
        p.roundedBox([80.0, 36.0, 1.8], 1.2, [0, 18.0, 0], PALETTE.pcbGreen, 'pcb')
        for (const sx of [-37.0, 37.0]) {
          for (const sy of [3.0, 33.0]) {
            p.cylinder(1.8, 1.9, [sx, sy, 0], PALETTE.gold, 'gold', [Math.PI / 2, 0, 0], 10)
          }
        }
        for (let i = 0; i < 16; i++) {
          const x = -30.5 + i * 2.54
          p.cylinder(0.75, 2.0, [x, 33.4, 0], PALETTE.gold, 'gold', [Math.PI / 2, 0, 0], 8)
        }
      },
    )
    .part(
      { id: 'cob_driver', label: '背面 HD44780 邦定控制器黑胶芯片', explodeAxis: [0, 0, -1], explodeDistance: 0.56 },
      (p) => {
        p.cylinder(6.2, 2.2, [-12.0, 18.0, -1.8], PALETTE.blackEpoxy, 'glossy', [Math.PI / 2, 0, 0], 14)
        p.cylinder(5.2, 2.0, [14.0, 18.0, -1.7], PALETTE.blackEpoxy, 'glossy', [Math.PI / 2, 0, 0], 14)
      },
    )
}

export const OPTO_DISPLAY_BUILDERS: Record<string, ComponentBuilderFn> = {
  'cmp-optocoupler': buildOptocoupler,
  'cmp-segment7-cc': (a) => buildSevenSegCommon(a, 'cc'),
  segment7: (a) => buildSevenSegCommon(a, 'cc'),
  'cmp-segment7-ca': (a) => buildSevenSegCommon(a, 'ca'),
  'cmp-led-matrix': buildLedMatrix,
  'cmp-lcd-display': buildLcdDisplay,
}
