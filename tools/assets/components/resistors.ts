import { type ComponentAssembly, type ComponentBuilderFn, PALETTE } from './primitives.ts'

/** 1. 碳膜电阻器：土黄色哑铃形轴向电阻体 + 四色环（棕黑红金） + 陶瓷芯 + 端帽引线 */
function buildCarbonResistor(a: ComponentAssembly): void {
  const y = 2.0
  a.part({ id: 'ceramic_core', label: '高铝绝缘陶瓷芯棒', explodeAxis: [0, 0, -1], explodeDistance: 0.42 }, (p) => {
    p.cylinder(1.1, 6.8, [0, y, 0], PALETTE.ceramicCream, 'ceramic', [0, 0, Math.PI / 2], 12)
  })
    .part(
      { id: 'carbon_film', label: '碳膜导电层与土黄绝缘涂漆', explodeAxis: [0, 1, 0], explodeDistance: 0.46 },
      (p) => {
        p.cylinder(1.55, 5.4, [0, y, 0], PALETTE.tanResistor, 'glossy', [0, 0, Math.PI / 2], 16)
        p.sphere(1.85, [-3.0, y, 0], PALETTE.tanResistor, 'glossy', [0.72, 1, 1], 12, 8)
        p.sphere(1.85, [3.0, y, 0], PALETTE.tanResistor, 'glossy', [0.72, 1, 1], 12, 8)
      },
    )
    .part(
      { id: 'color_bands', label: '四色环阻值标识（1 kΩ ±5%）', explodeAxis: [0, 0.7, 0.7], explodeDistance: 0.56 },
      (p) => {
        const bands: [number, number, string][] = [
          [-2.75, 1.88, PALETTE.bandBrown],
          [-1.1, 1.63, PALETTE.bandBlack],
          [0.45, 1.63, PALETTE.bandRed],
          [2.55, 1.86, PALETTE.bandGold],
        ]
        for (const [x, r, col] of bands) {
          p.cylinder(r, 0.62, [x, y, 0], col, 'matte', [0, 0, Math.PI / 2], 16)
        }
      },
    )
    .part(
      { id: 'end_caps_leads', label: '金属压帽与轴向镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(1.72, 0.7, [-3.8, y, 0], PALETTE.tin, 'metal', [0, 0, Math.PI / 2], 12)
        p.cylinder(1.72, 0.7, [3.8, y, 0], PALETTE.tin, 'metal', [0, 0, Math.PI / 2], 12)
        p.rod([-12.5, y, 0], [-4.0, y, 0], 0.32, PALETTE.tin, 'metal', 8)
        p.rod([4.0, y, 0], [12.5, y, 0], 0.32, PALETTE.tin, 'metal', 8)
      },
    )
}

/** 2. 金属膜电阻器：天蓝色哑铃形精密电阻 + 五色环（棕黑黑棕棕，对应新蓝身金属膜照片） */
function buildMetalFilmResistor(a: ComponentAssembly): void {
  const y = 2.0
  a.part(
    { id: 'ceramic_core', label: '高精度陶瓷基体与螺旋刻槽膜', explodeAxis: [0, 0, -1], explodeDistance: 0.42 },
    (p) => {
      p.cylinder(1.1, 6.8, [0, y, 0], PALETTE.offWhite, 'ceramic', [0, 0, Math.PI / 2], 12)
    },
  )
    .part(
      { id: 'blue_coat', label: '天蓝色耐热金属膜保护漆层', explodeAxis: [0, 1, 0], explodeDistance: 0.46 },
      (p) => {
        p.cylinder(1.55, 5.6, [0, y, 0], PALETTE.blueMetalFilm, 'glossy', [0, 0, Math.PI / 2], 16)
        p.sphere(1.85, [-3.1, y, 0], PALETTE.blueMetalFilm, 'glossy', [0.72, 1, 1], 12, 8)
        p.sphere(1.85, [3.1, y, 0], PALETTE.blueMetalFilm, 'glossy', [0.72, 1, 1], 12, 8)
      },
    )
    .part(
      { id: 'five_bands', label: '五色环精密阻值标识（±1% 精度）', explodeAxis: [0, 0.7, 0.7], explodeDistance: 0.56 },
      (p) => {
        const bands: [number, number, string][] = [
          [-2.85, 1.88, PALETTE.bandBrown],
          [-1.4, 1.63, PALETTE.bandBlack],
          [-0.2, 1.63, PALETTE.bandBlack],
          [1.0, 1.63, PALETTE.bandBrown],
          [2.75, 1.88, PALETTE.bandBrown],
        ]
        for (const [x, r, col] of bands) {
          p.cylinder(r, 0.48, [x, y, 0], col, 'matte', [0, 0, Math.PI / 2], 16)
        }
      },
    )
    .part({ id: 'leads', label: '铜端帽与轴向镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.44 }, (p) => {
      p.cylinder(1.7, 0.65, [-3.9, y, 0], PALETTE.tin, 'metal', [0, 0, Math.PI / 2], 12)
      p.cylinder(1.7, 0.65, [3.9, y, 0], PALETTE.tin, 'metal', [0, 0, Math.PI / 2], 12)
      p.rod([-12.5, y, 0], [-4.1, y, 0], 0.32, PALETTE.tin, 'metal', 8)
      p.rod([4.1, y, 0], [12.5, y, 0], 0.32, PALETTE.tin, 'metal', 8)
    })
}

