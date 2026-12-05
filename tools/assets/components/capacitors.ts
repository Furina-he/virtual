import { type ComponentAssembly, type ComponentBuilderFn, PALETTE } from './primitives.ts'

/** 1. 瓷片电容：暖橙色圆片包封（473Z 印字）+ 内部陶瓷介质片 + 双面银电极 + 长径向引线 */
function buildCeramicCap(a: ComponentAssembly): void {
  const cy = 12.2
  a.part(
    { id: 'epoxy_coat', label: '橙黄色环氧树脂绝缘包封层（473Z）', explodeAxis: [0, 0.85, 0.5], explodeDistance: 0.5 },
    (p) => {
      p.sphere(3.6, [0, cy, 0], PALETTE.ceramicOrange, 'glossy', [1, 1, 0.44], 16, 12)
      p.label({
        widthMm: 4.6,
        heightMm: 2.6,
        pos: [0, cy, 1.62],
        bg: 'hsl(26, 72%, 52%)',
        fg: 'hsl(215, 10%, 16%)',
        lines: ['473Z'],
        fontSize: 54,
        pixelWidth: 160,
        pixelHeight: 80,
      })
    },
  )
    .part(
      { id: 'ceramic_disc', label: '高介电陶瓷介质圆片', explodeAxis: [0, 0.25, -0.95], explodeDistance: 0.42 },
      (p) => {
        p.cylinder(2.9, 0.65, [0, cy, 0], PALETTE.ceramicCream, 'ceramic', [Math.PI / 2, 0, 0], 16)
      },
    )
    .part({ id: 'electrodes', label: '双面烧结银电极层', explodeAxis: [0, 0, 1], explodeDistance: 0.46 }, (p) => {
      p.cylinder(2.4, 0.18, [0, cy, 0.44], PALETTE.tin, 'metal', [Math.PI / 2, 0, 0], 14)
      p.cylinder(2.4, 0.18, [0, cy, -0.44], PALETTE.tin, 'metal', [Math.PI / 2, 0, 0], 14)
    })
    .part({ id: 'leads', label: '径向镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.rod([-1.5, 0, 0], [-1.5, cy - 3.0, 0], 0.26, PALETTE.tin, 'metal', 8)
      p.rod([1.5, 0, 0], [1.5, cy - 3.0, 0], 0.26, PALETTE.tin, 'metal', 8)
    })
}

/** 2. 独石电容（MLCC 径向）：亮黄色方形圆角环氧包封（104 印字）+ 内部多层共烧电极 + 弯脚引线 */
function buildMlccCap(a: ComponentAssembly): void {
  const cy = 11.2
  a.part(
    { id: 'yellow_epoxy', label: '亮黄色浸渍环氧绝缘包封体（104）', explodeAxis: [0, 0.9, 0.4], explodeDistance: 0.5 },
    (p) => {
      p.roundedBox([4.6, 4.4, 2.5], 0.75, [0, cy, 0], PALETTE.yellowCap, 'glossy')
      p.label({
        widthMm: 3.4,
        heightMm: 2.2,
        pos: [0, cy, 1.32],
        bg: 'hsl(47, 84%, 52%)',
        fg: 'hsl(215, 10%, 15%)',
        lines: ['104'],
        fontSize: 58,
        pixelWidth: 128,
        pixelHeight: 80,
      })
    },
  )
    .part(
      {
        id: 'multilayer_stack',
        label: '多层共烧陶瓷介质与交替内电极',
        explodeAxis: [0, 0.2, -1],
        explodeDistance: 0.44,
      },
      (p) => {
        p.box([3.2, 2.8, 1.4], [0, cy, 0], PALETTE.ceramicCream, 'ceramic')
        for (let i = -2; i <= 2; i++) {
          p.box([2.6, 0.16, 1.48], [0, cy + i * 0.48, 0], PALETTE.tin, 'metal')
        }
      },
    )
    .part(
      { id: 'leads', label: '径向成型镀锡引线（2.54 mm 脚距）', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.tube(
          [
            [-1.3, cy - 2.0, 0],
            [-2.0, cy - 3.4, 0],
            [-2.0, 0, 0],
          ],
          0.25,
          PALETTE.tin,
          'metal',
          8,
          7,
        )
        p.tube(
          [
            [1.3, cy - 2.0, 0],
            [2.0, cy - 3.4, 0],
            [2.0, 0, 0],
          ],
          0.25,
          PALETTE.tin,
          'metal',
          8,
          7,
        )
      },
    )
}

