import type * as THREE from 'three'
import { CAPACITOR_BUILDERS } from './capacitors.ts'
import { DIODE_BUILDERS } from './diodes.ts'
import { ELECTROACOUSTIC_BUILDERS } from './electroacoustic.ts'
import { INDUCTOR_BUILDERS } from './inductors.ts'
import { OPTO_DISPLAY_BUILDERS } from './opto-display.ts'
import { OTHER_BUILDERS } from './others.ts'
import { ComponentAssembly, type ComponentBuilderFn } from './primitives.ts'
import { RESISTOR_BUILDERS } from './resistors.ts'
import { SENSOR_BUILDERS } from './sensors.ts'
import { SWITCH_RELAY_BUILDERS } from './switches-relays.ts'
import { TRANSISTOR_BUILDERS } from './transistors.ts'

export const COMPONENT_BUILDERS: Record<string, ComponentBuilderFn> = {
  ...INDUCTOR_BUILDERS,
  ...RESISTOR_BUILDERS,
  ...CAPACITOR_BUILDERS,
  ...DIODE_BUILDERS,
  ...TRANSISTOR_BUILDERS,
  ...OPTO_DISPLAY_BUILDERS,
  ...ELECTROACOUSTIC_BUILDERS,
  ...SWITCH_RELAY_BUILDERS,
  ...SENSOR_BUILDERS,
  ...OTHER_BUILDERS,
}

export function buildComponentParts(root: THREE.Group, style: string): void {
  const builder = COMPONENT_BUILDERS[style]
  if (!builder) {
    throw new Error(`Unknown component style: ${style}`)
  }
  builder(new ComponentAssembly(root))
}