/** 3. 线绕电阻器：大功率橄榄绿被釉圆管（ПЭВ-30 实物照：空心瓷管 + 内部康铜绕线 + 绿釉层 + 两端卡箍焊片） */
function buildWirewoundResistor(a: ComponentAssembly): void {
  const cy = 9.0
  a.part({ id: 'ceramic_tube', label: '中空高铝散热陶瓷管芯', explodeAxis: [0, 0, -1], explodeDistance: 0.46 }, (p) => {
    p.cylinder(5.8, 56.0, [0, cy, 0], PALETTE.ceramicCream, 'ceramic', [0, 0, Math.PI / 2], 16)
    p.cylinder(3.6, 56.4, [0, cy, 0], PALETTE.darkGray, 'matte', [0, 0, Math.PI / 2], 12)
  })
    .part(
      { id: 'alloy_winding', label: '密绕康铜/锰铜电阻合金丝', explodeAxis: [0, 0.25, 1], explodeDistance: 0.46 },
      (p) => {
        p.helix({
          centerMm: [0, cy, 0],
          axis: 'x',
          coilRMm: 6.2,
          wireRMm: 0.32,
          turns: 16,
          pitchMm: 2.5,
          color: PALETTE.steel,
          finish: 'metal',
          ptsPerTurn: 10,
          radialSegs: 6,
        })
      },
    )
    .part(
      { id: 'enamel_glaze', label: '橄榄绿高温无机被釉绝缘外壳', explodeAxis: [0, 1, 0], explodeDistance: 0.54 },
      (p) => {
        p.cylinder(7.4, 44.0, [0, cy, 0], PALETTE.oliveEnamel, 'glossy', [0, 0, Math.PI / 2], 20)
        p.label({
          widthMm: 24.0,
          heightMm: 6.8,
          pos: [0, cy, 7.55],
          bg: 'hsl(78, 22%, 34%)',
          fg: 'hsl(42, 22%, 90%)',
          lines: ['30W  1200Ω ±10%', 'RX21 / PEV-30'],
          fontSize: 28,
          pixelWidth: 256,
          pixelHeight: 80,
        })
      },
    )
    .part(
      { id: 'clamp_lugs', label: '两端金属紧固抱箍与接线焊耳', explodeAxis: [0, -1, 0], explodeDistance: 0.46 },
      (p) => {
        for (const x of [-23.5, 23.5]) {
          p.cylinder(7.8, 4.2, [x, cy, 0], PALETTE.tin, 'metal', [0, 0, Math.PI / 2], 16)
          p.box([4.2, 7.2, 1.2], [x, cy - 8.5, 0], PALETTE.tin, 'metal')
        }
      },
    )
}

