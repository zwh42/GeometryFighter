// HUD text renders through offscreen 2D canvases rasterized only when their
// string or palette changes, then composited as textured quads by the GL layer.
// This module owns label state only; the platform layer performs rasterization.

export interface LabelConfig {
  readonly width: number
  readonly height: number
  readonly fontSize: number
  readonly lineHeight: number
  readonly outlineWidth: number
  readonly align: 'left' | 'center' | 'right'
  readonly monospace: boolean
  readonly display?: boolean
  readonly wordmark?: boolean
  readonly fitText?: boolean
}

export type RasterHandle = unknown

export type RasterFactory = (pixelWidth: number, pixelHeight: number) => RasterHandle

// Raster canvases supersample at 1.5 px per design unit so text stays crisp
// from 390 px phones up to tablets without any resize-time re-raster.
export const TEXT_RASTER_SCALE = 1.5

export class TextLabel {
  string = ''
  colorHex = '#ffffff'
  visible = true
  // Fade a cached label without changing its raster or uploading a new texture.
  opacity = 1
  x = 0
  y = 0
  // Per-frame neon bloom strength in [0, 1]; 0 draws only the crisp quad. The
  // shell drives it from titleGlowPulse, so it never touches rasterization.
  glow = 0
  private needsRaster = true
  private onPaper = false
  private completedRasterRevision = 0
  readonly pixelWidth: number
  readonly pixelHeight: number
  readonly config: LabelConfig
  readonly raster: RasterHandle

  constructor(config: LabelConfig, factory: RasterFactory) {
    this.config = config
    this.pixelWidth = Math.ceil(config.width * TEXT_RASTER_SCALE)
    this.pixelHeight = Math.ceil(config.height * TEXT_RASTER_SCALE)
    this.raster = factory(this.pixelWidth, this.pixelHeight)
  }

  get dirty(): boolean {
    return this.needsRaster
  }

  set dirty(value: boolean) {
    // The platform clears dirty only after drawing the raster. Keep that
    // completion separate from whether each GL surface has uploaded it.
    if (this.needsRaster && !value) this.completedRasterRevision += 1
    this.needsRaster = value
  }

  get rasterRevision(): number {
    return this.completedRasterRevision
  }

  get paper(): boolean { return this.onPaper }

  set paper(value: boolean) {
    if (this.onPaper === value) return
    this.onPaper = value
    this.dirty = true
  }

  setText(value: string): void {
    if (this.string === value) return
    this.string = value
    this.dirty = true
  }

  setColor(hex: string): void {
    if (this.colorHex === hex) return
    this.colorHex = hex
    this.dirty = true
  }
}
