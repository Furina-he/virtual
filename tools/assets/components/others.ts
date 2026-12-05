import { type ComponentAssembly, type ComponentBuilderFn, PALETTE } from './primitives.ts'

/** 1. 石英晶体谐振器：HC-49S 低矮椭圆银金属密封外壳（16.000 MHz 样品丝印）+ 内部 AT 切石英晶片 + 双引脚（匹配照片） */
function buildQuartzCrystal(a: ComponentAssembly): void {
  a.part(
    {
      id: 'metal_can',
      label: 'HC-49S 真空密封金属屏蔽壳（16.000 MHz 样品）',
      explodeAxis: [0, 1, 0],
      explodeDistance: 0.6,
    },
    (p) => {
      p.roundedBox([10.4, 3.6, 4.4], 2.1, [0, 10.6, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 4)
      p.label({
        widthMm: 7.4,
        heightMm: 2.6,
        pos: [0, 12.48, 0],
        rot: [-Math.PI / 2, 0, 0],
        bg: 'hsl(210, 8%, 84%)',
        fg: 'hsl(215, 10%, 16%)',
        lines: ['16.000'],
        fontSize: 44,
        pixelWidth: 192,
        pixelHeight: 72,
      })
    },
  )
    .part(
      { id: 'quartz_wafer', label: 'AT 切石英压电晶片与镀银振动电极', explodeAxis: [0, 0.3, 1], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(1.5, 0.32, [0, 10.4, 0], PALETTE.clearGlass, 'glassClear', [0, 0, 0], 14)
        p.cylinder(1.0, 0.4, [0, 10.4, 0], PALETTE.gold, 'gold', [0, 0, 0], 12)
      },
    )
    .part(
      { id: 'base_pins', label: '金属凸缘密封底座与双直插引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.roundedBox([11.4, 0.9, 5.0], 2.4, [0, 8.4, 0], PALETTE.aluminum, 'chrome', [0, 0, 0], 4)
        p.rod([-2.44, 0, 0], [-2.44, 8.2, 0], 0.24, PALETTE.tin, 'metal', 8)
        p.rod([2.44, 0, 0], [2.44, 8.2, 0], 0.24, PALETTE.tin, 'metal', 8)
      },
    )
}

/** 2. 陶瓷谐振器：米黄色三脚浸渍方枕体（ZTT 4.00MG 印字，内置负载电容 + 3 脚，匹配照片） */
function buildCeramicResonator(a: ComponentAssembly): void {
  const cy = 9.4
  a.part(
    {
      id: 'epoxy_shell',
      label: '米黄色环氧浸渍外壳（ZTT 4.00MG）',
      explodeAxis: [0, 0.9, 0.45],
      explodeDistance: 0.52,
    },
    (p) => {
      p.roundedBox([9.2, 7.2, 3.8], 1.4, [0, cy, 0], PALETTE.tanResistor, 'glossy')
      p.label({
        widthMm: 6.8,
        heightMm: 4.4,
        pos: [0, cy, 1.98],
        bg: 'hsl(38, 42%, 68%)',
        fg: 'hsl(215, 10%, 15%)',
        lines: ['ZTT', '4.00MG'],
        fontSize: 38,
        pixelWidth: 160,
        pixelHeight: 96,
      })
    },
  )
    .part(
      { id: 'pzt_wafer', label: 'PZT 压电陶瓷谐振片与内置负载电容', explodeAxis: [0, 0.2, -1], explodeDistance: 0.44 },
      (p) => {
        p.box([6.2, 4.4, 1.0], [0, cy, 0], PALETTE.ceramicCream, 'ceramic')
        p.box([4.2, 3.0, 1.2], [0, cy, 0], PALETTE.tin, 'metal')
      },
    )
    .part(
      {
        id: 'three_pins',
        label: '三脚引脚（两侧谐振端 + 中间接地端）',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        for (const x of [-2.54, 0, 2.54]) {
          p.rod([x, 0, 0], [x, cy - 3.2, 0], 0.28, PALETTE.tin, 'metal', 8)
        }
      },
    )
}

/** 3. 直流电机（有刷永磁电机）：经典 Mabuchi FA-130 扁身圆顶镀锌钢壳 + 前端输出轴 + 转子铜绕组 + 后端塑盖双铜耳（匹配照片） */
function buildDcMotor(a: ComponentAssembly): void {
  const cy = 7.6
  a.part(
    { id: 'front_shaft', label: '前轴承凸台与钢质输出转轴', explodeAxis: [0, 0, 1], explodeDistance: 0.62 },
    (p) => {
      p.cylinder(3.2, 2.2, [0, cy, 13.5], PALETTE.aluminum, 'metal', [Math.PI / 2, 0, 0], 14)
      p.cylinder(1.0, 9.5, [0, cy, 19.2], PALETTE.chrome, 'chrome', [Math.PI / 2, 0, 0], 12)
    },
  )
    .part(
      { id: 'stator_can', label: '130 扁身镀锌钢定子机壳与弧形永磁极', explodeAxis: [0, 1, 0], explodeDistance: 0.52 },
      (p) => {
        // Flat-sided stadium cross section of Mabuchi 130 motor
        const pts: [number, number][] = []
        for (let i = 0; i <= 8; i++) {
          const ang = -Math.PI / 3 + (i / 8) * ((Math.PI * 2) / 3)
          pts.push([Math.cos(ang) * 10.0, Math.sin(ang) * 7.6])
        }
        for (let i = 0; i <= 8; i++) {
          const ang = (Math.PI * 2) / 3 + (i / 8) * ((Math.PI * 2) / 3)
          pts.push([Math.cos(ang) * 10.0, Math.sin(ang) * 7.6])
        }
        p.extrude(pts, 25.0, [0, cy, 0], PALETTE.aluminum, 'metal')
      },
    )
    .part(
      {
        id: 'rotor_armature',
        label: '三极硅钢转子电枢、铜绕组与换向器',
        explodeAxis: [0, 0.2, 0.3],
        explodeDistance: 0.22,
      },
      (p) => {
        p.cylinder(5.8, 15.0, [0, cy, 1.0], PALETTE.copper, 'copper', [Math.PI / 2, 0, 0], 14)
        p.cylinder(2.6, 3.5, [0, cy, -8.5], PALETTE.brass, 'brass', [Math.PI / 2, 0, 0], 12)
      },
    )
    .part(
      { id: 'rear_cap', label: '后端绝缘电刷盖与直流正负黄铜焊耳', explodeAxis: [0, 0, -1], explodeDistance: 0.56 },
      (p) => {
        p.roundedBox([18.4, 14.2, 4.2], 2.2, [0, cy, -13.6], PALETTE.offWhite, 'matte')
        for (const x of [-5.2, 5.2]) {
          p.box([1.8, 4.2, 0.6], [x, cy, -16.8], PALETTE.brass, 'brass')
        }
      },
    )
}

/** 4. 伺服电机（配测速/舵机）：半透明蓝色 SG90 微型舵机 + 两侧安装耳 + 白色舵臂 + 内部减速齿轮 + 橙红棕三色排线（匹配照片） */
function buildServoMotor(a: ComponentAssembly): void {
  a.part(
    { id: 'servo_horn', label: '白色单臂尼龙输出舵臂与固定螺钉', explodeAxis: [0, 1, 0], explodeDistance: 0.72 },
    (p) => {
      p.cylinder(3.6, 3.2, [5.6, 26.8, 0], PALETTE.offWhite, 'glossy', [0, 0, 0], 14)
      p.roundedBox([16.5, 1.8, 4.2], 1.8, [12.0, 27.6, 0], PALETTE.offWhite, 'glossy')
      p.cylinder(1.2, 0.6, [5.6, 28.6, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 10)
    },
  )
    .part(
      {
        id: 'blue_shell',
        label: '半透明蓝色 SG90 舵机壳体与两侧安装耳',
        explodeAxis: [0, 0.35, 0.92],
        explodeDistance: 0.5,
      },
      (p) => {
        p.roundedBox([22.5, 22.5, 12.2], 0.8, [0, 11.4, 0], PALETTE.skyBlueCap, 'resinTranslucent')
        p.box([32.0, 2.2, 12.0], [0, 16.5, 0], PALETTE.skyBlueCap, 'resinTranslucent')
        p.cylinder(5.8, 3.8, [5.6, 23.6, 0], PALETTE.skyBlueCap, 'resinTranslucent', [0, 0, 0], 16)
        p.label({
          widthMm: 16.0,
          heightMm: 9.0,
          pos: [0, 9.6, 6.22],
          opaqueBg: true,
          bg: 'hsl(212, 68%, 42%)',
          fg: 'hsl(0, 0%, 96%)',
          lines: ['Micro Servo', 'SG90  9g'],
          fontSize: 28,
          pixelWidth: 192,
          pixelHeight: 112,
        })
      },
    )
    .part(
      {
        id: 'gears_motor',
        label: '内部微型直流电机、多级减速齿轮组与电位器',
        explodeAxis: [0, 0.3, -1],
        explodeDistance: 0.46,
      },
      (p) => {
        p.cylinder(4.8, 12.0, [-5.2, 8.6, 0], PALETTE.aluminum, 'metal', [0, 0, 0], 14)
        p.cylinder(4.2, 2.2, [5.6, 21.0, 0], PALETTE.offWhite, 'matte', [0, 0, 0], 14)
        p.cylinder(3.2, 2.2, [0.5, 19.2, 0], PALETTE.offWhite, 'matte', [0, 0, 0], 12)
        p.box([19.0, 1.4, 10.2], [0, 2.4, 0], PALETTE.pcbGreen, 'pcb')
      },
    )
    .part(
      {
        id: 'pwm_cable',
        label: '橙（PWM）/ 红（+5 V）/ 棕（GND）三线排线与插头',
        explodeAxis: [-1, -0.3, 0],
        explodeDistance: 0.5,
      },
      (p) => {
        const specs: [number, string][] = [
          [-1.1, PALETTE.wireOrange],
          [0, PALETTE.wireRed],
          [1.1, PALETTE.wireBrown],
        ]
        for (const [z, col] of specs) {
          p.tube(
            [
              [-11.2, 4.5, z],
              [-19.0, 4.2, z],
              [-26.0, 2.4, z],
            ],
            0.55,
            col,
            'matte',
            10,
            6,
          )
        }
        p.box([7.0, 2.8, 7.6], [-29.0, 2.4, 0], PALETTE.blackEpoxy, 'matte')
      },
    )
}

/** 5. 电池及电池座：乳白色半透明 2×AA 双槽电池盒 + 中间分隔筋 + 正极片与负极螺旋弹簧（匹配照片） */
function buildBatteryHolder(a: ComponentAssembly): void {
  a.part(
    {
      id: 'holder_box',
      label: '乳白色半透明 2×AA 绝缘塑料电池盒体',
      explodeAxis: [0, -0.4, -0.9],
      explodeDistance: 0.46,
    },
    (p) => {
      // Base + outer walls + center divider
      p.roundedBox([31.5, 2.0, 56.0], 0.8, [0, 1.0, 0], PALETTE.offWhite, 'resinTranslucent')
      p.box([1.8, 14.0, 56.0], [-14.8, 8.0, 0], PALETTE.offWhite, 'resinTranslucent')
      p.box([1.8, 14.0, 56.0], [14.8, 8.0, 0], PALETTE.offWhite, 'resinTranslucent')
      p.box([1.6, 13.5, 52.0], [0, 7.8, 0], PALETTE.offWhite, 'resinTranslucent')
      p.box([31.5, 14.0, 2.0], [0, 8.0, -27.0], PALETTE.offWhite, 'resinTranslucent')
      p.box([31.5, 14.0, 2.0], [0, 8.0, 27.0], PALETTE.offWhite, 'resinTranslucent')
    },
  )
    .part(
      { id: 'neg_springs', label: '负极（−）镀镍锥形弹性接触弹簧', explodeAxis: [0, 0.8, 0.5], explodeDistance: 0.54 },
      (p) => {
        // Slot left negative at +Z, slot right negative at -Z (series connection)
        p.helix({
          centerMm: [-7.4, 7.8, 22.8],
          axis: 'z',
          coilRMm: 3.4,
          wireRMm: 0.42,
          turns: 4,
          pitchMm: 1.5,
          color: PALETTE.chrome,
          finish: 'chrome',
          ptsPerTurn: 10,
          radialSegs: 6,
        })
        p.helix({
          centerMm: [7.4, 7.8, -22.8],
          axis: 'z',
          coilRMm: 3.4,
          wireRMm: 0.42,
          turns: 4,
          pitchMm: 1.5,
          color: PALETTE.chrome,
          finish: 'chrome',
          ptsPerTurn: 10,
          radialSegs: 6,
        })
      },
    )
    .part(
      {
        id: 'pos_contacts',
        label: '正极（+）冲压接触极片与串联过桥片',
        explodeAxis: [0, 0.8, -0.5],
        explodeDistance: 0.52,
      },
      (p) => {
        p.box([8.4, 9.2, 0.9], [-7.4, 7.8, -25.4], PALETTE.chrome, 'chrome')
        p.box([8.4, 9.2, 0.9], [7.4, 7.8, 25.4], PALETTE.chrome, 'chrome')
        p.box([16.0, 2.2, 0.8], [0, 7.8, -25.6], PALETTE.chrome, 'chrome')
      },
    )
    .part(
      { id: 'output_leads', label: '红（+3 V）/ 黑（−）电源引出导线', explodeAxis: [0, 0.3, 1], explodeDistance: 0.5 },
      (p) => {
        p.tube(
          [
            [7.4, 7.0, 27.6],
            [7.4, 4.0, 35.0],
            [4.5, 2.0, 42.0],
          ],
          0.75,
          PALETTE.wireRed,
          'matte',
          8,
          6,
        )
        p.tube(
          [
            [-7.4, 7.0, 27.6],
            [-7.4, 4.0, 35.0],
            [-4.5, 2.0, 42.0],
          ],
          0.75,
          PALETTE.wireBlack,
          'matte',
          8,
          6,
        )
      },
    )
}

/** 6. 白炽灯泡：透明梨形玻壳（真实壁厚）+ 内部玻璃芯柱 + 导丝支架 + 螺旋钨丝 + E27 螺纹铜灯头 + 黑玻璃绝缘底与焊锡触点 */
function buildIncandescentLamp(a: ComponentAssembly): void {
  a.part(
    { id: 'glass_bulb', label: '高透光梨形真空/充氩玻璃泡壳', explodeAxis: [0, 1, 0], explodeDistance: 0.62 },
    (p) => {
      p.lathe(
        [
          [0.05, 106.0],
          [9.0, 104.8],
          [17.5, 100.5],
          [24.5, 93.5],
          [29.0, 84.0],
          [30.0, 74.0],
          [27.5, 62.0],
          [21.5, 50.0],
          [15.5, 38.0],
          [13.4, 27.0],
          [12.4, 27.0],
          [14.5, 37.5],
          [20.4, 49.5],
          [26.2, 61.5],
          [28.6, 74.0],
          [27.6, 83.2],
          [23.2, 92.2],
          [16.4, 99.0],
          [8.4, 103.3],
          [0.05, 104.5],
        ],
        [0, 0, 0],
        PALETTE.clearGlass,
        'glassClear',
        [0, 0, 0],
        22,
      )
    },
  )
    .part(
      {
        id: 'filament_leads',
        label: '双螺旋钨丝与钼丝支撑导丝架',
        explodeAxis: [0, 0.55, 0.85],
        explodeDistance: 0.48,
      },
      (p) => {
        p.tube(
          [
            [-2.0, 27.0, 0],
            [-2.2, 62.0, 0],
            [-8.8, 80.0, 0],
          ],
          0.48,
          PALETTE.steel,
          'metal',
          8,
          6,
        )
        p.tube(
          [
            [2.0, 27.0, 0],
            [2.2, 62.0, 0],
            [8.8, 80.0, 0],
          ],
          0.48,
          PALETTE.steel,
          'metal',
          8,
          6,
        )
        const filPts: [number, number, number][] = []
        for (let i = 0; i <= 24; i++) {
          const u = i / 24
          const x = -8.8 + u * 17.6
          const arch = Math.sin(u * Math.PI) * 5.2
          const ang = i * Math.PI * 0.85
          filPts.push([x, 80.0 + arch + Math.cos(ang) * 0.9, Math.sin(ang) * 0.9])
        }
        p.tube(filPts, 0.35, PALETTE.tungsten, 'metal', 28, 6)
      },
    )
    .part(
      { id: 'glass_stem', label: '内部玻璃芯柱与排气管封口', explodeAxis: [0, 0.2, -1], explodeDistance: 0.44 },
      (p) => {
        p.lathe(
          [
            [0.05, 65.0],
            [3.6, 65.0],
            [3.8, 60.0],
            [2.2, 52.0],
            [2.6, 38.0],
            [6.0, 30.0],
            [9.5, 27.0],
            [0.05, 27.0],
          ],
          [0, 0, 0],
          PALETTE.clearGlass,
          'glassTinted',
          [0, 0, 0],
          16,
        )
      },
    )
    .part(
      { id: 'e27_screw', label: 'E27 螺纹金属灯头（零线外壳极）', explodeAxis: [0, -0.75, 0], explodeDistance: 0.44 },
      (p) => {
        p.lathe(
          [
            [0.05, 27.0],
            [13.4, 27.0],
            [13.6, 24.5],
            [12.4, 23.0],
            [13.6, 21.5],
            [12.4, 20.0],
            [13.6, 18.5],
            [12.4, 17.0],
            [13.6, 15.5],
            [12.4, 14.0],
            [13.6, 12.5],
            [12.4, 11.0],
            [13.1, 9.5],
            [11.4, 7.6],
            [0.05, 7.6],
          ],
          [0, 0, 0],
          PALETTE.brass,
          'brass',
          [0, 0, 0],
          22,
        )
      },
    )
    .part(
      {
        id: 'bottom_contact',
        label: '黑色玻璃绝缘底与中心焊锡触点（火线极）',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.6,
      },
      (p) => {
        p.lathe(
          [
            [0.05, 7.6],
            [11.2, 7.6],
            [8.2, 4.0],
            [4.6, 2.0],
            [0.05, 2.0],
          ],
          [0, 0, 0],
          PALETTE.blackEpoxy,
          'glossy',
          [0, 0, 0],
          18,
        )
        p.lathe(
          [
            [0.05, 2.2],
            [4.6, 2.2],
            [3.6, 0.8],
            [2.0, 0.0],
            [0.05, 0.0],
          ],
          [0, 0, 0],
          PALETTE.tin,
          'metal',
          [0, 0, 0],
          16,
        )
      },
    )
}

/** 7. 日光灯管（荧光灯管）：细长乳白磨砂荧光玻璃管 + 内部两端钨丝阴极 + 铝端帽与双针 G13 灯脚（匹配照片） */
function buildFluorescentTube(a: ComponentAssembly): void {
  const cy = 6.8
  a.part(
    {
      id: 'phosphor_tube',
      label: '乳白内涂三基色荧光粉低气压汞蒸气玻璃管',
      explodeAxis: [0, 1, 0],
      explodeDistance: 0.56,
    },
    (p) => {
      p.cylinder(6.5, 130.0, [0, cy, 0], PALETTE.offWhite, 'resinTranslucent', [0, 0, Math.PI / 2], 20)
    },
  )
    .part(
      {
        id: 'filaments',
        label: '管内两端热电子发射钨丝阴极（预热启辉）',
        explodeAxis: [0, 0.2, 1],
        explodeDistance: 0.44,
      },
      (p) => {
        for (const sx of [-1, 1]) {
          p.rod([sx * 62.0, cy, -2.0], [sx * 55.0, cy, -2.0], 0.35, PALETTE.steel, 'metal', 6)
          p.rod([sx * 62.0, cy, 2.0], [sx * 55.0, cy, 2.0], 0.35, PALETTE.steel, 'metal', 6)
          p.helix({
            centerMm: [sx * 55.0, cy, 0],
            axis: 'z',
            coilRMm: 0.7,
            wireRMm: 0.18,
            turns: 5,
            pitchMm: 0.8,
            color: PALETTE.tungsten,
            finish: 'metal',
            ptsPerTurn: 8,
            radialSegs: 5,
          })
        }
      },
    )
    .part(
      { id: 'cap_left', label: '左端铝质灯头帽与 G13 双铜灯脚', explodeAxis: [-1, 0, 0], explodeDistance: 0.52 },
      (p) => {
        p.cylinder(6.7, 8.2, [-69.0, cy, 0], PALETTE.aluminum, 'chrome', [0, 0, Math.PI / 2], 20)
        p.cylinder(1.15, 7.2, [-76.5, cy, -3.2], PALETTE.brass, 'brass', [0, 0, Math.PI / 2], 10)
        p.cylinder(1.15, 7.2, [-76.5, cy, 3.2], PALETTE.brass, 'brass', [0, 0, Math.PI / 2], 10)
      },
    )
    .part(
      { id: 'cap_right', label: '右端铝质灯头帽与 G13 双铜灯脚', explodeAxis: [1, 0, 0], explodeDistance: 0.52 },
      (p) => {
        p.cylinder(6.7, 8.2, [69.0, cy, 0], PALETTE.aluminum, 'chrome', [0, 0, Math.PI / 2], 20)
        p.cylinder(1.15, 7.2, [76.5, cy, -3.2], PALETTE.brass, 'brass', [0, 0, Math.PI / 2], 10)
        p.cylinder(1.15, 7.2, [76.5, cy, 3.2], PALETTE.brass, 'brass', [0, 0, Math.PI / 2], 10)
      },
    )
}

/** 8. 启辉器（辉光启动开关）：浅灰半透明圆柱塑壳（S10 印字）+ 内部玻璃氖泡与 U 形双金属片 + 抗干扰电容 + 双卡口粗铜脚 */
function buildFluorescentStarter(a: ComponentAssembly): void {
  a.part(
    { id: 'starter_can', label: '圆柱形防爆绝缘外壳（S10 4-65W）', explodeAxis: [0, 1, 0], explodeDistance: 0.62 },
    (p) => {
      p.cylinder(10.5, 29.0, [0, 21.0, 0], PALETTE.lightGray, 'resinTranslucent', [0, 0, 0], 22)
      p.dome(10.5, [0, 35.5, 0], PALETTE.lightGray, 'resinTranslucent', [0, 0, 0], 22, 8)
      p.label({
        widthMm: 13.0,
        heightMm: 12.0,
        pos: [0, 22.0, 10.6],
        bg: 'hsl(210, 10%, 78%)',
        fg: 'hsl(215, 10%, 16%)',
        lines: ['STARTER', 'S10  4-65W', '220V~'],
        fontSize: 30,
        pixelWidth: 192,
        pixelHeight: 160,
      })
    },
  )
    .part(
      {
        id: 'glow_bulb',
        label: '内部充氖玻璃辉光管与 U 形双金属动电极',
        explodeAxis: [0, 0.4, 0.9],
        explodeDistance: 0.5,
      },
      (p) => {
        p.cylinder(4.8, 16.0, [-1.5, 21.5, 0], PALETTE.clearGlass, 'glassClear', [0, 0, 0], 16)
        p.dome(4.8, [-1.5, 29.5, 0], PALETTE.clearGlass, 'glassClear', [0, 0, 0], 16, 6)
        // Fixed electrode + U-shaped bimetallic strip inside
        p.rod([-3.0, 13.0, 0], [-3.0, 25.5, 0], 0.45, PALETTE.steel, 'metal', 8)
        p.tube(
          [
            [0.0, 13.0, 0],
            [0.2, 24.5, 0],
            [-1.4, 26.5, 0],
            [-2.2, 22.0, 0],
          ],
          0.42,
          PALETTE.copperBright,
          'copper',
          12,
          6,
        )
      },
    )
    .part(
      {
        id: 'suppression_cap',
        label: '并联纸介抗无线电干扰电容（约 0.005 μF）',
        explodeAxis: [1, 0.2, 0],
        explodeDistance: 0.52,
      },
      (p) => {
        p.cylinder(2.6, 13.0, [5.6, 18.0, 0], PALETTE.tapeYellow, 'glossy', [0, 0, 0], 14)
      },
    )
    .part(
      { id: 'bayonet_pins', label: '绝缘底盘与双卡口旋锁金属插脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.cylinder(10.2, 2.2, [0, 6.2, 0], PALETTE.charcoal, 'matte', [0, 0, 0], 20)
        for (const x of [-6.0, 6.0]) {
          p.cylinder(1.5, 5.2, [x, 3.0, 0], PALETTE.aluminum, 'chrome', [0, 0, 0], 12)
          p.cylinder(2.3, 1.4, [x, 0.7, 0], PALETTE.aluminum, 'chrome', [0, 0, 0], 12)
        }
      },
    )
}

/** DIP-8 / DIP-14 / DIP-16 集成电路母版（供 38 款 IC 与基础契约复用） */
function buildDip(a: ComponentAssembly, pairs: 4 | 7 | 8): void {
  const pitch = 2.54
  const bodyLen = pairs * pitch + 0.8
  a.part(
    {
      id: 'ic_package',
      label: '黑色环氧塑封外壳（含半圆缺口与 1 脚标识）',
      explodeAxis: [0, 1, 0],
      explodeDistance: 0.52,
    },
    (p) => {
      p.roundedBox([bodyLen, 3.4, 6.6], 0.45, [0, 4.6, 0], PALETTE.blackEpoxy, 'matte')
      p.cylinder(0.6, 0.14, [-bodyLen / 2 + 1.8, 6.32, 2.0], PALETTE.offWhite, 'matte', [0, 0, 0], 10)
      p.cylinder(1.0, 0.4, [-bodyLen / 2 + 0.2, 6.22, 0], PALETTE.charcoal, 'matte', [0, 0, 0], 10)
    },
  )
    .part(
      {
        id: 'silicon_die',
        label: '内部硅晶圆集成电路芯片与金丝引线架',
        explodeAxis: [0, 0.25, 0],
        explodeDistance: 0.16,
      },
      (p) => {
        p.box([bodyLen * 0.36, 0.65, 2.6], [0, 4.5, 0], PALETTE.gold, 'gold')
      },
    )
    .part(
      {
        id: 'dip_pins',
        label: `双列直插 ${pairs * 2} 脚金属引线框（2.54 mm 脚距）`,
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        for (let i = 0; i < pairs; i++) {
          const x = (i - (pairs - 1) / 2) * pitch
          for (const sign of [-1, 1]) {
            p.box([0.55, 2.4, 0.35], [x, 1.2, sign * 4.4], PALETTE.tin, 'metal')
            p.box([0.65, 1.6, 1.7], [x, 3.2, sign * 3.7], PALETTE.tin, 'metal')
          }
        }
      },
    )
}

/** TO-220 通用稳压器母版（供 7805/7812/7905/7912/LM317 复用） */
function buildTo220Generic(a: ComponentAssembly): void {
  a.part(
    { id: 'heatsink_tab', label: 'TO-220 金属散热背板与安装孔', explodeAxis: [0, 0.4, -0.92], explodeDistance: 0.52 },
    (p) => {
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
        const a0 = (i / 12) * Math.PI * 2
        hole.push([Math.cos(a0) * 1.85, 2.9 + Math.sin(a0) * 1.85])
      }
      p.extrude(outer, 1.3, [0, 21.0, -1.6], PALETTE.aluminum, 'chrome', [0, 0, 0], [hole])
    },
  )
    .part({ id: 'epoxy_body', label: 'TO-220 环氧塑封主体', explodeAxis: [0, 0.2, 1], explodeDistance: 0.48 }, (p) => {
      p.roundedBox([10.2, 9.2, 4.4], 0.3, [0, 14.8, 0.2], PALETTE.blackEpoxy, 'matte')
    })
    .part(
      { id: 'power_die', label: '内部线性稳压/功率半导体晶圆芯片', explodeAxis: [0, 0.65, 0.2], explodeDistance: 0.3 },
      (p) => {
        p.box([4.4, 4.4, 0.55], [0, 14.8, -0.35], PALETTE.gold, 'gold')
      },
    )
    .part(
      {
        id: 'pins',
        label: '三根大电流金属引脚（1 / 2 / 3 脚，各型号脚位定义见下方引脚说明）',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        for (const x of [-2.54, 0, 2.54]) {
          p.box([1.15, 2.6, 0.58], [x, 9.0, 0], PALETTE.tin, 'metal')
          p.box([0.82, 8.2, 0.5], [x, 4.1, 0], PALETTE.tin, 'metal')
        }
      },
    )
}

/** 4 mm 安全香蕉插座（基础契约资产） */
function buildBananaJack(a: ComponentAssembly): void {
  a.part({ id: 'insulator', label: '红色阻燃安全护套绝缘外壳', explodeAxis: [0, 0, 1], explodeDistance: 0.48 }, (p) => {
    p.lathe(
      [
        [2.0, 0],
        [2.0, 8.0],
        [4.9, 8.0],
        [5.5, 7.0],
        [5.5, 0],
        [2.0, 0],
      ],
      [0, 5.5, 4.0],
      PALETTE.wireRed,
      'glossy',
      [Math.PI / 2, 0, 0],
      18,
    )
  }).part(
    { id: 'metal_barrel', label: '4 mm 黄铜导电插孔与背端螺纹螺柱', explodeAxis: [0, 0, -1], explodeDistance: 0.48 },
    (p) => {
      p.cylinder(3.2, 16.0, [0, 5.5, -4.0], PALETTE.brass, 'brass', [Math.PI / 2, 0, 0], 16)
      for (let i = 0; i < 5; i++) {
        p.cylinder(3.6, 0.6, [0, 5.5, -9.0 + i * 1.5], PALETTE.brass, 'brass', [Math.PI / 2, 0, 0], 14)
      }
    },
  )
}

/** 电工工具（4 款程序化工具保留并升级 PBR 质感） */
function buildScrewdriver(a: ComponentAssembly): void {
  a.part({ id: 'handle', label: '红黄双色耐压绝缘防滑手柄', explodeAxis: [0, 0, -1], explodeDistance: 0.46 }, (p) => {
    p.cylinder(13.0, 88.0, [0, 14.5, -50.0], PALETTE.wireRed, 'glossy', [Math.PI / 2, 0, 0], 16)
    p.cylinder(14.5, 11.0, [0, 14.5, -2.0], PALETTE.wireYellow, 'glossy', [Math.PI / 2, 0, 0], 16)
  }).part({ id: 'blade', label: '铬钒钢批杆与一字绝缘刀头', explodeAxis: [0, 0, 1], explodeDistance: 0.46 }, (p) => {
    p.cylinder(2.6, 85.0, [0, 14.5, 44.0], PALETTE.chrome, 'chrome', [Math.PI / 2, 0, 0], 12)
    p.box([6.2, 1.4, 11.0], [0, 14.5, 91.0], PALETTE.steel, 'chrome')
  })
}

function buildSolderingIron(a: ComponentAssembly): void {
  a.part(
    { id: 'handle', label: '蓝色耐热绝缘防滑手柄与尾护套', explodeAxis: [0, 0, -1], explodeDistance: 0.46 },
    (p) => {
      p.cylinder(11.0, 105.0, [0, 12.0, -50.0], PALETTE.blueCap, 'matte', [Math.PI / 2, 0, 0], 16)
      p.cylinder(7.0, 13.0, [0, 12.0, -108.0], PALETTE.blackEpoxy, 'rubber', [Math.PI / 2, 0, 0], 14)
    },
  )
    .part(
      {
        id: 'heater_barrel',
        label: '不锈钢散热护筒与内置陶瓷发热芯',
        explodeAxis: [0, 0.3, 0.4],
        explodeDistance: 0.32,
      },
      (p) => {
        p.cylinder(4.8, 72.0, [0, 12.0, 38.0], PALETTE.chrome, 'chrome', [Math.PI / 2, 0, 0], 16)
      },
    )
    .part({ id: 'tip', label: '紫铜镀铁长寿命马蹄/尖头烙铁头', explodeAxis: [0, 0, 1], explodeDistance: 0.56 }, (p) => {
      p.cyl(0.6, 2.3, 24.0, [0, 12.0, 86.0], PALETTE.tin, 'chrome', [Math.PI / 2, 0, 0], 12)
    })
}

function buildWireStripper(a: ComponentAssembly): void {
  a.part(
    { id: 'handles', label: '防滑绝缘红色双握柄与回位弹簧', explodeAxis: [0, 0, -1], explodeDistance: 0.46 },
    (p) => {
      for (const sign of [-1, 1]) {
        p.roundedBox([12.0, 14.0, 95.0], 3.0, [sign * 16.0, 9.0, -36.0], PALETTE.wireRed, 'rubber', [0, sign * 0.14, 0])
      }
    },
  )
    .part({ id: 'pivot', label: '高碳钢中心铰链销轴', explodeAxis: [0, 1, 0], explodeDistance: 0.42 }, (p) => {
      p.cylinder(5.5, 10.0, [0, 9.0, 16.0], PALETTE.darkSteel, 'metal', [0, 0, 0], 14)
    })
    .part({ id: 'jaws', label: '多线径精密半圆剥线刀口钳头', explodeAxis: [0, 0, 1], explodeDistance: 0.46 }, (p) => {
      for (const sign of [-1, 1]) {
        p.box([9.0, 7.0, 58.0], [sign * 6.0, 9.0, 42.0], PALETTE.steel, 'chrome', [0, -sign * 0.12, 0])
      }
    })
}

function buildTestPencil(a: ComponentAssembly): void {
  a.part({ id: 'barrel', label: '透明黄色绝缘笔身', explodeAxis: [0, 0.35, -0.3], explodeDistance: 0.36 }, (p) => {
    p.cylinder(7.6, 86.0, [0, 9.0, -28.0], PALETTE.amberGlass, 'glassTinted', [Math.PI / 2, 0, 0], 16)
  })
    .part(
      {
        id: 'neon_resistor',
        label: '内部兆欧限流电阻与氖气辉光指示管',
        explodeAxis: [0, 0.85, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        p.cylinder(2.2, 24.0, [0, 9.0, -14.0], PALETTE.tanResistor, 'matte', [Math.PI / 2, 0, 0], 10)
        p.cylinder(2.8, 18.0, [0, 9.0, -40.0], PALETTE.clearGlass, 'glassClear', [Math.PI / 2, 0, 0], 12)
        p.rod([0, 9.0, -46.0], [0, 9.0, -34.0], 0.5, PALETTE.wireOrange, 'copper', 6)
      },
    )
    .part(
      { id: 'tail_clip', label: '尾部手触金属电极帽与口袋笔夹', explodeAxis: [0, 0, -1], explodeDistance: 0.52 },
      (p) => {
        p.cylinder(7.8, 14.0, [0, 9.0, -76.0], PALETTE.chrome, 'chrome', [Math.PI / 2, 0, 0], 16)
        p.box([3.0, 5.0, 46.0], [0, 16.0, -42.0], PALETTE.chrome, 'chrome')
      },
    )
    .part(
      { id: 'probe_tip', label: '黑色绝缘护套与一字测电金属探针', explodeAxis: [0, 0, 1], explodeDistance: 0.52 },
      (p) => {
        p.cylinder(3.5, 42.0, [0, 9.0, 36.0], PALETTE.blackEpoxy, 'matte', [Math.PI / 2, 0, 0], 12)
        p.box([4.2, 1.3, 14.0], [0, 9.0, 63.0], PALETTE.chrome, 'chrome')
      },
    )
}

export const OTHER_BUILDERS: Record<string, ComponentBuilderFn> = {
  'cmp-quartz-crystal': buildQuartzCrystal,
  crystal: buildQuartzCrystal,
  'cmp-ceramic-resonator': buildCeramicResonator,
  'cmp-dc-motor': buildDcMotor,
  motor: buildDcMotor,
  'cmp-servo-motor': buildServoMotor,
  'cmp-battery-holder': buildBatteryHolder,
  'cmp-incandescent-lamp': buildIncandescentLamp,
  'cmp-fluorescent-tube': buildFluorescentTube,
  'cmp-fluorescent-starter': buildFluorescentStarter,
  dip8: (a) => buildDip(a, 4),
  dip14: (a) => buildDip(a, 7),
  dip16: (a) => buildDip(a, 8),
  to220: buildTo220Generic,
  'banana-jack': buildBananaJack,
  screwdriver: buildScrewdriver,
  'soldering-iron': buildSolderingIron,
  'wire-stripper': buildWireStripper,
  'test-pencil': buildTestPencil,
}
