import { type ComponentAssembly, type ComponentBuilderFn, PALETTE } from './primitives.ts'

/** 1. 有源蜂鸣器：浅灰长方带顶部 4 槽发声格栅外壳（KS-3206 照片）+ 内部振荡 PCB + 压电发声片 + 双脚 */
function buildActiveBuzzer(a: ComponentAssembly): void {
  a.part(
    { id: 'slotted_case', label: '浅灰阻燃 ABS 外壳与顶部发声格栅', explodeAxis: [0, 1, 0], explodeDistance: 0.56 },
    (p) => {
      p.roundedBox([16.0, 11.5, 13.0], 0.9, [0, 9.8, 0], PALETTE.lightGray, 'matte')
      // 4 recessed dark acoustic grille slots on top face
      for (let i = 0; i < 4; i++) {
        const z = -3.3 + i * 2.2
        p.box([10.5, 0.5, 1.0], [0, 15.55, z], PALETTE.charcoal, 'matte')
      }
    },
  )
    .part(
      { id: 'piezo_element', label: '压电陶瓷共振片与助声共鸣腔', explodeAxis: [0, 0.35, 0.92], explodeDistance: 0.46 },
      (p) => {
        p.cylinder(5.2, 0.45, [0, 12.2, 0], PALETTE.brass, 'brass', [0, 0, 0], 18)
        p.cylinder(3.8, 0.35, [0, 12.6, 0], PALETTE.offWhite, 'ceramic', [0, 0, 0], 16)
      },
    )
    .part(
      {
        id: 'osc_pcb',
        label: '内置多谐振荡驱动电路板（直流直驱发声）',
        explodeAxis: [0, -0.2, -1],
        explodeDistance: 0.46,
      },
      (p) => {
        p.box([13.2, 1.2, 10.4], [0, 6.4, 0], PALETTE.pcbGreen, 'pcb')
        p.box([2.8, 1.4, 2.2], [-2.5, 7.6, 0], PALETTE.blackEpoxy, 'matte')
        p.cylinder(1.2, 2.0, [3.2, 7.8, 0], PALETTE.blueCap, 'glossy', [0, 0, 0], 10)
      },
    )
    .part(
      { id: 'leads', label: '正（+）/ 负（−）直流供电双引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.rod([-3.8, 0, 0], [-3.8, 4.4, 0], 0.38, PALETTE.tin, 'metal', 8)
        p.rod([3.8, 0, 0], [3.8, 4.4, 0], 0.38, PALETTE.tin, 'metal', 8)
      },
    )
}

/** 2. 无源蜂鸣器：黄铜圆基板 + 白色压电陶瓷晶片 + 表面烧结银电极（匹配裸压电陶瓷片照片） */
function buildPassiveBuzzer(a: ComponentAssembly): void {
  a.part(
    { id: 'silver_electrode', label: '顶面烧结银导电电极层', explodeAxis: [0, 1, 0], explodeDistance: 0.62 },
    (p) => {
      p.cylinder(8.2, 0.16, [0, 1.02, 0], PALETTE.lightGray, 'metal', [0, 0, 0], 24)
    },
  )
    .part(
      { id: 'piezo_ceramic', label: 'PZT 压电陶瓷逆压电效应振片', explodeAxis: [0, 0.55, 0.4], explodeDistance: 0.42 },
      (p) => {
        p.cylinder(9.6, 0.38, [0, 0.72, 0], PALETTE.ceramicCream, 'ceramic', [0, 0, 0], 24)
      },
    )
    .part(
      { id: 'brass_disc', label: '黄铜弹性振动金属基片（公共极）', explodeAxis: [0, -0.8, 0], explodeDistance: 0.44 },
      (p) => {
        p.cylinder(13.5, 0.42, [0, 0.25, 0], PALETTE.brass, 'brass', [0, 0, 0], 26)
      },
    )
}

