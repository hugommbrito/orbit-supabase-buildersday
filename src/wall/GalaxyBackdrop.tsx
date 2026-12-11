import { useEffect, useRef } from 'react'

// Draw once per display size. Navigation moves this layer on the compositor.
export function GalaxyBackdrop({ width, height }: { width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const element = canvas.current
    const ctx = element?.getContext('2d')
    if (!element || !ctx || !width || !height) return

    const pixelRatio = Math.min(window.devicePixelRatio, 2, 2400 / Math.max(width, height))
    element.width = Math.round(width * pixelRatio)
    element.height = Math.round(height * pixelRatio)
    ctx.scale(pixelRatio, pixelRatio)
    ctx.translate(width * 0.51, height * 0.52)
    ctx.rotate(-0.34)

    const span = Math.min(width * 0.68, height * 1.05)
    let seed = 8297
    function random() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 0x100000000
    }

    // Incline a disk of dust toward the viewer. The near edge opens up and
    // the far side compresses toward the galactic center.
    ctx.globalCompositeOperation = 'screen'
    for (let i = 0; i < 4400; i++) {
      const distance = Math.pow(random(), 0.78)
      const angle = (i % 3) * Math.PI * 2 / 3 + distance * 4.8 + (random() + random() - 1) * 1.15
      const alongDisk = distance * Math.sin(angle)
      const perspective = 1 / (1 - alongDisk * 0.3)
      const x = span * distance * Math.cos(angle) * perspective
      const y = span * (alongDisk * 0.32 + (random() - 0.5) * 0.035) * perspective

      if (i < 240) {
        const radius = span * (0.026 + random() * 0.075) * perspective
        const mist = ctx.createRadialGradient(x, y, 0, x, y, radius)
        mist.addColorStop(0, i % 3 === 0 ? 'rgba(89, 144, 150, 0.075)' : 'rgba(91, 106, 175, 0.064)')
        mist.addColorStop(1, 'transparent')
        ctx.fillStyle = mist
        ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
      } else {
        const grain = (0.28 + random() * 0.7) * perspective
        ctx.fillStyle = 'rgba(190, 212, 243, ' + (0.07 + random() * 0.24) + ')'
        ctx.fillRect(x, y, grain, grain)
      }
    }
  }, [width, height])

  return <canvas ref={canvas} className="orbit-wall__galaxy" aria-hidden="true" />
}
