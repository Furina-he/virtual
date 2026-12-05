import { type ComponentAssembly, type ComponentBuilderFn, PALETTE } from './primitives.ts'

/** 1. 空心线圈：横向 7 匝裸铜螺旋线圈，中间全空心，无黑色端盖，双脚向下 */
function buildAirCoreCoil(a: ComponentAssembly): void {
  const coilR = 3.2
  const wireR = 0.42
  const turns = 7
  const pitch = 1.38
  const halfW = (turns * pitch) / 2
  const centerY = 11.2

  a.part(
    { id: 'copper_coil', label: '空心螺旋漆包铜线绕组（7 匝）', explodeAxis: [0, 1, 0], explodeDistance: 0.48 },
    (p) => {
      p.helix({
        centerMm: [0, centerY, 0],
        axis: 'x',
        coilRMm: coilR,
        wireRMm: wireR,
        turns,
        pitchMm: pitch,
        color: PALETTE.copper,
        finish: 'copper',
        ptsPerTurn: 12,
        radialSegs: 7,
        startAngle: -Math.PI / 2,
      })
    },
  )
    .part(
      {
        id: 'enamel_sheath',
        label: '表层聚氨酯绝缘漆膜（防匝间短路）',
        explodeAxis: [0, 0.7, 0.7],
        explodeDistance: 0.54,
      },
      (p) => {
        p.helix({
          centerMm: [0, centerY, 0],
          axis: 'x',
          coilRMm: coilR,
          wireRMm: wireR + 0.06,
          turns: 1.0,
          pitchMm: pitch,
          color: PALETTE.amberGlass,
          finish: 'resinTranslucent',
          ptsPerTurn: 12,
          radialSegs: 6,
          startAngle: -Math.PI / 2,
        })
      },
    )
    .part(
      { id: 'lead_left', label: '左端引出脚（下部去漆镀锡）', explodeAxis: [-1, -0.4, 0], explodeDistance: 0.46 },
      (p) => {
        p.tube(
          [
            [-halfW, centerY - coilR, 0],
            [-halfW, 6.2, 0],
            [-halfW, 3.0, 0],
          ],
          wireR,
          PALETTE.copper,
          'copper',
          8,
          7,
        )
        p.rod([-halfW, 0, 0], [-halfW, 3.0, 0], wireR * 0.96, PALETTE.tin, 'metal', 8)
      },
    )
    .part(
      { id: 'lead_right', label: '右端引出脚（下部去漆镀锡）', explodeAxis: [1, -0.4, 0], explodeDistance: 0.46 },
      (p) => {
        p.tube(
          [
            [halfW, centerY - coilR, 0],
            [halfW + 0.35, 6.2, 0],
            [halfW + 0.65, 3.0, 0],
          ],
          wireR,
          PALETTE.copper,
          'copper',
          8,
          7,
        )
        p.rod([halfW + 0.65, 0, 0], [halfW + 0.85, 3.0, 0], wireR * 0.96, PALETTE.tin, 'metal', 8)
      },
    )
}

