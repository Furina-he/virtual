import { type ComponentAssembly, type ComponentBuilderFn, PALETTE } from './primitives.ts'

/** 1. 电磁继电器：透明防尘外罩 + 竖直亮铜激励线圈 + 铁芯 + L 形轭铁/衔铁 + 触点组 + 底座 5 脚（匹配照片） */
function buildEmRelay(a: ComponentAssembly): void {
  a.part(
    {
      id: 'clear_cover',
      label: '透明聚碳酸酯防尘保护罩（可视内部吸合）',
      explodeAxis: [0, 1, 0],
      explodeDistance: 0.64,
    },
    (p) => {
      p.hollowBox([19.6, 15.6, 15.8], 0.9, [0, 14.0, 0], PALETTE.clearGlass, 'glassClear', true)
    },
  )
    .part(
      {
        id: 'coil_core',
        label: '电磁铁芯、尼龙骨架与竖直漆包激励线圈',
        explodeAxis: [-0.9, 0.25, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        p.cylinder(2.1, 10.6, [-4.0, 11.8, 0], PALETTE.steel, 'metal', [0, 0, 0], 14)
        p.cylinder(4.8, 0.9, [-4.0, 7.1, 0], PALETTE.charcoal, 'matte', [0, 0, 0], 18)
        p.cylinder(4.8, 0.9, [-4.0, 16.5, 0], PALETTE.charcoal, 'matte', [0, 0, 0], 18)
        p.cylinder(4.5, 8.5, [-4.0, 11.8, 0], PALETTE.copperBright, 'copper', [0, 0, 0], 20)
        for (let i = 0; i < 6; i++) {
          p.torus(4.52, 0.22, [-4.0, 8.3 + i * 1.35, 0], PALETTE.copper, 'copper', [Math.PI / 2, 0, 0], 5, 16)
        }
      },
    )
    .part(
      {
        id: 'yoke_armature',
        label: 'L 形导磁轭铁、铰链衔铁与复位拉簧',
        explodeAxis: [0.6, 0.7, 0],
        explodeDistance: 0.52,
      },
      (p) => {
        p.box([1.2, 10.8, 7.4], [1.4, 11.9, 0], PALETTE.steel, 'metal')
        p.box([8.4, 1.0, 6.4], [-1.5, 17.8, 0], PALETTE.chrome, 'chrome')
        p.helix({
          centerMm: [2.8, 14.8, 0],
          axis: 'y',
          coilRMm: 0.75,
          wireRMm: 0.16,
          turns: 5,
          pitchMm: 0.7,
          color: PALETTE.steel,
          finish: 'metal',
          ptsPerTurn: 8,
          radialSegs: 5,
        })
      },
    )
    .part(
      { id: 'contacts', label: '磷青铜动触点簧片与常开/常闭静触点', explodeAxis: [1, 0.15, 0], explodeDistance: 0.5 },
      (p) => {
        p.box([0.65, 10.2, 3.0], [5.8, 11.8, 0], PALETTE.brass, 'brass')
        p.cylinder(0.85, 1.2, [5.8, 15.2, 0], PALETTE.chrome, 'chrome', [0, 0, Math.PI / 2], 10)
        p.box([1.2, 6.4, 2.4], [4.0, 9.8, -3.4], PALETTE.copperBright, 'copper')
        p.box([1.2, 6.4, 2.4], [7.2, 9.8, 3.4], PALETTE.copperBright, 'copper')
      },
    )
    .part(
      { id: 'base_pins', label: '阻燃绝缘底座与 5 脚直插焊脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.roundedBox([19.2, 2.2, 15.4], 0.6, [0, 5.1, 0], PALETTE.blackEpoxy, 'matte')
        for (const [x, z] of [
          [-6.2, -4.6],
          [-6.2, 4.6],
          [-6.2, 0],
          [6.2, -4.6],
          [6.2, 4.6],
        ] as const) {
          p.box([1.0, 4.2, 0.55], [x, 2.1, z], PALETTE.tin, 'metal')
        }
      },
    )
}

/** 2. 固态继电器（SSR）：浅灰工业冰球型方壳 + 4 沉孔螺钉接线柱 + 红 LED + 铝散热底板（匹配 CarloGavazzi 照片） */
function buildSolidStateRelay(a: ComponentAssembly): void {
  a.part(
    {
      id: 'ssr_housing',
      label: '浅灰阻燃工业外壳（带 4 接线端子与 LED）',
      explodeAxis: [0, 1, 0],
      explodeDistance: 0.58,
    },
    (p) => {
      p.roundedBox([44.0, 22.0, 56.0], 1.6, [0, 14.2, 0], PALETTE.lightGray, 'matte')
      // Recessed terminal wells at front/back ends
      for (const z of [-21.5, 21.5]) {
        for (const x of [-11.5, 11.5]) {
          p.box([13.0, 6.0, 10.0], [x, 23.0, z], PALETTE.midGray, 'matte')
          p.cylinder(3.4, 2.2, [x, 22.8, z], PALETTE.brass, 'brass', [0, 0, 0], 14)
          p.box([5.0, 0.5, 0.9], [x, 24.0, z], PALETTE.darkGray, 'matte')
        }
      }
      p.cylinder(1.6, 0.8, [-14.0, 25.4, 2.0], PALETTE.redLed, 'glossy', [0, 0, 0], 12)
      p.label({
        widthMm: 36.0,
        heightMm: 22.0,
        pos: [0, 25.32, 0],
        rot: [-Math.PI / 2, 0, 0],
        bg: 'hsl(210, 10%, 76%)',
        fg: 'hsl(215, 10%, 15%)',
        borderColor: 'hsl(212, 8%, 52%)',
        lines: ['SOLID STATE RELAY', 'IN: 3-32 VDC   OUT: 24-380 VAC', '25 A   ZERO-CROSS'],
        fontSize: 22,
        pixelWidth: 320,
        pixelHeight: 192,
      })
    },
  )
    .part(
      {
        id: 'opto_triac_pcb',
        label: '内部光电隔离过零触发与大功率双向晶闸管',
        explodeAxis: [0, 0.25, 1],
        explodeDistance: 0.48,
      },
      (p) => {
        p.box([34.0, 2.0, 38.0], [0, 11.2, 0], PALETTE.pcbGreen, 'pcb')
        p.box([12.0, 4.5, 12.0], [0, 7.2, 6.0], PALETTE.copper, 'copper')
        p.box([8.0, 3.6, 6.5], [-6.0, 13.8, -8.0], PALETTE.blackEpoxy, 'matte')
      },
    )
    .part(
      {
        id: 'alu_baseplate',
        label: '底部加厚铝合金散热基板（带两侧安装槽）',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        p.box([45.5, 3.2, 58.0], [0, 1.6, 0], PALETTE.aluminum, 'chrome')
      },
    )
}

/** 3. 干簧管（磁控开关）：细长透明密封玻璃管 + 内部重叠镀金铁磁舌簧片 + 轴向引线（匹配照片） */
function buildReedSwitch(a: ComponentAssembly): void {
  const y = 2.0
  a.part(
    { id: 'glass_capsule', label: '充惰性气体透明密封玻璃管壳', explodeAxis: [0, 1, 0], explodeDistance: 0.54 },
    (p) => {
      p.cylinder(1.4, 14.0, [0, y, 0], PALETTE.clearGlass, 'glassClear', [0, 0, Math.PI / 2], 18)
      p.sphere(1.4, [-7.0, y, 0], PALETTE.clearGlass, 'glassClear', [0.7, 1, 1], 12, 8)
      p.sphere(1.4, [7.0, y, 0], PALETTE.clearGlass, 'glassClear', [0.7, 1, 1], 12, 8)
    },
  )
    .part(
      {
        id: 'reed_left',
        label: '左铁镍合金磁敏舌簧片（镀铑/金触点）',
        explodeAxis: [-1, 0.25, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        p.box([8.2, 0.24, 0.72], [-3.2, y + 0.16, 0], PALETTE.gold, 'gold')
        p.rod([-15.5, y, 0], [-7.2, y, 0], 0.28, PALETTE.tin, 'metal', 8)
      },
    )
    .part(
      {
        id: 'reed_right',
        label: '右铁镍合金磁敏舌簧片（磁化吸合闭合）',
        explodeAxis: [1, -0.25, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        p.box([8.2, 0.24, 0.72], [3.2, y - 0.16, 0], PALETTE.gold, 'gold')
        p.rod([7.2, y, 0], [15.5, y, 0], 0.28, PALETTE.tin, 'metal', 8)
      },
    )
}

/** 4. 轻触按键开关：经典 6×6 mm 黑方底 + 银色金属盖（四角铆点）+ 黑色圆形按键帽 + 4 弯脚（匹配照片） */
function buildTactSwitch(a: ComponentAssembly): void {
  a.part(
    { id: 'button_cap', label: '黑色圆形复位按键帽与推动柱', explodeAxis: [0, 1, 0], explodeDistance: 0.66 },
    (p) => {
      p.cylinder(1.75, 2.2, [0, 6.2, 0], PALETTE.blackEpoxy, 'matte', [0, 0, 0], 18)
    },
  )
    .part(
      {
        id: 'metal_cover',
        label: '冲压银色金属固定盖板（四角热铆定位）',
        explodeAxis: [0, 0.9, 0.3],
        explodeDistance: 0.48,
      },
      (p) => {
        p.box([6.1, 0.45, 6.1], [0, 5.1, 0], PALETTE.chrome, 'chrome')
        for (const sx of [-2.4, 2.4]) {
          for (const sz of [-2.4, 2.4]) {
            p.cylinder(0.45, 0.65, [sx, 5.2, sz], PALETTE.blackEpoxy, 'matte', [0, 0, 0], 8)
          }
        }
      },
    )
    .part(
      {
        id: 'snap_dome',
        label: '内部覆银磷青铜圆形弹片（手感反馈）',
        explodeAxis: [0, 0.35, 0.92],
        explodeDistance: 0.44,
      },
      (p) => {
        p.dome(2.0, [0, 3.6, 0], PALETTE.brass, 'brass', [0, 0, 0], 14, 6)
      },
    )
    .part(
      { id: 'base_legs', label: '黑色耐高温塑座与 4 脚直插焊脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.roundedBox([6.0, 3.4, 6.0], 0.35, [0, 3.3, 0], PALETTE.blackEpoxy, 'matte')
        for (const sx of [-3.25, 3.25]) {
          for (const sz of [-2.25, 2.25]) {
            p.box([0.65, 3.6, 0.35], [sx, 1.8, sz], PALETTE.tin, 'metal')
          }
        }
      },
    )
}

/** 5. 自锁按钮开关：乳白/米黄阶梯推杆 + 金属安装架 + 棕黑胶木长腔 + 双排 6 焊脚（匹配 П2К 照片） */
function buildLatchingSwitch(a: ComponentAssembly): void {
  a.part(
    { id: 'plunger', label: '米白色阶梯自锁推杆（按锁/再按复位）', explodeAxis: [0, 0, 1], explodeDistance: 0.62 },
    (p) => {
      p.roundedBox([4.4, 4.4, 10.0], 0.4, [0, 11.2, 16.0], PALETTE.ceramicCream, 'glossy')
      p.box([3.2, 3.2, 5.0], [0, 11.2, 9.5], PALETTE.offWhite, 'matte')
    },
  )
    .part(
      { id: 'metal_frame', label: '钢质安装支架与心形自锁滑槽卡销', explodeAxis: [0, 1, 0], explodeDistance: 0.5 },
      (p) => {
        p.box([11.0, 11.0, 1.4], [0, 11.2, 9.8], PALETTE.steel, 'metal')
        p.box([10.0, 1.2, 22.0], [0, 16.0, -0.5], PALETTE.steel, 'metal')
      },
    )
    .part(
      {
        id: 'switch_body',
        label: '深棕色绝缘长壳与内部双刀双掷动触片',
        explodeAxis: [0, 0, -1],
        explodeDistance: 0.46,
      },
      (p) => {
        p.roundedBox([9.2, 9.6, 20.0], 0.6, [0, 10.4, -1.0], PALETTE.phenolicBrown, 'matte')
        p.box([6.6, 2.4, 14.0], [0, 10.4, -1.0], PALETTE.brass, 'brass')
      },
    )
    .part(
      { id: 'pins', label: '双排 6 脚直插焊脚（DPDT 自锁触点）', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        for (const z of [-7.0, -1.0, 5.0]) {
          for (const x of [-2.8, 2.8]) {
            p.box([1.1, 5.6, 0.45], [x, 2.8, z], PALETTE.tin, 'metal')
          }
        }
      },
    )
}

/** 6. 拨码开关（DIP Switch）：哑黑 8 位拨码体 + 顶部白字 ON 1~8 + 8 颗白色独立拨块 + 16 脚（匹配照片） */
function buildDipSwitch(a: ComponentAssembly): void {
  const n = 8
  const pitch = 2.54
  const bodyLen = n * pitch + 2.2
  a.part(
    {
      id: 'dip_housing',
      label: '黑色 8 位 DIP 拨码外壳（ON 与 1~8 编号）',
      explodeAxis: [0, 0.7, -0.7],
      explodeDistance: 0.5,
    },
    (p) => {
      p.roundedBox([bodyLen, 5.4, 9.8], 0.45, [0, 6.2, 0], PALETTE.charcoal, 'matte')
      p.label({
        widthMm: bodyLen - 1.6,
        heightMm: 2.2,
        pos: [0, 8.96, 3.4],
        rot: [-Math.PI / 2, 0, 0],
        bg: 'hsl(215, 8%, 22%)',
        fg: 'hsl(0, 0%, 95%)',
        lines: ['1  2  3  4  5  6  7  8'],
        fontSize: 38,
        pixelWidth: 384,
        pixelHeight: 64,
      })
      p.label({
        widthMm: bodyLen - 1.6,
        heightMm: 2.0,
        pos: [0, 8.96, -3.5],
        rot: [-Math.PI / 2, 0, 0],
        bg: 'hsl(215, 8%, 22%)',
        fg: 'hsl(0, 0%, 95%)',
        lines: ['ON                    KSD08'],
        fontSize: 32,
        pixelWidth: 384,
        pixelHeight: 64,
      })
    },
  )
    .part(
      {
        id: 'sliders',
        label: '8 路独立白色拨动滑块（每路对应 1 位二进制）',
        explodeAxis: [0, 1, 0],
        explodeDistance: 0.64,
      },
      (p) => {
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * pitch
          p.box([1.3, 1.0, 4.0], [x, 8.85, 0], PALETTE.blackEpoxy, 'matte')
          const zToggle = i % 3 === 0 ? -0.9 : 0.9
          p.box([1.15, 1.6, 1.6], [x, 9.4, zToggle], PALETTE.offWhite, 'glossy')
        }
      },
    )
    .part(
      {
        id: 'contacts_pins',
        label: '内部 8 组微型镀金触点与双列 16 引脚',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        for (let i = 0; i < n; i++) {
          const x = (i - (n - 1) / 2) * pitch
          p.box([0.8, 0.5, 4.6], [x, 5.2, 0], PALETTE.gold, 'gold')
          for (const sign of [-1, 1]) {
            p.box([0.55, 3.6, 0.35], [x, 1.8, sign * 3.8], PALETTE.tin, 'metal')
          }
        }
      },
    )
}

/** 7. 钮子开关（拨动/摇头开关）：镀铬圆锥金属拨柄 + 螺纹套筒与六角螺母 + 深棕胶木壳 + 6 脚（匹配照片） */
function buildToggleSwitch(a: ComponentAssembly): void {
  a.part(
    { id: 'chrome_lever', label: '镀铬锥形金属拨柄（摇头操作杆）', explodeAxis: [0, 1, 0.3], explodeDistance: 0.64 },
    (p) => {
      p.cyl(2.0, 1.0, 12.5, [0, 26.8, 1.8], PALETTE.chrome, 'chrome', [0.22, 0, 0], 16)
      p.sphere(2.0, [0, 32.9, 3.2], PALETTE.chrome, 'chrome', [1, 0.9, 1], 14, 8)
    },
  )
    .part(
      {
        id: 'threaded_collar',
        label: '螺纹面板安装套筒、六角螺母与压板',
        explodeAxis: [0, 1, 0],
        explodeDistance: 0.42,
      },
      (p) => {
        p.cylinder(3.8, 7.0, [0, 17.5, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 16)
        p.cylinder(6.2, 2.2, [0, 16.5, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 6)
        p.box([16.5, 1.6, 12.5], [0, 13.8, 0], PALETTE.steel, 'metal')
      },
    )
    .part(
      { id: 'phenolic_body', label: '深棕色胶木（酚醛树脂）绝缘壳体', explodeAxis: [0, 0, -1], explodeDistance: 0.46 },
      (p) => {
        p.roundedBox([15.5, 9.2, 12.0], 0.8, [0, 8.6, 0], PALETTE.phenolicBrown, 'glossy')
      },
    )
    .part(
      {
        id: 'contacts_lugs',
        label: '内部跷跷板动触桥与双排 6 脚黄铜焊片',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        p.box([9.2, 1.4, 6.2], [0, 8.2, 0], PALETTE.brass, 'brass')
        for (const x of [-4.8, 0, 4.8]) {
          for (const z of [-2.8, 2.8]) {
            p.box([1.8, 4.2, 0.55], [x, 2.1, z], PALETTE.brass, 'brass')
          }
        }
      },
    )
}

/** 8. 波段开关（多档旋转选择开关）：黄铜螺纹轴 + 滚花金属转轴 + 双层圆形酚醛定片 + 12 径向银焊耳（匹配照片） */
function buildRotarySwitch(a: ComponentAssembly): void {
  a.part(
    { id: 'shaft_bushing', label: '金属定位转轴、黄铜螺纹套与安装板', explodeAxis: [0, 1, 0], explodeDistance: 0.62 },
    (p) => {
      p.cylinder(3.0, 13.0, [0, 29.0, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 16)
      p.cylinder(4.8, 6.0, [0, 20.5, 0], PALETTE.brass, 'brass', [0, 0, 0], 16)
      p.cylinder(7.0, 2.2, [0, 19.6, 0], PALETTE.brass, 'brass', [0, 0, 0], 6)
      p.cylinder(11.5, 2.2, [0, 16.5, 0], PALETTE.ceramicCream, 'matte', [0, 0, 0], 20)
    },
  )
    .part(
      {
        id: 'detent_rotor',
        label: '星轮分档棘轮机构与旋转导电转子片',
        explodeAxis: [0, 0.35, 1],
        explodeDistance: 0.48,
      },
      (p) => {
        p.cylinder(4.6, 12.0, [0, 9.2, 0], PALETTE.brass, 'brass', [0, 0, 0], 14)
        for (const y of [11.5, 5.5]) {
          p.box([15.0, 0.8, 3.2], [0, y, 0], PALETTE.gold, 'gold')
        }
      },
    )
    .part(
      {
        id: 'contact_wafers',
        label: '双层圆形蓝色/棕色绝缘触点定片与拉杆',
        explodeAxis: [0, -0.35, -0.9],
        explodeDistance: 0.46,
      },
      (p) => {
        p.cylinder(12.2, 2.0, [0, 11.5, 0], PALETTE.blueCap, 'matte', [0, 0, 0], 22)
        p.cylinder(12.2, 2.0, [0, 5.5, 0], PALETTE.blueCap, 'matte', [0, 0, 0], 22)
        for (const x of [-10.0, 10.0]) {
          p.cylinder(0.95, 15.0, [x, 9.8, 0], PALETTE.steel, 'metal', [0, 0, 0], 8)
        }
      },
    )
    .part(
      { id: 'radial_lugs', label: '圆周 12 档径向银镀层接线焊耳', explodeAxis: [0, -1, 0], explodeDistance: 0.5 },
      (p) => {
        for (const y of [11.5, 5.5]) {
          for (let i = 0; i < 12; i++) {
            const ang = (i / 12) * Math.PI * 2
            const x = Math.cos(ang) * 13.6
            const z = Math.sin(ang) * 13.6
            p.box([3.2, 0.7, 1.4], [x, y, z], PALETTE.tin, 'metal', [0, -ang, 0])
          }
        }
        // Stand-off bottom legs
        for (const x of [-10.0, 10.0]) {
          p.cylinder(0.95, 2.5, [x, 1.25, 0], PALETTE.steel, 'metal', [0, 0, 0], 8)
        }
      },
    )
}

/** 9. 熔断器（玻璃管保险丝）：透明圆玻璃管 + 内部细金属熔丝 + 两端镀镍亮银金属帽（匹配照片） */
function buildFuse(a: ComponentAssembly): void {
  const y = 3.2
  a.part(
    { id: 'glass_tube', label: '透明硼硅耐热玻璃圆管（5×20 mm）', explodeAxis: [0, 1, 0], explodeDistance: 0.54 },
    (p) => {
      p.cylinder(2.55, 11.4, [0, y, 0], PALETTE.clearGlass, 'glassClear', [0, 0, Math.PI / 2], 20)
    },
  )
    .part(
      { id: 'fuse_wire', label: '内部低熔点合金过流熔断细丝', explodeAxis: [0, 0.25, 1], explodeDistance: 0.44 },
      (p) => {
        p.rod([-6.2, y, 0], [6.2, y, 0], 0.16, PALETTE.copperBright, 'copper', 8)
      },
    )
    .part({ id: 'cap_left', label: '左端镀镍黄铜导电金属帽', explodeAxis: [-1, 0, 0], explodeDistance: 0.5 }, (p) => {
      p.cylinder(2.68, 4.8, [-7.6, y, 0], PALETTE.chrome, 'chrome', [0, 0, Math.PI / 2], 20)
    })
    .part(
      { id: 'cap_right', label: '右端镀镍黄铜导电金属帽（标称电流）', explodeAxis: [1, 0, 0], explodeDistance: 0.5 },
      (p) => {
        p.cylinder(2.68, 4.8, [7.6, y, 0], PALETTE.chrome, 'chrome', [0, 0, Math.PI / 2], 20)
      },
    )
}

/** 10. 自恢复保险丝（PPTC）：亮橙红色扁圆浸渍包封（PolySwitch 照片）+ 内部导电高分子芯片 + 弯折双脚 */
function buildPtcFuse(a: ComponentAssembly): void {
  const cy = 14.0
  a.part(
    {
      id: 'red_orange_coat',
      label: '橙红色阻燃环氧树脂包封层（PPTC）',
      explodeAxis: [0, 0.9, 0.45],
      explodeDistance: 0.52,
    },
    (p) => {
      p.cylinder(5.6, 2.8, [0, cy, 0], PALETTE.redCap, 'glossy', [Math.PI / 2, 0, 0], 20)
      p.label({
        widthMm: 7.4,
        heightMm: 4.4,
        pos: [0, cy, 1.48],
        bg: 'hsl(6, 70%, 44%)',
        fg: 'hsl(215, 10%, 14%)',
        lines: ['RXEF050', '60V  0.5A'],
        fontSize: 32,
        pixelWidth: 160,
        pixelHeight: 96,
      })
    },
  )
    .part(
      { id: 'pptc_core', label: '高分子聚合物+炭黑导电复合材料芯', explodeAxis: [0, 0.25, -1], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(4.5, 1.5, [0, cy, 0], PALETTE.blackEpoxy, 'matte', [Math.PI / 2, 0, 0], 18)
        p.cylinder(4.2, 0.2, [0, cy, 0.85], PALETTE.copper, 'copper', [Math.PI / 2, 0, 0], 16)
        p.cylinder(4.2, 0.2, [0, cy, -0.85], PALETTE.copper, 'copper', [Math.PI / 2, 0, 0], 16)
      },
    )
    .part({ id: 'kinked_leads', label: '径向成型镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.48 }, (p) => {
      p.tube(
        [
          [-2.0, cy - 5.2, 0],
          [-2.6, 5.2, 0],
          [-2.6, 0, 0],
        ],
        0.34,
        PALETTE.tin,
        'metal',
        8,
        7,
      )
      p.tube(
        [
          [2.0, cy - 5.2, 0],
          [2.6, 5.2, 0],
          [2.6, 0, 0],
        ],
        0.34,
        PALETTE.tin,
        'metal',
        8,
        7,
      )
    })
}

export const SWITCH_RELAY_BUILDERS: Record<string, ComponentBuilderFn> = {
  'cmp-em-relay': buildEmRelay,
  relay: buildEmRelay,
  'cmp-solid-state-relay': buildSolidStateRelay,
  'cmp-reed-switch': buildReedSwitch,
  'cmp-tact-switch': buildTactSwitch,
  'cmp-latching-switch': buildLatchingSwitch,
  'cmp-dip-switch': buildDipSwitch,
  'cmp-toggle-switch': buildToggleSwitch,
  'toggle-switch': buildToggleSwitch,
  'cmp-rotary-switch': buildRotarySwitch,
  'cmp-fuse': buildFuse,
  'cmp-ptc-fuse': buildPtcFuse,
}
