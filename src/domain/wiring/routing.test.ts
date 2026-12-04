import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  type AvoidZone,
  type Box3D,
  type ObstacleBox,
  pointInsideBox,
  projectPointOutsideObstacles,
  routeDraftCord,
  routePatchCord,
  segmentIntersectsBox,
} from './routing.ts'

interface CatalogAsset {
  id: string
  kind: string
  mounting?: 'fixed' | 'desktop'
  dimensionsMm: [number, number, number]
  slots?: { id: string; kind: string; position: [number, number, number] }[]
  jacks: { id: string; x: number; y: number; kind?: string }[]
}

function buildObstacle(instanceId: string, asset: CatalogAsset, pos: [number, number, number]): ObstacleBox {
  const [w, h, d] = asset.dimensionsMm.map((v) => v / 1000) as [number, number, number]
  const kind: ObstacleBox['kind'] =
    asset.kind === 'module' ? 'module' : asset.mounting === 'desktop' ? 'desktop-instrument' : 'fixed-instrument'
  return {
    instanceId,
    kind,
    minX: pos[0] - w / 2,
    maxX: pos[0] + w / 2,
    minY: pos[1],
    maxY: pos[1] + h,
    minZ: pos[2] - d / 2,
    maxZ: pos[2] + d / 2,
    margin: kind === 'desktop-instrument' ? 0.012 : 0.008,
    frontMargin: kind === 'desktop-instrument' ? 0.014 : 0.01,
  }
}

function jackWorldPos(
  asset: CatalogAsset,
  pos: [number, number, number],
  jack: CatalogAsset['jacks'][number],
): [number, number, number] {
  const [w, h, d] = asset.dimensionsMm
  return [
    pos[0] + (jack.x - w / 2) / 1000,
    pos[1] + (h - jack.y) / 1000,
    pos[2] + d / 2000 + (jack.kind === 'bnc' ? 0.007 : 0.004),
  ]
}

function physicalShell(obs: ObstacleBox): Box3D {
  return {
    minX: obs.minX - 0.002,
    maxX: obs.maxX + 0.002,
    minY: obs.minY - 0.001,
    maxY: obs.maxY + 0.002,
    minZ: obs.minZ - 0.002,
    maxZ: obs.maxZ + 0.002,
  }
}