/** 4. 水泥电阻器：白色长方体耐火陶瓷块（正面 10W 1.5ΩJ 印字）+ 内部线绕芯 + 底部灌封 + 粗引脚 */
function buildCementResistor(a: ComponentAssembly): void {
  a.part(
    { id: 'ceramic_shell', label: '白色耐火陶瓷方壳（10W 1.5ΩJ）', explodeAxis: [0, 1, 0], explodeDistance: 0.56 },
    (p) => {
      p.roundedBox([48.0, 10.2, 10.2], 0.8, [0, 5.1, 0], PALETTE.cementWhite, 'ceramic')
      p.label({
        widthMm: 34.0,
        heightMm: 8.2,
        pos: [0, 5.1, 5.22],
        bg: 'hsl(42, 12%, 88%)',
        fg: 'hsl(215, 10%, 16%)',
        lines: ['10W 1.5ΩJ', 'RX27 CEMENT'],
        fontSize: 34,
        pixelWidth: 256,
        pixelHeight: 80,
      })
    },
  )
    .part(
      { id: 'wire_core', label: '内部瓷芯线绕电阻体与耐热水泥', explodeAxis: [0, 0.2, -1], explodeDistance: 0.48 },
      (p) => {
        p.cylinder(2.6, 36.0, [0, 5.1, 0], PALETTE.steel, 'metal', [0, 0, Math.PI / 2], 12)
        p.box([42.0, 2.0, 7.6], [0, 1.2, 0], PALETTE.lightGray, 'matte')
      },
    )
    .part({ id: 'leads', label: '两端大电流粗镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.46 }, (p) => {
      p.rod([-36.0, 5.1, 0], [-24.0, 5.1, 0], 0.55, PALETTE.tin, 'metal', 8)
      p.rod([24.0, 5.1, 0], [36.0, 5.1, 0], 0.55, PALETTE.tin, 'metal', 8)
    })
}

/** 5. 贴片电阻（SMD）：深褐/黑玻璃釉厚膜片 + 白色氧化铝陶瓷底 + 亮白 102 丝印 + 两侧银焊端 */
function buildSmdResistor(a: ComponentAssembly): void {
  a.part(
    { id: 'alumina_base', label: '白色氧化铝高导热陶瓷基板', explodeAxis: [0, -0.8, 0], explodeDistance: 0.44 },
    (p) => {
      p.box([3.2, 0.55, 1.6], [0, 0.28, 0], PALETTE.offWhite, 'ceramic')
    },
  )
    .part(
      { id: 'resistive_layer', label: '黑色钌系厚膜电阻层与 102 丝印', explodeAxis: [0, 1, 0], explodeDistance: 0.54 },
      (p) => {
        p.box([2.2, 0.18, 1.56], [0, 0.64, 0], PALETTE.blackEpoxy, 'glossy')
        p.label({
          widthMm: 2.0,
          heightMm: 1.32,
          pos: [0, 0.76, 0],
          rot: [-Math.PI / 2, 0, 0],
          bg: 'hsl(215, 10%, 15%)',
          fg: 'hsl(0, 0%, 96%)',
          lines: ['102'],
          fontSize: 82,
          pixelWidth: 160,
          pixelHeight: 96,
        })
      },
    )
    .part(
      { id: 'end_terms', label: '两端三层镀镍锡包边贴片电极', explodeAxis: [0, 0, 1], explodeDistance: 0.46 },
      (p) => {
        p.roundedBox([0.55, 0.78, 1.66], 0.08, [-1.36, 0.39, 0], PALETTE.tin, 'metal')
        p.roundedBox([0.55, 0.78, 1.66], 0.08, [1.36, 0.39, 0], PALETTE.tin, 'metal')
      },
    )
}