/** 3. 电动式扬声器（喇叭）：方/圆安装法兰 + 橡胶折环 + 黑色聚丙烯纸盆 + 防尘帽 + 盆架 + 铜音圈 + 永磁铁（匹配照片） */
function buildSpeaker(a: ComponentAssembly): void {
  a.part(
    { id: 'dust_cap_surround', label: '球顶防尘帽与黑色橡胶折环', explodeAxis: [0, 1, 0], explodeDistance: 0.7 },
    (p) => {
      p.torus(16.2, 1.8, [0, 18.6, 0], PALETTE.blackEpoxy, 'rubber', [Math.PI / 2, 0, 0], 8, 22)
      p.dome(5.8, [0, 13.8, 0], PALETTE.charcoal, 'matte', [0, 0, 0], 16, 8)
    },
  )
    .part(
      { id: 'cone_diaphragm', label: '聚丙烯/纸质锥形振膜盆体', explodeAxis: [0, 0.9, 0.2], explodeDistance: 0.48 },
      (p) => {
        p.lathe(
          [
            [5.6, 11.4],
            [16.0, 18.6],
            [16.8, 18.2],
            [6.2, 11.0],
            [5.6, 11.4],
          ],
          [0, 0, 0],
          PALETTE.charcoal,
          'matte',
          [0, 0, 0],
          22,
        )
      },
    )
    .part(
      { id: 'voice_coil', label: '漆包铜线驱动音圈绕组', explodeAxis: [0, 0.4, 0.7], explodeDistance: 0.36 },
      (p) => {
        p.cylinder(5.8, 5.2, [0, 9.2, 0], PALETTE.copper, 'copper', [0, 0, 0], 18)
      },
    )
    .part(
      {
        id: 'basket_flange',
        label: '冲压钢安装法兰（4 孔）与开放盆架',
        explodeAxis: [0, 0, -0.85],
        explodeDistance: 0.4,
      },
      (p) => {
        p.torus(18.5, 1.5, [0, 18.6, 0], PALETTE.darkGray, 'metal', [Math.PI / 2, 0, 0], 6, 22)
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + Math.PI / 4
          const x1 = Math.cos(ang) * 18.2
          const z1 = Math.sin(ang) * 18.2
          const x2 = Math.cos(ang) * 11.0
          const z2 = Math.sin(ang) * 11.0
          p.rod([x2, 7.6, z2], [x1, 18.2, z1], 1.1, PALETTE.darkSteel, 'metal', 6)
          p.cylinder(
            2.2,
            1.6,
            [Math.cos(ang) * 20.6, 18.6, Math.sin(ang) * 20.6],
            PALETTE.darkGray,
            'metal',
            [0, 0, 0],
            10,
          )
        }
      },
    )
    .part(
      {
        id: 'magnet_terminals',
        label: '铁氧体永磁铁磁路与正负接线焊片',
        explodeAxis: [0, -1, 0],
        explodeDistance: 0.48,
      },
      (p) => {
        p.cylinder(11.8, 6.8, [0, 3.8, 0], PALETTE.ferrite, 'ferrite', [0, 0, 0], 20)
        p.cylinder(11.4, 1.2, [0, 7.6, 0], PALETTE.aluminum, 'metal', [0, 0, 0], 20)
        p.cylinder(11.4, 1.0, [0, 0.5, 0], PALETTE.aluminum, 'metal', [0, 0, 0], 20)
        for (const x of [-5.5, 5.5]) {
          p.box([2.2, 4.6, 0.6], [x, 4.2, 12.8], PALETTE.brass, 'brass')
        }
      },
    )
}

