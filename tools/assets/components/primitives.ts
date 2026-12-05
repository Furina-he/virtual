import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Vector3Tuple } from '../types.ts'

export type MaterialFinish =
  | 'matte'
  | 'glossy'
  | 'ceramic'
  | 'rubber'
  | 'pcb'
  | 'metal'
  | 'chrome'
  | 'copper'
  | 'brass'
  | 'gold'
  | 'ferrite'
  | 'glassClear'
  | 'glassTinted'
  | 'resinTranslucent'

interface FinishSpec {
  roughness: number
  metalness: number
  transparent?: boolean
  opacity?: number
  depthWrite?: boolean
  doubleSided?: boolean
}

const FINISH_SPECS: Record<MaterialFinish, FinishSpec> = {
  matte: { roughness: 0.76, metalness: 0.03 },
  glossy: { roughness: 0.28, metalness: 0.04 },
  ceramic: { roughness: 0.5, metalness: 0.02 },
  rubber: { roughness: 0.9, metalness: 0.01 },
  pcb: { roughness: 0.42, metalness: 0.08 },
  metal: { roughness: 0.34, metalness: 0.54 },
  chrome: { roughness: 0.22, metalness: 0.64 },
  copper: { roughness: 0.26, metalness: 0.64 },
  brass: { roughness: 0.28, metalness: 0.6 },
  gold: { roughness: 0.22, metalness: 0.66 },
  ferrite: { roughness: 0.6, metalness: 0.16 },
  glassClear: { roughness: 0.08, metalness: 0.02, transparent: true, opacity: 0.28, depthWrite: false },
  glassTinted: { roughness: 0.12, metalness: 0.04, transparent: true, opacity: 0.46, depthWrite: false },
  resinTranslucent: { roughness: 0.18, metalness: 0.03, transparent: true, opacity: 0.72, depthWrite: false },
}

export const PALETTE = {
  // Metals & conductors
  tin: 'hsl(210, 8%, 82%)',
  steel: 'hsl(210, 10%, 68%)',
  darkSteel: 'hsl(212, 12%, 44%)',
  chrome: 'hsl(210, 8%, 90%)',
  aluminum: 'hsl(210, 7%, 84%)',
  copper: 'hsl(24, 70%, 48%)',
  copperBright: 'hsl(25, 76%, 56%)',
  brass: 'hsl(43, 60%, 56%)',
  gold: 'hsl(45, 78%, 58%)',
  tungsten: 'hsl(220, 6%, 36%)',
  // Plastics, ceramics, substrates
  blackEpoxy: 'hsl(215, 9%, 20%)',
  charcoal: 'hsl(215, 8%, 27%)',
  darkGray: 'hsl(214, 8%, 36%)',
  midGray: 'hsl(212, 8%, 56%)',
  lightGray: 'hsl(210, 10%, 78%)',
  offWhite: 'hsl(42, 18%, 92%)',
  white: 'hsl(0, 0%, 96%)',
  ceramicCream: 'hsl(40, 26%, 86%)',
  cementWhite: 'hsl(42, 12%, 90%)',
  phenolicBrown: 'hsl(22, 42%, 32%)',
  tanResistor: 'hsl(38, 42%, 68%)',
  blueMetalFilm: 'hsl(204, 64%, 48%)',
  grayGreenFusible: 'hsl(152, 16%, 48%)',
  oliveEnamel: 'hsl(78, 22%, 36%)',
  // Caps & colored bodies
  ceramicOrange: 'hsl(26, 72%, 52%)',
  micaBrown: 'hsl(16, 46%, 32%)',
  yellowCap: 'hsl(47, 84%, 52%)',
  blueCap: 'hsl(212, 68%, 44%)',
  redCap: 'hsl(6, 70%, 46%)',
  greenCap: 'hsl(150, 48%, 38%)',
  skyBlueCap: 'hsl(202, 74%, 52%)',
  amberGlass: 'hsl(24, 86%, 50%)',
  clearGlass: 'hsl(202, 35%, 94%)',
  smokeGlass: 'hsl(220, 20%, 46%)',
  irPurpleGlass: 'hsl(236, 18%, 34%)',
  redLed: 'hsl(3, 82%, 50%)',
  // PCBs & accents
  pcbGreen: 'hsl(148, 56%, 24%)',
  pcbBlue: 'hsl(212, 64%, 34%)',
  pcbRed: 'hsl(2, 68%, 40%)',
  pcbBlack: 'hsl(216, 12%, 14%)',
  lcdGreen: 'hsl(78, 54%, 44%)',
  lcdText: 'hsl(120, 32%, 14%)',
  ferrite: 'hsl(218, 9%, 20%)',
  tapeYellow: 'hsl(46, 86%, 54%)',
  // Resistor color bands
  bandBlack: 'hsl(0, 0%, 10%)',
  bandBrown: 'hsl(24, 62%, 26%)',
  bandRed: 'hsl(2, 76%, 44%)',
  bandOrange: 'hsl(26, 88%, 50%)',
  bandYellow: 'hsl(50, 90%, 52%)',
  bandGreen: 'hsl(136, 58%, 34%)',
  bandBlue: 'hsl(216, 74%, 44%)',
  bandViolet: 'hsl(276, 56%, 46%)',
  bandGray: 'hsl(210, 6%, 50%)',
  bandWhite: 'hsl(0, 0%, 94%)',
  bandGold: 'hsl(44, 68%, 50%)',
  bandSilver: 'hsl(210, 8%, 74%)',
  // Wire insulation colors
  wireRed: 'hsl(3, 74%, 44%)',
  wireBlack: 'hsl(216, 10%, 14%)',
  wireYellow: 'hsl(48, 86%, 52%)',
  wireBlue: 'hsl(212, 72%, 44%)',
  wireGreen: 'hsl(144, 56%, 34%)',
  wireOrange: 'hsl(24, 86%, 50%)',
  wireBrown: 'hsl(22, 48%, 26%)',
} as const

