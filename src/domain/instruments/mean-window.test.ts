import { describe, expect, it } from 'vitest'
import { MeanWindow } from './mean-window.ts'

function feed(window: MeanWindow, samples: Float32Array, dt: number, sizes: number[], origin = 0): void {
  let offset = 0
  let chunk = 0
  while (offset < samples.length) {
    const end = Math.min(samples.length, offset + (sizes[chunk++ % sizes.length] as number))
    window.push(samples.subarray(offset, end), origin + offset * dt, dt)
    offset = end
  }
}

describe('MeanWindow', () => {
  it('returns the immediate running mean before the first half-window and exact overlapping means after', () => {
    const window = new MeanWindow(0.2)
    expect(window.value).toBeUndefined()
    // 5 samples at dt = 0.01 s = 0.05 s (< 0.1 s half-window)
    window.push(Float32Array.of(5, 5, 5, 5, 5), 0, 0.01)
    expect(window.value).toBeCloseTo(5, 12)
    // Complete first half-window (0.1 s) with mean 3
    window.push(Float32Array.of(1, 1, 1, 1, 1), 0.05, 0.01)
    expect(window.value).toBeCloseTo(3, 12)
    // Partial second half-window holds completed first half-window mean
    window.push(Float32Array.of(9, 9, 9, 9, 9), 0.1, 0.01)
    expect(window.value).toBeCloseTo(3, 12)
    // Complete second half-window (mean 9): overlapping 0.2 s mean = (3 + 9) / 2 = 6
    window.push(Float32Array.of(9, 9, 9, 9, 9), 0.15, 0.01)
    expect(window.value).toBeCloseTo(6, 12)
  })

  it('computes true DC average of 50 Hz full-wave rectified and AC-superimposed signals', () => {
    const dt = 1e-4
    // 50 Hz full-wave rectified sine |19.5 * sin(100*pi*t)| -> DC mean = 2/pi * 19.5
    const rect = Float32Array.from({ length: 2000 }, (_, i) => Math.abs(19.5 * Math.sin(2 * Math.PI * 50 * i * dt)))
    const rectWin = new MeanWindow(0.2)
    feed(rectWin, rect, dt, [137, 500, 29])
    const expectedDiscrete = rect.reduce((acc, v) => acc + v, 0) / rect.length
    expect(rectWin.value).toBeCloseTo(expectedDiscrete, 10)
    expect(rectWin.value).toBeCloseTo((2 / Math.PI) * 19.5, 2)

    // 1 kHz AC sine riding on 6.03 V DC bias (OTL midpoint)
    const bias = Float32Array.from({ length: 2000 }, (_, i) => 6.03 + 3.5 * Math.sin(2 * Math.PI * 1000 * i * dt))
    const biasWin = new MeanWindow(0.2)
    feed(biasWin, bias, dt, [251, 333])
    expect(biasWin.value).toBeCloseTo(6.03, 5)
  })

  it('evicts initial power-on capacitor ramp within 0.12 s using the 0.08 s (2 PLC) window', () => {
    const dt = 1e-4
    // 0..20 ms ramps 0 -> 12 V, then holds steady 12.00 V with 50 Hz ripple
    const samples = Float32Array.from({ length: 1200 }, (_, i) => {
      const t = i * dt
      return t < 0.02 ? (t / 0.02) * 12 : 12 + 0.05 * Math.sin(2 * Math.PI * 50 * t)
    })
    const win = new MeanWindow(0.08)
    feed(win, samples, dt, [200, 150])
    expect(win.value).toBeCloseTo(12.0, 4)
  })

  it('resets cleanly on dt changes, timestamp gaps, clear(), and nonfinite samples', () => {
    const window = new MeanWindow(0.2)
    window.push(new Float32Array(20).fill(4), 0, 0.01)
    expect(window.value).toBe(4)

    // Gap resets window
    window.push(new Float32Array(10).fill(8), 0.5, 0.01)
    expect(window.value).toBe(8)

    // Nonfinite clears window completely
    window.push(Float32Array.of(8, Number.NaN, 8), 0.6, 0.01)
    expect(window.value).toBeUndefined()

    // Recovers after clear
    window.push(new Float32Array(10).fill(2), 0, 0.01)
    expect(window.value).toBe(2)
    window.clear()
    expect(window.value).toBeUndefined()
  })

  it('rejects nonpositive or nonfinite window durations', () => {
    for (const invalid of [0, -0.2, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => new MeanWindow(invalid)).toThrow(RangeError)
    }
  })
})
