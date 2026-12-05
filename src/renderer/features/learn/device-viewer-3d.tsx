import { CameraControls, ContactShadows, Environment, Html, useGLTF } from '@react-three/drei'
import { addAfterEffect, Canvas, useThree } from '@react-three/fiber'
import { Box, Image as ImageIcon, RotateCcw, Tag, ZoomIn } from 'lucide-react'
import { type ComponentRef, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Box3,
  CanvasTexture,
  DoubleSide,
  type Material,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  type Object3D,
  Plane,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { localEnvironment } from '@/three/asset-catalog'
import type { LearnResource } from '../../../shared/schema/learn'
import { resolveLearnModelUrl, resolveLearnPhotoUrl } from './learn-content'

type NamedPart = {
  id: string
  index: number
  label: string
  baseWorldCenter: Vector3
  direction: Vector3
  explodeDistance: number
}

type MeshEntry = {
  mesh: Mesh
  partId?: string
  basePosition: Vector3
  direction: Vector3
  explodeDistance: number
  semanticExplode: boolean
  materials: Material[]
  baseEmissiveIntensity: number[]
}

type SectionAxis = 'z' | 'x' | 'y'

const SECTION_AXIS_OPTIONS: readonly { value: SectionAxis; label: string }[] = [
  { value: 'z', label: '前后' },
  { value: 'x', label: '左右' },
  { value: 'y', label: '上下' },
]

function extractIcMarking(resource: LearnResource): string | null {
  if (resource.category !== 'ic') return null
  const firstToken = resource.title.trim().split(/\s+/)[0]
  return firstToken || resource.id.replace(/^ic-/i, '').toUpperCase()
}

function createIcMarkingTexture(marking: string): CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = 'hsl(210, 14%, 88%)'
  ctx.font = '700 46px "JetBrains Mono Variable", "JetBrains Mono", monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(marking, canvas.width / 2, canvas.height / 2, canvas.width * 0.9)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

function parseExplodeAxis(raw: unknown): Vector3 | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null
  const x = Number(raw[0])
  const y = Number(raw[1])
  const z = Number(raw[2])
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
  const vec = new Vector3(x, y, z)
  return vec.lengthSq() > 1e-6 ? vec.normalize() : new Vector3(0, 0, 0)
}

