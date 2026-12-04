import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { AssetDefinition, ComponentStyle, ControlDefinition, JackColor, Vector3Tuple } from './types.ts'

const colors = {
  paint: 'hsl(207, 9%, 79%)',
  light: 'hsl(45, 18%, 94%)',
  frame: 'hsl(205, 15%, 30%)',
  dark: 'hsl(210, 11%, 16%)',
  rubber: 'hsl(210, 7%, 10%)',
  screen: 'hsl(173, 17%, 10%)',
  grid: 'hsl(174, 12%, 20%)',
  metal: 'hsl(205, 8%, 72%)',
  brass: 'hsl(42, 44%, 54%)',
  worktop: 'hsl(36, 17%, 64%)',
  blue: 'hsl(202, 43%, 40%)',
  red: 'hsl(2, 58%, 42%)',
  yellow: 'hsl(44, 67%, 54%)',
  green: 'hsl(152, 41%, 35%)',
  black: 'hsl(210, 7%, 10%)',
}

type Finish = 'paint' | 'metal'
const frontRotation: Vector3Tuple = [Math.PI / 2, 0, 0]

function jackColor(color: JackColor): string {
  return colors[color]
}

function roundedBox(width: number, height: number, depth: number, radius: number): THREE.BufferGeometry {
  const bevel = Math.min(radius / 4, depth / 6)
  const halfWidth = width / 2 - bevel
  const halfHeight = height / 2 - bevel
  const corner = Math.max(0.0001, Math.min(radius - bevel, halfWidth / 2, halfHeight / 2))
  const shape = new THREE.Shape()
  shape.moveTo(-halfWidth + corner, -halfHeight)
  shape.lineTo(halfWidth - corner, -halfHeight)
  shape.quadraticCurveTo(halfWidth, -halfHeight, halfWidth, -halfHeight + corner)
  shape.lineTo(halfWidth, halfHeight - corner)
  shape.quadraticCurveTo(halfWidth, halfHeight, halfWidth - corner, halfHeight)
  shape.lineTo(-halfWidth + corner, halfHeight)
  shape.quadraticCurveTo(-halfWidth, halfHeight, -halfWidth, halfHeight - corner)
  shape.lineTo(-halfWidth, -halfHeight + corner)
  shape.quadraticCurveTo(-halfWidth, -halfHeight, -halfWidth + corner, -halfHeight)
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    steps: 1,
    curveSegments: 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  })
  geometry.translate(0, 0, -depth / 2 + bevel)
  return geometry
}

class MeshBatch {
  private readonly geometries: Record<Finish, THREE.BufferGeometry[]> = { paint: [], metal: [] }

  add(
    source: THREE.BufferGeometry,
    color: string,
    position: Vector3Tuple = [0, 0, 0],
    rotation: Vector3Tuple = [0, 0, 0],
    finish: Finish = 'paint',
  ): void {
    const geometry = source.index ? source.toNonIndexed() : source
    if (geometry !== source) source.dispose()
    geometry.clearGroups()
    geometry.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...position),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
        new THREE.Vector3(1, 1, 1),
      ),
    )
    const tint = new THREE.Color(color)
    const count = geometry.getAttribute('position').count
    const values = new Float32Array(count * 3)
    for (let index = 0; index < count; index++) tint.toArray(values, index * 3)
    geometry.setAttribute('color', new THREE.BufferAttribute(values, 3))
    this.geometries[finish].push(geometry)
  }

  box(size: Vector3Tuple, position: Vector3Tuple, color: string, finish: Finish = 'paint'): void {
    this.add(new THREE.BoxGeometry(...size), color, position, [0, 0, 0], finish)
  }

  cylinder(
    radius: number,
    length: number,
    position: Vector3Tuple,
    color: string,
    rotation: Vector3Tuple = [0, 0, 0],
    finish: Finish = 'paint',
    segments = 12,
  ): void {
    this.add(new THREE.CylinderGeometry(radius, radius, length, segments), color, position, rotation, finish)
  }

  rod(a: Vector3Tuple, b: Vector3Tuple, radius: number, color = colors.metal, finish: Finish = 'metal'): void {
    const start = new THREE.Vector3(...a)
    const end = new THREE.Vector3(...b)
    const direction = end.clone().sub(start)
    const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), 8)
    geometry.applyMatrix4(
      new THREE.Matrix4().makeRotationFromQuaternion(
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()),
      ),
    )
    this.add(geometry, color, start.add(end).multiplyScalar(0.5).toArray(), [0, 0, 0], finish)
  }

  finish(parent: THREE.Group, prefix = 'STATIC'): void {
    for (const finish of ['paint', 'metal'] as const) {
      const inputs = this.geometries[finish]
      if (inputs.length === 0) continue
      const geometry = mergeGeometries(inputs)
      if (!geometry) throw new Error(`Incompatible procedural geometry in ${parent.name}`)
      for (const input of inputs) input.dispose()
      const material = new THREE.MeshStandardMaterial({
        name: `${prefix}_${finish}`,
        vertexColors: true,
        roughness: finish === 'metal' ? 0.32 : 0.72,
        metalness: finish === 'metal' ? 0.72 : 0.035,
      })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.name = `${prefix}_${finish}`
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData = { static: prefix === 'STATIC' }
      parent.add(mesh)
    }
  }
}

function anchor(root: THREE.Group, name: string, position: Vector3Tuple, data: Record<string, unknown>): THREE.Group {
  const group = new THREE.Group()
  group.name = name
  group.position.set(...position)
  group.userData = { ...data, normal: [0, 0, 1] }
  root.add(group)
  return group
}

function panelPosition(definition: AssetDefinition, x: number, y: number, offset = 0): Vector3Tuple {
  const [width, height, depth] = definition.dimensionsMm
  return [(x - width / 2) / 1000, (height - y) / 1000, depth / 2000 + offset]
}