/** 3. 涤纶电容（聚酯薄膜电容）：白色轴向圆筒缠绕体（.1uF ±5% 630VDC EF 印字，匹配照片） */
function buildPolyesterCap(a: ComponentAssembly): void {
  const cy = 4.6
  a.part(
    { id: 'outer_wrap', label: '白色聚酯绝缘外包膜（0.1 μF 630 V）', explodeAxis: [0, 1, 0], explodeDistance: 0.52 },
    (p) => {
      p.cylinder(4.6, 22.0, [0, cy, 0], PALETTE.offWhite, 'glossy', [0, 0, Math.PI / 2], 20)
      p.label({
        widthMm: 17.5,
        heightMm: 5.4,
        pos: [0, cy, 4.72],
        bg: 'hsl(42, 18%, 91%)',
        fg: 'hsl(215, 10%, 15%)',
        lines: ['.1uF ± 5%', '630VDC  EF'],
        fontSize: 34,
        pixelWidth: 256,
        pixelHeight: 96,
      })
    },
  )
    .part(
      { id: 'film_roll', label: '金属化聚酯（PET）薄膜卷绕芯包', explodeAxis: [0, 0.25, -1], explodeDistance: 0.46 },
      (p) => {
        p.cylinder(3.6, 18.0, [0, cy, 0], PALETTE.aluminum, 'metal', [0, 0, Math.PI / 2], 16)
        p.cylinder(2.6, 18.6, [0, cy, 0], PALETTE.tapeYellow, 'glossy', [0, 0, Math.PI / 2], 14)
      },
    )
    .part(
      { id: 'end_seals_leads', label: '两端环氧封口与轴向镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.46 },
      (p) => {
        p.cylinder(4.2, 1.2, [-10.8, cy, 0], PALETTE.ceramicCream, 'matte', [0, 0, Math.PI / 2], 16)
        p.cylinder(4.2, 1.2, [10.8, cy, 0], PALETTE.ceramicCream, 'matte', [0, 0, Math.PI / 2], 16)
        p.rod([-22.0, cy, 0], [-11.0, cy, 0], 0.42, PALETTE.tin, 'metal', 8)
        p.rod([11.0, cy, 0], [22.0, cy, 0], 0.42, PALETTE.tin, 'metal', 8)
      },
    )
}

/** 4. CBB 电容（聚丙烯薄膜电容）：蓝色方形阻燃塑壳 MKP/CBB22 盒式电容（匹配照片主件） */
function buildCbbCap(a: ComponentAssembly): void {
  a.part(
    { id: 'poly_box', label: '蓝色阻燃 PBT 方形外壳（CBB22）', explodeAxis: [0, 1, 0], explodeDistance: 0.56 },
    (p) => {
      p.roundedBox([18.0, 14.0, 7.5], 0.5, [0, 12.5, 0], PALETTE.blueCap, 'glossy')
      p.label({
        widthMm: 14.4,
        heightMm: 5.4,
        pos: [0, 19.62, 0],
        rot: [-Math.PI / 2, 0, 0],
        bg: 'hsl(212, 68%, 42%)',
        fg: 'hsl(0, 0%, 95%)',
        lines: ['CBB22  474J', '400V MKP'],
        fontSize: 34,
        pixelWidth: 224,
        pixelHeight: 96,
      })
    },
  )
    .part(
      { id: 'pp_roll', label: '无感卷绕金属化聚丙烯（PP）芯包', explodeAxis: [0, 0.25, 1], explodeDistance: 0.46 },
      (p) => {
        p.roundedBox([14.2, 10.2, 4.8], 1.4, [0, 12.4, 0], PALETTE.offWhite, 'glossy')
        p.box([1.2, 9.6, 4.6], [-6.8, 12.4, 0], PALETTE.tin, 'metal')
        p.box([1.2, 9.6, 4.6], [6.8, 12.4, 0], PALETTE.tin, 'metal')
      },
    )
    .part(
      { id: 'epoxy_base_leads', label: '底部环氧密封层与径向引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.box([17.2, 1.4, 6.8], [0, 5.9, 0], PALETTE.skyBlueCap, 'matte')
        p.rod([-7.5, 0, 0], [-7.5, 6.0, 0], 0.4, PALETTE.tin, 'metal', 8)
        p.rod([7.5, 0, 0], [7.5, 6.0, 0], 0.4, PALETTE.tin, 'metal', 8)
      },
    )
}

/** 5. 云母电容：深枣红亮面浸渍扁枕形（1000 ±5% 500V SM 白字，匹配照片） */
function buildMicaCap(a: ComponentAssembly): void {
  const cy = 12.6
  a.part(
    {
      id: 'brown_coat',
      label: '深红棕色亮面浸渍绝缘外壳（500 V）',
      explodeAxis: [0, 0.9, 0.45],
      explodeDistance: 0.52,
    },
    (p) => {
      p.roundedBox([12.5, 9.6, 4.6], 1.6, [0, cy, 0], PALETTE.micaBrown, 'glossy')
      p.label({
        widthMm: 9.2,
        heightMm: 5.8,
        pos: [0, cy, 2.38],
        bg: 'hsl(16, 46%, 30%)',
        fg: 'hsl(0, 0%, 94%)',
        lines: ['1000 ± 5%', '500V  SM'],
        fontSize: 34,
        pixelWidth: 192,
        pixelHeight: 112,
      })
    },
  )
    .part(
      { id: 'mica_stack', label: '天然云母薄片与烧结镀银极板叠层', explodeAxis: [0, 0.2, -1], explodeDistance: 0.46 },
      (p) => {
        for (let i = -2; i <= 2; i++) {
          p.box(
            [8.4, 6.2, 0.25],
            [0, cy, i * 0.55],
            i % 2 === 0 ? PALETTE.clearGlass : PALETTE.tin,
            i % 2 === 0 ? 'ceramic' : 'metal',
          )
        }
      },
    )
    .part({ id: 'leads', label: '压接铜夹与径向镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.rod([-3.4, 0, 0], [-3.4, cy - 4.4, 0], 0.35, PALETTE.tin, 'metal', 8)
      p.rod([3.4, 0, 0], [3.4, cy - 4.4, 0], 0.35, PALETTE.tin, 'metal', 8)
    })
}

/** 6. 铝电解电容器：天蓝套管 + 白色负极条纹（−）+ 顶部十字防爆铝盖 + 卷绕铝箔电解纸 + 长正短负引脚 */
function buildElectrolyticCap(a: ComponentAssembly): void {
  a.part(
    {
      id: 'aluminum_can',
      label: '铝质外壳与蓝色极性绝缘套管（− 标）',
      explodeAxis: [0, 0.8, 0.6],
      explodeDistance: 0.52,
    },
    (p) => {
      p.cylinder(4.6, 12.2, [0, 12.6, 0], PALETTE.blueCap, 'glossy', [0, 0, 0], 20)
      p.label({
        widthMm: 2.2,
        heightMm: 11.4,
        pos: [1.4, 12.6, 4.52],
        rot: [0, 0.3, 0],
        opaqueBg: true,
        bg: 'hsl(0, 0%, 94%)',
        fg: 'hsl(212, 68%, 32%)',
        lines: ['−', '−', '−', '−'],
        fontSize: 44,
        pixelWidth: 64,
        pixelHeight: 256,
      })
    },
  )
    .part({ id: 'vent_top', label: '顶部十字防爆刻痕铝盖', explodeAxis: [0, 1, 0], explodeDistance: 0.72 }, (p) => {
      p.cylinder(4.4, 0.6, [0, 18.8, 0], PALETTE.aluminum, 'chrome', [0, 0, 0], 20)
      p.box([6.2, 0.16, 0.24], [0, 19.14, 0], PALETTE.darkGray, 'matte')
      p.box([0.24, 0.16, 6.2], [0, 19.14, 0], PALETTE.darkGray, 'matte')
    })
    .part(
      { id: 'foil_core', label: '阳极氧化铝箔与电解液浸渍纸卷芯', explodeAxis: [0, 0.15, -1], explodeDistance: 0.48 },
      (p) => {
        p.cylinder(3.5, 10.2, [0, 12.4, 0], PALETTE.ceramicCream, 'matte', [0, 0, 0], 16)
        p.cylinder(2.6, 10.6, [0, 12.4, 0], PALETTE.aluminum, 'metal', [0, 0, 0], 16)
      },
    )
    .part(
      { id: 'rubber_bung', label: '底部耐腐蚀橡胶密封塞', explodeAxis: [0, -0.65, 0], explodeDistance: 0.36 },
      (p) => {
        p.cylinder(4.4, 1.4, [0, 6.5, 0], PALETTE.blackEpoxy, 'rubber', [0, 0, 0], 18)
      },
    )
    .part(
      { id: 'leads', label: '正（长）/ 负（短）径向极性引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.52 },
      (p) => {
        p.rod([-1.6, 0, 0], [-1.6, 6.8, 0], 0.32, PALETTE.tin, 'metal', 8)
        p.rod([1.6, 1.5, 0], [1.6, 6.8, 0], 0.32, PALETTE.tin, 'metal', 8)
      },
    )
}

/** 7. 钽电解电容：亮黄/橙水滴形浸渍固体钽电容（带 + 极性标记条，匹配照片） */
function buildTantalumCap(a: ComponentAssembly): void {
  const cy = 10.2
  a.part(
    {
      id: 'dipped_shell',
      label: '黄色阻燃环氧浸渍水滴壳体（+ 极标）',
      explodeAxis: [0, 0.9, 0.4],
      explodeDistance: 0.52,
    },
    (p) => {
      p.sphere(3.2, [0, cy, 0], PALETTE.yellowCap, 'glossy', [0.92, 1.28, 0.72], 16, 12)
      p.label({
        widthMm: 4.4,
        heightMm: 4.6,
        pos: [0, cy, 2.32],
        bg: 'hsl(47, 84%, 52%)',
        fg: 'hsl(215, 10%, 15%)',
        lines: ['+ 10μ', '16V'],
        fontSize: 42,
        pixelWidth: 128,
        pixelHeight: 128,
      })
    },
  )
    .part(
      {
        id: 'tantalum_pellet',
        label: '多孔烧结金属钽阳极块与 MnO₂ 阴极层',
        explodeAxis: [0, 0.2, -1],
        explodeDistance: 0.44,
      },
      (p) => {
        p.roundedBox([2.8, 4.2, 2.2], 0.4, [0, cy, 0], PALETTE.darkSteel, 'ferrite')
      },
    )
    .part(
      { id: 'leads', label: '正极（带 + 标长脚）/ 负极引线', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.rod([-1.27, 0, 0], [-1.27, cy - 3.6, 0], 0.26, PALETTE.tin, 'metal', 8)
        p.rod([1.27, 1.2, 0], [1.27, cy - 3.6, 0], 0.26, PALETTE.tin, 'metal', 8)
      },
    )
}

/** 8. 贴片电容（SMD MLCC）：浅棕陶瓷介质块 + 两侧亮银包边镍锡端电极 + 内部交错金属极板 */
function buildSmdCap(a: ComponentAssembly): void {
  a.part(
    { id: 'ceramic_block', label: '浅棕色高介电陶瓷烧结介质块', explodeAxis: [0, 0.85, 0.5], explodeDistance: 0.5 },
    (p) => {
      p.roundedBox([2.2, 1.25, 1.6], 0.12, [0, 0.65, 0], PALETTE.tanResistor, 'glossy')
    },
  )
    .part(
      { id: 'inner_plates', label: '内部交错叠层镍/钯银内电极', explodeAxis: [0, 0.2, -1], explodeDistance: 0.46 },
      (p) => {
        for (let i = -2; i <= 2; i++) {
          const shift = i % 2 === 0 ? -0.18 : 0.18
          p.box([1.75, 0.08, 1.3], [shift, 0.65 + i * 0.2, 0], PALETTE.tin, 'metal')
        }
      },
    )
    .part(
      { id: 'end_caps', label: '两端铜-镍-锡三层贴片焊端', explodeAxis: [0, -0.7, 0.7], explodeDistance: 0.48 },
      (p) => {
        p.roundedBox([0.65, 1.32, 1.66], 0.1, [-1.32, 0.66, 0], PALETTE.chrome, 'chrome')
        p.roundedBox([0.65, 1.32, 1.66], 0.1, [1.32, 0.66, 0], PALETTE.chrome, 'chrome')
      },
    )
}

/** 9. 可变电容与微调电容：敞开式空气介质旋转可变电容（陶瓷底板 + 多片交错铝定片/动片 + 黄铜转轴，匹配照片） */
function buildVariableCap(a: ComponentAssembly): void {
  const cy = 14.0
  a.part(
    { id: 'frame', label: '陶瓷绝缘底板与前后敞开铝质框架', explodeAxis: [0, -0.8, -0.5], explodeDistance: 0.48 },
    (p) => {
      p.roundedBox([32.0, 2.4, 28.0], 1.0, [0, 1.2, 0], PALETTE.ceramicCream, 'ceramic')
      // U-shaped open front/rear end frames so the interleaved rotor/stator plates are clearly visible
      for (const z of [-12.8, 12.8]) {
        p.box([32.0, 5.5, 2.2], [0, 4.8, z], PALETTE.aluminum, 'metal')
        p.box([5.5, 19.0, 2.2], [-13.25, 16.5, z], PALETTE.aluminum, 'metal')
        p.box([5.5, 19.0, 2.2], [13.25, 16.5, z], PALETTE.aluminum, 'metal')
        p.box([32.0, 4.8, 2.2], [0, 14.0, z], PALETTE.aluminum, 'metal')
      }
      for (const x of [-13.5, 13.5]) {
        p.cylinder(1.2, 26.0, [x, 24.5, 0], PALETTE.brass, 'brass', [Math.PI / 2, 0, 0], 8)
      }
    },
  )
    .part(
      {
        id: 'stator_plates',
        label: '固定铝质定片组（7 片）与定片焊耳',
        explodeAxis: [-1, 0.3, 0],
        explodeDistance: 0.56,
      },
      (p) => {
        // Stator outer contour with center cutout for shaft
        const statorShape: [number, number][] = [
          [-13.5, -10.5],
          [13.5, -10.5],
          [13.5, 9.5],
          [4.5, 9.5],
          [4.5, 0.5],
          [-4.5, 0.5],
          [-4.5, 9.5],
          [-13.5, 9.5],
        ]
        for (let i = 0; i < 7; i++) {
          const z = -8.4 + i * 2.8
          p.extrude(statorShape, 0.55, [0, cy, z], PALETTE.aluminum, 'metal')
        }
        p.box([4.2, 5.5, 1.2], [-15.2, 6.0, 0], PALETTE.brass, 'brass')
      },
    )
    .part(
      { id: 'rotor_plates', label: '可旋转半圆形铝质动片组（6 片）', explodeAxis: [1, 0.5, 0], explodeDistance: 0.56 },
      (p) => {
        const rotorShape: [number, number][] = [
          [0, 0],
          [10.8, 0],
          [10.0, 4.4],
          [7.6, 7.8],
          [3.8, 10.0],
          [0, 10.8],
          [-3.8, 10.0],
          [-7.6, 7.8],
          [-10.0, 4.4],
          [-10.8, 0],
        ]
        for (let i = 0; i < 6; i++) {
          const z = -7.0 + i * 2.8
          p.extrude(rotorShape, 0.55, [0, cy, z], PALETTE.chrome, 'chrome', [0, 0, -0.35])
        }
      },
    )
    .part(
      { id: 'shaft', label: '黄铜主转轴与面板螺纹固定套', explodeAxis: [0, 0.1, 1], explodeDistance: 0.62 },
      (p) => {
        p.cylinder(2.6, 40.0, [0, cy, 4.0], PALETTE.brass, 'brass', [Math.PI / 2, 0, 0], 14)
        p.cylinder(4.6, 5.5, [0, cy, 16.5], PALETTE.brass, 'brass', [Math.PI / 2, 0, 0], 14)
      },
    )
}

/** 10. 安规电容（X/Y 电容）：琥珀半透明环氧树脂方壳（WIMA MP3-X2 0.47μF 275V~，匹配照片） */
function buildSafetyCap(a: ComponentAssembly): void {
  a.part(
    { id: 'resin_box', label: '琥珀色自熄环氧灌封壳体（MP3-X2）', explodeAxis: [0, 1, 0], explodeDistance: 0.56 },
    (p) => {
      p.roundedBox([24.0, 16.5, 10.5], 0.9, [0, 13.8, 0], PALETTE.amberGlass, 'resinTranslucent')
      p.label({
        widthMm: 20.0,
        heightMm: 12.2,
        pos: [0, 13.8, 5.36],
        bg: 'hsl(38, 72%, 52%)',
        fg: 'hsl(215, 10%, 14%)',
        borderColor: 'hsl(215, 10%, 18%)',
        lines: ['MP3-X2  0.47μF', '275V~  ENEC', '40/110/56/C'],
        fontSize: 28,
        pixelWidth: 256,
        pixelHeight: 160,
      })
    },
  )
    .part(
      { id: 'mp_core', label: '内部金属化浸渍纸卷绕自愈芯包', explodeAxis: [0, 0.2, -1], explodeDistance: 0.46 },
      (p) => {
        p.roundedBox([19.0, 12.2, 6.8], 2.0, [0, 13.6, 0], PALETTE.phenolicBrown, 'matte')
        p.box([1.4, 11.4, 6.4], [-9.2, 13.6, 0], PALETTE.tin, 'metal')
        p.box([1.4, 11.4, 6.4], [9.2, 13.6, 0], PALETTE.tin, 'metal')
      },
    )
    .part({ id: 'leads', label: '双径向阻燃引出焊脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.rod([-10.0, 0, 0], [-10.0, 6.0, 0], 0.42, PALETTE.tin, 'metal', 8)
      p.rod([10.0, 0, 0], [10.0, 6.0, 0], 0.42, PALETTE.tin, 'metal', 8)
    })
}

export const CAPACITOR_BUILDERS: Record<string, ComponentBuilderFn> = {
  'cmp-ceramic-cap': buildCeramicCap,
  'ceramic-capacitor': buildCeramicCap,
  'cmp-mlcc-cap': buildMlccCap,
  'cmp-polyester-cap': buildPolyesterCap,
  'cmp-cbb-cap': buildCbbCap,
  'cmp-mica-cap': buildMicaCap,
  'cmp-electrolytic-cap': buildElectrolyticCap,
  'electrolytic-capacitor': buildElectrolyticCap,
  'cmp-tantalum-cap': buildTantalumCap,
  'cmp-smd-cap': buildSmdCap,
  'cmp-variable-cap': buildVariableCap,
  'cmp-safety-cap': buildSafetyCap,
}