/** 2. 色环电感：淡绿涂漆轴向工字磁芯，四色环标称感量，双轴向镀锡引线 */
function buildColorInductor(a: ComponentAssembly): void {
  const y = 2.0
  a.part(
    { id: 'ferrite_core', label: '内部微型铁氧体磁芯与绕组', explodeAxis: [0, 0, -1], explodeDistance: 0.42 },
    (p) => {
      p.cylinder(1.05, 5.2, [0, y, 0], PALETTE.copper, 'copper', [0, 0, Math.PI / 2], 12)
      p.cylinder(1.3, 0.9, [-2.5, y, 0], PALETTE.ferrite, 'ferrite', [0, 0, Math.PI / 2], 12)
      p.cylinder(1.3, 0.9, [2.5, y, 0], PALETTE.ferrite, 'ferrite', [0, 0, Math.PI / 2], 12)
    },
  )
    .part({ id: 'green_coat', label: '绿色环氧树脂阻燃包封层', explodeAxis: [0, 1, 0], explodeDistance: 0.46 }, (p) => {
      p.cylinder(1.65, 5.8, [0, y, 0], PALETTE.greenCap, 'glossy', [0, 0, Math.PI / 2], 14)
      p.sphere(1.85, [-2.9, y, 0], PALETTE.greenCap, 'glossy', [0.85, 1, 1], 12, 8)
      p.sphere(1.85, [2.9, y, 0], PALETTE.greenCap, 'glossy', [0.85, 1, 1], 12, 8)
    })
    .part(
      { id: 'color_bands', label: '感量四色环标识（μH）', explodeAxis: [0, 0.65, 0.75], explodeDistance: 0.56 },
      (p) => {
        const bands: [number, string][] = [
          [-2.0, PALETTE.bandBrown],
          [-0.7, PALETTE.bandBlack],
          [0.6, PALETTE.bandBrown],
          [2.0, PALETTE.bandSilver],
        ]
        for (const [x, col] of bands) {
          p.cylinder(1.73, 0.55, [x, y, 0], col, 'matte', [0, 0, Math.PI / 2], 14)
        }
      },
    )
    .part({ id: 'leads', label: '金属端帽与轴向镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.44 }, (p) => {
      p.rod([-12, y, 0], [-3.8, y, 0], 0.32, PALETTE.tin, 'metal', 8)
      p.rod([3.8, y, 0], [12, y, 0], 0.32, PALETTE.tin, 'metal', 8)
    })
}

/** 3. 工字电感：立式黑铁氧体工字磁芯（明显收腰工字轮廓 + 顶部白印 103，对应 Murata 实物照）、铜绕组与引脚 */
function buildDrumInductor(a: ComponentAssembly): void {
  a.part(
    { id: 'ferrite_top', label: '铁氧体工字磁芯上磁盖（103 标识）', explodeAxis: [0, 1, 0], explodeDistance: 0.58 },
    (p) => {
      p.cylinder(5.65, 2.2, [0, 13.0, 0], PALETTE.ferrite, 'ferrite', [0, 0, 0], 20)
      p.label({
        widthMm: 6.4,
        heightMm: 3.4,
        pos: [0, 14.18, 0],
        rot: [-Math.PI / 2, 0, 0],
        bg: 'hsl(218, 9%, 20%)',
        fg: 'hsl(0, 0%, 92%)',
        lines: ['103'],
        fontSize: 64,
        pixelWidth: 160,
        pixelHeight: 80,
      })
    },
  )
    .part(
      { id: 'ferrite_core', label: '铁氧体中心磁柱与下磁底', explodeAxis: [0, -0.35, -0.92], explodeDistance: 0.42 },
      (p) => {
        p.cylinder(2.6, 8.2, [0, 8.5, 0], PALETTE.ferrite, 'ferrite', [0, 0, 0], 14)
        p.cylinder(5.65, 2.2, [0, 4.3, 0], PALETTE.ferrite, 'ferrite', [0, 0, 0], 20)
      },
    )
    .part(
      { id: 'copper_winding', label: '多层高强度漆包铜线绕组', explodeAxis: [0, 0.2, 1], explodeDistance: 0.48 },
      (p) => {
        p.cylinder(4.35, 6.4, [0, 8.5, 0], PALETTE.copper, 'copper', [0, 0, 0], 18)
        for (let i = 0; i < 6; i++) {
          p.torus(4.42, 0.26, [0, 6.0 + i * 1.0, 0], PALETTE.copperBright, 'copper', [Math.PI / 2, 0, 0], 6, 18)
        }
      },
    )
    .part({ id: 'sleeve', label: '哑黑收腰热缩保护护套', explodeAxis: [1, 0.3, 0], explodeDistance: 0.56 }, (p) => {
      // Recessed hourglass sleeve leaving clear upper & lower ferrite flange rims visible
      p.cylinder(4.85, 6.4, [0, 8.5, 0], PALETTE.charcoal, 'glossy', [0, 0, 0], 20)
    })
    .part({ id: 'leads', label: '底部双径向粗镀锡引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.5 }, (p) => {
      p.rod([-2.5, 0, 0], [-2.5, 4.2, 0], 0.42, PALETTE.tin, 'metal', 8)
      p.rod([2.5, 0, 0], [2.5, 4.2, 0], 0.42, PALETTE.tin, 'metal', 8)
    })
}