/** 6. 排阻（电阻网络）：黑色单列直插 SIP-9 薄体 + 白字 A104GF + 1 脚圆点 + 9 脚均布引脚 */
function buildResistorNetwork(a: ComponentAssembly): void {
  const n = 9
  const pitch = 2.54
  const bodyLen = n * pitch + 0.6
  a.part(
    { id: 'sip_body', label: '黑色环氧包封单列排阻主体（A104GF）', explodeAxis: [0, 1, 0], explodeDistance: 0.54 },
    (p) => {
      p.roundedBox([bodyLen, 5.2, 2.2], 0.45, [0, 6.2, 0], PALETTE.blackEpoxy, 'glossy')
      p.label({
        widthMm: bodyLen - 2.0,
        heightMm: 3.4,
        pos: [0, 6.3, 1.16],
        bg: 'hsl(215, 10%, 15%)',
        fg: 'hsl(0, 0%, 92%)',
        lines: ['● A 104G F'],
        fontSize: 44,
        pixelWidth: 320,
        pixelHeight: 80,
      })
    },
  )
    .part(
      {
        id: 'thick_film_array',
        label: '内部陶瓷厚膜共端电阻阵列（8×100 kΩ）',
        explodeAxis: [0, 0.25, -1],
        explodeDistance: 0.46,
      },
      (p) => {
        p.box([bodyLen - 2.2, 3.6, 0.6], [0, 6.1, 0], PALETTE.ceramicCream, 'ceramic')
        for (let i = 0; i < n - 1; i++) {
          const x = (i - (n - 2) / 2) * pitch
          p.box([1.2, 2.2, 0.75], [x, 6.1, 0], PALETTE.charcoal, 'matte')
        }
      },
    )
    .part(
      { id: 'sip_pins', label: '9 脚标准 2.54 mm 间距直插引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * pitch
          p.box([0.55, 3.8, 0.3], [x, 1.9, 0], PALETTE.tin, 'metal')
        }
      },
    )
}

/** 7. 熔断电阻器（保险电阻）：灰绿色无色环轴向电阻体 + 黑色 R47 印字（匹配 Р1-25 照片） */
function buildFusibleResistor(a: ComponentAssembly): void {
  const y = 2.4
  a.part({ id: 'fusible_core', label: '低熔点合金膜熔断芯体', explodeAxis: [0, 0, -1], explodeDistance: 0.42 }, (p) => {
    p.cylinder(1.25, 8.2, [0, y, 0], PALETTE.ceramicCream, 'ceramic', [0, 0, Math.PI / 2], 12)
  })
    .part(
      { id: 'flameproof_coat', label: '灰绿阻燃不燃涂漆与 R47 丝印', explodeAxis: [0, 1, 0], explodeDistance: 0.48 },
      (p) => {
        p.cylinder(1.9, 6.6, [0, y, 0], PALETTE.grayGreenFusible, 'matte', [0, 0, Math.PI / 2], 16)
        p.sphere(2.25, [-3.6, y, 0], PALETTE.grayGreenFusible, 'matte', [0.75, 1, 1], 12, 8)
        p.sphere(2.25, [3.6, y, 0], PALETTE.grayGreenFusible, 'matte', [0.75, 1, 1], 12, 8)
        p.label({
          widthMm: 5.4,
          heightMm: 2.4,
          pos: [0, y, 1.96],
          bg: 'hsl(152, 16%, 48%)',
          fg: 'hsl(215, 10%, 14%)',
          lines: ['R47 K'],
          fontSize: 52,
          pixelWidth: 160,
          pixelHeight: 72,
        })
      },
    )
    .part({ id: 'leads', label: '金属端帽与轴向镀锡引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.44 }, (p) => {
      p.cylinder(2.05, 0.8, [-4.6, y, 0], PALETTE.tin, 'metal', [0, 0, Math.PI / 2], 12)
      p.cylinder(2.05, 0.8, [4.6, y, 0], PALETTE.tin, 'metal', [0, 0, Math.PI / 2], 12)
      p.rod([-13.5, y, 0], [-4.8, y, 0], 0.36, PALETTE.tin, 'metal', 8)
      p.rod([4.8, y, 0], [13.5, y, 0], 0.36, PALETTE.tin, 'metal', 8)
    })
}

