import type { Painting } from './scenery.ts'

// Only the current vista and the one carried by the boss can be resident.
// Callbacks never touch GL. An image completing after a retry, context loss or
// dispose can only set a flag on its own discarded entry.
interface Page {
  readonly painting: Painting
  image: HTMLImageElement | null
  ready: boolean
  texture: WebGLTexture | null
  width: number
  height: number
}

export class PaintingLayer {
  current?: Page
  private preview?: Page
  private readonly gl: WebGLRenderingContext
  private readonly createImage: () => HTMLImageElement

  constructor(gl: WebGLRenderingContext, createImage: () => HTMLImageElement) {
    this.gl = gl
    this.createImage = createImage
  }

  select(current?: Painting, next?: Painting): boolean {
    if (current !== this.current?.painting || next !== this.preview?.painting) {
      const a = this.current, b = this.preview
      const currentPage = current && this.page(current)
      const nextPage = next && next !== current ? this.page(next) : undefined
      this.current = currentPage
      this.preview = nextPage
      if (a && a !== this.current && a !== this.preview) this.drop(a)
      if (b && b !== this.current && b !== this.preview) this.drop(b)
    }
    if (this.current?.ready) this.upload(this.current)
    if (this.preview?.ready) this.upload(this.preview)
    return Boolean(this.current?.texture)
  }

  private page(painting: Painting): Page {
    if (this.current?.painting === painting) return this.current
    if (this.preview?.painting === painting) return this.preview
    const page: Page = { painting, image: null, texture: null, width: 1, height: 1, ready: false }
    try {
      const image = this.createImage()
      page.image = image
      image.onload = () => { page.ready = true }
      image.onerror = () => { page.image = null }
      image.src = painting.src
    } catch {
      page.image = null
    }
    return page
  }

  private drop(page: Page): void {
    if (page.image) page.image.onload = page.image.onerror = null
    if (page.texture) this.gl.deleteTexture(page.texture)
  }

  private upload(page: Page): void {
    const gl = this.gl, source = page.image
    page.ready = false
    page.image = null
    if (!source || !source.width || !source.height) return
    source.onload = source.onerror = null
    const texture = gl.createTexture()
    if (!texture) return
    try {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
      if (gl.getError() !== gl.NO_ERROR) throw Error('Painting texture unavailable')
      page.width = source.width
      page.height = source.height
      page.texture = texture
    } catch {
      gl.deleteTexture(texture)
    }
  }
}

// A single texture read. Compress contrast in the flight lane and roll off
// the bright sky behind the HUD. Preserve colour and edge detail elsewhere.
export const PAINTING_FRAGMENT_SOURCE = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uPainting;
uniform vec4 uView;
uniform vec4 uLight;
uniform vec4 uBeacon;
uniform vec4 uRadiance;
uniform vec4 uBase;
void main() {
  vec2 point = vUv - 0.5;
  vec2 uv = 0.5 + uView.zw + point * uView.xy;
  vec3 paint = texture2D(uPainting, uv).rgb;
  float value = dot(paint, vec3(0.24, 0.65, 0.11));
  float lane = 1.0 - smoothstep(0.14, 0.49, abs(point.x));
  float cover = 1.0 - 0.65 * smoothstep(0.838, 0.972, vUv.y)
                    - 0.46 * (1.0 - smoothstep(0.0, 0.165, vUv.y));
  float field = 1.0 - 0.77 * smoothstep(0.58, 0.86, vUv.y);
  float tone = 1.0 - (0.07 + value * 0.24) * (0.62 + lane * 0.38) * field;
  vec3 background = paint * (cover * uLight.x * tone);
  vec2 d = (uv - uBeacon.xy) * uBeacon.zw;
  float pool = max(0.0, 1.0 - dot(d, d));
  float light = floor(pool * pool * 24.0 + 0.5) / 24.0;
  background += uRadiance.rgb * (uRadiance.w * cover * light * (0.34 + value * 0.66));
  gl_FragColor = vec4(mix(uBase.rgb, background, uLight.y), 1.0);
}
`