/** 4. 磁环电感：环形铁氧体磁芯 + 径向密集漆包铜线绕组 + 多色引出线 */
function buildToroidInductor(a: ComponentAssembly): void {
  const cy = 14.5
  a.part(
    { id: 'ferrite_ring', label: '闭合磁路铁氧体圆环磁芯', explodeAxis: [0, 0, -1], explodeDistance: 0.5 },
    (p) => {
      p.torus(8.8, 3.3, [0, cy, 0], PALETTE.ferrite, 'ferrite', [0, 0, 0], 12, 24)
    },
  )
    .part(
      { id: 'copper_winding', label: '环形多层漆包铜线绕组', explodeAxis: [0, 0.4, 0.9], explodeDistance: 0.46 },
      (p) => {
        p.toroidWinding({
          centerMm: [0, cy, 0],
          majorRMm: 8.8,
          radialHalfMm: 3.85,
          axialHalfMm: 3.85,
          wireRMm: 0.52,
          turns: 22,
          coverage: 0.9,
          color: PALETTE.copper,
          finish: 'copper',
          ptsPerTurn: 8,
          radialSegs: 6,
          plane: 'xy',
        })
      },
    )
    .part(
      { id: 'lead_wires', label: '绕组起止引出漆包线与绝缘套管', explodeAxis: [0, -1, 0.25], explodeDistance: 0.48 },
      (p) => {
        p.tube(
          [
            [-3.4, cy - 11.2, 0.8],
            [-4.2, 2.2, 0.6],
            [-4.2, 0, 0.6],
          ],
          0.46,
          PALETTE.wireGreen,
          'matte',
          8,
          7,
        )
        p.tube(
          [
            [3.4, cy - 11.2, 0.8],
            [4.2, 2.2, 0.6],
            [4.2, 0, 0.6],
          ],
          0.46,
          PALETTE.wireBlack,
          'matte',
          8,
          7,
        )
        p.tube(
          [
            [1.6, cy - 11.5, -0.8],
            [2.0, 2.2, -0.8],
            [2.0, 0, -0.8],
          ],
          0.46,
          PALETTE.wireRed,
          'matte',
          8,
          7,
        )
      },
    )
}

/** 5. 贴片电感（SMD）：微型铁氧体片芯 + 微细铜绕组 + 两侧镀锡端电极 */
function buildSmdInductor(a: ComponentAssembly): void {
  a.part(
    { id: 'ferrite_body', label: '微型铁氧体/氧化铝绕线芯体', explodeAxis: [0, 0.3, -0.95], explodeDistance: 0.42 },
    (p) => {
      p.roundedBox([4.0, 2.4, 2.8], 0.25, [0, 1.4, 0], PALETTE.ceramicCream, 'ceramic')
      p.box([2.2, 1.8, 2.0], [0, 1.4, 0], PALETTE.ferrite, 'ferrite')
    },
  )
    .part(
      { id: 'micro_winding', label: '微米级多层漆包铜线绕组', explodeAxis: [0, 1, 0], explodeDistance: 0.52 },
      (p) => {
        p.helix({
          centerMm: [0, 1.4, 0],
          axis: 'x',
          coilRMm: 1.38,
          wireRMm: 0.14,
          turns: 8,
          pitchMm: 0.28,
          color: PALETTE.copper,
          finish: 'copper',
          ptsPerTurn: 10,
          radialSegs: 6,
        })
      },
    )
    .part(
      { id: 'smd_caps', label: '左右镀锡镍阻挡层贴片焊端', explodeAxis: [0, -0.7, 0.7], explodeDistance: 0.48 },
      (p) => {
        p.roundedBox([0.85, 2.55, 2.95], 0.18, [-1.85, 1.4, 0], PALETTE.tin, 'metal')
        p.roundedBox([0.85, 2.55, 2.95], 0.18, [1.85, 1.4, 0], PALETTE.tin, 'metal')
      },
    )
}