export interface PartSpec {
  id: string
  label: string
  explodeAxis: Vector3Tuple
  explodeDistance?: number
}

export interface LabelSpec {
  widthMm: number
  heightMm: number
  pos: Vector3Tuple
  rot?: Vector3Tuple
  bg: string
  fg: string
  lines: string[]
  fontSize?: number
  borderColor?: string
  opaqueBg?: boolean
  pixelWidth?: number
  pixelHeight?: number
  roughness?: number
  metalness?: number
  align?: 'center' | 'left'
}

const MM = 0.001

function mmVec(v: Vector3Tuple): THREE.Vector3 {
  return new THREE.Vector3(v[0] * MM, v[1] * MM, v[2] * MM)
}

function makeRoundedBoxGeometry(w: number, h: number, d: number, r: number, curveSegs = 2): THREE.BufferGeometry {
  const bevel = Math.min(r * 0.3, w * 0.16, h * 0.16, d * 0.2)
  const hw = Math.max(0.00005, w / 2 - bevel)
  const hh = Math.max(0.00005, h / 2 - bevel)
  const corner = Math.max(0.00004, Math.min(r - bevel, hw * 0.48, hh * 0.48))
  const shape = new THREE.Shape()
  shape.moveTo(-hw + corner, -hh)
  shape.lineTo(hw - corner, -hh)
  shape.quadraticCurveTo(hw, -hh, hw, -hh + corner)
  shape.lineTo(hw, hh - corner)
  shape.quadraticCurveTo(hw, hh, hw - corner, hh)
  shape.lineTo(-hw + corner, hh)
  shape.quadraticCurveTo(-hw, hh, -hw, hh - corner)
  shape.lineTo(-hw, -hh + corner)
  shape.quadraticCurveTo(-hw, -hh, -hw + corner, -hh)
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.00005, d - bevel * 2),
    steps: 1,
    curveSegments: curveSegs,
    bevelEnabled: bevel > 0.00002,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  })
  geo.translate(0, 0, -(d - bevel * 2) / 2)
  return geo
}