function addPanel(root: THREE.Group, definition: AssetDefinition, texture?: THREE.Texture, bench = false): void {
  const [width, height, depth] = definition.dimensionsMm.map((value) => value / 1000) as Vector3Tuple
  const geometry = new THREE.PlaneGeometry(bench ? width - 0.12 : width - 0.004, bench ? 0.074 : height - 0.004)
  if (!bench) {
    // Crop the edge of the texture without moving the millimeter-registered silkscreen.
    const uv = geometry.getAttribute('uv')
    for (let index = 0; index < uv.count; index++) {
      uv.setXY(
        index,
        (uv.getX(index) * (width - 0.004) + 0.002) / width,
        (uv.getY(index) * (height - 0.004) + 0.002) / height,
      )
    }
  }
  if (texture) texture.colorSpace = THREE.SRGBColorSpace
  const material = new THREE.MeshStandardMaterial({
    name: 'PANEL_silkscreen',
    color: texture ? 'white' : colors.light,
    map: texture ?? null,
    roughness: 0.82,
    metalness: 0.03,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'PANEL_silkscreen'
  mesh.position.set(0, bench ? 1.545 : height / 2, bench ? -0.201 : depth / 2 + 0.0003)
  mesh.receiveShadow = true
  root.add(mesh)
}

function screw(batch: MeshBatch, x: number, y: number, z: number, radius = 0.0015): void {
  batch.cylinder(radius, 0.0007, [x, y, z], colors.metal, frontRotation, 'metal', 8)
  batch.box([radius * 1.3, radius * 0.2, 0.0001], [x, y, z + 0.0004], colors.dark)
}

function addHousing(batch: MeshBatch, definition: AssetDefinition): void {
  const [width, height, depth] = definition.dimensionsMm.map((value) => value / 1000) as Vector3Tuple
  const handheld = definition.bodyStyle === 'handheld'
  const module = definition.bodyStyle === 'module'
  const fixed = definition.mounting === 'fixed'
  const radius = Math.min(width * 0.06, height * 0.07, 0.012)
  batch.add(roundedBox(width, height, depth, radius), handheld ? colors.frame : colors.paint, [0, height / 2, 0])
  batch.add(roundedBox(width - 0.002, height - 0.002, 0.004, radius * 0.65), module ? colors.blue : colors.dark, [
    0,
    height / 2,
    depth / 2 - 0.0025,
  ])
  if (handheld) {
    for (const sign of [-1, 1]) {
      for (let index = 0; index < 8; index++) {
        batch.box(
          [0.004, 0.0018, depth * 0.5],
          [sign * (width / 2 - 0.0015), height * 0.38 + index * 0.005, 0],
          colors.rubber,
        )
      }
    }
    batch.add(roundedBox(width * 0.64, height * 0.33, 0.006, 0.003), colors.dark, [
      0,
      height * 0.36,
      -depth / 2 + 0.002,
    ])
  } else if (!fixed && !module) {
    for (const x of [-width * 0.37, width * 0.37]) {
      for (const z of [-depth * 0.31, depth * 0.31]) {
        batch.add(roundedBox(0.022, 0.008, 0.026, 0.003), colors.rubber, [x, 0.004, z])
      }
    }
    for (let index = 0; index < 11; index++) {
      batch.box(
        [0.0025, 0.0005, depth * 0.38],
        [-width * 0.3 + index * width * 0.06, height - 0.0002, -depth * 0.13],
        colors.dark,
      )
    }
    batch.box([width * 0.58, 0.012, 0.009], [0, height - 0.01, -depth / 2 + 0.001], colors.dark)
  }
  for (const x of [-width / 2 + 0.007, width / 2 - 0.007]) {
    for (const y of [0.007, height - 0.007]) screw(batch, x, y, depth / 2 + 0.0007)
  }
  if (module) {
    for (const x of [-width * 0.32, width * 0.32]) {
      batch.box([0.036, 0.006, 0.012], [x, height - 0.01, -depth / 2 + 0.003], colors.metal, 'metal')
    }
  }
}

function addJacks(root: THREE.Group, batch: MeshBatch, definition: AssetDefinition): void {
  for (const jack of definition.jacks) {
    const position = panelPosition(definition, jack.x, jack.y, 0.001)
    const bnc = jack.kind === 'bnc'
    const radius = bnc ? 0.005 : 0.0045
    const innerRadius = bnc ? 0.0027 : 0.002
    const length = bnc ? 0.006 : 0.003
    const profile = [
      new THREE.Vector2(innerRadius, 0),
      new THREE.Vector2(innerRadius, length),
      new THREE.Vector2(radius - 0.0006, length),
      new THREE.Vector2(radius, length - 0.0006),
      new THREE.Vector2(radius, 0),
      new THREE.Vector2(innerRadius, 0),
    ]
    batch.add(
      new THREE.LatheGeometry(profile, 12),
      bnc ? colors.metal : jackColor(jack.color),
      position,
      frontRotation,
      bnc ? 'metal' : 'paint',
    )
    batch.add(new THREE.CircleGeometry(innerRadius * 0.95, 12), colors.rubber, [
      position[0],
      position[1],
      position[2] + 0.0001,
    ])
    batch.add(
      new THREE.RingGeometry(innerRadius, innerRadius + 0.00035, 12),
      colors.metal,
      [position[0], position[1], position[2] + length + 0.00005],
      [0, 0, 0],
      'metal',
    )
    if (bnc) {
      batch.cylinder(
        0.0006,
        0.002,
        [position[0], position[1], position[2] + 0.002],
        colors.brass,
        frontRotation,
        'metal',
        8,
      )
      for (const sign of [-1, 1]) {
        batch.box(
          [0.002, 0.0015, 0.002],
          [position[0] + sign * 0.0047, position[1], position[2] + 0.003],
          colors.metal,
          'metal',
        )
      }
    }
    anchor(root, `JACK_${jack.id}`, [position[0], position[1], position[2] + length], {
      id: jack.id,
      label: jack.label,
      kind: jack.kind ?? 'banana4',
      color: jack.color,
    })
  }
}

function addControl(
  root: THREE.Group,
  batch: MeshBatch,
  definition: AssetDefinition,
  control: ControlDefinition,
): void {
  const radius = (control.radiusMm ?? (control.kind === 'knob' ? 8 : 4)) / 1000
  const position = panelPosition(definition, control.x, control.y, 0.0015)
  const group = anchor(root, `${control.kind === 'knob' ? 'KNOB' : 'SW'}_${control.id}`, position, {
    id: control.id,
    label: control.label,
    kind: control.kind,
    ...(control.param ? { param: control.param } : {}),
  })
  const moving = new MeshBatch()
  if (control.kind === 'knob') {
    const depth = Math.min(radius * 0.85, 0.012)
    batch.add(new THREE.RingGeometry(radius, radius + 0.0014, 20), colors.metal, position, [0, 0, 0], 'metal')
    moving.add(
      new THREE.CylinderGeometry(radius * 0.88, radius, depth, 20),
      colors.dark,
      [0, 0, depth / 2],
      frontRotation,
    )
    moving.cylinder(radius * 0.74, 0.0007, [0, 0, depth + 0.0001], colors.frame, frontRotation, 'paint', 20)
    for (let index = 0; index < 16; index++) {
      const angle = (index / 16) * Math.PI * 2
      moving.add(
        new THREE.BoxGeometry(radius * 0.08, radius * 0.2, depth * 0.75),
        colors.rubber,
        [Math.sin(angle) * radius * 0.94, Math.cos(angle) * radius * 0.94, depth / 2],
        [0, 0, -angle],
      )
    }
    moving.box(
      [Math.max(0.0006, radius * 0.075), radius * 0.42, 0.00025],
      [0, radius * 0.47, depth + 0.00065],
      colors.light,
    )
  } else if (control.shape === 'push') {
    batch.add(roundedBox(radius * 2.4, radius * 1.65, 0.0015, radius * 0.35), colors.dark, position)
    moving.add(roundedBox(radius * 2, radius * 1.28, 0.002, radius * 0.3), colors.frame, [0, 0, 0.0012])
    moving.box([radius * 0.62, 0.00045, 0.0002], [0, 0, 0.0023], colors.light)
  } else {
    batch.cylinder(radius, 0.0015, position, colors.metal, frontRotation, 'metal')
    moving.cylinder(radius * 0.5, 0.002, [0, 0, 0.0018], colors.dark, frontRotation)
    moving.rod([0, 0, 0.002], [0, 0.0025, 0.01], 0.001, colors.metal, 'paint')
    moving.add(roundedBox(0.0036, 0.004, 0.005, 0.001), colors.dark, [0, 0.0025, 0.0098])
  }
  moving.finish(group, `MOVING_${control.id}`)
}

function addScreensAndLeds(root: THREE.Group, batch: MeshBatch, definition: AssetDefinition): void {
  for (const screen of definition.screens) {
    const width = screen.width / 1000
    const height = screen.height / 1000
    const position = panelPosition(definition, screen.x, screen.y, 0.002)
    batch.add(roundedBox(width + 0.005, height + 0.005, 0.0025, 0.002), colors.dark, position)
    const group = anchor(root, `SCREEN_${screen.id}`, [position[0], position[1], position[2] + 0.0014], {
      id: screen.id,
      label: screen.id,
      kind: 'screen',
      width,
      height,
      powered: false,
    })
    const material = new THREE.MeshStandardMaterial({
      name: `DISPLAY_${screen.id}`,
      color: colors.screen,
      roughness: 0.42,
      metalness: 0.12,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material)
    mesh.name = `DISPLAY_${screen.id}`
    mesh.userData = { dynamicTextureTarget: true, powered: false }
    group.add(mesh)
    if (screen.style === 'grid') {
      const grid = new MeshBatch()
      for (let index = 1; index < 10; index++) {
        grid.box([0.00022, height, 0.00005], [-width / 2 + (width * index) / 10, 0, 0.00008], colors.grid)
      }
      for (let index = 1; index < 8; index++) {
        grid.box([width, 0.00022, 0.00005], [0, -height / 2 + (height * index) / 8, 0.00008], colors.grid)
      }
      grid.finish(group, `UNPOWERED_GRID_${screen.id}`)
    }
  }
  for (const led of definition.leds ?? []) {
    const position = panelPosition(definition, led.x, led.y, 0.002)
    batch.cylinder(0.002, 0.001, position, colors.dark, frontRotation)
    const group = anchor(root, `LED_${led.id}`, [position[0], position[1], position[2] + 0.0006], {
      id: led.id,
      label: led.label,
      kind: 'led',
      powered: false,
    })
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.0014, 8, 4),
      new THREE.MeshStandardMaterial({
        name: `LENS_${led.id}`,
        color: jackColor(led.color),
        emissive: jackColor(led.color),
        emissiveIntensity: 0,
        roughness: 0.38,
      }),
    )
    mesh.name = `LENS_${led.id}`
    mesh.scale.z = 0.45
    group.add(mesh)
  }
}

function addBench(root: THREE.Group, batch: MeshBatch, definition: AssetDefinition, texture?: THREE.Texture): void {
  for (const x of [-0.785, 0.785]) {
    for (const z of [-0.275, 0.275]) {
      batch.box([0.055, 0.748, 0.055], [x, 0.4, z], colors.frame)
      batch.add(roundedBox(0.068, 0.038, 0.068, 0.006), colors.rubber, [x, 0.019, z])
    }
    batch.box([0.047, 0.06, 0.58], [x, 0.17, 0], colors.frame)
    batch.box([0.043, 0.057, 0.67], [x, 0.743, 0], colors.frame)
  }
  batch.box([1.58, 0.07, 0.035], [0, 0.705, -0.29], colors.frame)
  batch.box([1.58, 0.044, 0.035], [0, 0.195, -0.285], colors.frame)
  batch.box([1.77, 0.045, 0.72], [0, 0.7585, 0], colors.frame)
  batch.add(roundedBox(1.8, 0.035, 0.75, 0.009), colors.worktop, [0, 0.7825, 0])
  batch.box([1.773, 0.007, 0.004], [0, 0.777, 0.374], colors.light)
  for (const x of [-0.59, 0.59]) {
    batch.add(roundedBox(0.355, 0.164, 0.58, 0.006), colors.paint, [x, 0.659, -0.008])
    batch.box([0.337, 0.138, 0.009], [x, 0.662, 0.285], colors.light)
    batch.box([0.108, 0.01, 0.015], [x, 0.694, 0.302], colors.metal, 'metal')
    for (const side of [-1, 1]) {
      batch.box([0.008, 0.015, 0.02], [x + side * 0.05, 0.69, 0.298], colors.metal, 'metal')
    }
    batch.cylinder(0.004, 0.002, [x + 0.123, 0.698, 0.292], colors.metal, frontRotation, 'metal')
  }
  for (const x of [-0.85, 0.85]) {
    batch.add(roundedBox(0.047, 0.79, 0.16, 0.005), colors.frame, [x, 1.195, -0.29])
  }
  batch.box([1.69, 0.708, 0.036], [0, 1.19, -0.333], colors.paint)
  batch.box([1.695, 0.088, 0.128], [0, 1.552, -0.269], colors.frame)
  batch.box([0.478, 0.666, 0.023], [-0.612, 1.156, -0.241], colors.light)
  batch.box([0.023, 0.697, 0.081], [-0.361, 1.174, -0.268], colors.frame)
  batch.box([1.177, 0.483, 0.005], [0.238, 1.106, -0.308], colors.frame)
  batch.box([1.177, 0.142, 0.017], [0.238, 1.44, -0.234], colors.light)
  for (const y of [0.848, 1.353]) {
    batch.box([1.176, 0.017, 0.056], [0.238, y, -0.244], colors.metal, 'metal')
    batch.box([1.176, 0.005, 0.006], [0.238, y + 0.007, -0.213], colors.dark)
    for (let index = 0; index < 8; index++) screw(batch, -0.298 + index * 0.152, y, -0.214, 0.002)
  }
  for (let index = 0; index < 12; index++) {
    batch.box([0.004, 0.025, 0.0005], [-0.765 + index * 0.027, 0.913, -0.229], colors.dark)
  }
  addPanel(root, definition, texture, true)
  for (const slot of definition.slots ?? []) {
    anchor(root, slot.id, slot.position, { id: slot.id, label: slot.id, kind: 'slot', mounting: slot.kind })
  }
}

interface ComponentPartMeta {
  id: string
  label: string
  explodeAxis: Vector3Tuple
  explodeDistance?: number
  finish?: Finish
}

function addPart(root: THREE.Group, meta: ComponentPartMeta, build: (batch: MeshBatch) => void): void {
  const partBatch = new MeshBatch()
  build(partBatch)
  const tempGroup = new THREE.Group()
  tempGroup.name = meta.id
  partBatch.finish(tempGroup, `PART_${meta.id}`)
  const meshes = tempGroup.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh)
  meshes.forEach((mesh, idx) => {
    mesh.name = meshes.length === 1 ? `PART_${meta.id}` : `PART_${meta.id}_${idx}`
    mesh.userData = {
      ...mesh.userData,
      partId: meta.id,
      partLabel: meta.label,
      explodeAxis: meta.explodeAxis,
      explodeDistance: meta.explodeDistance ?? 0.42,
    }
    root.add(mesh)
  })
}