/** 8. 旋转电位器：滚花银铝转轴 + 黄铜螺纹套 + 金属防尘盖 + 棕胶木基板 + 前伸 3 焊片（匹配照片） */
function buildRotaryPotentiometer(a: ComponentAssembly): void {
  a.part({ id: 'shaft', label: '滚花金属调节轴与一字定位槽', explodeAxis: [0, 1, 0], explodeDistance: 0.62 }, (p) => {
    p.cylinder(3.0, 12.0, [0, 22.0, 0], PALETTE.aluminum, 'metal', [0, 0, 0], 18)
    p.box([0.55, 4.5, 6.2], [0, 26.0, 0], PALETTE.darkGray, 'matte')
  })
    .part(
      { id: 'bushing', label: '螺纹面板固定套筒与防转定位销', explodeAxis: [0, 1, 0], explodeDistance: 0.4 },
      (p) => {
        p.cylinder(4.2, 5.2, [0, 13.8, 0], PALETTE.brass, 'brass', [0, 0, 0], 16)
        p.box([1.6, 2.8, 1.2], [-6.8, 12.2, 0], PALETTE.aluminum, 'metal')
      },
    )
    .part(
      { id: 'metal_shell', label: '冲压钢防尘屏蔽外壳', explodeAxis: [0, 0.35, -0.92], explodeDistance: 0.46 },
      (p) => {
        p.cylinder(8.6, 6.6, [0, 8.2, 0], PALETTE.steel, 'metal', [0, 0, 0], 20)
      },
    )
    .part(
      { id: 'carbon_track', label: '酚醛基板、马蹄形碳膜弧与动电刷', explodeAxis: [0, 0, 1], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(8.2, 1.6, [0, 4.2, 0], PALETTE.phenolicBrown, 'matte', [0, 0, 0], 20)
        p.torus(5.4, 0.55, [0, 5.3, 0], PALETTE.blackEpoxy, 'matte', [Math.PI / 2, 0, 0], 6, 18)
        p.box([5.8, 0.7, 1.6], [1.6, 6.1, 0], PALETTE.brass, 'brass')
      },
    )
    .part(
      { id: 'terminals', label: '1 / 2（动臂）/ 3 铆接铜焊片端子', explodeAxis: [0, -1, 0.35], explodeDistance: 0.5 },
      (p) => {
        p.box([14.4, 1.6, 5.5], [0, 4.2, 7.6], PALETTE.phenolicBrown, 'matte')
        for (const x of [-5.0, 0, 5.0]) {
          p.cylinder(1.1, 2.0, [x, 4.3, 8.6], PALETTE.brass, 'brass', [0, 0, 0], 10)
          p.box([1.8, 4.2, 0.55], [x, 2.1, 9.6], PALETTE.tin, 'metal')
        }
      },
    )
}

/** 9. 多圈精密电位器：经典蓝色 3296W 方形体 + 顶部黄铜微调螺钉 + 内部蜗杆滑块 + 3 脚直插引脚 */
function buildMultiturnPotentiometer(a: ComponentAssembly): void {
  a.part(
    { id: 'blue_case', label: '蓝色 PBT 精密多圈封装壳体（3296W）', explodeAxis: [0, 0.4, 0.9], explodeDistance: 0.48 },
    (p) => {
      p.roundedBox([9.5, 9.5, 4.8], 0.45, [0, 9.5, 0], PALETTE.blueCap, 'matte')
      p.label({
        widthMm: 7.4,
        heightMm: 6.4,
        pos: [0, 9.6, 2.48],
        bg: 'hsl(212, 68%, 42%)',
        fg: 'hsl(0, 0%, 94%)',
        lines: ['3296W', '103  10kΩ', '1  2  3'],
        fontSize: 30,
        pixelWidth: 160,
        pixelHeight: 128,
      })
    },
  )
    .part(
      { id: 'brass_screw', label: '顶部 25 圈黄铜一字微调螺钉', explodeAxis: [0, 1, 0], explodeDistance: 0.62 },
      (p) => {
        p.cylinder(1.2, 2.2, [-2.7, 15.1, 0], PALETTE.brass, 'brass', [0, 0, 0], 14)
        p.box([2.2, 0.45, 0.42], [-2.7, 16.1, 0], PALETTE.darkGray, 'matte')
      },
    )
    .part(
      { id: 'worm_wiper', label: '内部蜗杆齿轮、金属陶瓷膜与滑臂', explodeAxis: [0, 0.2, -1], explodeDistance: 0.46 },
      (p) => {
        p.box([7.2, 6.2, 1.0], [0, 9.5, -0.6], PALETTE.ceramicCream, 'ceramic')
        p.cylinder(0.8, 7.6, [-2.7, 9.5, 0.4], PALETTE.brass, 'brass', [0, 0, 0], 10)
        p.box([2.2, 2.0, 1.6], [0.8, 9.5, 0.4], PALETTE.offWhite, 'matte')
      },
    )
    .part(
      { id: 'pins', label: '1 / 2（滑臂）/ 3 底部直插引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (const x of [-2.54, 0, 2.54]) {
          p.rod([x, 0, 0], [x, 4.9, 0], 0.28, PALETTE.tin, 'metal', 8)
        }
      },
    )
}

