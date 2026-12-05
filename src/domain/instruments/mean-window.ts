/** DC time-average over overlapping pairs of half-windows, retaining only scalar statistics. */
export class MeanWindow {
  private readonly windowSeconds: number
  private dt = 0
  private nextTime: number | undefined
  private count = 0
  private mean = 0
  private previousMean = 0
  private hasPrevious = false
  private reading: number | undefined

  constructor(windowSeconds = 0.2) {
    if (!Number.isFinite(windowSeconds) || windowSeconds <= 0)
      throw new RangeError('Mean window duration must be finite and positive')
    this.windowSeconds = windowSeconds
  }

  /** Returns the latest completed window mean, or the running mean before the first half-window completes. */
  get value(): number | undefined {
    if (this.reading !== undefined) return this.reading
    return this.count > 0 ? this.mean : undefined
  }

  push(samples: Float32Array, t0: number, dt: number): void {
    if (samples.length === 0) return
    const halfCount = Math.max(1, Math.round(this.windowSeconds / (2 * dt)))
    const nextTime = t0 + samples.length * dt
    if (
      !Number.isFinite(t0) ||
      !Number.isFinite(dt) ||
      dt <= 0 ||
      !Number.isSafeInteger(halfCount) ||
      !Number.isFinite(nextTime)
    ) {
      this.clear()
      return
    }

    const tolerance = Math.max(
      dt * 1e-6,
      4 * Number.EPSILON * Math.max(dt, Math.abs(t0), Math.abs(this.nextTime ?? t0)),
    )
    if (dt !== this.dt || (this.nextTime !== undefined && Math.abs(t0 - this.nextTime) > tolerance)) this.clear()
    this.dt = dt
    this.nextTime = nextTime

    for (const sample of samples) {
      if (!Number.isFinite(sample)) {
        this.clear()
        return
      }
      this.count++
      this.mean += (sample - this.mean) / this.count
      if (this.count !== halfCount) continue

      this.reading = this.hasPrevious ? (this.previousMean + this.mean) / 2 : this.mean
      this.previousMean = this.mean
      this.hasPrevious = true
      this.count = 0
      this.mean = 0
    }
  }

  clear(): void {
    this.dt = 0
    this.nextTime = undefined
    this.count = 0
    this.mean = 0
    this.previousMean = 0
    this.hasPrevious = false
    this.reading = undefined
  }
}
