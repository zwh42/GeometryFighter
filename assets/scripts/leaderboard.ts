import { DEFAULT_MODE, GAME_MODES } from './simulation.ts'
import type { GameMode } from './simulation.ts'

export const LEADERBOARD_KEY = 'geometry-fighter-leaderboard-v1'

// Retain the persisted expedition high-score key across releases.
export function highScoreKey(mode: GameMode): string {
  return `geometry-fighter-${mode}-high-score`
}

export interface LeaderboardStorage {
  storageGet(key: string): string
  storageSet(key: string, value: string): void
}

interface ScoreRecord {
  id: string
  mode: GameMode
  score: number
  legacy: boolean
}

export interface LeaderboardEntry {
  id: string
  score: number
  rank: number
  current: boolean
  legacy: boolean
}

export type LeaderboardPersistence = 'saved' | 'unavailable' | 'recovered'

export interface LeaderboardSnapshot {
  entries: LeaderboardEntry[]
  current: LeaderboardEntry | null
  total: number
  persistence: LeaderboardPersistence
}

function isMode(value: unknown): value is GameMode {
  return GAME_MODES.includes(value as GameMode)
}

function isScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export class LocalLeaderboard {
  private readonly storage: LeaderboardStorage
  private readonly records: ScoreRecord[] = []
  private readonly archived: unknown[] = []
  private readonly ids = new Set<string>()
  private readonly legacyImported = new Set<GameMode>()
  private mode: GameMode = DEFAULT_MODE
  private currentId: string | null = null
  private nextId = 1
  private recovered = false
  private loadUnavailable = false
  private persistence: LeaderboardPersistence = 'saved'

  constructor(storage: LeaderboardStorage) {
    this.storage = storage
    this.load()
  }

  beginRun(mode: GameMode): void {
    this.mode = mode
    while (this.ids.has(`run-${this.nextId}`)) this.nextId += 1
    this.currentId = `run-${this.nextId++}`
  }

  importLegacy(mode: GameMode, score: number): void {
    if (this.legacyImported.has(mode) || !isScore(score)) return
    this.legacyImported.add(mode)
    const id = `legacy-${mode}`
    if (score > 0 && !this.ids.has(id)) {
      this.records.push({ id, mode, score, legacy: true })
      this.ids.add(id)
    }
    this.save()
  }

  record(score: number): LeaderboardSnapshot {
    if (this.currentId === null || !isScore(score)) return this.snapshot(this.mode)
    const existing = this.records.find((entry) => entry.id === this.currentId)
    if (existing) existing.score = score
    else {
      this.records.push({ id: this.currentId, mode: this.mode, score, legacy: false })
      this.ids.add(this.currentId)
    }
    this.save()
    return this.snapshot(this.mode)
  }

  snapshot(mode: GameMode): LeaderboardSnapshot {
    const ordered = this.records.filter((entry) => entry.mode === mode).sort((a, b) => b.score - a.score)
    const entries: LeaderboardEntry[] = []
    let current: LeaderboardEntry | null = null
    let rank = 0
    for (let index = 0; index < ordered.length; index += 1) {
      const record = ordered[index]
      if (index === 0 || record.score !== ordered[index - 1].score) rank = index + 1
      const isCurrent = mode === this.mode && record.id === this.currentId
      if (index >= 10 && !isCurrent) continue
      const entry = { id: record.id, score: record.score, rank, current: isCurrent, legacy: record.legacy }
      if (index < 10) entries.push(entry)
      if (isCurrent) current = entry
    }
    return { entries, current, total: ordered.length, persistence: this.persistence }
  }

  private load(): void {
    let raw: string
    try {
      raw = this.storage.storageGet(LEADERBOARD_KEY)
    } catch {
      // A read failure does not prove history is empty. Avoid overwriting it.
      this.loadUnavailable = true
      this.persistence = 'unavailable'
      return
    }
    if (!raw) return
    try {
      const saved: unknown = JSON.parse(raw)
      if (!isObject(saved) || saved.version !== 1 || !Array.isArray(saved.entries)) {
        this.recovered = true
      } else {
        for (const entry of saved.entries) {
          if (isObject(entry) && entry.mode === 'forge' && typeof entry.id === 'string' && isScore(entry.score)) {
            this.archived.push(entry)
            this.ids.add(entry.id)
            continue
          }
          if (!isObject(entry) || typeof entry.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(entry.id)
            || !isMode(entry.mode) || !isScore(entry.score) || typeof entry.legacy !== 'boolean'
            || this.ids.has(entry.id)) {
            this.recovered = true
            continue
          }
          this.records.push({ id: entry.id, mode: entry.mode, score: entry.score, legacy: entry.legacy })
          this.ids.add(entry.id)
          if (entry.legacy) this.legacyImported.add(entry.mode)
        }
        if (!Array.isArray(saved.legacyImported)) this.recovered = true
        else for (const mode of saved.legacyImported) {
          if (mode === 'forge') continue
          if (isMode(mode)) this.legacyImported.add(mode)
          else this.recovered = true
        }
      }
    } catch {
      this.recovered = true
    }
    if (this.recovered) this.persistence = 'recovered'
  }

  private save(): void {
    if (this.loadUnavailable) return
    try {
      const serialized = JSON.stringify({ version: 1, entries: [...this.records, ...this.archived], legacyImported: [...this.legacyImported] })
      this.storage.storageSet(LEADERBOARD_KEY, serialized)
      this.persistence = this.storage.storageGet(LEADERBOARD_KEY) === serialized
        ? this.recovered ? 'recovered' : 'saved'
        : 'unavailable'
    } catch {
      this.persistence = 'unavailable'
    }
  }
}