/** 6. 中周（中频变压器）：可调磁帽螺杆 + 多层蜂房铜绕组 + 绝缘骨架 + 屏蔽壳与 5 脚底座 */
function buildIfTransformer(a: ComponentAssembly): void {
  a.part(
    { id: 'shield_can', label: '铝质高频电磁屏蔽罩（顶部调谐孔）', explodeAxis: [0, 1, 0], explodeDistance: 0.62 },
    (p) => {
      p.hollowBox([10.4, 12.2, 10.4], 0.5, [0, 10.6, 0], PALETTE.aluminum, 'glassTinted', true)
    },
  )
    .part(
      { id: 'tuning_slug', label: '一字槽可调铁氧体螺纹磁芯', explodeAxis: [0, 1, 0.35], explodeDistance: 0.76 },
      (p) => {
        p.cylinder(2.2, 6.2, [0, 13.6, 0], PALETTE.ferrite, 'ferrite', [0, 0, 0], 14)
        p.box([3.2, 0.7, 0.7], [0, 16.7, 0], PALETTE.blackEpoxy, 'matte')
      },
    )
    .part(
      { id: 'coil_bobbin', label: '尼龙绕线骨架与多层漆包绕组', explodeAxis: [0, 0.15, 1], explodeDistance: 0.48 },
      (p) => {
        p.cylinder(3.7, 0.8, [0, 6.4, 0], PALETTE.offWhite, 'matte', [0, 0, 0], 14)
        p.cylinder(3.7, 0.8, [0, 13.4, 0], PALETTE.offWhite, 'matte', [0, 0, 0], 14)
        p.cylinder(3.4, 6.2, [0, 9.9, 0], PALETTE.copper, 'copper', [0, 0, 0], 16)
      },
    )
    .part(
      { id: 'base_pins', label: '绿色底板（内置谐振电容）与 5 脚引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.roundedBox([10.6, 2.2, 10.6], 0.5, [0, 4.4, 0], PALETTE.pcbGreen, 'pcb')
        const pinCoords: [number, number][] = [
          [-3.4, -3.4],
          [-3.4, 3.4],
          [0, -3.4],
          [3.4, -3.4],
          [3.4, 3.4],
        ]
        for (const [x, z] of pinCoords) {
          p.rod([x, 0, z], [x, 3.8, z], 0.35, PALETTE.tin, 'metal', 8)
        }
      },
    )
}