function makeCanvasLabelTexture(spec: LabelSpec): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const pw = Math.min(512, spec.pixelWidth ?? 256)
  const ph = Math.min(512, spec.pixelHeight ?? 128)
  const canvas = document.createElement('canvas')
  canvas.width = pw
  canvas.height = ph
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const useOpaqueBg = Boolean(spec.opaqueBg || spec.borderColor)
  if (useOpaqueBg) {
    ctx.fillStyle = spec.bg
    ctx.fillRect(0, 0, pw, ph)
    if (spec.borderColor) {
      ctx.strokeStyle = spec.borderColor
      ctx.lineWidth = Math.max(2, Math.round(Math.min(pw, ph) * 0.03))
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, pw - ctx.lineWidth, ph - ctx.lineWidth)
    }
  } else {
    ctx.clearRect(0, 0, pw, ph)
  }

  const count = Math.max(1, spec.lines.length)
  const fontSize = spec.fontSize ?? Math.floor(Math.min(ph / (count + 0.65), pw * 0.22))
  ctx.fillStyle = spec.fg
  ctx.font = `700 ${fontSize}px "Asset Component Font", "Asset Panel Font"`
  ctx.textBaseline = 'middle'
  ctx.textAlign = spec.align === 'left' ? 'left' : 'center'
  const x = spec.align === 'left' ? Math.round(pw * 0.08) : pw / 2
  const lineH = ph / (count + 0.4)
  const startY = ph / 2 - ((count - 1) * lineH) / 2
  spec.lines.forEach((line, idx) => {
    ctx.fillText(line, x, startY + idx * lineH, pw * 0.9)
  })

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.userData.mimeType = 'image/webp'
  texture.needsUpdate = true
  return texture
}

export class PartBuilder {
  private readonly buckets: Map<MaterialFinish, THREE.BufferGeometry[]> = new Map()
  private readonly decals: THREE.Mesh[] = []

