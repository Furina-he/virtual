import { describe, expect, it } from 'vitest'
import { type AvoidZone, routePatchCord } from './routing.ts'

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
})