/** 7. 互感线圈：共模/互感双绕组磁芯（黑白绝缘骨架隔板 + 敞开磁窗对称双亮铜绕组 + 4 脚底座，匹配照片） */
function buildMutualInductor(a: ComponentAssembly): void {
  a.part(
    { id: 'core_frame', label: '高磁导率铁氧体闭合磁路铁芯', explodeAxis: [0, 0.9, -0.4], explodeDistance: 0.54 },
    (p) => {
      p.box([11.0, 3.0, 15.0], [0, 22.2, 0], PALETTE.ferrite, 'ferrite')
      p.box([11.0, 3.0, 15.0], [0, 6.2, 0], PALETTE.ferrite, 'ferrite')
      p.box([4.2, 13.2, 6.0], [0, 14.2, 0], PALETTE.ferrite, 'ferrite')
      p.box([3.0, 13.2, 5.2], [0, 14.2, -5.6], PALETTE.ferrite, 'ferrite')
    },
  )
    .part(
      {
        id: 'bobbin_divider',
        label: '白色绝缘双槽线圈骨架与中央隔离板',
        explodeAxis: [0, 0, -1],
        explodeDistance: 0.48,
      },
      (p) => {
        p.box([14.8, 1.3, 13.6], [0, 14.2, 0.8], PALETTE.offWhite, 'matte')
        p.box([14.6, 1.4, 13.2], [0, 20.0, 0.8], PALETTE.offWhite, 'matte')
        p.box([14.6, 1.4, 13.2], [0, 8.4, 0.8], PALETTE.offWhite, 'matte')
      },
    )
    .part(
      { id: 'winding_1', label: '初级（上槽）漆包铜线绕组 L1', explodeAxis: [-1, 0.25, 0.35], explodeDistance: 0.48 },
      (p) => {
        p.roundedBox([13.2, 4.4, 11.4], 1.2, [0, 17.1, 0.8], PALETTE.copperBright, 'copper')
      },
    )
    .part(
      { id: 'winding_2', label: '次级（下槽）互感铜线绕组 L2', explodeAxis: [1, -0.25, 0.35], explodeDistance: 0.48 },
      (p) => {
        p.roundedBox([13.2, 4.4, 11.4], 1.2, [0, 11.3, 0.8], PALETTE.copper, 'copper')
      },
    )
    .part(
      {
        id: 'base_pins',
        label: '黑色安装底座与初/次级 4 脚引脚（含同名端）',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.5,
      },
      (p) => {
        p.roundedBox([15.6, 2.4, 15.6], 0.6, [0, 4.4, 0], PALETTE.blackEpoxy, 'matte')
        for (const [x, z] of [
          [-5.2, -4.5],
          [-5.2, 4.5],
          [5.2, -4.5],
          [5.2, 4.5],
        ] as const) {
          p.rod([x, 0, z], [x, 4.0, z], 0.45, PALETTE.tin, 'metal', 8)
        }
      },
    )
}

/** 8. 电源变压器：双对称铜线包 + 叠片硅钢片铁芯 + 金属安装夹箍（匹配 Philips 电源变压器实物照） */
function buildPowerTransformer(a: ComponentAssembly): void {
  a.part(
    { id: 'silicon_core', label: '叠片硅钢片铁芯（低涡流磁路）', explodeAxis: [0, 0.85, -0.45], explodeDistance: 0.52 },
    (p) => {
      p.box([42.0, 6.2, 18.0], [0, 32.5, 0], PALETTE.steel, 'metal')
      p.box([42.0, 6.2, 18.0], [0, 8.5, 0], PALETTE.steel, 'metal')
      p.box([9.0, 18.0, 18.0], [0, 20.5, 0], PALETTE.steel, 'metal')
      p.box([6.2, 18.0, 18.0], [-17.9, 20.5, 0], PALETTE.steel, 'metal')
      p.box([6.2, 18.0, 18.0], [17.9, 20.5, 0], PALETTE.steel, 'metal')
    },
  )
    .part({ id: 'bobbin', label: '工程塑料绝缘线圈骨架', explodeAxis: [0, 0, -1], explodeDistance: 0.48 }, (p) => {
      for (const x of [-11.5, 11.5]) {
        p.box([13.2, 1.8, 26.5], [x, 28.6, 0], PALETTE.ceramicCream, 'matte')
        p.box([13.2, 1.8, 26.5], [x, 12.4, 0], PALETTE.ceramicCream, 'matte')
      }
    })
    .part(
      { id: 'primary_winding', label: '初级高压漆包铜线绕组', explodeAxis: [-1, 0.1, 0.4], explodeDistance: 0.5 },
      (p) => {
        p.roundedBox([11.8, 14.4, 24.4], 1.2, [-11.5, 20.5, 0], PALETTE.copper, 'copper')
      },
    )
    .part(
      {
        id: 'secondary_winding',
        label: '次级低压输出绕组（含绝缘纸）',
        explodeAxis: [1, 0.1, 0.4],
        explodeDistance: 0.5,
      },
      (p) => {
        p.roundedBox([11.8, 14.4, 24.4], 1.2, [11.5, 20.5, 0], PALETTE.copperBright, 'copper')
        p.box([12.1, 3.2, 24.8], [11.5, 20.5, 0], PALETTE.tapeYellow, 'matte')
      },
    )
    .part(
      { id: 'mounting_clamp', label: '金属屏蔽夹箍与安装耳座', explodeAxis: [0, 0.3, 1], explodeDistance: 0.56 },
      (p) => {
        p.box([45.0, 2.2, 19.6], [0, 36.2, 0], PALETTE.aluminum, 'metal')
        p.box([52.0, 2.2, 19.6], [0, 4.6, 0], PALETTE.aluminum, 'metal')
        p.box([2.2, 31.6, 19.6], [-21.8, 20.5, 0], PALETTE.aluminum, 'metal')
        p.box([2.2, 31.6, 19.6], [21.8, 20.5, 0], PALETTE.aluminum, 'metal')
      },
    )
    .part(
      { id: 'solder_pins', label: '初/次级引出焊片（含中心抽头）', explodeAxis: [0, -1, 0.3], explodeDistance: 0.5 },
      (p) => {
        for (const x of [-14, -9]) p.box([1.4, 4.6, 0.8], [x, 2.3, 11], PALETTE.brass, 'brass')
        for (const x of [7, 11.5, 16]) p.box([1.4, 4.6, 0.8], [x, 2.3, 11], PALETTE.brass, 'brass')
      },
    )
}

