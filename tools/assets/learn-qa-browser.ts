import {
  Box3,
  Color,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  Plane,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  type Texture,
  Vector3,
  WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js'

interface QaItem {
  id: string
  title: string
  subcategory: string
  photo: string
  model: string
}

interface QaMetric {
  id: string
  title: string
  subcategory: string
  model: string
  triangles: number
  meshCount: number
  partCount: number
  partLabels: string[]
}

declare global {
  interface Window {
    learnQaGallery: { done: boolean; count: number; total: number; metrics: QaMetric[]; error?: string }
  }
}

window.learnQaGallery = { done: false, count: 0, total: 0, metrics: [] }

function parseAxis(raw: unknown): Vector3 | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null
  const x = Number(raw[0])
  const y = Number(raw[1])
  const z = Number(raw[2])
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
  const v = new Vector3(x, y, z)
  return v.lengthSq() > 1e-6 ? v.normalize() : new Vector3(0, 0, 0)
}

async function renderItem(
  renderer: WebGLRenderer,
  loader: GLTFLoader,
  envMap: Texture | null,
  item: QaItem,
): Promise<{ front: string; explode: string; section: string; metric: QaMetric }> {
  const gltf = await loader.loadAsync(`/content/${item.model}`)
  const root = gltf.scene

  const rawBox = new Box3().setFromObject(root)
  const size = rawBox.getSize(new Vector3())
  const center = rawBox.getCenter(new Vector3())
  const maxDim = Math.max(size.x, size.y, size.z, 1e-4)
  const scale = 1.15 / maxDim
  root.scale.setScalar(scale)
  root.position.set(-center.x * scale, -rawBox.min.y * scale + 0.04, -center.z * scale)
  root.updateMatrixWorld(true)

  const normBox = new Box3().setFromObject(root)
  const normCenter = normBox.getCenter(new Vector3())
  const halfDepth = Math.max((normBox.max.z - normBox.min.z) * 0.55, 0.35)

  const entries: {
    mesh: Mesh
    basePos: Vector3
    dir: Vector3
    dist: number
    mats: MeshStandardMaterial[]
  }[] = []
  let triangles = 0
  const partMap = new Map<string, string>()

  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    triangles += (obj.geometry.index?.count ?? obj.geometry.getAttribute('position').count) / 3
    const ud = obj.userData as Record<string, unknown> | undefined
    const pid = typeof ud?.partId === 'string' ? ud.partId : ''
    const plabel = typeof ud?.partLabel === 'string' ? ud.partLabel : ''
    if (pid && plabel && !partMap.has(pid)) partMap.set(pid, plabel)
    const dir = parseAxis(ud?.explodeAxis) ?? new Vector3(0, 1, 0)
    const dist = typeof ud?.explodeDistance === 'number' ? ud.explodeDistance * 0.72 : 0.35

    const rawMats = Array.isArray(obj.material) ? obj.material : [obj.material]
    const mats: MeshStandardMaterial[] = []
    for (const m of rawMats) {
      if (m instanceof MeshStandardMaterial) {
        m.side = DoubleSide
        m.clipShadows = true
        const isGlass = m.transparent || m.opacity < 0.99 || ud?.translucent === true
        if (isGlass) {
          m.transparent = true
          m.depthWrite = false
          obj.renderOrder = 2
        } else {
          obj.renderOrder = 0
        }
        mats.push(m)
      }
    }
    entries.push({ mesh: obj, basePos: obj.position.clone(), dir, dist, mats })
  })

  const scene = new Scene()
  scene.background = new Color('hsl(210, 8%, 96%)')
  if (envMap) {
    scene.environment = envMap
    scene.environmentIntensity = 0.72
  }
  scene.add(root)
  scene.add(new HemisphereLight('white', 'hsl(210, 12%, 44%)', 1.85))
  const key = new DirectionalLight('white', 2.4)
  key.position.set(2.6, 4.2, 3.8)
  scene.add(key)
  const rim = new DirectionalLight('hsl(210, 25%, 92%)', 0.9)
  rim.position.set(-2.5, 2.0, -2.5)
  scene.add(rim)

  const camera = new PerspectiveCamera(35, 320 / 240, 0.02, 30)
  camera.position.set(1.45, normCenter.y + 0.65, 1.85)
  camera.lookAt(normCenter.x, normCenter.y, normCenter.z)

  // 1. Standard 3/4 view
  renderer.localClippingEnabled = false
  renderer.render(scene, camera)
  const front = renderer.domElement.toDataURL('image/png')

  // 2. Exploded 65%
  const invScale = 1 / Math.max(scale, 1e-3)
  for (const e of entries) {
    e.mesh.position.copy(e.basePos).addScaledVector(e.dir, 0.65 * e.dist * invScale)
  }
  camera.position.set(1.95, normCenter.y + 0.85, 2.4)
  camera.lookAt(normCenter.x, normCenter.y, normCenter.z)
  renderer.render(scene, camera)
  const explode = renderer.domElement.toDataURL('image/png')

  // 3. Section cut Z = 0
  const clipPlane = new Plane(new Vector3(0, 0, -1), normCenter.z + 0.02 * halfDepth)
  for (const e of entries) {
    e.mesh.position.copy(e.basePos)
    for (const m of e.mats) {
      m.clippingPlanes = [clipPlane]
      m.needsUpdate = true
    }
  }
  camera.position.set(1.25, normCenter.y + 0.55, 1.85)
  camera.lookAt(normCenter.x, normCenter.y, normCenter.z)
  renderer.localClippingEnabled = true
  renderer.render(scene, camera)
  const section = renderer.domElement.toDataURL('image/png')

  // Dispose GPU buffers
  for (const e of entries) {
    e.mesh.geometry.dispose()
    for (const m of e.mats) {
      m.map?.dispose()
      m.dispose()
    }
  }

  return {
    front,
    explode,
    section,
    metric: {
      id: item.id,
      title: item.title,
      subcategory: item.subcategory,
      model: item.model,
      triangles: Math.round(triangles),
      meshCount: entries.length,
      partCount: partMap.size,
      partLabels: [...partMap.values()],
    },
  }
}

