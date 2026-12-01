import type { GuideMode, HighlightSpec } from '@domain/task'
import { Html } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import { Color, SRGBColorSpace } from 'three'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { AssetAnchor } from './anchors'
import { useBenchView } from './bench-view'

// Canvas resolves the existing CSS token to sRGB; Three does not parse OKLCH.
export function readCssTokenColor(tokenName: string) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d')
  if (!context) return new Color()
  context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim()
  context.fillRect(0, 0, 1, 1)
  const [r = 0, g = 0, b = 0] = context.getImageData(0, 0, 1, 1).data
  return new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace)
}

export function readHighlightColor() {
  return readCssTokenColor('--primary')
}

export function readWarningColor() {
  return readCssTokenColor('--warning')
}

export function readDestructiveColor() {
  return readCssTokenColor('--destructive')
}

/** Visual ring and label only; picking is screen-space in `useWiringInteraction` (技术设计 §10.3). */
export function JackNode3D({
  anchor,
  globalId,
  assetName,
  color,
  warningColor,
  destructiveColor,
  guideMode = 'guided',
  autoHighlight,
  stackCount,
  pending,
}: {
  anchor: AssetAnchor
  globalId: string
  assetName: string
  color: Color
  warningColor?: Color
  destructiveColor?: Color
  guideMode?: GuideMode
  autoHighlight?: HighlightSpec
  stackCount: number
  pending: boolean
}) {
  const hovered = useBenchView((state) => state.hoveredJack === globalId)
  const showJackLabels = useBenchView((state) => state.showJackLabels)
  const nearby = useBenchView((state) => state.nearbyJacks.includes(globalId))
  const persistent = useBenchView((state) => state.persistentLabels.find((item) => item.id === globalId))
  const highlightedLink = useBenchView((state) => state.highlightedLink)
  const pulsing = useBenchView((state) => state.pulsingJack === globalId)

  const effectiveLink =
    highlightedLink && !(guideMode === 'free' && highlightedLink.source === 'step')
      ? highlightedLink
      : guideMode === 'guided'
        ? (autoHighlight ?? null)
        : null
  const linkVisible = Boolean(effectiveLink)
  const matchedBadge = linkVisible
    ? effectiveLink?.endpointBadges?.find((badge) => badge.jackRef === globalId)
    : undefined
  const matchedMeterProbe = linkVisible
    ? effectiveLink?.probeGuides?.find((probe) => probe.meterJack === globalId)
    : undefined
  const inLinkJacks = linkVisible && Boolean(effectiveLink?.jacks.includes(globalId))
  const diagnosticHighlighted = inLinkJacks || Boolean(matchedMeterProbe) || pulsing

  const isMeasureKind = Boolean(linkVisible && effectiveLink?.kind?.startsWith('measure-'))
  const isRemoveKind = Boolean(linkVisible && effectiveLink?.kind === 'wire-remove')
  const ringColor =
    matchedBadge?.tone === 'destructive' || (inLinkJacks && isRemoveKind)
      ? (destructiveColor ?? color)
      : matchedBadge?.tone === 'warning' || (inLinkJacks && isMeasureKind) || matchedMeterProbe
        ? (warningColor ?? color)
        : color

  const badgeText = matchedBadge?.text ?? (matchedMeterProbe ? `表端 ${matchedMeterProbe.meterLabel}` : null)
  const badgeTone =
    matchedBadge?.tone ?? (matchedMeterProbe || isMeasureKind ? 'warning' : isRemoveKind ? 'destructive' : 'primary')

  const invalidate = useThree((state) => state.invalidate)
  useEffect(() => {
    if (hovered || pending || nearby || persistent || diagnosticHighlighted || pulsing) invalidate()
  }, [hovered, pending, nearby, persistent, diagnosticHighlighted, pulsing, invalidate])
  return (
    <group position={anchor.position} quaternion={anchor.quaternion}>
      {showJackLabels && persistent && !hovered && !pulsing && !badgeText && (
        <Html center zIndexRange={[10, 0]} position={[0, 0, 0.012]} style={{ pointerEvents: 'none' }}>
          <span
            data-persistent-jack-label={globalId}
            style={{ transform: `translate(${persistent.offsetX}px, ${persistent.offsetY}px)` }}
            className="pointer-events-none inline-block rounded-sm border bg-background/95 px-1 py-0.5 text-xs leading-none whitespace-nowrap text-foreground shadow-xs"
          >
            {anchor.label}
          </span>
        </Html>
      )}
      {showJackLabels && !persistent && nearby && !hovered && !pulsing && !badgeText && (
        <Html center zIndexRange={[10, 0]} position={[0, 0.016, 0.012]} style={{ pointerEvents: 'none' }}>
          <span
            data-jack-label={globalId}
            className="pointer-events-none rounded-sm border bg-background/90 px-1 text-xs whitespace-nowrap text-foreground shadow-xs"
          >
            {anchor.label}
          </span>
        </Html>
      )}
      {(hovered || pending || diagnosticHighlighted) && (
        <>
          <mesh position={[0, 0, 0.002]} userData={{ ignoreWiringHit: true }} raycast={() => null}>
            <ringGeometry args={[0.006, 0.0085, 24]} />
            <meshBasicMaterial color={hovered || pending ? color : ringColor} toneMapped={false} />
          </mesh>
          {(pulsing || (inLinkJacks && (isMeasureKind || isRemoveKind))) && (
            <mesh position={[0, 0, 0.0025]} userData={{ ignoreWiringHit: true }} raycast={() => null}>
              <ringGeometry args={[0.01, 0.013, 24]} />
              <meshBasicMaterial color={ringColor} transparent opacity={0.85} toneMapped={false} />
            </mesh>
          )}
          {badgeText && !hovered && (
            <Html center zIndexRange={[12, 0]} position={[0, 0.022, 0.014]} style={{ pointerEvents: 'none' }}>
              <span
                data-semantic-jack-badge={globalId}
                data-semantic-badge-tone={badgeTone}
                className={
                  badgeTone === 'destructive'
                    ? 'pointer-events-none inline-flex items-center gap-1 rounded-sm border border-destructive bg-destructive px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-primary-foreground shadow-sm'
                    : badgeTone === 'warning'
                      ? 'pointer-events-none inline-flex items-center gap-1 rounded-sm border border-warning bg-background/95 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-foreground shadow-sm'
                      : 'pointer-events-none inline-flex items-center gap-1 rounded-sm border border-primary bg-primary px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-primary-foreground shadow-sm'
                }
              >
                {badgeTone === 'warning' && (
                  <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden="true" />
                )}
                {badgeText}
              </span>
            </Html>
          )}
          {pulsing && !badgeText && !hovered && (
            <Html center zIndexRange={[10, 0]} position={[0, 0.022, 0.014]} style={{ pointerEvents: 'none' }}>
              <span
                data-pulsing-jack-badge={globalId}
                className="pointer-events-none rounded-sm border border-primary bg-primary px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-primary-foreground shadow-sm"
              >
                {anchor.label}
              </span>
            </Html>
          )}
          {hovered && (
            <Html center zIndexRange={[14, 0]} position={[0, 0.025, 0.012]} style={{ pointerEvents: 'none' }}>
              <TooltipProvider>
                <Tooltip open>
                  <TooltipTrigger asChild>
                    <span className="block size-1" aria-hidden="true" />
                  </TooltipTrigger>
                  <TooltipContent data-jack-id={globalId} className="pointer-events-none">
                    {assetName} · {anchor.label}（{anchor.id}）{stackCount > 0 ? ` · 叠插 ${stackCount}` : ''}
                    {badgeText ? ` · ${badgeText}` : ''}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </Html>
          )}
        </>
      )}
    </group>
  )
}