/** 9. 音频变压器：深棕黑环氧灌封方盒 PCB 变压器（带顶/侧白字标识与 5 脚焊针，匹配照片） */
function buildAudioTransformer(a: ComponentAssembly): void {
  a.part(
    { id: 'potted_case', label: '深棕/黑色环氧灌封立方外壳', explodeAxis: [0, 1, 0], explodeDistance: 0.58 },
    (p) => {
      p.roundedBox([22.0, 19.0, 18.0], 1.0, [0, 14.0, 0], 'hsl(24, 18%, 24%)', 'glossy')
      p.label({
        widthMm: 16.0,
        heightMm: 12.0,
        pos: [0, 23.62, 0],
        rot: [-Math.PI / 2, 0, 0],
        bg: 'hsl(24, 18%, 24%)',
        fg: 'hsl(42, 18%, 92%)',
        lines: ['AUDIO XFMR', '600Ω : 600Ω', 'PRI 1-2 SEC 3-5'],
        fontSize: 22,
        pixelWidth: 256,
        pixelHeight: 192,
      })
      p.label({
        widthMm: 16.0,
        heightMm: 10.0,
        pos: [0, 14.0, 9.12],
        bg: 'hsl(24, 18%, 24%)',
        fg: 'hsl(42, 18%, 90%)',
        lines: ['31/04', 'AUDIO'],
        fontSize: 40,
        pixelWidth: 192,
        pixelHeight: 112,
      })
    },
  )
    .part(
      { id: 'ei_core', label: '内部高导磁坡莫合金/硅钢片铁芯', explodeAxis: [0, 0.2, -1], explodeDistance: 0.46 },
      (p) => {
        p.box([16.5, 13.0, 10.0], [0, 13.5, 0], PALETTE.steel, 'metal')
      },
    )
    .part(
      { id: 'windings', label: '阻抗匹配初/次级铜线绕组', explodeAxis: [0, 0.2, 1], explodeDistance: 0.46 },
      (p) => {
        p.roundedBox([12.0, 11.0, 13.5], 0.8, [0, 13.5, 0], PALETTE.copper, 'copper')
      },
    )
    .part({ id: 'pins', label: 'PCB 直插 5 脚接线焊针', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      for (const [x, z] of [
        [-7.5, -5.0],
        [-7.5, 5.0],
        [7.5, -5.0],
        [7.5, 0],
        [7.5, 5.0],
      ] as const) {
        p.rod([x, 0, z], [x, 4.8, z], 0.45, PALETTE.tin, 'metal', 8)
      }
    })
}