async function run() {
  const params = new URLSearchParams(window.location.search)
  const start = Number(params.get('start') ?? '0')
  const limit = Number(params.get('limit') ?? '10')
  const allItems: QaItem[] = await (await fetch('/items.json')).json()
  const items = allItems.slice(start, start + limit)
  window.learnQaGallery.total = items.length

  const host = document.querySelector('main')
  if (!host) throw new Error('Missing main container')

  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(320, 240)
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = NeutralToneMapping
  const loader = new GLTFLoader()
  const pmrem = new PMREMGenerator(renderer)
  let envMap: Texture | null = null
  try {
    const hdr = await new RGBELoader().loadAsync('/resources/hdri/studio_small_09_1k.hdr')
    envMap = pmrem.fromEquirectangular(hdr).texture
    hdr.dispose()
    for (const item of items) {
      const { front, explode, section, metric } = await renderItem(renderer, loader, envMap, item)
      const row = document.createElement('section')
      row.className = 'qa-row'

      const head = document.createElement('header')
      head.innerHTML = `<strong>${item.title}</strong><code>${item.id} · ${item.subcategory} · ${metric.triangles} tris · ${metric.partCount} 部件（${metric.partLabels.join(' / ')}）</code>`
      row.append(head)

      const grid = document.createElement('div')
      grid.className = 'qa-grid'
      const views: [string, string][] = [
        ['实物照片', `/content/${item.photo}`],
        ['3D 外观', front],
        ['3D 爆炸 65%', explode],
        ['3D 剖切 Z=0', section],
      ]
      for (const [label, src] of views) {
        const fig = document.createElement('figure')
        const img = new Image()
        img.src = src
        img.alt = `${item.id} ${label}`
        await img.decode()
        const cap = document.createElement('figcaption')
        cap.textContent = label
        fig.append(img, cap)
        grid.append(fig)
      }
      row.append(grid)
      host.append(row)
      window.learnQaGallery.metrics.push(metric)
      window.learnQaGallery.count++
    }
  } finally {
    envMap?.dispose()
    pmrem.dispose()
    renderer.dispose()
  }
}

run()
  .catch((error: unknown) => {
    window.learnQaGallery.error = error instanceof Error ? (error.stack ?? error.message) : String(error)
  })
  .finally(() => {
    window.learnQaGallery.done = true
  })