/** 10. 微调电阻（半可变电阻）：贴板蓝色方形单圈微调器（3362P）+ 白色十字旋钮 + 3 错位引脚 */
function buildTrimmerResistor(a: ComponentAssembly): void {
  a.part(
    { id: 'rotor_dial', label: '白色十字槽单圈旋转调节转子', explodeAxis: [0, 1, 0], explodeDistance: 0.58 },
    (p) => {
      p.cylinder(2.4, 1.2, [0, 9.6, 0], PALETTE.offWhite, 'matte', [0, 0, 0], 16)
      p.box([3.2, 0.45, 0.7], [0, 10.1, 0], PALETTE.midGray, 'matte')
      p.box([0.7, 0.45, 3.2], [0, 10.1, 0], PALETTE.midGray, 'matte')
    },
  )
    .part(
      { id: 'housing', label: '蓝色贴板式单圈微调壳体（3362P）', explodeAxis: [0, 0.3, 0.95], explodeDistance: 0.46 },
      (p) => {
        p.roundedBox([7.0, 4.8, 7.0], 0.4, [0, 7.0, 0], PALETTE.skyBlueCap, 'matte')
      },
    )
    .part(
      { id: 'cermet_track', label: '内部金属陶瓷电阻弧与磷青铜滑片', explodeAxis: [0, 0.2, -1], explodeDistance: 0.42 },
      (p) => {
        p.cylinder(2.6, 0.8, [0, 6.2, 0], PALETTE.charcoal, 'matte', [0, 0, 0], 14)
        p.box([2.4, 0.5, 0.8], [0.6, 6.8, 0], PALETTE.brass, 'brass')
      },
    )
    .part({ id: 'pins', label: '三角形错位 3 脚 PCB 引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      for (const [x, z] of [
        [-2.54, 1.27],
        [0, -1.27],
        [2.54, 1.27],
      ] as const) {
        p.rod([x, 0, z], [x, 4.8, z], 0.28, PALETTE.tin, 'metal', 8)
      }
    })
}

/** 11. 光敏电阻（LDR）：白色圆陶瓷基片 + 经典红棕色蛇形硫化镉光敏层 + 透明环氧穹顶 + 双脚 */
function buildLdr(a: ComponentAssembly): void {
  const cy = 8.4
  a.part(
    { id: 'clear_epoxy', label: '高透光无色环氧树脂保护层', explodeAxis: [0, 1, 0], explodeDistance: 0.58 },
    (p) => {
      p.cylinder(4.5, 0.9, [0, cy + 1.4, 0], PALETTE.clearGlass, 'glassClear', [0, 0, 0], 20)
    },
  )
    .part(
      { id: 'cds_track', label: '蛇形硫化镉（CdS）光敏半导体层', explodeAxis: [0, 0.65, 0.75], explodeDistance: 0.48 },
      (p) => {
        for (let i = -2; i <= 2; i++) {
          p.box([5.4 - Math.abs(i) * 0.7, 0.28, 0.45], [0, cy + 0.96, i * 1.15], PALETTE.micaBrown, 'glossy')
        }
        for (let i = -2; i < 2; i++) {
          const side = i % 2 === 0 ? 1 : -1
          p.box([0.45, 0.28, 1.3], [side * 2.1, cy + 0.96, (i + 0.5) * 1.15], PALETTE.micaBrown, 'glossy')
        }
      },
    )
    .part(
      { id: 'ceramic_disc', label: '白色氧化铝绝缘陶瓷基板', explodeAxis: [0, 0, -1], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(4.6, 1.9, [0, cy, 0], PALETTE.ceramicCream, 'ceramic', [0, 0, 0], 22)
      },
    )
    .part({ id: 'leads', label: '双径向镀锡电极引线', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.rod([-1.9, 0, 0], [-1.9, cy - 0.8, 0], 0.34, PALETTE.tin, 'metal', 8)
      p.rod([1.9, 0, 0], [1.9, cy - 0.8, 0], 0.34, PALETTE.tin, 'metal', 8)
    })
}

