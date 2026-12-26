import type { PlatformHost } from './platform.ts'
import type { MusicHost } from './synth.ts'

export function webMusic(storage: Pick<PlatformHost, 'storageGet' | 'storageSet'>, tracks?: readonly string[]): MusicHost {
  return {
    tracks,
    getStorageSync: key => storage.storageGet(key),
    setStorageSync: (key, value) => storage.storageSet(key, value),
    createInnerAudioContext: () => {
      const audio = new Audio()
      const play = audio.play.bind(audio)
      return Object.assign(audio, {
        onEnded: (callback: () => void) => audio.addEventListener('ended', callback),
        play: () => { void play().catch(() => {}) }
      })
    }
  }
}