function DeviceModelScene({
  url,
  icMarking,
  explode,
  sectionEnabled,
  sectionAxis,
  sectionOffset,
  showLabels,
  activePartId,
  onSelectPart,
  onReady,
}: {
  url: string
  icMarking: string | null
  explode: number
  sectionEnabled: boolean
  sectionAxis: SectionAxis
  sectionOffset: number
  showLabels: boolean
  activePartId: string | null
  onSelectPart: (partId: string | null) => void
  onReady: (meshCount: number, parts: NamedPart[]) => void
}) {
  // PRD 14.2：显式禁用 Draco/Meshopt 远程与 WASM 解码器，保证严格离线与 CSP 合规
  const gltf = useGLTF(url, false, false)
  const invalidate = useThree((state) => state.invalidate)

  const prepared = useMemo(() => {
    const root = gltf.scene.clone(true)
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

    const extraDisposables: { dispose: () => void }[] = []
    if (icMarking) {
      let targetMesh: Mesh | undefined
      let isTo220 = false
      root.traverse((obj: Object3D) => {
        if (!(obj instanceof Mesh)) return
        const pid = (obj.userData as Record<string, unknown> | undefined)?.partId
        if (pid === 'ic_package') {
          targetMesh = obj
          isTo220 = false
        } else if (pid === 'epoxy_body') {
          targetMesh = obj
          isTo220 = true
        }
      })
      if (targetMesh) {
        const tex = createIcMarkingTexture(icMarking)
        if (tex) {
          targetMesh.geometry.computeBoundingBox()
          const gb = targetMesh.geometry.boundingBox
          if (gb) {
            const gSize = gb.getSize(new Vector3())
            const gCenter = gb.getCenter(new Vector3())
            const decalW = isTo220 ? gSize.x * 0.84 : gSize.x * 0.68
            const decalH = isTo220 ? gSize.y * 0.44 : gSize.z * 0.56
            const decalGeo = new PlaneGeometry(decalW, decalH)
            const decalMat = new MeshStandardMaterial({
              map: tex,
              alphaTest: 0.15,
              side: DoubleSide,
              roughness: 0.58,
              metalness: 0.04,
              polygonOffset: true,
              polygonOffsetFactor: -1,
            })
            const decal = new Mesh(decalGeo, decalMat)
            decal.name = 'IC_SILKSCREEN_MARKING'
            if (isTo220) {
              decal.position.set(gCenter.x, gCenter.y, gb.max.z + 0.00012)
            } else {
              decal.position.set(gCenter.x + gSize.x * 0.04, gb.max.y + 0.00012, gCenter.z)
              decal.rotation.x = -Math.PI / 2
            }
            targetMesh.add(decal)
            extraDisposables.push(tex, decalGeo)
          }
        }
      }
    }

    const meshes: Mesh[] = []
    root.traverse((obj: Object3D) => {
      if (obj instanceof Mesh && obj.name !== 'IC_SILKSCREEN_MARKING') meshes.push(obj)
    })

    const partAgg = new Map<string, { label: string; boxes: Box3[]; direction: Vector3; explodeDistance: number }>()

    const entries: MeshEntry[] = meshes.map((mesh, index) => {
      const meshBox = new Box3().setFromObject(mesh)
      const meshCenter = meshBox.getCenter(new Vector3())

      const userData = mesh.userData as Record<string, unknown> | undefined
      const semanticAxis = parseExplodeAxis(userData?.explodeAxis)
      const semanticDist =
        typeof userData?.explodeDistance === 'number' && Number.isFinite(userData.explodeDistance)
          ? userData.explodeDistance
          : null
      const partId = typeof userData?.partId === 'string' && userData.partId.trim() ? userData.partId.trim() : undefined
      const partLabel =
        typeof userData?.partLabel === 'string' && userData.partLabel.trim() ? userData.partLabel.trim() : undefined

      let direction: Vector3
      let explodeDistance: number
      let semanticExplode = false

      if (semanticAxis && semanticDist !== null) {
        direction = semanticAxis
        explodeDistance = semanticDist * 0.72
        semanticExplode = true
      } else {
        const offset = meshCenter.clone().sub(normCenter)
        if (offset.lengthSq() > 1e-5) {
          direction = offset.normalize()
        } else {
          const angle = (index / Math.max(meshes.length, 1)) * Math.PI * 2
          direction = new Vector3(Math.cos(angle) * 0.6, 0.55 + (index % 3) * 0.25, Math.sin(angle) * 0.6).normalize()
        }
        explodeDistance = 0.42
      }

      if (partId && partLabel) {
        const existing = partAgg.get(partId)
        if (existing) {
          existing.boxes.push(meshBox)
        } else {
          partAgg.set(partId, { label: partLabel, boxes: [meshBox], direction: direction.clone(), explodeDistance })
        }
      }

      const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      const clonedMaterials = rawMats.map((mat) => {
        const next = mat.clone()
        next.side = DoubleSide
        next.clipShadows = true
        const isGlass = next.transparent || next.opacity < 0.99 || userData?.translucent === true
        if (isGlass) {
          next.transparent = true
          next.depthWrite = false
          mesh.renderOrder = 2
        } else {
          mesh.renderOrder = 0
        }
        return next
      })
      const baseEmissiveIntensity = clonedMaterials.map((mat) =>
        mat instanceof MeshStandardMaterial ? mat.emissiveIntensity : 0,
      )
      mesh.material = Array.isArray(mesh.material) ? clonedMaterials : (clonedMaterials[0] ?? mesh.material)

      const childMats: Material[] = []
      mesh.traverse((child) => {
        if (child !== mesh && child instanceof Mesh) {
          const mats = Array.isArray(child.material) ? child.material : [child.material]
          for (const m of mats) childMats.push(m)
        }
      })

      return {
        mesh,
        partId,
        basePosition: mesh.position.clone(),
        direction,
        explodeDistance,
        semanticExplode,
        materials: [...clonedMaterials, ...childMats],
        baseEmissiveIntensity: [...baseEmissiveIntensity, ...childMats.map(() => 0)],
      }
    })

    const namedParts: NamedPart[] = [...partAgg.entries()].map(([id, agg], idx) => {
      const union = new Box3()
      for (const b of agg.boxes) union.union(b)
      return {
        id,
        index: idx + 1,
        label: agg.label,
        baseWorldCenter: union.getCenter(new Vector3()),
        direction: agg.direction,
        explodeDistance: agg.explodeDistance,
      }
    })

    return {
      root,
      entries,
      namedParts,
      extraDisposables,
      normCenter,
      halfExtents: {
        x: Math.max((normBox.max.x - normBox.min.x) * 0.55, 0.35),
        y: Math.max((normBox.max.y - normBox.min.y) * 0.55, 0.35),
        z: Math.max((normBox.max.z - normBox.min.z) * 0.55, 0.35),
      },
      scale,
    }
  }, [gltf.scene, icMarking])

  useEffect(() => {
    return () => {
      for (const entry of prepared.entries) {
        for (const mat of entry.materials) mat.dispose()
      }
      for (const res of prepared.extraDisposables) res.dispose()
    }
  }, [prepared])

  useEffect(() => {
    const invScale = 1 / Math.max(prepared.scale, 1e-3)
    const clipPlane = sectionEnabled
      ? sectionAxis === 'x'
        ? new Plane(new Vector3(-1, 0, 0), prepared.normCenter.x + sectionOffset * prepared.halfExtents.x)
        : sectionAxis === 'y'
          ? new Plane(new Vector3(0, -1, 0), prepared.normCenter.y + sectionOffset * prepared.halfExtents.y)
          : new Plane(new Vector3(0, 0, -1), prepared.normCenter.z + sectionOffset * prepared.halfExtents.z)
      : null

    for (const entry of prepared.entries) {
      const distance = explode * entry.explodeDistance * invScale
      entry.mesh.position.copy(entry.basePosition).addScaledVector(entry.direction, distance)
      const isHighlighted = activePartId !== null && entry.partId === activePartId
      entry.materials.forEach((mat, i) => {
        mat.clippingPlanes = clipPlane ? [clipPlane] : []
        if (mat instanceof MeshStandardMaterial) {
          if (isHighlighted) {
            mat.emissive.setRGB(0.16, 0.34, 0.65)
            mat.emissiveIntensity = 0.55
          } else {
            mat.emissive.setRGB(0, 0, 0)
            mat.emissiveIntensity = entry.baseEmissiveIntensity[i] ?? 0
          }
        }
        mat.needsUpdate = true
      })
    }
    invalidate()
  }, [prepared, explode, sectionEnabled, sectionAxis, sectionOffset, activePartId, invalidate])

  useEffect(() => {
    const unsubscribe = addAfterEffect(() => {
      onReady(prepared.entries.length, prepared.namedParts)
    })
    invalidate()
    return unsubscribe
  }, [prepared.entries.length, prepared.namedParts, onReady, invalidate])

  const shouldShowPins = showLabels && prepared.namedParts.length > 0 && (explode >= 0.1 || activePartId !== null)

  return (
    <group>
      <primitive object={prepared.root} />
      {shouldShowPins &&
        prepared.namedParts.map((part) => {
          const isFocused = activePartId === part.id
          const pos = part.baseWorldCenter.clone().addScaledVector(part.direction, explode * part.explodeDistance)
          return (
            <Html key={part.id} position={[pos.x, pos.y, pos.z]} center zIndexRange={[10, 0]}>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  onSelectPart(isFocused ? null : part.id)
                }}
                className={cn(
                  'pointer-events-auto flex items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-xs font-medium shadow-xs transition-colors',
                  isFocused
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background/95 text-foreground hover:border-primary',
                )}
                title={part.label}
              >
                <span className="font-mono text-xs">{part.index}</span>
                {isFocused && <span>{part.label}</span>}
              </button>
            </Html>
          )
        })}
    </group>
  )
}