/** 12. NTC 热敏电阻：黑色亮面水滴感温珠头 + 双根天蓝色绝缘长导线 + 末端裸锡引线（匹配照片） */
function buildNtcThermistor(a: ComponentAssembly): void {
  a.part(
    { id: 'epoxy_bead', label: '黑色环氧树脂感温包封水滴头', explodeAxis: [0, 1, 0], explodeDistance: 0.54 },
    (p) => {
      p.sphere(2.2, [0, 26.5, 0], PALETTE.blackEpoxy, 'glossy', [0.85, 1.35, 0.85], 14, 10)
    },
  )
    .part(
      { id: 'ntc_chip', label: '内部锰钴镍氧化物半导体 NTC 芯珠', explodeAxis: [0, 0.35, 0.95], explodeDistance: 0.46 },
      (p) => {
        p.sphere(1.2, [0, 26.5, 0], PALETTE.darkSteel, 'ceramic', [0.9, 1.1, 0.9], 10, 8)
      },
    )
    .part(
      { id: 'blue_wires', label: '双股天蓝色耐温绝缘测温导线', explodeAxis: [0, -0.45, -0.9], explodeDistance: 0.44 },
      (p) => {
        p.tube(
          [
            [-0.65, 24.4, 0],
            [-0.85, 15.0, 0.6],
            [-1.3, 4.5, 0.2],
          ],
          0.55,
          PALETTE.skyBlueCap,
          'glossy',
          12,
          7,
        )
        p.tube(
          [
            [0.65, 24.4, 0],
            [0.85, 15.0, -0.6],
            [1.3, 4.5, -0.2],
          ],
          0.55,
          PALETTE.skyBlueCap,
          'glossy',
          12,
          7,
        )
      },
    )
    .part({ id: 'tinned_tips', label: '末端剥皮镀锡焊接引线', explodeAxis: [0, -1, 0], explodeDistance: 0.5 }, (p) => {
      p.rod([-1.3, 0, 0.2], [-1.3, 4.6, 0.2], 0.26, PALETTE.tin, 'metal', 8)
      p.rod([1.3, 0, -0.2], [1.3, 4.6, -0.2], 0.26, PALETTE.tin, 'metal', 8)
    })
}

/** 13. PTC 热敏电阻：黑色方形阻燃塑壳（匹配 Pozystor.jpg）+ 内部钛酸钡陶瓷片 + 弹性夹片 + 3 脚焊片 */
function buildPtcThermistor(a: ComponentAssembly): void {
  a.part(
    { id: 'plastic_case', label: '黑色阻燃 PBT 绝缘保护外壳', explodeAxis: [0, 1, 0], explodeDistance: 0.56 },
    (p) => {
      p.roundedBox([16.0, 14.5, 12.0], 0.9, [0, 12.2, 0], PALETTE.blackEpoxy, 'matte')
    },
  )
    .part(
      { id: 'ptc_discs', label: '钛酸钡（BaTiO₃）PTC 陶瓷圆片', explodeAxis: [0, 0.2, 1], explodeDistance: 0.48 },
      (p) => {
        p.cylinder(4.6, 2.2, [0, 12.0, -1.8], PALETTE.midGray, 'ceramic', [Math.PI / 2, 0, 0], 16)
        p.cylinder(4.6, 2.2, [0, 12.0, 1.8], PALETTE.midGray, 'ceramic', [Math.PI / 2, 0, 0], 16)
      },
    )
    .part(
      { id: 'spring_contacts', label: '内部弹性不锈钢压紧触片', explodeAxis: [0, 0.2, -1], explodeDistance: 0.48 },
      (p) => {
        p.box([10.0, 8.5, 0.5], [0, 12.0, -3.5], PALETTE.steel, 'metal')
        p.box([10.0, 8.5, 0.5], [0, 12.0, 3.5], PALETTE.steel, 'metal')
      },
    )
    .part(
      { id: 'base_pins', label: '绝缘底盖与 3 脚金属插片端子', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.box([15.2, 1.4, 11.2], [0, 5.0, 0], PALETTE.charcoal, 'matte')
        for (const x of [-4.5, 0, 4.5]) {
          p.box([1.8, 5.0, 0.55], [x, 2.5, 0], PALETTE.tin, 'metal')
        }
      },
    )
}

