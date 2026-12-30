import type { MusicHost, StorageAdapter } from './core-types.ts'

export function webMusic(storage: StorageAdapter, tracks?: readonly string[]): MusicHost {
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