export function DeviceViewer3D({ resource }: { resource: LearnResource }) {
  const modelUrl = resolveLearnModelUrl(resource.model)
  const photoUrl = resolveLearnPhotoUrl(resource.photo)
  const hasPhoto = Boolean(photoUrl)
  const hasModel = Boolean(modelUrl)
  const isProxyModel = resource.modelStructure === 'package-proxy'

  const [viewMode, setViewMode] = useState<'photo' | '3d'>(hasPhoto ? 'photo' : '3d')
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [explode, setExplode] = useState(0)
  const [sectionEnabled, setSectionEnabled] = useState(false)
  const [sectionAxis, setSectionAxis] = useState<SectionAxis>('z')
  const [sectionOffset, setSectionOffset] = useState(0)
  const icMarking = useMemo(() => extractIcMarking(resource), [resource])
  const [showLabels, setShowLabels] = useState(true)
  const [activePartId, setActivePartId] = useState<string | null>(null)
  const [namedParts, setNamedParts] = useState<NamedPart[]>([])
  const [ready, setReady] = useState(false)
  const [meshCount, setMeshCount] = useState(0)
  const controlsRef = useRef<ComponentRef<typeof CameraControls>>(null)
  const explodeLabelId = useId()
  const sectionSwitchId = useId()
  const sectionLabelId = useId()

  useEffect(() => {
    if (viewMode === '3d') {
      void controlsRef.current?.setLookAt(1.6, 1.1, 1.8, 0, 0.42, 0, false)
    }
  }, [viewMode])

  const handleModelReady = useCallback(
    (count: number, parts: NamedPart[]) => {
      setMeshCount(count)
      setNamedParts(isProxyModel ? [] : parts)
      setReady(true)
    },
    [isProxyModel],
  )

  const resetView = () => {
    setExplode(0)
    setSectionEnabled(false)
    setSectionAxis('z')
    setSectionOffset(0)
    setActivePartId(null)
    void controlsRef.current?.setLookAt(1.6, 1.1, 1.8, 0, 0.42, 0, true)
  }

  if (!hasModel && !hasPhoto) {
    return (
      <section
        aria-label="知识点原理视图"
        data-viewer-state="no-model"
        className="space-y-3 rounded-md border bg-muted/20 p-4"
      >
        <p className="text-sm font-medium">{resource.title} — 原理概览</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{resource.summary}</p>
        {resource.specs.length > 0 && (
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {resource.specs.map((spec) => (
              <div key={spec.label} className="rounded-sm border bg-background px-3 py-2">
                <dt className="text-xs text-muted-foreground">{spec.label}</dt>
                <dd className="font-mono text-xs font-medium">{spec.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    )
  }

  const modeSwitcher =
    hasPhoto && hasModel ? (
      <div
        role="tablist"
        aria-label="器件视图切换"
        className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-1.5"
      >
        <div className="inline-flex items-center gap-1 rounded-md border bg-background p-0.5">
          <Button
            type="button"
            role="tab"
            aria-selected={viewMode === 'photo'}
            data-viewer-mode-btn="photo"
            size="xs"
            variant={viewMode === 'photo' ? 'default' : 'ghost'}
            onClick={() => setViewMode('photo')}
          >
            <ImageIcon className="size-3.5" />
            实物照片
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={viewMode === '3d'}
            data-viewer-mode-btn="3d"
            size="xs"
            variant={viewMode === '3d' ? 'default' : 'ghost'}
            onClick={() => setViewMode('3d')}
          >
            <Box className="size-3.5" />
            3D 结构拆解
          </Button>
        </div>
        {viewMode === 'photo' ? (
          <Button type="button" size="xs" variant="outline" data-photo-zoom onClick={() => setLightboxOpen(true)}>
            <ZoomIn className="size-3.5" />
            放大查看
          </Button>
        ) : (
          <span className="truncate text-xs text-muted-foreground">
            {isProxyModel
              ? '3D 为通用封装外形示意（真实外观请查看「实物照片」，内部结构详见下方说明）'
              : '拖动「爆炸拆解」可分层查看内部结构'}
          </span>
        )}
      </div>
    ) : null

  if (viewMode === 'photo' && photoUrl) {
    return (
      <section
        aria-label="器件实物照片"
        data-viewer-mode="photo"
        data-viewer-state="ready"
        data-viewer-photo={resource.photo}
        className="flex flex-col overflow-hidden rounded-md border bg-muted/30"
      >
        {modeSwitcher}
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          aria-label={`放大查看 ${resource.title} 实物照片`}
          className="group relative flex h-72 w-full cursor-zoom-in items-center justify-center bg-background p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <img
            src={photoUrl}
            alt={`${resource.title} 实物照片`}
            className="max-h-full max-w-full rounded-sm object-contain"
          />
        </button>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-background px-3 py-1.5 text-xs text-muted-foreground">
          <span>{resource.photoCaption ?? `${resource.title} — 典型实物外观与封装形态`}</span>
          <span>点击照片可放大核对封装与引脚标注</span>
        </div>

        <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
          <DialogContent className="learn-photo-lightbox grid-cols-1 overflow-hidden">
            <DialogHeader>
              <DialogTitle>{resource.title} — 实物照片</DialogTitle>
              <DialogDescription>{resource.photoCaption ?? resource.subtitle}</DialogDescription>
            </DialogHeader>
            <div className="flex items-center justify-center rounded-md border bg-muted/20 p-3">
              <img
                src={photoUrl}
                alt={`${resource.title} 高清实物照片`}
                className="learn-photo-lightbox-img max-w-full rounded-sm object-contain"
              />
            </div>
          </DialogContent>
        </Dialog>
      </section>
    )
  }

  return (
    <section
      aria-label="3D 器件查看器"
      data-viewer-mode="3d"
      data-viewer-state={ready ? 'ready' : 'loading'}
      data-viewer-model={resource.model}
      data-explode={explode.toFixed(2)}
      data-section-enabled={sectionEnabled ? 'true' : 'false'}
      data-section-offset={sectionOffset.toFixed(2)}
      data-mesh-count={meshCount}
      data-named-parts={namedParts.length}
      data-model-structure={isProxyModel ? 'package-proxy' : 'exact'}
      className="flex flex-col overflow-hidden rounded-md border bg-muted/30"
    >
      {modeSwitcher}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b bg-background px-3 py-2 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span id={explodeLabelId} className="shrink-0 text-muted-foreground">
            爆炸拆解
          </span>
          <div className="w-24 shrink-0">
            <Slider
              data-slider="explode"
              aria-labelledby={explodeLabelId}
              min={0}
              max={100}
              step={5}
              value={[Math.round(explode * 100)]}
              onValueChange={(values) => setExplode((values[0] ?? 0) / 100)}
            />
          </div>
          <span className="min-w-10 shrink-0 text-right font-mono tabular-nums text-muted-foreground">
            {Math.round(explode * 100)}%
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
            <Switch
              id={sectionSwitchId}
              aria-label="开启剖切面"
              size="sm"
              className="shrink-0 data-unchecked:border-border data-unchecked:bg-muted-foreground/30"
              checked={sectionEnabled}
              onCheckedChange={(checked) => setSectionEnabled(checked)}
            />
            <label id={sectionLabelId} htmlFor={sectionSwitchId} className="shrink-0">
              剖切面
            </label>
          </div>
          <div className="w-24 shrink-0">
            <Slider
              data-slider="section"
              aria-labelledby={sectionLabelId}
              min={-100}
              max={100}
              step={5}
              disabled={!sectionEnabled}
              value={[Math.round(sectionOffset * 100)]}
              onValueChange={(values) => setSectionOffset((values[0] ?? 0) / 100)}
            />
          </div>
          <span className="min-w-11 shrink-0 text-right font-mono tabular-nums text-muted-foreground">
            {sectionEnabled ? `${Math.round(sectionOffset * 100)}%` : '关'}
          </span>
          {sectionEnabled && (
            <div className="inline-flex shrink-0 items-center rounded-sm border bg-muted/40 p-0.5">
              {SECTION_AXIS_OPTIONS.map((opt) => (
                <Button
                  key={opt.value}
                  type="button"
                  size="xs"
                  variant={sectionAxis === opt.value ? 'secondary' : 'ghost'}
                  className="h-5 px-1.5 text-xs"
                  onClick={() => setSectionAxis(opt.value)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          )}
          {namedParts.length > 0 && (
            <Button
              type="button"
              size="xs"
              variant={showLabels ? 'secondary' : 'ghost'}
              className="shrink-0"
              onClick={() => setShowLabels((prev) => !prev)}
            >
              <Tag className="size-3" />
              部件标注
            </Button>
          )}
          <Button size="xs" variant="ghost" className="shrink-0" onClick={resetView}>
            <RotateCcw className="size-3" />
            复位
          </Button>
        </div>
      </div>

      <div className="relative h-72 w-full">
        {modelUrl && (
          <Canvas
            frameloop="demand"
            dpr={[1, 1.5]}
            camera={{ position: [1.6, 1.1, 1.8], fov: 36, near: 0.02, far: 30 }}
            gl={{ antialias: true, alpha: true, localClippingEnabled: true, toneMapping: NeutralToneMapping }}
            fallback={<p className="p-4 text-xs text-muted-foreground">当前设备无法渲染 3D 视图。</p>}
          >
            <ambientLight intensity={0.45} />
            <directionalLight position={[3, 5, 4]} intensity={1.3} />
            <CameraControls ref={controlsRef} makeDefault minDistance={0.6} maxDistance={6} />
            <Suspense fallback={null}>
              <Environment files={localEnvironment} environmentIntensity={0.65} />
              <DeviceModelScene
                url={modelUrl}
                icMarking={icMarking}
                explode={explode}
                sectionEnabled={sectionEnabled}
                sectionAxis={sectionAxis}
                sectionOffset={sectionOffset}
                showLabels={!isProxyModel && showLabels}
                activePartId={isProxyModel ? null : activePartId}
                onSelectPart={setActivePartId}
                onReady={handleModelReady}
              />
              <ContactShadows position={[0, 0.01, 0]} opacity={0.3} scale={3} blur={2} far={2} frames={1} />
            </Suspense>
          </Canvas>
        )}
        {!ready && (
          <div
            role="status"
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-muted-foreground"
          >
            正在加载本地 3D 模型…
          </div>
        )}
      </div>

      {namedParts.length > 0 && (
        <fieldset
          aria-label="拆解部件标注清单"
          className="m-0 flex flex-wrap items-center gap-1.5 border-0 border-t bg-muted/20 px-3 py-2"
        >
          <span className="shrink-0 text-xs font-medium text-muted-foreground">内部结构：</span>
          {namedParts.map((part) => {
            const active = activePartId === part.id
            return (
              <button
                key={part.id}
                type="button"
                data-part-chip={part.id}
                aria-pressed={active}
                onClick={() => {
                  const next = active ? null : part.id
                  setActivePartId(next)
                  if (next && explode < 0.35) setExplode(0.6)
                }}
                className={cn(
                  'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-xs transition-colors',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground hover:border-primary/60',
                )}
              >
                <span className="font-mono text-xs opacity-75">{part.index}</span>
                <span>{part.label}</span>
              </button>
            )
          })}
        </fieldset>
      )}

      <div className="flex items-center justify-between border-t bg-background px-3 py-1 text-xs text-muted-foreground">
        <span>
          {isProxyModel
            ? '左键旋转 · 右键平移 · 滚轮缩放 · 通用外形封装示意'
            : '左键旋转 · 右键平移 · 滚轮缩放 · 点击部件名称可高亮定位'}
        </span>
        <span className="font-mono">
          {ready ? `${namedParts.length > 0 ? namedParts.length : meshCount} 部件` : '加载中'}
        </span>
      </div>
    </section>
  )
}