/** 14. 压敏电阻（MOV）：亮蓝色扁圆环氧包封圆盘（S14K 385 丝印）+ 氧化锌陶瓷芯 + 径向双引线 */
function buildVaristor(a: ComponentAssembly): void {
  const cy = 15.5
  a.part(
    {
      id: 'blue_epoxy',
      label: '蓝色阻燃环氧树脂包封层（S14K 385）',
      explodeAxis: [0, 0.85, 0.5],
      explodeDistance: 0.52,
    },
    (p) => {
      p.cylinder(7.0, 3.6, [0, cy, 0], PALETTE.skyBlueCap, 'glossy', [Math.PI / 2, 0, 0], 22)
      p.label({
        widthMm: 8.6,
        heightMm: 5.4,
        pos: [0, cy, 1.88],
        bg: 'hsl(202, 74%, 52%)',
        fg: 'hsl(215, 12%, 14%)',
        lines: ['S14K', '385'],
        fontSize: 44,
        pixelWidth: 160,
        pixelHeight: 96,
      })
    },
  )
    .part(
      { id: 'zno_disc', label: '氧化锌（ZnO）非线性陶瓷阀片', explodeAxis: [0, 0.25, -0.95], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(5.8, 2.2, [0, cy, 0], PALETTE.darkGray, 'ceramic', [Math.PI / 2, 0, 0], 18)
      },
    )
    .part(
      { id: 'silver_electrodes', label: '双面烧结银电极层', explodeAxis: [0, 0, 1], explodeDistance: 0.42 },
      (p) => {
        p.cylinder(5.1, 0.25, [0, cy, 1.25], PALETTE.tin, 'metal', [Math.PI / 2, 0, 0], 16)
        p.cylinder(5.1, 0.25, [0, cy, -1.25], PALETTE.tin, 'metal', [Math.PI / 2, 0, 0], 16)
      },
    )
    .part({ id: 'leads', label: '径向大电流镀锡铜引线', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.rod([-3.75, 0, 0], [-3.75, cy - 6.2, 0], 0.42, PALETTE.tin, 'metal', 8)
      p.rod([3.75, 0, 0], [3.75, cy - 6.2, 0], 0.42, PALETTE.tin, 'metal', 8)
    })
}

export const RESISTOR_BUILDERS: Record<string, ComponentBuilderFn> = {
  'cmp-carbon-resistor': buildCarbonResistor,
  resistor: buildCarbonResistor,
  'cmp-metal-film-resistor': buildMetalFilmResistor,
  'cmp-wirewound-resistor': buildWirewoundResistor,
  'cmp-cement-resistor': buildCementResistor,
  'cmp-smd-resistor': buildSmdResistor,
  'cmp-resistor-network': buildResistorNetwork,
  'cmp-fusible-resistor': buildFusibleResistor,
  'cmp-rotary-potentiometer': buildRotaryPotentiometer,
  potentiometer: buildRotaryPotentiometer,
  'cmp-multiturn-potentiometer': buildMultiturnPotentiometer,
  'cmp-trimmer-resistor': buildTrimmerResistor,
  'cmp-ldr': buildLdr,
  'cmp-ntc-thermistor': buildNtcThermistor,
  'cmp-ptc-thermistor': buildPtcThermistor,
  'cmp-varistor': buildVaristor,
}