/** 10. 日光灯镇流器：狭长黑色金属电子/电感镇流器外壳 + 两端安装耳 + 白色铭牌 + 多色引出线 */
function buildFluorescentBallast(a: ComponentAssembly): void {
  a.part(
    { id: 'metal_enclosure', label: '黑色冷轧钢外壳与两端安装耳', explodeAxis: [0, 1, 0], explodeDistance: 0.56 },
    (p) => {
      p.roundedBox([96.0, 16.0, 24.0], 1.2, [0, 9.5, 0], PALETTE.blackEpoxy, 'matte')
      p.box([112.0, 2.0, 24.0], [0, 1.0, 0], PALETTE.blackEpoxy, 'metal')
      p.label({
        widthMm: 62.0,
        heightMm: 16.0,
        pos: [0, 17.62, 0],
        rot: [-Math.PI / 2, 0, 0],
        bg: 'hsl(0, 0%, 94%)',
        fg: 'hsl(215, 10%, 15%)',
        borderColor: 'hsl(215, 10%, 25%)',
        lines: ['ELECTRONIC BALLAST', '220V~ 50Hz  1×36W / 40W', 'cosφ ≥ 0.95   L / N'],
        fontSize: 22,
        pixelWidth: 384,
        pixelHeight: 112,
      })
    },
  )
    .part(
      {
        id: 'internal_choke',
        label: '内部扼流镇流电感与高压谐振电路板',
        explodeAxis: [0, 0.25, 1],
        explodeDistance: 0.48,
      },
      (p) => {
        p.box([84.0, 2.0, 19.0], [0, 4.2, 0], PALETTE.pcbGreen, 'pcb')
        p.roundedBox([24.0, 10.0, 15.0], 0.8, [-14.0, 10.0, 0], PALETTE.copper, 'copper')
        p.cylinder(4.5, 10.0, [20.0, 10.0, 0], PALETTE.blueCap, 'glossy', [0, 0, 0], 12)
      },
    )
    .part(
      {
        id: 'input_leads',
        label: '左侧 220 V 电源输入导线（黑/白）',
        explodeAxis: [-1, 0, 0.2],
        explodeDistance: 0.44,
      },
      (p) => {
        p.tube(
          [
            [-48, 8, -4],
            [-62, 8, -5],
            [-74, 5, -7],
          ],
          0.9,
          PALETTE.wireBlack,
          'matte',
          8,
          6,
        )
        p.tube(
          [
            [-48, 8, 4],
            [-62, 8, 5],
            [-74, 5, 7],
          ],
          0.9,
          PALETTE.offWhite,
          'matte',
          8,
          6,
        )
      },
    )
    .part(
      { id: 'output_leads', label: '右侧灯管输出引线组（红/黄/蓝）', explodeAxis: [1, 0, 0.2], explodeDistance: 0.44 },
      (p) => {
        const specs: [number, string][] = [
          [-6, PALETTE.wireRed],
          [-2, PALETTE.wireRed],
          [2, PALETTE.wireYellow],
          [6, PALETTE.wireBlue],
        ]
        for (const [z, col] of specs) {
          p.tube(
            [
              [48, 8, z],
              [63, 9, z * 1.15],
              [76, 6, z * 1.35],
            ],
            0.85,
            col,
            'matte',
            8,
            6,
          )
        }
      },
    )
}

export const INDUCTOR_BUILDERS: Record<string, ComponentBuilderFn> = {
  'cmp-air-core-coil': buildAirCoreCoil,
  'cmp-color-inductor': buildColorInductor,
  'cmp-drum-inductor': buildDrumInductor,
  inductor: buildDrumInductor,
  'cmp-toroid-inductor': buildToroidInductor,
  'cmp-smd-inductor': buildSmdInductor,
  'cmp-if-transformer': buildIfTransformer,
  'cmp-mutual-inductor': buildMutualInductor,
  'cmp-power-transformer': buildPowerTransformer,
  transformer: buildPowerTransformer,
  'cmp-audio-transformer': buildAudioTransformer,
  'cmp-fluorescent-ballast': buildFluorescentBallast,
}
