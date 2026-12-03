import { type ObstacleBox, segmentIntersectsBox } from '@domain/wiring/routing'
import type { Wire } from '@shared/schema/circuit'
import { describe, expect, it } from 'vitest'
import { clampCordPoints, draftCordGeometry, jackStackCount, patchCordGeometry, plugPosition } from './cord-geometry'

const jacks = [
  { ref: 'box.A', position: [0, 0.9, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number] },
  {
    ref: 'meter.POS',
    position: [0.4, 1.1, 0.1] as [number, number, number],
    normal: [0, 0, 1] as [number, number, number],
  },
]

describe('patch cord geometry', () => {
  it('stacks 3 plugs at different axial positions and fanout angles', () => {
    const jack = jacks[0]
    if (!jack) throw new Error('Missing test jack')
    const positions = [0, 1, 2].map((index) => plugPosition(jack, index))
    expect(positions[1]?.point.z).toBeCloseTo((positions[0]?.point.z ?? 0) + 0.008)
    expect(positions[2]?.point.z).toBeCloseTo((positions[1]?.point.z ?? 0) + 0.008)
    expect(new Set(positions.map((position) => `${position.exit.x},${position.exit.y}`)).size).toBe(3)
  })

  it('generates one finite mesh per wire and leaves endpoint metadata unchanged', () => {
    const wire: Wire = { id: 'w1', a: 'box.A', b: 'meter.POS', color: 'red', slack: 0.12 }
    const { geometry, midpoint } = patchCordGeometry(wire, jacks, [wire])
    expect(geometry.index?.count).toBeGreaterThan(32 * 6)
    expect(Array.from(geometry.attributes.position?.array ?? []).every(Number.isFinite)).toBe(true)
    expect(midpoint.y).toBeLessThan(1)
    expect(jacks[0]?.position).toEqual([0, 0.9, 0])
    expect(jackStackCount([wire], 'box.A')).toBe(1)
    geometry.dispose()
  })

  it('clamps contact to the content-defined tabletop only inside its footprint', () => {
    const points: [number, number, number][] = [
      [0, 0.6, 0],
      [1.2, 0.6, 0],
      [1.2, -0.1, 0],
    ]
    clampCordPoints(points, { min: [-0.9, 0.8, -0.375], max: [0.9, 0.8, 0.375] })
    expect(points[0]?.[1]).toBeCloseTo(0.806)
    expect(points[1]?.[1]).toBeCloseTo(0.6)
    expect(points[2]?.[1]).toBeCloseTo(0.008)
  })

  it('gives PE wires both yellow and green vertex colors without additional draw groups', () => {
    const wire: Wire = { id: 'pe', a: 'box.A', b: 'meter.POS', color: 'yellowGreen' }
    const { geometry } = patchCordGeometry(wire, jacks, [wire])
    const colors = geometry.getAttribute('color')
    expect(colors.count).toBe(geometry.getAttribute('position').count)
    expect(colors.getX(0)).not.toBe(colors.getX(14))
    expect(geometry.groups).toHaveLength(0)
    geometry.dispose()
  })

  it('routes a front-panel cord ahead of an intervening deeper module face', () => {
    const refs = [
      {
        ref: 'power.P',
        position: [-0.6, 1, -0.21] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
      },
      {
        ref: 'meter.P',
        position: [0.1, 1.45, -0.21] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
      },
      {
        ref: 'module.A',
        position: [-0.15, 1.2, -0.16] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
      },
    ]
    const wire: Wire = { id: 'w1', a: 'power.P', b: 'meter.P', color: 'red', slack: 0.12 }
    const { geometry, midpoint } = patchCordGeometry(wire, refs, [wire])
    expect(midpoint.z).toBeGreaterThan(-0.14)
    expect(Array.from(geometry.getAttribute('position').array).every(Number.isFinite)).toBe(true)
    geometry.dispose()
  })

  it('does not pull a backplane cord forward to a desktop instrument sitting far ahead on the tabletop', () => {
    const refs = [
      {
        ref: 'power.N',
        position: [-0.6, 1.05, -0.21] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
      },
      {
        ref: 'amp.GND',
        position: [-0.1, 0.9, -0.17] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
      },
      {
        ref: 'generator.CH1',
        position: [-0.5, 0.85, 0.24] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
      },
    ]
    const wire: Wire = { id: 'w-gnd', a: 'power.N', b: 'amp.GND', color: 'black', slack: 0.12 }
    const { geometry, path } = patchCordGeometry(wire, refs, [wire])
    const maxZ = Math.max(...path.map((pt) => pt[2]))
    expect(maxZ).toBeLessThan(0.0)
    geometry.dispose()
  })

  it('routes cords and live draft cords strictly outside desktop instrument enclosures', () => {
    const refs = [
      {
        ref: 'ins-dc-power.CH1N',
        position: [-0.708, 1.035, -0.212] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
      },
      {
        ref: 'generator1.GND',
        position: [-0.382, 0.82, 0.284] as [number, number, number],
        normal: [0, 0, 1] as [number, number, number],
      },
    ]
    const genObstacle: ObstacleBox = {
      instanceId: 'generator1',
      kind: 'desktop-instrument',
      minX: -0.63,
      maxX: -0.37,
      minY: 0.8,
      maxY: 0.9,
      minZ: -0.02,
      maxZ: 0.28,
      margin: 0.012,
      frontMargin: 0.014,
    }
    const surface = {
      min: [-0.9, 0.8, -0.375] as [number, number, number],
      max: [0.9, 0.8, 0.375] as [number, number, number],
    }
    const wire: Wire = { id: 'w-dc-gen', a: 'ins-dc-power.CH1N', b: 'generator1.GND', color: 'blue', slack: 0.12 }
    const { geometry, path } = patchCordGeometry(wire, refs, [wire], surface, { obstacles: [genObstacle] })
    for (let i = 0; i < path.length - 1; i++) {
      const p0 = path[i]
      const p1 = path[i + 1]
      if (!p0 || !p1) continue
      expect(
        segmentIntersectsBox(p0, p1, {
          minX: -0.632,
          maxX: -0.368,
          minY: 0.799,
          maxY: 0.902,
          minZ: -0.022,
          maxZ: 0.282,
        }),
      ).toBe(false)
    }
    geometry.dispose()

    // 审查 #6 复现：将台式信号发生器置于台面左后侧，从电源 CH1− 起线并把自由预览落点拖到仪表机身中央，几何全段不得穿入机箱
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
    const draftInsideBody = draftCordGeometry([-0.708, 1.035, -0.195], [-0.5, 0.85, -0.07], surface, [rearLeftGen])
    const pos = draftInsideBody.getAttribute('position')
    expect(Array.from(pos.array).every(Number.isFinite)).toBe(true)
    // 任一网格顶点（扣除线径 2.2mm）均不得进入原始机箱内部深度 > 4mm
    const coreBox = {
      minX: rearLeftGen.minX + 0.004,
      maxX: rearLeftGen.maxX - 0.004,
      minY: rearLeftGen.minY + 0.004,
      maxY: rearLeftGen.maxY - 0.004,
      minZ: rearLeftGen.minZ + 0.004,
      maxZ: rearLeftGen.maxZ - 0.004,
    }
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const z = pos.getZ(i)
      const inside =
        x > coreBox.minX &&
        x < coreBox.maxX &&
        y > coreBox.minY &&
        y < coreBox.maxY &&
        z > coreBox.minZ &&
        z < coreBox.maxZ
      expect(inside, `draftCordGeometry 顶点 (${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}) 不得钻入机身内部`).toBe(
        false,
      )
    }
    draftInsideBody.dispose()
  })
})