  addGeo(
    source: THREE.BufferGeometry,
    color: string,
    finish: MaterialFinish = 'matte',
    posMm: Vector3Tuple = [0, 0, 0],
    rot: Vector3Tuple = [0, 0, 0],
    scale: Vector3Tuple = [1, 1, 1],
  ): void {
    const geo = source.index ? source.toNonIndexed() : source.clone()
    if (geo !== source) source.dispose()
    geo.clearGroups()
    if (!geo.getAttribute('normal')) geo.computeVertexNormals()
    // Strip UV on untextured vertex-colored geometry so mergeGeometries never sees attribute mismatches.
    if (geo.getAttribute('uv')) geo.deleteAttribute('uv')
    const matrix = new THREE.Matrix4().compose(
      mmVec(posMm),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])),
      new THREE.Vector3(scale[0], scale[1], scale[2]),
    )
    geo.applyMatrix4(matrix)
    const tint = new THREE.Color(color)
    const count = geo.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) tint.toArray(colors, i * 3)
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const list = this.buckets.get(finish)
    if (list) list.push(geo)
    else this.buckets.set(finish, [geo])
  }

  box(
    sizeMm: Vector3Tuple,
    posMm: Vector3Tuple,
    color: string,
    finish: MaterialFinish = 'matte',
    rot: Vector3Tuple = [0, 0, 0],
  ): void {
    this.addGeo(new THREE.BoxGeometry(sizeMm[0] * MM, sizeMm[1] * MM, sizeMm[2] * MM), color, finish, posMm, rot)
  }

  roundedBox(
    sizeMm: Vector3Tuple,
    radiusMm: number,
    posMm: Vector3Tuple,
    color: string,
    finish: MaterialFinish = 'matte',
    rot: Vector3Tuple = [0, 0, 0],
    curveSegs = 2,
  ): void {
    this.addGeo(
      makeRoundedBoxGeometry(sizeMm[0] * MM, sizeMm[1] * MM, sizeMm[2] * MM, radiusMm * MM, curveSegs),
      color,
      finish,
      posMm,
      rot,
    )
  }

  cyl(
    rTopMm: number,
    rBotMm: number,
    hMm: number,
    posMm: Vector3Tuple,
    color: string,
    finish: MaterialFinish = 'matte',
    rot: Vector3Tuple = [0, 0, 0],
    segs = 16,
  ): void {
    this.addGeo(new THREE.CylinderGeometry(rTopMm * MM, rBotMm * MM, hMm * MM, segs), color, finish, posMm, rot)
  }

  cylinder(
    rMm: number,
    hMm: number,
    posMm: Vector3Tuple,
    color: string,
    finish: MaterialFinish = 'matte',
    rot: Vector3Tuple = [0, 0, 0],
    segs = 16,
  ): void {
    this.cyl(rMm, rMm, hMm, posMm, color, finish, rot, segs)
  }

  sphere(
    rMm: number,
    posMm: Vector3Tuple,
    color: string,
    finish: MaterialFinish = 'glossy',
    scale: Vector3Tuple = [1, 1, 1],
    segsW = 14,
    segsH = 10,
  ): void {
    this.addGeo(new THREE.SphereGeometry(rMm * MM, segsW, segsH), color, finish, posMm, [0, 0, 0], scale)
  }

  dome(
    rMm: number,
    posMm: Vector3Tuple,
    color: string,
    finish: MaterialFinish = 'glossy',
    rot: Vector3Tuple = [0, 0, 0],
    segsW = 14,
    segsH = 8,
  ): void {
    this.addGeo(
      new THREE.SphereGeometry(rMm * MM, segsW, segsH, 0, Math.PI * 2, 0, Math.PI / 2),
      color,
      finish,
      posMm,
      rot,
    )
  }

  torus(
    majorRMm: number,
    tubeRMm: number,
    posMm: Vector3Tuple,
    color: string,
    finish: MaterialFinish = 'ferrite',
    rot: Vector3Tuple = [0, 0, 0],
    radSegs = 10,
    tubSegs = 22,
  ): void {
    this.addGeo(new THREE.TorusGeometry(majorRMm * MM, tubeRMm * MM, radSegs, tubSegs), color, finish, posMm, rot)
  }

  lathe(
    profileMm: readonly [number, number][],
    posMm: Vector3Tuple,
    color: string,
    finish: MaterialFinish = 'metal',
    rot: Vector3Tuple = [0, 0, 0],
    segs = 20,
  ): void {
    const pts = profileMm.map(([r, y]) => new THREE.Vector2(Math.max(0.00001, r * MM), y * MM))
    this.addGeo(new THREE.LatheGeometry(pts, segs), color, finish, posMm, rot)
  }

  extrude(
    outerMm: readonly [number, number][],
    depthMm: number,
    posMm: Vector3Tuple,
    color: string,
    finish: MaterialFinish = 'metal',
    rot: Vector3Tuple = [0, 0, 0],
    holesMm: readonly (readonly [number, number][])[] = [],
    bevelMm = 0,
  ): void {
    const shape = new THREE.Shape()
    outerMm.forEach(([x, y], i) => {
      if (i === 0) shape.moveTo(x * MM, y * MM)
      else shape.lineTo(x * MM, y * MM)
    })
    shape.closePath()
    for (const holePts of holesMm) {
      const hole = new THREE.Path()
      holePts.forEach(([x, y], i) => {
        if (i === 0) hole.moveTo(x * MM, y * MM)
        else hole.lineTo(x * MM, y * MM)
      })
      hole.closePath()
      shape.holes.push(hole)
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depthMm * MM,
      steps: 1,
      bevelEnabled: bevelMm > 0,
      bevelThickness: bevelMm * MM,
      bevelSize: bevelMm * MM,
      bevelSegments: 1,
      curveSegments: 8,
    })
    geo.translate(0, 0, (-depthMm * MM) / 2)
    this.addGeo(geo, color, finish, posMm, rot)
  }

  rod(
    aMm: Vector3Tuple,
    bMm: Vector3Tuple,
    rMm: number,
    color: string = PALETTE.tin,
    finish: MaterialFinish = 'metal',
    segs = 8,
  ): void {
    const start = mmVec(aMm)
    const end = mmVec(bMm)
    const dir = end.clone().sub(start)
    const len = dir.length()
    if (len < 1e-6) return
    const geo = new THREE.CylinderGeometry(rMm * MM, rMm * MM, len, segs)
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize())
    const mid = start.add(end).multiplyScalar(0.5)
    geo.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)))
    this.addGeo(geo, color, finish)
  }

  tube(
    pointsMm: readonly Vector3Tuple[],
    rMm: number,
    color: string,
    finish: MaterialFinish = 'copper',
    tubularSegs?: number,
    radialSegs = 8,
    closed = false,
  ): void {
    if (pointsMm.length < 2) return
    const curve = new THREE.CatmullRomCurve3(
      pointsMm.map((p) => mmVec(p)),
      closed,
      'catmullrom',
      0.25,
    )
    const segs = tubularSegs ?? Math.max(12, (pointsMm.length - 1) * 4)
    const geo = new THREE.TubeGeometry(curve, segs, rMm * MM, radialSegs, closed)
    this.addGeo(geo, color, finish)
    if (!closed) {
      const first = pointsMm[0]
      const last = pointsMm[pointsMm.length - 1]
      if (first) this.sphere(rMm * 0.98, first, color, finish, [1, 1, 1], radialSegs, 4)
      if (last) this.sphere(rMm * 0.98, last, color, finish, [1, 1, 1], radialSegs, 4)
    }
  }

  helix(opts: {
    centerMm: Vector3Tuple
    axis: 'x' | 'y' | 'z'
    coilRMm: number
    wireRMm: number
    turns: number
    pitchMm: number
    color: string
    finish?: MaterialFinish
    ptsPerTurn?: number
    radialSegs?: number
    startAngle?: number
  }): void {
    const ptsPerTurn = opts.ptsPerTurn ?? 12
    const totalPts = Math.max(8, Math.round(opts.turns * ptsPerTurn))
    const totalLen = opts.turns * opts.pitchMm
    const startAngle = opts.startAngle ?? -Math.PI / 2
    const pts: Vector3Tuple[] = []
    for (let i = 0; i <= totalPts; i++) {
      const t = i / ptsPerTurn
      const a = startAngle + t * Math.PI * 2
      const along = -totalLen / 2 + t * opts.pitchMm
      const u = opts.coilRMm * Math.cos(a)
      const v = opts.coilRMm * Math.sin(a)
      if (opts.axis === 'x') {
        pts.push([opts.centerMm[0] + along, opts.centerMm[1] + v, opts.centerMm[2] + u])
      } else if (opts.axis === 'y') {
        pts.push([opts.centerMm[0] + u, opts.centerMm[1] + along, opts.centerMm[2] + v])
      } else {
        pts.push([opts.centerMm[0] + u, opts.centerMm[1] + v, opts.centerMm[2] + along])
      }
    }
    this.tube(pts, opts.wireRMm, opts.color, opts.finish ?? 'copper', totalPts, opts.radialSegs ?? 7, false)
  }

  toroidWinding(opts: {
    centerMm: Vector3Tuple
    majorRMm: number
    radialHalfMm: number
    axialHalfMm: number
    wireRMm: number
    turns: number
    coverage?: number
    color: string
    finish?: MaterialFinish
    ptsPerTurn?: number
    radialSegs?: number
    plane?: 'xz' | 'xy'
  }): void {
    const ptsPerTurn = opts.ptsPerTurn ?? 8
    const coverage = opts.coverage ?? 0.88
    const totalPts = Math.round(opts.turns * ptsPerTurn)
    const startPhi = Math.PI * (0.5 + (1 - coverage))
    const spanPhi = Math.PI * 2 * coverage
    const pts: Vector3Tuple[] = []
    for (let i = 0; i <= totalPts; i++) {
      const frac = i / totalPts
      const phi = startPhi + frac * spanPhi
      const theta = (i / ptsPerTurn) * Math.PI * 2
      const r = opts.majorRMm + opts.radialHalfMm * Math.cos(theta)
      const h = opts.axialHalfMm * Math.sin(theta)
      if (opts.plane === 'xy') {
        pts.push([opts.centerMm[0] + r * Math.cos(phi), opts.centerMm[1] + r * Math.sin(phi), opts.centerMm[2] + h])
      } else {
        pts.push([opts.centerMm[0] + r * Math.cos(phi), opts.centerMm[1] + h, opts.centerMm[2] + r * Math.sin(phi)])
      }
    }
    this.tube(pts, opts.wireRMm, opts.color, opts.finish ?? 'copper', totalPts, opts.radialSegs ?? 6, false)
  }

  hollowBox(
    outerSizeMm: Vector3Tuple,
    wallMm: number,
    posMm: Vector3Tuple,
    color: string,
    finish: MaterialFinish = 'glassClear',
    openBottom = true,
  ): void {
    const [w, h, d] = outerSizeMm
    const [cx, cy, cz] = posMm
    const t = Math.min(wallMm, w * 0.2, h * 0.2, d * 0.2)
    // Top wall
    this.box([w, t, d], [cx, cy + h / 2 - t / 2, cz], color, finish)
    // Bottom wall (optional)
    if (!openBottom) this.box([w, t, d], [cx, cy - h / 2 + t / 2, cz], color, finish)
    const sideH = openBottom ? h - t : h - t * 2
    const sideY = openBottom ? cy - t / 2 : cy
    // Front & Back
    this.box([w, sideH, t], [cx, sideY, cz + d / 2 - t / 2], color, finish)
    this.box([w, sideH, t], [cx, sideY, cz - d / 2 + t / 2], color, finish)
    // Left & Right
    this.box([t, sideH, d - t * 2], [cx - w / 2 + t / 2, sideY, cz], color, finish)
    this.box([t, sideH, d - t * 2], [cx + w / 2 - t / 2, sideY, cz], color, finish)
  }

  label(spec: LabelSpec): void {
    const tex = makeCanvasLabelTexture(spec)
    const useOpaqueBg = Boolean(spec.opaqueBg || spec.borderColor)
    const geo = new THREE.PlaneGeometry(spec.widthMm * MM, spec.heightMm * MM)
    const mat = new THREE.MeshStandardMaterial({
      name: `LABEL_${spec.lines[0]?.slice(0, 12) ?? 'text'}`,
      color: tex ? new THREE.Color('white') : new THREE.Color(spec.bg),
      map: tex,
      alphaTest: tex && !useOpaqueBg ? 0.15 : 0,
      roughness: spec.roughness ?? 0.55,
      metalness: spec.metalness ?? 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.copy(mmVec(spec.pos))
    if (spec.rot) mesh.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2])
    // Bake transform into geometry so every part mesh keeps identity position [0,0,0] for clean DeviceViewer3D explosion!
    mesh.updateMatrix()
    geo.applyMatrix4(mesh.matrix)
    mesh.position.set(0, 0, 0)
    mesh.rotation.set(0, 0, 0)
    mesh.scale.set(1, 1, 1)
    this.decals.push(mesh)
  }

  buildMeshes(meta: PartSpec): THREE.Mesh[] {
    const result: THREE.Mesh[] = []
    let subIdx = 0
    for (const [finish, geos] of this.buckets.entries()) {
      if (geos.length === 0) continue
      const merged = mergeGeometries(geos)
      if (!merged) throw new Error(`Failed to merge part ${meta.id} (${finish})`)
      for (const g of geos) g.dispose()
      const spec = FINISH_SPECS[finish]
      const mat = new THREE.MeshStandardMaterial({
        name: `PART_${meta.id}_${finish}`,
        vertexColors: true,
        roughness: spec.roughness,
        metalness: spec.metalness,
        transparent: spec.transparent ?? false,
        opacity: spec.opacity ?? 1,
        depthWrite: spec.depthWrite ?? true,
        side: spec.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      })
      const mesh = new THREE.Mesh(merged, mat)
      mesh.name =
        subIdx === 0 && this.buckets.size === 1 && this.decals.length === 0
          ? `PART_${meta.id}`
          : `PART_${meta.id}_${subIdx}`
      mesh.castShadow = !spec.transparent
      mesh.receiveShadow = !spec.transparent
      mesh.userData = {
        partId: meta.id,
        partLabel: meta.label,
        explodeAxis: meta.explodeAxis,
        explodeDistance: meta.explodeDistance ?? 0.45,
        ...(spec.transparent ? { translucent: true } : {}),
      }
      result.push(mesh)
      subIdx++
    }
    for (const decal of this.decals) {
      decal.name = `PART_${meta.id}_label_${subIdx}`
      decal.castShadow = false
      decal.receiveShadow = true
      decal.userData = {
        partId: meta.id,
        partLabel: meta.label,
        explodeAxis: meta.explodeAxis,
        explodeDistance: meta.explodeDistance ?? 0.45,
      }
      result.push(decal)
      subIdx++
    }
    return result
  }
}

export class ComponentAssembly {
  private readonly root: THREE.Group

  constructor(root: THREE.Group) {
    this.root = root
  }

  part(meta: PartSpec, build: (p: PartBuilder) => void): this {
    const builder = new PartBuilder()
    build(builder)
    for (const mesh of builder.buildMeshes(meta)) {
      this.root.add(mesh)
    }
    return this
  }
}

export type ComponentBuilderFn = (a: ComponentAssembly) => void