function addAxialParts(root: THREE.Group, diode: boolean): void {
  const radius = diode ? 0.0018 : 0.0016
  const length = diode ? 0.0064 : 0.0082
  const y = radius
  if (diode) {
    addPart(root, { id: 'body', label: '环氧树脂封装体', explodeAxis: [0, 1, 0], explodeDistance: 0.44 }, (b) => {
      b.cylinder(radius, length, [0, y, 0], colors.dark, [0, 0, Math.PI / 2], 'paint', 12)
    })
    addPart(
      root,
      { id: 'cathode_band', label: '阴极白色极性环', explodeAxis: [0.35, 1, 0.3], explodeDistance: 0.56 },
      (b) => {
        b.cylinder(radius + 0.00008, 0.001, [0.0021, y, 0], colors.light, [0, 0, Math.PI / 2], 'paint', 12)
      },
    )
    addPart(root, { id: 'pn_die', label: '硅 PN 结芯片与焊片', explodeAxis: [0, 0, 1], explodeDistance: 0.38 }, (b) => {
      b.cylinder(radius * 0.52, 0.0014, [0, y, 0], colors.brass, [0, 0, Math.PI / 2], 'metal', 10)
    })
    addPart(root, { id: 'lead_anode', label: '阳极引线 (+)', explodeAxis: [-1, 0, 0], explodeDistance: 0.46 }, (b) => {
      b.rod([-0.0125, y, 0], [-length / 2, y, 0], 0.00034)
    })
    addPart(root, { id: 'lead_cathode', label: '阴极引线 (−)', explodeAxis: [1, 0, 0], explodeDistance: 0.46 }, (b) => {
      b.rod([length / 2, y, 0], [0.0125, y, 0], 0.00034)
    })
    return
  }

  addPart(root, { id: 'ceramic_core', label: '绝缘陶瓷芯棒', explodeAxis: [0, 0, -1], explodeDistance: 0.38 }, (b) => {
    b.cylinder(radius * 0.68, length * 0.88, [0, y, 0], colors.light, [0, 0, Math.PI / 2], 'paint', 10)
  })
  addPart(
    root,
    { id: 'film_shell', label: '碳膜/金属膜导电层与涂漆', explodeAxis: [0, 1, 0], explodeDistance: 0.42 },
    (b) => {
      b.cylinder(radius, length * 0.72, [0, y, 0], 'hsl(40, 39%, 65%)', [0, 0, Math.PI / 2], 'paint', 12)
      b.cylinder(
        radius * 1.12,
        length * 0.16,
        [-length * 0.42, y, 0],
        'hsl(40, 39%, 65%)',
        [0, 0, Math.PI / 2],
        'paint',
        12,
      )
      b.cylinder(
        radius * 1.12,
        length * 0.16,
        [length * 0.42, y, 0],
        'hsl(40, 39%, 65%)',
        [0, 0, Math.PI / 2],
        'paint',
        12,
      )
    },
  )
  addPart(
    root,
    { id: 'color_bands', label: '阻值四色环标识', explodeAxis: [0, 0.7, 0.7], explodeDistance: 0.56 },
    (b) => {
      const stripes = [
        { x: -0.0024, color: 'hsl(28, 62%, 24%)', width: 0.00055 },
        { x: -0.001, color: colors.black, width: 0.00055 },
        { x: 0.0005, color: colors.red, width: 0.00055 },
        { x: 0.0024, color: colors.brass, width: 0.00055 },
      ]
      for (const stripe of stripes) {
        b.cylinder(radius + 0.00007, stripe.width, [stripe.x, y, 0], stripe.color, [0, 0, Math.PI / 2], 'paint', 12)
      }
    },
  )
  addPart(
    root,
    { id: 'end_caps_leads', label: '金属端帽与镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.44 },
    (b) => {
      b.cylinder(radius * 1.04, 0.0008, [-length * 0.48, y, 0], colors.metal, [0, 0, Math.PI / 2], 'metal', 10)
      b.cylinder(radius * 1.04, 0.0008, [length * 0.48, y, 0], colors.metal, [0, 0, Math.PI / 2], 'metal', 10)
      b.rod([-0.0125, y, 0], [-length / 2, y, 0], 0.00032)
      b.rod([length / 2, y, 0], [0.0125, y, 0], 0.00032)
    },
  )
}

function addComponentParts(root: THREE.Group, style: ComponentStyle): void {
  switch (style) {
    case 'resistor':
    case 'diode':
      addAxialParts(root, style === 'diode')
      break
    case 'ceramic-capacitor':
      addPart(
        root,
        { id: 'coating', label: '环氧树脂绝缘包封层', explodeAxis: [0, 0.85, 0.5], explodeDistance: 0.48 },
        (b) => {
          const outer = new THREE.SphereGeometry(0.0036, 12, 8)
          outer.scale(1, 1, 0.42)
          b.add(outer, 'hsl(25, 62%, 48%)', [0, 0.0095, 0])
        },
      )
      addPart(
        root,
        { id: 'ceramic_disc', label: '高介电陶瓷介质圆片', explodeAxis: [0, 0.3, -0.95], explodeDistance: 0.4 },
        (b) => {
          b.cylinder(0.0029, 0.0006, [0, 0.0095, 0], colors.light, frontRotation, 'paint', 12)
        },
      )
      addPart(
        root,
        { id: 'electrodes', label: '双面烧结银电极层', explodeAxis: [0, 0, 1], explodeDistance: 0.45 },
        (b) => {
          b.cylinder(0.0025, 0.00018, [0, 0.0095, 0.0004], colors.metal, frontRotation, 'metal', 12)
          b.cylinder(0.0025, 0.00018, [0, 0.0095, -0.0004], colors.metal, frontRotation, 'metal', 12)
        },
      )
      addPart(root, { id: 'leads', label: '径向镀锡引线', explodeAxis: [0, -1, 0], explodeDistance: 0.44 }, (b) => {
        for (const x of [-0.0015, 0.0015]) b.rod([x, 0, 0], [x, 0.0085, 0], 0.00028)
      })
      break
    case 'electrolytic-capacitor':
      addPart(
        root,
        { id: 'aluminum_can', label: '铝质外壳与极性套管', explodeAxis: [0, 1, 0], explodeDistance: 0.52 },
        (b) => {
          b.cylinder(0.0041, 0.0106, [0, 0.0115, 0], colors.blue, [0, 0, 0], 'paint', 14)
          b.box([0.0013, 0.0102, 0.00025], [0.0012, 0.0115, 0.0039], colors.light)
        },
      )
      addPart(
        root,
        { id: 'vent_top', label: '顶部防爆刻痕铝盖', explodeAxis: [0, 1, 0], explodeDistance: 0.72 },
        (b) => {
          b.cylinder(0.0039, 0.0005, [0, 0.017, 0], colors.metal, [0, 0, 0], 'metal', 14)
          b.box([0.0056, 0.00012, 0.00022], [0, 0.0173, 0], colors.dark)
          b.box([0.00022, 0.00012, 0.0056], [0, 0.0173, 0], colors.dark)
        },
      )
      addPart(
        root,
        { id: 'foil_core', label: '阳极铝箔与电解纸卷绕芯包', explodeAxis: [0, 0, 1], explodeDistance: 0.46 },
        (b) => {
          b.cylinder(0.0031, 0.0088, [0, 0.0112, 0], colors.light, [0, 0, 0], 'paint', 12)
          b.cylinder(0.0024, 0.0091, [0, 0.0112, 0], colors.metal, [0, 0, 0], 'metal', 12)
        },
      )
      addPart(
        root,
        { id: 'rubber_bung', label: '底部橡胶密封塞', explodeAxis: [0, -0.7, 0], explodeDistance: 0.34 },
        (b) => {
          b.cylinder(0.0039, 0.0012, [0, 0.0061, 0], colors.rubber, [0, 0, 0], 'paint', 14)
        },
      )
      addPart(
        root,
        { id: 'leads', label: '正（长）负（短）径向引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.52 },
        (b) => {
          b.rod([-0.00125, 0, 0], [-0.00125, 0.0064, 0], 0.00028)
          b.rod([0.00125, 0.001, 0], [0.00125, 0.0064, 0], 0.00028)
        },
      )
      break
    case 'led':
      addPart(
        root,
        { id: 'lens_dome', label: '环氧树脂聚光透镜', explodeAxis: [0, 1, 0], explodeDistance: 0.56 },
        (b) => {
          b.cylinder(0.0024, 0.0044, [0, 0.0103, 0], colors.red, [0, 0, 0], 'paint', 12)
          b.add(new THREE.SphereGeometry(0.0024, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), colors.red, [0, 0.0125, 0])
        },
      )
      addPart(
        root,
        { id: 'flange', label: '阴极平边定位底环', explodeAxis: [0, 0.35, 0.9], explodeDistance: 0.42 },
        (b) => {
          b.cylinder(0.0029, 0.0008, [0, 0.008, 0], colors.red, [0, 0, 0], 'paint', 12)
        },
      )
      addPart(
        root,
        { id: 'die_cup', label: '内部反射碗与 LED 芯片', explodeAxis: [0, 0.2, -1], explodeDistance: 0.38 },
        (b) => {
          b.box([0.0012, 0.0018, 0.0004], [0.0006, 0.0102, 0], colors.metal, 'metal')
          b.box([0.0007, 0.0012, 0.0004], [-0.0007, 0.0102, 0], colors.brass, 'metal')
        },
      )
      addPart(
        root,
        { id: 'leads', label: '阳极（长）/ 阴极（短）引线架', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
        (b) => {
          b.rod([-0.00125, 0, 0], [-0.00125, 0.0085, 0], 0.0003)
          b.rod([0.00125, 0.001, 0], [0.00125, 0.0085, 0], 0.0003)
        },
      )
      break
    case 'transistor-to92':
      addPart(
        root,
        {
          id: 'epoxy_case',
          label: 'TO-92 环氧塑封外壳（平面丝印）',
          explodeAxis: [0, 0.85, 0.5],
          explodeDistance: 0.5,
        },
        (b) => {
          const shape = new THREE.Shape()
          shape.moveTo(-0.0025, -0.0012)
          shape.lineTo(0.0025, -0.0012)
          shape.lineTo(0.0025, 0)
          shape.absarc(0, 0, 0.0025, 0, Math.PI, false)
          shape.lineTo(-0.0025, -0.0012)
          const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.0048, bevelEnabled: false, curveSegments: 6 })
          b.add(geometry, colors.dark, [0, 0.007, 0], [-Math.PI / 2, 0, 0])
        },
      )
      addPart(
        root,
        { id: 'silicon_die', label: '硅三极管芯片与内部键合架', explodeAxis: [0, 0.3, -1], explodeDistance: 0.42 },
        (b) => {
          b.box([0.0024, 0.0022, 0.0004], [0, 0.009, 0], colors.brass, 'metal')
        },
      )
      addPart(
        root,
        { id: 'leads', label: 'E / B / C 三极金属引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
        (b) => {
          for (const x of [-0.00127, 0, 0.00127]) b.rod([x, 0, 0], [x, 0.0076, 0], 0.00026)
        },
      )
      break
    case 'potentiometer':
      addPart(
        root,
        { id: 'shaft', label: '旋转调节轴与一字槽', explodeAxis: [0, 1, 0], explodeDistance: 0.62 },
        (b) => {
          b.cylinder(0.003, 0.012, [0, 0.023, 0], colors.metal, [0, 0, 0], 'metal', 12)
          b.box([0.0004, 0.00025, 0.004], [0, 0.0291, 0], colors.dark)
        },
      )
      addPart(root, { id: 'bushing', label: '螺纹固定套筒', explodeAxis: [0, 1, 0], explodeDistance: 0.38 }, (b) => {
        b.cylinder(0.0042, 0.0042, [0, 0.015, 0], colors.brass, [0, 0, 0], 'metal', 12)
      })
      addPart(
        root,
        { id: 'metal_shell', label: '金属防尘屏蔽外壳', explodeAxis: [0, 0.4, -0.9], explodeDistance: 0.46 },
        (b) => {
          b.cylinder(0.0086, 0.0068, [0, 0.01, 0], colors.metal, [0, 0, 0], 'metal', 14)
        },
      )
      addPart(
        root,
        { id: 'resistive_track', label: '内部碳膜电阻弧片与电刷', explodeAxis: [0, 0, 1], explodeDistance: 0.42 },
        (b) => {
          b.cylinder(0.0076, 0.0018, [0, 0.0058, 0], colors.dark, [0, 0, 0], 'paint', 14)
          b.box([0.0055, 0.0007, 0.0014], [0.0015, 0.0072, 0], colors.brass, 'metal')
        },
      )
      addPart(
        root,
        { id: 'terminals', label: '1 / 2（滑臂）/ 3 焊片端子', explodeAxis: [0, -1, 0.3], explodeDistance: 0.48 },
        (b) => {
          for (const x of [-0.005, 0, 0.005]) b.box([0.0016, 0.006, 0.0005], [x, 0.003, 0.005], colors.brass, 'metal')
        },
      )
      break
    case 'toggle-switch':
      addPart(
        root,
        { id: 'lever', label: '拨动金属柄与绝缘帽', explodeAxis: [0, 1, 0.25], explodeDistance: 0.62 },
        (b) => {
          b.rod([0, 0.0155, 0], [0, 0.023, 0.002], 0.0011)
          b.add(roundedBox(0.0036, 0.0045, 0.0036, 0.0008), colors.dark, [0, 0.024, 0.002])
        },
      )
      addPart(
        root,
        { id: 'mounting_collar', label: '螺纹固定套筒与金属压板', explodeAxis: [0, 1, 0], explodeDistance: 0.38 },
        (b) => {
          b.box([0.013, 0.0012, 0.009], [0, 0.013, 0], colors.metal, 'metal')
          b.cylinder(0.0033, 0.003, [0, 0.015, 0], colors.metal, [0, 0, 0], 'metal', 10)
        },
      )
      addPart(root, { id: 'housing', label: '酚醛绝缘壳体', explodeAxis: [0, 0, -1], explodeDistance: 0.44 }, (b) => {
        b.add(roundedBox(0.0105, 0.009, 0.008, 0.0009), colors.blue, [0, 0.0085, 0])
      })
      addPart(
        root,
        { id: 'contacts', label: '内部动静铜触点与三端焊脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
        (b) => {
          b.box([0.0065, 0.0012, 0.0022], [0, 0.0072, 0], colors.brass, 'metal')
          for (const x of [-0.004, 0, 0.004]) b.box([0.001, 0.005, 0.0005], [x, 0.0025, 0], colors.brass, 'metal')
        },
      )
      break
    case 'dip8':
    case 'dip14':
    case 'dip16': {
      const pairs = style === 'dip8' ? 4 : style === 'dip14' ? 7 : 8
      const pitch = 0.00254
      const bodyLen = pairs * pitch + 0.0008
      addPart(
        root,
        { id: 'ic_package', label: '黑色环氧塑封外壳（含 1 脚标识）', explodeAxis: [0, 1, 0], explodeDistance: 0.5 },
        (b) => {
          b.add(roundedBox(bodyLen, 0.0032, 0.0066, 0.0006), colors.dark, [0, 0.0044, 0])
          b.add(
            new THREE.CircleGeometry(0.00055, 8),
            colors.light,
            [-bodyLen / 2 + 0.0016, 0.00606, 0.002],
            [-Math.PI / 2, 0, 0],
          )
          b.box([0.0007, 0.00014, 0.0022], [-bodyLen / 2 + 0.00035, 0.00606, 0], colors.rubber)
        },
      )
      addPart(
        root,
        { id: 'silicon_die', label: '内部硅晶圆芯片与承载岛', explodeAxis: [0, 0.25, 0], explodeDistance: 0.12 },
        (b) => {
          b.box([bodyLen * 0.36, 0.0006, 0.0024], [0, 0.0043, 0], colors.brass, 'metal')
        },
      )
      addPart(
        root,
        { id: 'dip_pins', label: `双列直插 ${pairs * 2} 脚金属引线框`, explodeAxis: [0, -1, 0], explodeDistance: 0.46 },
        (b) => {
          for (let i = 0; i < pairs; i++) {
            const x = (i - (pairs - 1) / 2) * pitch
            for (const sign of [-1, 1]) {
              b.box([0.00055, 0.0022, 0.00035], [x, 0.0011, sign * 0.0047], colors.metal, 'metal')
              b.box([0.00065, 0.0016, 0.0018], [x, 0.0031, sign * 0.0038], colors.metal, 'metal')
            }
          }
        },
      )
      break
    }
    case 'to220':
      addPart(
        root,
        { id: 'heatsink_tab', label: '金属散热背板与安装孔', explodeAxis: [0, 0.45, -0.9], explodeDistance: 0.5 },
        (b) => {
          b.box([0.01, 0.012, 0.0014], [0, 0.0194, -0.0016], colors.metal, 'metal')
          b.cylinder(0.0018, 0.0015, [0, 0.0228, -0.0016], colors.dark, frontRotation, 'paint', 10)
        },
      )
      addPart(
        root,
        { id: 'epoxy_body', label: 'TO-220 环氧塑封主体', explodeAxis: [0, 0.2, 1], explodeDistance: 0.46 },
        (b) => {
          b.box([0.01, 0.0092, 0.0042], [0, 0.0145, 0.0002], colors.dark)
        },
      )
      addPart(
        root,
        { id: 'power_die', label: '功率半导体晶圆芯片', explodeAxis: [0, 0.6, 0.2], explodeDistance: 0.25 },
        (b) => {
          b.box([0.0042, 0.0042, 0.0005], [0, 0.0146, -0.0006], colors.brass, 'metal')
        },
      )
      addPart(
        root,
        { id: 'pins', label: '三根大电流金属引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
        (b) => {
          for (const x of [-0.00254, 0, 0.00254]) {
            b.box([0.0008, 0.01, 0.0005], [x, 0.005, 0], colors.metal, 'metal')
          }
        },
      )
      break
    case 'inductor':
      addPart(
        root,
        { id: 'ferrite_top', label: '铁氧体工字磁芯（上磁盖）', explodeAxis: [0, 1, 0], explodeDistance: 0.56 },
        (b) => {
          b.cylinder(0.0058, 0.0018, [0, 0.0132, 0], colors.dark, [0, 0, 0], 'paint', 12)
        },
      )
      addPart(
        root,
        { id: 'ferrite_core', label: '铁氧体中心磁柱与下磁底', explodeAxis: [0, -0.4, -0.9], explodeDistance: 0.4 },
        (b) => {
          b.cylinder(0.0026, 0.0085, [0, 0.009, 0], colors.dark, [0, 0, 0], 'paint', 12)
          b.cylinder(0.0058, 0.0018, [0, 0.0048, 0], colors.dark, [0, 0, 0], 'paint', 12)
        },
      )
      addPart(
        root,
        { id: 'copper_winding', label: '多层漆包铜线绕组', explodeAxis: [0, 0.2, 1], explodeDistance: 0.48 },
        (b) => {
          b.cylinder(0.0049, 0.0066, [0, 0.009, 0], 'hsl(28, 66%, 44%)', [0, 0, 0], 'metal', 14)
          for (let i = 0; i < 4; i++) {
            b.cylinder(0.0052, 0.0006, [0, 0.0068 + i * 0.0015, 0], colors.brass, [0, 0, 0], 'metal', 12)
          }
        },
      )
      addPart(root, { id: 'leads', label: '底部镀锡引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.5 }, (b) => {
        for (const x of [-0.0025, 0.0025]) b.rod([x, 0, 0], [x, 0.0042, 0], 0.00035)
      })
      break
    case 'transformer':
      // Realistic 7-part EI laminated audio/power transformer assembly!
      addPart(
        root,
        { id: 'ei_core_e', label: 'EI 硅钢片铁芯（E 型叠片组）', explodeAxis: [0, 0.9, -0.4], explodeDistance: 0.54 },
        (b) => {
          // Outer E-core limbs (left, right, top yoke, center leg) leaving real window cutouts for windings
          b.box([0.007, 0.029, 0.017], [-0.0175, 0.0215, 0], colors.frame, 'metal')
          b.box([0.007, 0.029, 0.017], [0.0175, 0.0215, 0], colors.frame, 'metal')
          b.box([0.042, 0.0065, 0.017], [0, 0.03275, 0], colors.frame, 'metal')
          b.box([0.01, 0.026, 0.017], [0, 0.02, 0], colors.frame, 'metal')
        },
      )
      addPart(
        root,
        { id: 'ei_core_i', label: 'EI 硅钢片铁芯（I 型底轭片）', explodeAxis: [0, -0.85, -0.5], explodeDistance: 0.44 },
        (b) => {
          b.box([0.042, 0.0055, 0.017], [0, 0.0085, 0], colors.frame, 'metal')
        },
      )
      addPart(
        root,
        { id: 'bobbin', label: '工程塑料绝缘线圈骨架', explodeAxis: [0, 0, -1], explodeDistance: 0.5 },
        (b) => {
          // Top/bottom flanges + central sleeve
          b.box([0.026, 0.0022, 0.029], [0, 0.0292, 0], colors.dark)
          b.box([0.026, 0.0022, 0.029], [0, 0.0112, 0], colors.dark)
          b.box([0.0125, 0.018, 0.0195], [0, 0.0202, 0], colors.dark)
        },
      )
      addPart(
        root,
        { id: 'primary_winding', label: '初级漆包铜线绕组', explodeAxis: [-1, 0.15, 0.3], explodeDistance: 0.48 },
        (b) => {
          b.box([0.019, 0.0155, 0.0235], [0, 0.0202, 0], 'hsl(25, 68%, 42%)', 'metal')
        },
      )
      addPart(
        root,
        { id: 'secondary_winding', label: '次级绕组与黄色绝缘胶带', explodeAxis: [1, 0.15, 0.3], explodeDistance: 0.5 },
        (b) => {
          b.box([0.0235, 0.0148, 0.0268], [0, 0.0202, 0], colors.yellow, 'paint')
          b.box([0.024, 0.0025, 0.0274], [0, 0.0255, 0], 'hsl(28, 70%, 46%)', 'metal')
          b.box([0.024, 0.0025, 0.0274], [0, 0.0148, 0], 'hsl(28, 70%, 46%)', 'metal')
        },
      )
      addPart(
        root,
        { id: 'clamp_frame', label: '金属屏蔽夹箍与安装耳', explodeAxis: [0, 0.35, 1], explodeDistance: 0.56 },
        (b) => {
          b.box([0.045, 0.0025, 0.019], [0, 0.0365, 0], colors.metal, 'metal')
          b.box([0.0025, 0.032, 0.019], [-0.0218, 0.021, 0], colors.metal, 'metal')
          b.box([0.0025, 0.032, 0.019], [0.0218, 0.021, 0], colors.metal, 'metal')
          b.box([0.054, 0.0022, 0.018], [0, 0.0052, 0], colors.metal, 'metal')
        },
      )
      addPart(
        root,
        {
          id: 'solder_pins',
          label: '初/次级引出焊片（含中心抽头）',
          explodeAxis: [0, -1, 0.35],
          explodeDistance: 0.54,
        },
        (b) => {
          for (const x of [-0.01, 0.01]) {
            b.box([0.0014, 0.0052, 0.0008], [x, 0.0026, -0.01], colors.brass, 'metal')
          }
          for (const x of [-0.01, 0, 0.01]) {
            b.box([0.0014, 0.0052, 0.0008], [x, 0.0026, 0.01], colors.brass, 'metal')
          }
        },
      )
      break
    case 'relay':
      addPart(
        root,
        { id: 'dust_cover', label: '蓝色防尘保护外罩', explodeAxis: [0, 1, 0], explodeDistance: 0.62 },
        (b) => {
          b.add(roundedBox(0.019, 0.015, 0.0155, 0.001), colors.blue, [0, 0.012, 0])
        },
      )
      addPart(
        root,
        { id: 'coil_core', label: '电磁铁芯与漆包激励线圈', explodeAxis: [-0.9, 0.2, 0], explodeDistance: 0.45 },
        (b) => {
          b.cylinder(0.0042, 0.009, [-0.0038, 0.0105, 0], 'hsl(26, 68%, 42%)', [0, 0, 0], 'metal', 12)
          b.cylinder(0.0018, 0.0105, [-0.0038, 0.0105, 0], colors.frame, [0, 0, 0], 'metal', 10)
        },
      )
      addPart(
        root,
        {
          id: 'armature_contacts',
          label: '衔铁簧片与常开/常闭触点组',
          explodeAxis: [0.9, 0.35, 0],
          explodeDistance: 0.48,
        },
        (b) => {
          b.box([0.0075, 0.001, 0.0045], [0.001, 0.0155, 0], colors.metal, 'metal')
          b.box([0.0012, 0.0085, 0.003], [0.0052, 0.0105, 0], colors.brass, 'metal')
          b.box([0.0014, 0.0022, 0.0025], [0.0052, 0.0105, -0.0038], colors.metal, 'metal')
          b.box([0.0014, 0.0022, 0.0025], [0.0052, 0.0105, 0.0038], colors.metal, 'metal')
        },
      )
      addPart(
        root,
        { id: 'base_pins', label: '绝缘底座与 5 脚接线端子', explodeAxis: [0, -1, 0], explodeDistance: 0.46 },
        (b) => {
          b.box([0.0182, 0.0016, 0.0148], [0, 0.0046, 0], colors.dark)
          for (const [x, z] of [
            [-0.006, -0.0045],
            [-0.006, 0.0045],
            [-0.006, 0],
            [0.006, -0.0045],
            [0.006, 0.0045],
          ] as const) {
            b.box([0.0009, 0.004, 0.0006], [x, 0.002, z], colors.brass, 'metal')
          }
        },
      )
      break
    case 'segment7':
      addPart(
        root,
        { id: 'faceplate', label: '黑色遮光面板框架', explodeAxis: [0, 0, 1], explodeDistance: 0.56 },
        (b) => {
          b.box([0.012, 0.0182, 0.001], [0, 0.0135, 0.0038], colors.rubber)
        },
      )
      addPart(
        root,
        { id: 'led_segments', label: 'a~g 七段发光导光柱与小数点', explodeAxis: [0, 0.25, 1], explodeDistance: 0.36 },
        (b) => {
          for (const y of [0.0195, 0.0135, 0.0075]) b.box([0.0056, 0.0011, 0.0006], [-0.0006, y, 0.0043], colors.red)
          for (const [x, y] of [
            [-0.0036, 0.0165],
            [0.0024, 0.0165],
            [-0.0036, 0.0105],
            [0.0024, 0.0105],
          ] as const) {
            b.box([0.0011, 0.005, 0.0006], [x, y, 0.0043], colors.red)
          }
          b.cylinder(0.0007, 0.0006, [0.0042, 0.0072, 0.0043], colors.red, frontRotation, 'paint', 8)
        },
      )
      addPart(
        root,
        { id: 'housing_pcb', label: '白色反射腔与内部 PCB 基板', explodeAxis: [0, 0, -1], explodeDistance: 0.42 },
        (b) => {
          b.box([0.0126, 0.019, 0.0068], [0, 0.0135, 0], colors.dark)
        },
      )
      addPart(
        root,
        { id: 'pins', label: '上下双排 10 脚引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
        (b) => {
          for (let i = 0; i < 5; i++) {
            const x = (i - 2) * 0.00254
            for (const z of [-0.003, 0.003]) b.rod([x, 0, z], [x, 0.0042, z], 0.00025)
          }
        },
      )
      break
    case 'speaker':
      addPart(
        root,
        { id: 'dust_cap', label: '防尘帽与折环压边', explodeAxis: [0, 1, 0], explodeDistance: 0.72 },
        (b) => {
          b.cylinder(0.0175, 0.0016, [0, 0.0176, 0], colors.rubber, [0, 0, 0], 'paint', 14)
          b.cylinder(0.0055, 0.0024, [0, 0.0182, 0], colors.frame, [0, 0, 0], 'paint', 12)
        },
      )
      addPart(
        root,
        { id: 'cone_diaphragm', label: '锥形振膜纸盆', explodeAxis: [0, 1, 0], explodeDistance: 0.48 },
        (b) => {
          b.add(new THREE.CylinderGeometry(0.0175, 0.0065, 0.008, 14), colors.dark, [0, 0.0135, 0])
        },
      )
      addPart(
        root,
        { id: 'voice_coil', label: '铜线音圈绕组', explodeAxis: [0, 0.45, 0.5], explodeDistance: 0.34 },
        (b) => {
          b.cylinder(0.0062, 0.005, [0, 0.009, 0], 'hsl(26, 68%, 44%)', [0, 0, 0], 'metal', 12)
        },
      )
      addPart(
        root,
        { id: 'basket', label: '金属盆架（支架）', explodeAxis: [0, 0, -0.8], explodeDistance: 0.36 },
        (b) => {
          b.add(new THREE.CylinderGeometry(0.019, 0.0115, 0.009, 14), colors.frame, [0, 0.012, 0], [0, 0, 0], 'metal')
        },
      )
      addPart(
        root,
        { id: 'magnet_terminals', label: '永磁铁磁路与正负焊片', explodeAxis: [0, -1, 0], explodeDistance: 0.46 },
        (b) => {
          b.cylinder(0.012, 0.0076, [0, 0.004, 0], colors.metal, [0, 0, 0], 'metal', 14)
          for (const x of [-0.006, 0.006]) b.box([0.002, 0.005, 0.0006], [x, 0.003, 0.013], colors.brass, 'metal')
        },
      )
      break
    case 'motor':
      addPart(
        root,
        { id: 'shaft_front', label: '输出转轴与前端轴承盖', explodeAxis: [0, 0, 1], explodeDistance: 0.62 },
        (b) => {
          b.cylinder(0.0072, 0.005, [0, 0.018, 0.019], colors.frame, frontRotation, 'metal', 12)
          b.cylinder(0.0025, 0.014, [0, 0.018, 0.028], colors.metal, frontRotation, 'metal', 10)
        },
      )
      addPart(
        root,
        { id: 'stator_shell', label: '金属定子机壳（含永磁极）', explodeAxis: [0, 1, 0], explodeDistance: 0.48 },
        (b) => {
          b.cylinder(0.018, 0.042, [0, 0.018, -0.004], colors.metal, frontRotation, 'metal', 14)
        },
      )
      addPart(
        root,
        { id: 'rotor_armature', label: '转子硅钢电枢与铜绕组', explodeAxis: [0, 0.15, 0.25], explodeDistance: 0.18 },
        (b) => {
          b.cylinder(0.012, 0.028, [0, 0.018, -0.004], 'hsl(26, 68%, 44%)', frontRotation, 'metal', 12)
        },
      )
      addPart(
        root,
        { id: 'rear_brushes', label: '后端电刷盖与直流电源端子', explodeAxis: [0, 0, -1], explodeDistance: 0.56 },
        (b) => {
          b.cylinder(0.017, 0.006, [0, 0.018, -0.028], colors.dark, frontRotation, 'paint', 14)
          for (const x of [-0.006, 0.006]) b.box([0.0025, 0.006, 0.0008], [x, 0.018, -0.032], colors.brass, 'metal')
        },
      )
      break
    case 'crystal':
      addPart(
        root,
        { id: 'metal_can', label: '金属密封屏蔽外壳（HC-49）', explodeAxis: [0, 1, 0], explodeDistance: 0.58 },
        (b) => {
          b.add(roundedBox(0.011, 0.011, 0.0045, 0.002), colors.metal, [0, 0.011, 0], [0, 0, 0], 'metal')
        },
      )
      addPart(
        root,
        { id: 'quartz_plate', label: '石英晶体压电片与银电极', explodeAxis: [0, 0.2, 1], explodeDistance: 0.42 },
        (b) => {
          b.cylinder(0.0036, 0.0006, [0, 0.0108, 0], colors.light, frontRotation, 'paint', 12)
          b.cylinder(0.0022, 0.0008, [0, 0.0108, 0], colors.brass, frontRotation, 'metal', 10)
        },
      )
      addPart(
        root,
        { id: 'base_pins', label: '玻璃绝缘底座与双引脚', explodeAxis: [0, -1, 0], explodeDistance: 0.48 },
        (b) => {
          b.box([0.0118, 0.0014, 0.005], [0, 0.0055, 0], colors.frame, 'metal')
          for (const x of [-0.0024, 0.0024]) b.rod([x, 0, 0], [x, 0.0052, 0], 0.00025)
        },
      )
      break
    case 'screwdriver':
      addPart(root, { id: 'handle', label: '绝缘防滑手柄', explodeAxis: [0, 0, -1], explodeDistance: 0.46 }, (b) => {
        b.cylinder(0.013, 0.088, [0, 0.014, -0.05], colors.red, frontRotation, 'paint', 12)
        b.cylinder(0.0145, 0.01, [0, 0.014, -0.002], colors.yellow, frontRotation, 'paint', 12)
      })
      addPart(
        root,
        { id: 'blade', label: '铬钒钢批杆与一字刀头', explodeAxis: [0, 0, 1], explodeDistance: 0.46 },
        (b) => {
          b.cylinder(0.0025, 0.085, [0, 0.014, 0.044], colors.metal, frontRotation, 'metal', 10)
          b.box([0.006, 0.0014, 0.01], [0, 0.014, 0.091], colors.metal, 'metal')
        },
      )
      break
    case 'soldering-iron':
      addPart(
        root,
        { id: 'handle', label: '耐热绝缘手柄与尾护套', explodeAxis: [0, 0, -1], explodeDistance: 0.45 },
        (b) => {
          b.cylinder(0.011, 0.105, [0, 0.012, -0.05], colors.blue, frontRotation, 'paint', 12)
          b.cylinder(0.007, 0.012, [0, 0.012, -0.108], colors.dark, frontRotation, 'paint', 10)
        },
      )
      addPart(
        root,
        { id: 'heater_barrel', label: '不锈钢发热芯护筒', explodeAxis: [0, 0.3, 0.4], explodeDistance: 0.3 },
        (b) => {
          b.cylinder(0.0048, 0.072, [0, 0.012, 0.038], colors.metal, frontRotation, 'metal', 12)
        },
      )
      addPart(
        root,
        { id: 'tip', label: '紫铜镀铁长寿命烙铁头', explodeAxis: [0, 0, 1], explodeDistance: 0.56 },
        (b) => {
          b.cylinder(0.0022, 0.024, [0, 0.012, 0.086], colors.brass, frontRotation, 'metal', 10)
        },
      )
      break
    case 'wire-stripper':
      addPart(root, { id: 'handles', label: '绝缘双色握柄', explodeAxis: [0, 0, -1], explodeDistance: 0.46 }, (b) => {
        for (const sign of [-1, 1]) {
          b.add(roundedBox(0.012, 0.014, 0.095, 0.003), colors.red, [sign * 0.016, 0.009, -0.036], [0, sign * 0.14, 0])
        }
      })
      addPart(root, { id: 'pivot', label: '中心铰链销轴', explodeAxis: [0, 1, 0], explodeDistance: 0.42 }, (b) => {
        b.cylinder(0.0055, 0.01, [0, 0.009, 0.016], colors.frame, [0, 0, 0], 'metal', 12)
      })
      addPart(root, { id: 'jaws', label: '多规格剥线刀口钳头', explodeAxis: [0, 0, 1], explodeDistance: 0.46 }, (b) => {
        for (const sign of [-1, 1]) {
          b.add(
            new THREE.BoxGeometry(0.009, 0.007, 0.058),
            colors.metal,
            [sign * 0.006, 0.009, 0.042],
            [0, -sign * 0.12, 0],
            'metal',
          )
        }
      })
      break
    case 'test-pencil':
      addPart(
        root,
        {
          id: 'barrel',
          label: '透明绝缘笔身（含内部限流电阻与氖管）',
          explodeAxis: [0, 0.3, -0.3],
          explodeDistance: 0.34,
        },
        (b) => {
          b.cylinder(0.0075, 0.086, [0, 0.009, -0.028], colors.yellow, frontRotation, 'paint', 12)
        },
      )
      addPart(
        root,
        { id: 'tail_clip', label: '尾部手触金属极与笔夹', explodeAxis: [0, 0, -1], explodeDistance: 0.52 },
        (b) => {
          b.cylinder(0.0078, 0.014, [0, 0.009, -0.076], colors.metal, frontRotation, 'metal', 12)
          b.box([0.003, 0.005, 0.046], [0, 0.016, -0.042], colors.metal, 'metal')
        },
      )
      addPart(
        root,
        { id: 'probe_tip', label: '绝缘护套与金属测电探针', explodeAxis: [0, 0, 1], explodeDistance: 0.52 },
        (b) => {
          b.cylinder(0.0035, 0.042, [0, 0.009, 0.036], colors.dark, frontRotation, 'paint', 10)
          b.box([0.004, 0.0012, 0.014], [0, 0.009, 0.063], colors.metal, 'metal')
        },
      )
      break
    case 'banana-jack':
      addPart(
        root,
        { id: 'insulator', label: '安全护套绝缘外壳', explodeAxis: [0, 0, 1], explodeDistance: 0.48 },
        (b) => {
          const profile = [
            new THREE.Vector2(0.002, 0),
            new THREE.Vector2(0.002, 0.008),
            new THREE.Vector2(0.0049, 0.008),
            new THREE.Vector2(0.0055, 0.007),
            new THREE.Vector2(0.0055, 0),
            new THREE.Vector2(0.002, 0),
          ]
          b.add(new THREE.LatheGeometry(profile, 14), colors.red, [0, 0.0055, 0.004], frontRotation)
          b.add(new THREE.CircleGeometry(0.00195, 14), colors.rubber, [0, 0.0055, 0.0041])
        },
      )
      addPart(
        root,
        { id: 'metal_barrel', label: '4 mm 黄铜导电插孔与螺纹螺柱', explodeAxis: [0, 0, -1], explodeDistance: 0.48 },
        (b) => {
          b.cylinder(0.0032, 0.016, [0, 0.0055, -0.004], colors.metal, frontRotation, 'metal', 12)
          b.add(new THREE.RingGeometry(0.002, 0.0024, 14), colors.metal, [0, 0.0055, 0.0121], [0, 0, 0], 'metal')
          for (let index = 0; index < 5; index++) {
            b.cylinder(0.00355, 0.0006, [0, 0.0055, -0.009 + index * 0.0015], colors.metal, frontRotation, 'metal', 10)
          }
        },
      )
      break
  }
}

function fitComponent(root: THREE.Group, dimensions: Vector3Tuple): void {
  root.updateMatrixWorld(true)
  const bounds = new THREE.Box3().setFromObject(root)
  const size = bounds.getSize(new THREE.Vector3())
  const center = bounds.getCenter(new THREE.Vector3())
  const scale = new THREE.Vector3(
    dimensions[0] / 1000 / size.x,
    dimensions[1] / 1000 / size.y,
    dimensions[2] / 1000 / size.z,
  )
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.geometry.translate(-center.x, -bounds.min.y, -center.z)
      node.geometry.scale(scale.x, scale.y, scale.z)
    }
  })
}

export function buildAsset(definition: AssetDefinition, panelTexture?: THREE.Texture): THREE.Group {
  if (definition.sourceFile) throw new Error(`External asset ${definition.id} must use its source-file importer`)
  const root = new THREE.Group()
  root.name = definition.id
  root.userData = {
    assetId: definition.id,
    name: definition.name,
    kind: definition.kind,
    units: 'meters',
    front: '+Z',
    origin: 'bottom-installation-center',
    dimensionsMm: definition.dimensionsMm,
    estimatedDimensions: definition.estimatedDimensions,
    ...(definition.mounting ? { mounting: definition.mounting } : {}),
  }
  const batch = new MeshBatch()
  if (definition.bodyStyle === 'bench') {
    addBench(root, batch, definition, panelTexture)
    batch.finish(root)
  } else if (definition.bodyStyle === 'component') {
    if (!definition.componentStyle) throw new Error(`Missing component style for ${definition.id}`)
    addComponentParts(root, definition.componentStyle)
    fitComponent(root, definition.dimensionsMm)
  } else {
    addHousing(batch, definition)
    addPanel(root, definition, panelTexture)
    addJacks(root, batch, definition)
    for (const control of definition.controls) addControl(root, batch, definition, control)
    addScreensAndLeds(root, batch, definition)
    batch.finish(root)
  }
  root.updateMatrixWorld(true)
  return root
}