describe('T3.5-UX WIR-04 3D 导线智能避让与平滑连续走线', () => {
  it('短距板内跳线自动走紧凑前拱，不产生 12 cm 长垂尾遮挡丝印', () => {
    const routed = routePatchCord({
      startPoint: [0, 1.1, -0.17],
      startExit: [0, 1.1, -0.16],
      startNormal: [0, 0, 1],
      endPoint: [0.04, 1.1, -0.17],
      endExit: [0.04, 1.1, -0.16],
      endNormal: [0, 0, 1],
      sameDevice: true,
      slack: 0.12,
      wireIndex: 0,
    })
    expect(routed.isShortJumper).toBe(true)
    expect(routed.points[0]).toEqual([0, 1.1, -0.17])
    expect(routed.points.at(-1)).toEqual([0.04, 1.1, -0.17])
    // 垂度应被控制在 3.5 cm 以内而非 12 cm，且向前拱起离板
    expect(1.1 - routed.midpoint[1]).toBeLessThan(0.035)
    expect(routed.midpoint[2]).toBeGreaterThan(-0.145)
  })

  it('跨设备或跨越板面核心区的长线自动绕边避让并按序 Z 轴分层', () => {
    const zone: AvoidZone = {
      instanceId: 'mod1',
      minX: -0.25,
      maxX: 0.05,
      minY: 0.87,
      maxY: 1.34,
      frontZ: -0.17,
    }
    const baseInput = {
      startPoint: [-0.55, 1.1, -0.21] as [number, number, number],
      startExit: [-0.55, 1.1, -0.2] as [number, number, number],
      startNormal: [0, 0, 1] as [number, number, number],
      endPoint: [0.25, 1.1, -0.17] as [number, number, number],
      endExit: [0.25, 1.1, -0.16] as [number, number, number],
      endNormal: [0, 0, 1] as [number, number, number],
      sameDevice: false,
      interveningMaxZ: -0.17,
      workSurface: {
        min: [-0.9, 0.8, -0.375] as [number, number, number],
        max: [0.9, 0.8, 0.375] as [number, number, number],
      },
    }
    const withoutAvoid = routePatchCord({ ...baseInput, wireIndex: 0 })
    const withAvoid = routePatchCord({ ...baseInput, avoidZones: [zone], wireIndex: 0 })
    const layer2 = routePatchCord({ ...baseInput, avoidZones: [zone], wireIndex: 2 })

    // 绕边后中点应避开模块正中（向下沿或外侧绕行）且保持在面板前方
    expect(withAvoid.midpoint[1]).toBeLessThan(withoutAvoid.midpoint[1])
    expect(withAvoid.midpoint[2]).toBeGreaterThan(-0.14)
    // 不同序号导线在 +Z 上自动分层
    expect(layer2.midpoint[2]).toBeGreaterThan(withAvoid.midpoint[2])
    // 所有采样点不穿透桌面
    expect(withAvoid.points.every((pt) => pt[1] >= 0.806)).toBe(true)
  })

  it('手动 bendOffset 按偏移方向平移中点且不穿模台面', () => {
    const auto = routePatchCord({
      startPoint: [0, 1.0, -0.17],
      startExit: [0, 1.0, -0.16],
      startNormal: [0, 0, 1],
      endPoint: [0.3, 1.0, -0.17],
      endExit: [0.3, 1.0, -0.16],
      endNormal: [0, 0, 1],
      sameDevice: false,
    })
    const nudged = routePatchCord({
      startPoint: [0, 1.0, -0.17],
      startExit: [0, 1.0, -0.16],
      startNormal: [0, 0, 1],
      endPoint: [0.3, 1.0, -0.17],
      endExit: [0.3, 1.0, -0.16],
      endNormal: [0, 0, 1],
      sameDevice: false,
      bendOffset: [0.06, 0.08, 0.05],
    })
    expect(nudged.midpoint[0]).toBeGreaterThan(auto.midpoint[0] + 0.03)
    expect(nudged.midpoint[1]).toBeGreaterThan(auto.midpoint[1] + 0.04)
    expect(nudged.midpoint[2]).toBeGreaterThan(auto.midpoint[2] + 0.02)
  })

  it('在存在自动避让区时，首次叠加微小 bendOffset 从当前可见走线连续微调而不大幅跳位', () => {
    const zone: AvoidZone = {
      instanceId: 'dc1',
      minX: -0.265,
      maxX: 0.025,
      minY: 0.865,
      maxY: 1.335,
      frontZ: -0.1725,
    }
    const base = {
      startPoint: [-0.54, 1.18, -0.21] as [number, number, number],
      startExit: [-0.54, 1.18, -0.2] as [number, number, number],
      startNormal: [0, 0, 1] as [number, number, number],
      endPoint: [-0.12, 1.18, -0.17] as [number, number, number],
      endExit: [-0.12, 1.18, -0.16] as [number, number, number],
      endNormal: [0, 0, 1] as [number, number, number],
      sameDevice: false,
      interveningMaxZ: -0.17,
      avoidZones: [zone],
      workSurface: {
        min: [-0.9, 0.8, -0.375] as [number, number, number],
        max: [0.9, 0.8, 0.375] as [number, number, number],
      },
    }
    const auto = routePatchCord(base)
    const micro = routePatchCord({ ...base, bendOffset: [0.001, 0, 0] })
    // 1 mm 水平微调不应导致 Y/Z 突然跳动几十毫米
    expect(Math.abs(micro.midpoint[0] - auto.midpoint[0] - 0.001)).toBeLessThan(0.002)
    expect(Math.abs(micro.midpoint[1] - auto.midpoint[1])).toBeLessThan(0.003)
    expect(Math.abs(micro.midpoint[2] - auto.midpoint[2])).toBeLessThan(0.003)
  })

  it('直流稳压电源连至台面函数信号发生器全部 32 组插孔组合与极端手动理线均零穿模', () => {
    const root = process.cwd()
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/layouts/catalog.json'), 'utf8')) as {
      assets: CatalogAsset[]
    }
    const scene = JSON.parse(fs.readFileSync(path.join(root, 'content/bench/scene.json'), 'utf8')) as {
      workSurface: { min: [number, number, number]; max: [number, number, number] }
      placements: { assetId: string; instanceId: string; position: [number, number, number] }[]
    }
    const assetMap = new Map(catalog.assets.map((asset) => [asset.id, asset]))
    const obstacles: ObstacleBox[] = scene.placements.flatMap((p) => {
      if (p.assetId === 'bench') return []
      const asset = assetMap.get(p.assetId)
      return asset ? [buildObstacle(p.instanceId, asset, p.position)] : []
    })
    const avoidZones: AvoidZone[] = obstacles
      .filter((obs) => obs.kind === 'module')
      .map((obs) => ({
        instanceId: obs.instanceId,
        minX: obs.minX,
        maxX: obs.maxX,
        minY: obs.minY,
        maxY: obs.maxY,
        frontZ: obs.maxZ,
      }))

    const dcAsset = assetMap.get('ins-dc-power')
    const genAsset = assetMap.get('ins-func-gen')
    const dcPos = scene.placements.find((p) => p.instanceId === 'ins-dc-power')?.position
    const genPos = scene.placements.find((p) => p.instanceId === 'generator1')?.position
    if (!dcAsset || !genAsset || !dcPos || !genPos) throw new Error('Missing bench assets for DC/generator test')

    let wireIndex = 0
    for (const pJack of dcAsset.jacks) {
      for (const gJack of genAsset.jacks) {
        const a = jackWorldPos(dcAsset, dcPos, pJack)
        const b = jackWorldPos(genAsset, genPos, gJack)
        const routed = routePatchCord({
          startPoint: [a[0], a[1], a[2] + 0.003],
          startExit: [a[0] + 0.012, a[1], a[2] + 0.009],
          startNormal: [0, 0, 1],
          endPoint: [b[0], b[1], b[2] + 0.003],
          endExit: [b[0] + 0.012, b[1], b[2] + 0.009],
          endNormal: [0, 0, 1],
          sameDevice: false,
          wireIndex: wireIndex++,
          avoidZones,
          obstacles,
          workSurface: scene.workSurface,
        })
        for (const obs of obstacles) {
          const shell = physicalShell(obs)
          for (let i = 0; i < routed.points.length - 1; i++) {
            const p0 = routed.points[i]
            const p1 = routed.points[i + 1]
            if (!p0 || !p1) continue
            expect(
              segmentIntersectsBox(p0, p1, shell),
              `ins-dc-power.${pJack.id} -> generator1.${gJack.id} 不得穿透 ${obs.instanceId}`,
            ).toBe(false)
          }
        }
      }
    }

    // 故意把 bendOffset 朝信号发生器机身中心拖拽，仍必须被硬包络挡在机身外部
    const ch1n = dcAsset.jacks.find((j) => j.id === 'CH1N')
    const gndJack = genAsset.jacks.find((j) => j.id === 'GND')
    if (!ch1n || !gndJack) throw new Error('Missing CH1N or GND jack')
    const a = jackWorldPos(dcAsset, dcPos, ch1n)
    const b = jackWorldPos(genAsset, genPos, gndJack)
    const dragged = routePatchCord({
      startPoint: [a[0], a[1], a[2] + 0.003],
      startExit: [a[0] + 0.012, a[1], a[2] + 0.009],
      startNormal: [0, 0, 1],
      endPoint: [b[0], b[1], b[2] + 0.003],
      endExit: [b[0] + 0.012, b[1], b[2] + 0.009],
      endNormal: [0, 0, 1],
      sameDevice: false,
      bendOffset: [-0.15, -0.1, -0.15],
      avoidZones,
      obstacles,
      workSurface: scene.workSurface,
    })
    for (const obs of obstacles) {
      const shell = physicalShell(obs)
      for (let i = 0; i < dragged.points.length - 1; i++) {
        const p0 = dragged.points[i]
        const p1 = dragged.points[i + 1]
        if (!p0 || !p1) continue
        expect(segmentIntersectsBox(p0, p1, shell)).toBe(false)
      }
    }
  })

  it('全库 61 项目参考网表同网连线及示波器/万用表探头在默认台面布局下均零穿模', () => {
    const root = process.cwd()
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/layouts/catalog.json'), 'utf8')) as {
      assets: CatalogAsset[]
    }
    const scene = JSON.parse(fs.readFileSync(path.join(root, 'content/bench/scene.json'), 'utf8')) as {
      workSurface: { min: [number, number, number]; max: [number, number, number] }
      placements: { assetId: string; instanceId: string; position: [number, number, number] }[]
    }
    const assetMap = new Map(catalog.assets.map((asset) => [asset.id, asset]))
    const slots = new Map((assetMap.get('bench')?.slots ?? []).map((slot) => [slot.id, slot]))
    const fixedPlacements = scene.placements.filter((p) => {
      const asset = assetMap.get(p.assetId)
      return asset && (asset.kind === 'bench' || asset.mounting === 'fixed')
    })

    const projectsDir = path.join(root, 'content/projects')
    const projectIds = fs.readdirSync(projectsDir).sort()
    const deskSlots = ['SLOT_DESK_1', 'SLOT_DESK_2', 'SLOT_DESK_3', 'SLOT_DESK_4', 'SLOT_SCOPE']
    const failures: string[] = []

    for (const id of projectIds) {
      const proj = JSON.parse(fs.readFileSync(path.join(projectsDir, id, 'project.json'), 'utf8')) as {
        modules: { instanceId: string; moduleId: string; slot: string }[]
        allowedInstruments?: string[]
        reference?: { nets?: string[][]; measurePoints?: { between?: [string, string] }[] }
        steps?: { referenceNets?: string[][] }[]
      }
      const placements = [...fixedPlacements]
      for (const mod of proj.modules) {
        const slot = slots.get(mod.slot)
        if (slot) placements.push({ instanceId: mod.instanceId, assetId: mod.moduleId, position: slot.position })
      }
      const usedDesk = new Set<string>()
      const instMap = new Map<string, string>()
      for (const insId of proj.allowedInstruments ?? []) {
        const order = insId === 'ins-oscilloscope' ? ['SLOT_SCOPE', ...deskSlots] : deskSlots
        const free = order.find((slotId) => !usedDesk.has(slotId))
        const slot = free ? slots.get(free) : undefined
        if (!free || !slot) continue
        usedDesk.add(free)
        const instanceId =
          insId === 'ins-func-gen'
            ? 'generator1'
            : insId === 'ins-oscilloscope'
              ? 'scope1'
              : insId === 'ins-multimeter'
                ? 'meter1'
                : `${insId}1`
        instMap.set(insId, instanceId)
        placements.push({ instanceId, assetId: insId, position: slot.position })
      }

      const obstacles = placements.flatMap((p) => {
        if (p.assetId === 'bench') return []
        const asset = assetMap.get(p.assetId)
        return asset ? [buildObstacle(p.instanceId, asset, p.position)] : []
      })
      const avoidZones: AvoidZone[] = obstacles
        .filter((obs) => obs.kind === 'module')
        .map((obs) => ({
          instanceId: obs.instanceId,
          minX: obs.minX,
          maxX: obs.maxX,
          minY: obs.minY,
          maxY: obs.maxY,
          frontZ: obs.maxZ,
        }))
      const jackMap = new Map<string, { pos: [number, number, number]; instanceId: string }>()
      for (const p of placements) {
        const asset = assetMap.get(p.assetId)
        if (!asset) continue
        for (const jack of asset.jacks) {
          jackMap.set(`${p.instanceId}.${jack.id}`, {
            pos: jackWorldPos(asset, p.position, jack),
            instanceId: p.instanceId,
          })
        }
      }
      const resolveRef = (ref: string) => {
        if (jackMap.has(ref)) return ref
        const [inst = '', j = ''] = ref.split('.')
        return instMap.has(inst) ? `${instMap.get(inst)}.${j}` : ref
      }

      const pairs: [string, string][] = []
      const seen = new Set<string>()
      const pushPair = (a: string, b: string) => {
        const key = [a, b].sort().join('--')
        if (seen.has(key)) return
        seen.add(key)
        pairs.push([a, b])
      }
      const allNets = [...(proj.reference?.nets ?? []), ...(proj.steps ?? []).flatMap((s) => s.referenceNets ?? [])]
      for (const net of allNets) {
        for (let i = 0; i < net.length; i++) {
          const left = net[i]
          if (!left) continue
          for (let j = i + 1; j < net.length; j++) {
            const right = net[j]
            if (!right) continue
            pushPair(resolveRef(left), resolveRef(right))
          }
        }
      }
      const firstBetween = proj.reference?.measurePoints?.[0]?.between
      if (firstBetween) {
        if (instMap.has('ins-oscilloscope')) {
          pushPair(`${instMap.get('ins-oscilloscope')}.CH1`, resolveRef(firstBetween[0]))
          pushPair(`${instMap.get('ins-oscilloscope')}.GND`, resolveRef(firstBetween[1]))
        }
        if (instMap.has('ins-multimeter')) {
          pushPair(`${instMap.get('ins-multimeter')}.VOHM`, resolveRef(firstBetween[0]))
          pushPair(`${instMap.get('ins-multimeter')}.COM`, resolveRef(firstBetween[1]))
        }
      }

      pairs.forEach(([ra, rb], idx) => {
        const j1 = jackMap.get(ra)
        const j2 = jackMap.get(rb)
        if (!j1 || !j2) return
        const routed = routePatchCord({
          startPoint: [j1.pos[0], j1.pos[1], j1.pos[2] + 0.003],
          startExit: [j1.pos[0] + 0.012, j1.pos[1], j1.pos[2] + 0.009],
          startNormal: [0, 0, 1],
          endPoint: [j2.pos[0], j2.pos[1], j2.pos[2] + 0.003],
          endExit: [j2.pos[0] + 0.012, j2.pos[1], j2.pos[2] + 0.009],
          endNormal: [0, 0, 1],
          sameDevice: j1.instanceId === j2.instanceId,
          wireIndex: idx,
          avoidZones,
          obstacles,
          workSurface: scene.workSurface,
        })
        for (const obs of obstacles) {
          const shell = physicalShell(obs)
          for (let i = 0; i < routed.points.length - 1; i++) {
            const p0 = routed.points[i]
            const p1 = routed.points[i + 1]
            if (!p0 || !p1) continue
            if (segmentIntersectsBox(p0, p1, shell)) {
              failures.push(`${id}: ${ra} -> ${rb} 穿透 ${obs.instanceId}`)
              break
            }
          }
        }
        const tabletopBox: Box3D = {
          minX: scene.workSurface.min[0],
          maxX: scene.workSurface.max[0],
          minY: scene.workSurface.max[1] - 0.065,
          maxY: scene.workSurface.max[1] + 0.002,
          minZ: scene.workSurface.min[2],
          maxZ: scene.workSurface.max[2],
        }
        for (let i = 0; i < routed.points.length - 1; i++) {
          const p0 = routed.points[i]
          const p1 = routed.points[i + 1]
          if (!p0 || !p1) continue
          if (segmentIntersectsBox(p0, p1, tabletopBox) || p0[1] < scene.workSurface.max[1] + 0.004) {
            failures.push(`${id}: ${ra} -> ${rb} 穿透实验桌台面 (minY=${Math.min(p0[1], p1[1]).toFixed(3)})`)
            break
          }
        }
      })
    }
    expect(failures).toEqual([])
  })

  it('全部合法桌面槽位下的台式仪表互连、跨挂箱连线、堆叠插头与拉线预览均严禁穿透实验桌台面', () => {
    const root = process.cwd()
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/layouts/catalog.json'), 'utf8')) as {
      assets: CatalogAsset[]
    }
    const scene = JSON.parse(fs.readFileSync(path.join(root, 'content/bench/scene.json'), 'utf8')) as {
      workSurface: { min: [number, number, number]; max: [number, number, number] }
      placements: { assetId: string; instanceId: string; position: [number, number, number] }[]
    }
    const assetMap = new Map(catalog.assets.map((asset) => [asset.id, asset]))
    const slots = new Map((assetMap.get('bench')?.slots ?? []).map((slot) => [slot.id, slot]))
    const surface = scene.workSurface
    const tabletopBox: Box3D = {
      minX: surface.min[0],
      maxX: surface.max[0],
      minY: surface.max[1] - 0.065,
      maxY: surface.max[1] + 0.002,
      minZ: surface.min[2],
      maxZ: surface.max[2],
    }
    const withinSurface = (asset: CatalogAsset, pos: [number, number, number]) => {
      const [w, , d] = asset.dimensionsMm.map((v) => v / 1000) as [number, number, number]
      return (
        pos[0] - w / 2 >= surface.min[0] - 1e-6 &&
        pos[0] + w / 2 <= surface.max[0] + 1e-6 &&
        pos[2] - d / 2 >= surface.min[2] - 1e-6 &&
        pos[2] + d / 2 <= surface.max[2] + 1e-6
      )
    }
    const desktopAssets = catalog.assets.filter((asset) => asset.mounting === 'desktop')
    const deskSlotIds = ['SLOT_DESK_1', 'SLOT_DESK_2', 'SLOT_DESK_3', 'SLOT_DESK_4', 'SLOT_SCOPE']
    const fixedObstacles = scene.placements.flatMap((p) => {
      const asset = assetMap.get(p.assetId)
      return asset && asset.mounting === 'fixed' ? [buildObstacle(p.instanceId, asset, p.position)] : []
    })
    const dcMod = assetMap.get('mod-dc-circuit')
    const dcModPos = slots.get('SLOT_BOX_L1')?.position
    const dcPwr = assetMap.get('ins-dc-power')
    const dcPwrPos = scene.placements.find((p) => p.instanceId === 'ins-dc-power')?.position
    if (!dcMod || !dcModPos || !dcPwr || !dcPwrPos) throw new Error('Missing base bench assets')

    const failures: string[] = []
    for (const insA of desktopAssets) {
      for (const sidA of deskSlotIds) {
        const posA = slots.get(sidA)?.position
        if (!posA || !withinSurface(insA, posA)) continue
        const obsA = buildObstacle('devA', insA, posA)
        const baseObs = [...fixedObstacles, buildObstacle('mod1', dcMod, dcModPos), obsA]

        const dcPwrJack = dcPwr.jacks[1]
        if (!dcPwrJack) continue

        // 1. 台式仪表 -> 电源 / 挂箱低位孔（含多层堆叠与向下拖拽 bendOffset）
        for (const jA of insA.jacks) {
          const ja = jackWorldPos(insA, posA, jA)
          const jb = jackWorldPos(dcPwr, dcPwrPos, dcPwrJack)
          for (const stack of [0, 2]) {
            const sz = 0.003 + stack * 0.008
            const routed = routePatchCord({
              startPoint: [ja[0], ja[1], ja[2] + sz],
              startExit: [ja[0] + 0.012, ja[1], ja[2] + sz + 0.006],
              startNormal: [0, 0, 1],
              endPoint: [jb[0], jb[1], jb[2] + 0.003],
              endExit: [jb[0] + 0.012, jb[1], jb[2] + 0.009],
              endNormal: [0, 0, 1],
              sameDevice: false,
              wireIndex: 4,
              bendOffset: [0, -0.25, 0.08],
              obstacles: baseObs,
              workSurface: surface,
            })
            for (let i = 0; i < routed.points.length - 1; i++) {
              const p0 = routed.points[i]
              const p1 = routed.points[i + 1]
              if (p0 && p1 && (segmentIntersectsBox(p0, p1, tabletopBox) || p0[1] < surface.max[1] + 0.004)) {
                failures.push(`${insA.id}@${sidA}.${jA.id}(stack=${stack}) -> dcPwr 穿桌`)
                break
              }
            }
          }
        }

        // 2. 台式仪表 <-> 台式仪表（重点覆盖前排槽位连线）
        for (const insB of desktopAssets) {
          for (const sidB of deskSlotIds) {
            if (sidB <= sidA) continue
            const posB = slots.get(sidB)?.position
            if (!posB || !withinSurface(insB, posB)) continue
            const obsB = buildObstacle('devB', insB, posB)
            if (obsA.minX < obsB.maxX && obsA.maxX > obsB.minX && obsA.minZ < obsB.maxZ && obsA.maxZ > obsB.minZ) {
              continue
            }
            const firstA = insA.jacks[0]
            const firstB = insB.jacks[0]
            if (!firstA || !firstB) continue
            const ja = jackWorldPos(insA, posA, firstA)
            const jb = jackWorldPos(insB, posB, firstB)
            const routed = routePatchCord({
              startPoint: [ja[0], ja[1], ja[2] + 0.011],
              startExit: [ja[0] + 0.012, ja[1], ja[2] + 0.017],
              startNormal: [0, 0, 1],
              endPoint: [jb[0], jb[1], jb[2] + 0.011],
              endExit: [jb[0] + 0.012, jb[1], jb[2] + 0.017],
              endNormal: [0, 0, 1],
              sameDevice: false,
              wireIndex: 3,
              obstacles: [...baseObs, obsB],
              workSurface: surface,
            })
            for (let i = 0; i < routed.points.length - 1; i++) {
              const p0 = routed.points[i]
              const p1 = routed.points[i + 1]
              if (p0 && p1 && (segmentIntersectsBox(p0, p1, tabletopBox) || p0[1] < surface.max[1] + 0.004)) {
                failures.push(`${insA.id}@${sidA} <-> ${insB.id}@${sidB} 穿桌`)
                break
              }
            }
          }
        }
      }
    }

    // 3. 自由拉线预览光标移至桌前沿外下方时不得穿入桌板
    const draftPts = routeDraftCord([-0.38, 0.82, 0.29], [0.2, 0.55, 0.42], surface, fixedObstacles)
    for (let i = 0; i < draftPts.length - 1; i++) {
      const p0 = draftPts[i]
      const p1 = draftPts[i + 1]
      expect(p0 && p1 ? segmentIntersectsBox(p0, p1, tabletopBox) : false).toBe(false)
      expect(p0?.[1] ?? 0).toBeGreaterThanOrEqual(surface.max[1] + 0.004)
    }
    expect(draftPts.at(-1)?.[1] ?? 0).toBeGreaterThanOrEqual(surface.max[1] + 0.004)
    expect(failures).toEqual([])
  })

  it('审查 #5：手动理线 bendOffset 逐毫米拖动（含 113→114 mm）单调连续无跨仪表跳变且零穿模', () => {
    const root = process.cwd()
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/layouts/catalog.json'), 'utf8')) as {
      assets: CatalogAsset[]
    }
    const scene = JSON.parse(fs.readFileSync(path.join(root, 'content/bench/scene.json'), 'utf8')) as {
      workSurface: { min: [number, number, number]; max: [number, number, number] }
      placements: { assetId: string; instanceId: string; position: [number, number, number] }[]
    }
    const assetMap = new Map(catalog.assets.map((asset) => [asset.id, asset]))
    const obstacles: ObstacleBox[] = scene.placements.flatMap((p) => {
      if (p.assetId === 'bench') return []
      const asset = assetMap.get(p.assetId)
      return asset ? [buildObstacle(p.instanceId, asset, p.position)] : []
    })
    const dcAsset = assetMap.get('ins-dc-power')
    const genAsset = assetMap.get('ins-func-gen')
    const dcPos = scene.placements.find((p) => p.instanceId === 'ins-dc-power')?.position
    const genPos = scene.placements.find((p) => p.instanceId === 'generator1')?.position
    if (!dcAsset || !genAsset || !dcPos || !genPos) throw new Error('Missing DC/generator assets')

    const ch1n = dcAsset.jacks.find((j) => j.id === 'CH1N')
    const gnd = genAsset.jacks.find((j) => j.id === 'GND')
    if (!ch1n || !gnd) throw new Error('Missing CH1N/GND jacks')
    const a = jackWorldPos(dcAsset, dcPos, ch1n)
    const b = jackWorldPos(genAsset, genPos, gnd)

    for (const axis of [0, 1, 2] as const) {
      let prevMid: [number, number, number] | null = null
      let maxStepJump = 0
      for (let mm = 0; mm <= 200; mm += 1) {
        const offset = mm / 1000
        const bend: [number, number, number] = [0, 0, 0]
        bend[axis] = offset
        const routed = routePatchCord({
          startPoint: [a[0], a[1], a[2] + 0.003],
          startExit: [a[0] + 0.012, a[1], a[2] + 0.009],
          startNormal: [0, 0, 1],
          endPoint: [b[0], b[1], b[2] + 0.003],
          endExit: [b[0] + 0.012, b[1], b[2] + 0.009],
          endNormal: [0, 0, 1],
          sameDevice: false,
          bendOffset: bend,
          obstacles,
          workSurface: scene.workSurface,
        })
        for (const obs of obstacles) {
          const shell = physicalShell(obs)
          for (let i = 0; i < routed.points.length - 1; i++) {
            const p0 = routed.points[i]
            const p1 = routed.points[i + 1]
            if (!p0 || !p1) continue
            expect(segmentIntersectsBox(p0, p1, shell)).toBe(false)
          }
        }
        if (prevMid) {
          const jump = Math.hypot(
            routed.midpoint[0] - prevMid[0],
            routed.midpoint[1] - prevMid[1],
            routed.midpoint[2] - prevMid[2],
          )
          if (jump > maxStepJump) maxStepJump = jump
        }
        prevMid = routed.midpoint
      }
      // 1 mm 偏移步进的中点变化必须保持连续，彻底消除 387 mm 走廊翻转跳动
      expect(maxStepJump, `axis=${axis} 最大单步跳动不得超限`).toBeLessThan(0.015)
    }
  })

  it('审查 #6：拉线预览落点落入左后侧仪表机身内部时自动投影出机箱且全段零穿模', () => {
    const surface = {
      min: [-0.9, 0.8, -0.375] as [number, number, number],
      max: [0.9, 0.8, 0.375] as [number, number, number],
    }
    const rearLeftGen: ObstacleBox = {
      instanceId: 'generator1',
      kind: 'desktop-instrument',
      minX: -0.63,
      maxX: -0.37,
      minY: 0.8,
      maxY: 0.9,
      minZ: -0.22,
      maxZ: 0.08,
      margin: 0.012,
      frontMargin: 0.014,
    }
    const rawInside: [number, number, number] = [-0.5, 0.85, -0.07]
    const projected = projectPointOutsideObstacles(rawInside, [rearLeftGen], surface, { useHardEnvelope: true })
    expect(pointInsideBox(projected, rearLeftGen)).toBe(false)

    const points = routeDraftCord([-0.708, 1.035, -0.195], rawInside, surface, [rearLeftGen])
    const shell = physicalShell(rearLeftGen)
    for (const pt of points) {
      expect(pointInsideBox(pt, shell)).toBe(false)
    }
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i]
      const p1 = points[i + 1]
      if (!p0 || !p1) continue
      expect(segmentIntersectsBox(p0, p1, shell)).toBe(false)
    }
  })

  it('审查 #7：整理布局拖动 DG-14 函数信号发生器逐毫米跨过桌前沿阈值时 CH1→Rs1 导线中点连续无跳变', () => {
    const root = process.cwd()
    const catalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/layouts/catalog.json'), 'utf8')) as {
      assets: CatalogAsset[]
    }
    const scene = JSON.parse(fs.readFileSync(path.join(root, 'content/bench/scene.json'), 'utf8')) as {
      workSurface: { min: [number, number, number]; max: [number, number, number] }
      placements: { assetId: string; instanceId: string; position: [number, number, number] }[]
    }
    const assetMap = new Map(catalog.assets.map((asset) => [asset.id, asset]))
    const bench = assetMap.get('bench')
    const slots = new Map((bench?.slots ?? []).map((slot) => [slot.id, slot]))
    const funcGen = assetMap.get('ins-func-gen')
    const rlcMod = assetMap.get('mod-rlc-transient')
    const deskSlot = slots.get('SLOT_DESK_1')?.position
    const rlcPos = slots.get('SLOT_BOX_L1')?.position
    if (!funcGen || !rlcMod || !deskSlot || !rlcPos) throw new Error('Missing DG-14 bench assets')

    const ch1Jack = funcGen.jacks.find((j) => j.id === 'CH1')
    const rs1Jack = rlcMod.jacks.find((j) => j.id === 'RS_1')
    if (!ch1Jack || !rs1Jack) throw new Error('Missing DG-14 jacks')

    const surface = scene.workSurface
    const tabletopBox: ObstacleBox = {
      instanceId: 'bench-tabletop',
      kind: 'fixed-instrument',
      minX: surface.min[0],
      maxX: surface.max[0],
      minY: 0.735,
      maxY: surface.max[1] + 0.002,
      minZ: surface.min[2],
      maxZ: surface.max[2],
      margin: 0,
      frontMargin: 0,
    }
    const fixedObstacles = scene.placements.flatMap((p) => {
      const asset = assetMap.get(p.assetId)
      return asset && asset.mounting === 'fixed' ? [buildObstacle(p.instanceId, asset, p.position)] : []
    })
    const rlcObs = buildObstacle('rlc1', rlcMod, rlcPos)
    const endRaw = jackWorldPos(rlcMod, rlcPos, rs1Jack)

    // 沿 Z 轴逐毫米向前拖动（跨越原 baseZ = surface.max[2] - 0.09 的旧阶跃阈值）
    let prevMid: [number, number, number] | null = null
    let maxStepJump = 0
    for (let dzMm = -60; dzMm <= 60; dzMm += 1) {
      const genPos: [number, number, number] = [deskSlot[0], deskSlot[1], deskSlot[2] + dzMm / 1000]
      if (genPos[2] + funcGen.dimensionsMm[2] / 2000 > surface.max[2] - 0.005) continue
      const startRaw = jackWorldPos(funcGen, genPos, ch1Jack)
      const routed = routePatchCord({
        startPoint: [startRaw[0], startRaw[1], startRaw[2] + 0.003],
        startExit: [startRaw[0] + 0.012, startRaw[1], startRaw[2] + 0.009],
        startNormal: [0, 0, 1],
        endPoint: [endRaw[0], endRaw[1], endRaw[2] + 0.003],
        endExit: [endRaw[0] + 0.012, endRaw[1], endRaw[2] + 0.009],
        endNormal: [0, 0, 1],
        sameDevice: false,
        wireIndex: 0,
        obstacles: [...fixedObstacles, rlcObs, buildObstacle('generator1', funcGen, genPos)],
        workSurface: surface,
      })
      for (let i = 0; i < routed.points.length - 1; i++) {
        const p0 = routed.points[i]
        const p1 = routed.points[i + 1]
        if (p0 && p1) {
          expect(segmentIntersectsBox(p0, p1, tabletopBox)).toBe(false)
          expect(p0[1]).toBeGreaterThanOrEqual(surface.max[1] + 0.004)
        }
      }
      if (prevMid) {
        const jump = Math.hypot(
          routed.midpoint[0] - prevMid[0],
          routed.midpoint[1] - prevMid[1],
          routed.midpoint[2] - prevMid[2],
        )
        if (jump > maxStepJump) maxStepJump = jump
      }
      prevMid = routed.midpoint
    }
    // 原阶跃切换会导致 1 mm 拖动反向跳约 19 mm；平滑渐变后每 1 mm 拖动中点变化须 < 3 mm
    expect(maxStepJump).toBeLessThan(0.003)
  })
})
