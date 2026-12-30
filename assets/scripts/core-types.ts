// Zero-dependency shared primitive types and host contracts across simulation,
// audio, rendering, and platform layers. Keeping these contracts in a leaf
// module prevents circular imports between layers.

export interface Vector {
  x: number
  y: number
}

export type ShotKind = 'bullet' | 'missile' | 'overload' | 'cluster' | 'ricochet'

export type FrameKind = 'lance' | 'shear' | 'relay'

export type CoreKind = 'hive' | 'gravity' | 'fission' | 'prism' | 'clock' | 'mirror' | 'web'

export type BossKind =
  | 'scissors' | 'rail' | 'fan' | 'avalanche' | 'clock' | 'web'
  | 'mirror' | 'tide' | 'scythe' | 'comet' | 'siege' | 'gate'
  | 'trace' | 'cage' | 'rift' | 'orbit' | 'mine' | 'lance'
  | 'prism' | 'vortex' | 'twin' | 'spiral' | 'fission' | 'swarm'

export interface BeatState {
  readonly secondsPerBeat: number
  readonly nextBeatIn: number
  // Index of the upcoming beat boundary; index % 4 === 0 marks a downbeat.
  readonly nextBeatIndex: number
}

export interface InnerAudioContext {
  loop: boolean
  autoplay: boolean
  volume: number
  src: string
  play?(): void
  pause?(): void
  readonly currentTime?: number
  readonly duration?: number
  onEnded?(callback: () => void): void
}

export interface MusicHost {
  readonly tracks?: readonly string[]
  createInnerAudioContext?(): InnerAudioContext
  loadSubpackage?(options: { readonly name: string; readonly success: () => void }): void
  getStorageSync?(key: string): string
  setStorageSync?(key: string, value: string): void
}

export interface StorageAdapter {
  storageGet(key: string): string
  storageSet(key: string, value: string): void
}