/** 4. 驻极体话筒（咪头）：银亮圆柱铝壳 + 顶面黑色防尘无纺布 + 内部驻极体振膜与 JFET + 底部双脚（匹配照片） */
function buildElectretMic(a: ComponentAssembly): void {
  a.part({ id: 'felt_face', label: '顶面黑色透声防尘无纺布', explodeAxis: [0, 1, 0], explodeDistance: 0.66 }, (p) => {
    p.cylinder(4.5, 0.4, [0, 10.6, 0], PALETTE.blackEpoxy, 'rubber', [0, 0, 0], 20)
  })
    .part(
      {
        id: 'alu_capsule',
        label: '冲压亮银圆柱铝屏蔽外壳（带卷边）',
        explodeAxis: [0, 0.6, 0.8],
        explodeDistance: 0.48,
      },
      (p) => {
        p.cylinder(4.9, 6.6, [0, 7.2, 0], PALETTE.chrome, 'chrome', [0, 0, 0], 22)
        p.torus(4.75, 0.35, [0, 10.5, 0], PALETTE.chrome, 'chrome', [Math.PI / 2, 0, 0], 6, 22)
      },
    )
    .part(
      {
        id: 'diaphragm_jfet',
        label: '驻极体高分子振膜、背极板与 JFET 阻抗变换器',
        explodeAxis: [0, 0.15, -1],
        explodeDistance: 0.46,
      },
      (p) => {
        p.cylinder(3.9, 0.35, [0, 8.8, 0], PALETTE.gold, 'gold', [0, 0, 0], 16)
        p.cylinder(3.9, 0.9, [0, 6.6, 0], PALETTE.brass, 'brass', [0, 0, 0], 16)
        p.cylinder(4.3, 1.0, [0, 4.5, 0], PALETTE.pcbGreen, 'pcb', [0, 0, 0], 18)
      },
    )
    .part(
      { id: 'pins', label: '正极（输出）/ 负极（接外壳地）双引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
      (p) => {
        p.rod([-1.4, 0, 0], [-1.4, 4.2, 0], 0.32, PALETTE.tin, 'metal', 8)
        p.rod([1.4, 0, 0], [1.4, 4.2, 0], 0.32, PALETTE.tin, 'metal', 8)
      },
    )
}

/** 5. 耳机（32 Ω 高阻电声听筒）：经典红灰平头耳塞对（灰色透声前腔网罩 + 红色后壳导柄 + 尾护套线缆，匹配新照片） */
function buildEarphone(a: ComponentAssembly): void {
  const buildOne = (side: -1 | 1) => {
    const ox = side * 12.0
    const tilt = side * 0.22
    a.part(
      {
        id: side < 0 ? 'earbud_grille_l' : 'earbud_grille_r',
        label: side < 0 ? '左耳塞灰色透声前腔与网孔罩' : '右耳塞灰色透声前腔与网孔罩',
        explodeAxis: [side * 0.5, 0.3, 0.8],
        explodeDistance: 0.56,
      },
      (p) => {
        p.cylinder(7.6, 3.2, [ox, 20.0, 2.2], PALETTE.midGray, 'matte', [Math.PI / 2, tilt, 0], 20)
        p.cylinder(6.4, 0.5, [ox, 20.0, 3.9], PALETTE.darkGray, 'matte', [Math.PI / 2, tilt, 0], 18)
      },
    )
      .part(
        {
          id: side < 0 ? 'driver_32ohm_l' : 'driver_32ohm_r',
          label: side < 0 ? '左 32 Ω 微型动圈扬声单元（钕磁体）' : '右 32 Ω 微型动圈扬声单元（钕磁体）',
          explodeAxis: [side * 0.4, 0.6, 0],
          explodeDistance: 0.42,
        },
        (p) => {
          p.cylinder(5.8, 1.4, [ox, 20.0, 0.2], PALETTE.chrome, 'metal', [Math.PI / 2, tilt, 0], 16)
          p.cylinder(3.4, 1.8, [ox, 20.0, -0.4], PALETTE.copper, 'copper', [Math.PI / 2, tilt, 0], 14)
        },
      )
      .part(
        {
          id: side < 0 ? 'earbud_shell_l' : 'earbud_shell_r',
          label: side < 0 ? '左红色声学后腔与柄体' : '右红色声学后腔与柄体',
          explodeAxis: [side * 0.5, 0.1, -0.85],
          explodeDistance: 0.52,
        },
        (p) => {
          p.sphere(7.2, [ox, 20.0, -1.0], PALETTE.redCap, 'glossy', [1, 1, 0.72], 16, 12)
          p.cyl(2.6, 1.6, 13.0, [ox + side * 0.5, 10.2, -1.6], PALETTE.redCap, 'glossy', [0, 0, -side * 0.08], 12)
          p.cyl(1.6, 1.2, 4.0, [ox + side * 1.0, 2.0, -1.6], PALETTE.midGray, 'rubber', [0, 0, 0], 10)
        },
      )
  }
  buildOne(-1)
  buildOne(1)
}

export const ELECTROACOUSTIC_BUILDERS: Record<string, ComponentBuilderFn> = {
  'cmp-active-buzzer': buildActiveBuzzer,
  'cmp-passive-buzzer': buildPassiveBuzzer,
  'cmp-speaker': buildSpeaker,
  speaker: buildSpeaker,
  'cmp-electret-mic': buildElectretMic,
  'cmp-earphone': buildEarphone,
}
