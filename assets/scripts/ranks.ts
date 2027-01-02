import { COLORS } from './design-tokens.ts'
import type { LeaderboardStorage } from './leaderboard.ts'
import type { VectorRenderer } from './renderer.ts'

export const RANK_COLLECTION_KEY = 'geometry-fighter-rank-collection-v1'

export type RankId =
  | 'cadet'
  | 'corporal'
  | 'sergeant'
  | 'lieutenant'
  | 'captain'
  | 'colonel'
  | 'general'
  | 'marshal'

export interface MilitaryRank {
  readonly id: RankId
  readonly tier: number
  readonly grade: string
  readonly title: string
  readonly minScore: number
  readonly color: string
  readonly motto: string
}

export const MILITARY_RANKS: readonly MilitaryRank[] = [
  {
    id: 'cadet',
    tier: 0,
    grade: 'D',
    title: '见习飞员',
    minScore: 0,
    color: '#7aa4c4',
    motto: '初入裂隙的新手飞行员'
  },
  {
    id: 'corporal',
    tier: 1,
    grade: 'C',
    title: '先遣下士',
    minScore: 8000,
    color: COLORS.green,
    motto: '在密集敌群中站稳脚跟'
  },
  {
    id: 'sergeant',
    tier: 2,
    grade: 'B',
    title: '突击中士',
    minScore: 30000,
    color: COLORS.cyan,
    motto: '正面击溃首领防线'
  },
  {
    id: 'lieutenant',
    tier: 3,
    grade: 'A',
    title: '王牌中尉',
    minScore: 80000,
    color: '#52a8ff',
    motto: '游刃有余，掌控战场节奏'
  },
  {
    id: 'captain',
    tier: 4,
    grade: 'A+',
    title: '裂隙上尉',
    minScore: 160000,
    color: COLORS.violet,
    motto: '精准拆解首领武装'
  },
  {
    id: 'colonel',
    tier: 5,
    grade: 'S',
    title: '星轨上校',
    minScore: 320000,
    color: COLORS.magenta,
    motto: '横扫各大远征星区'
  },
  {
    id: 'general',
    tier: 6,
    grade: 'SS',
    title: '新星将军',
    minScore: 650000,
    color: COLORS.orange,
    motto: '引爆连环新星清场'
  },
  {
    id: 'marshal',
    tier: 7,
    grade: 'SSS',
    title: '星海元帅',
    minScore: 1200000,
    color: COLORS.gold,
    motto: '新星裂隙的至高传奇'
  }
] as const

const RANK_BY_ID: Readonly<Record<RankId, MilitaryRank>> = MILITARY_RANKS.reduce(
  (map, rank) => {
    map[rank.id] = rank
    return map
  },
  {} as Record<RankId, MilitaryRank>
)

export function evaluateRank(score: number): MilitaryRank {
  const safeScore = Number.isFinite(score) && score > 0 ? Math.floor(score) : 0
  let result = MILITARY_RANKS[0]
  for (let i = 1; i < MILITARY_RANKS.length; i += 1) {
    if (safeScore >= MILITARY_RANKS[i].minScore) result = MILITARY_RANKS[i]
    else break
  }
  return result
}

export function nextRankAfter(rank: MilitaryRank): MilitaryRank | null {
  return MILITARY_RANKS[rank.tier + 1] ?? null
}

export function formatScoreCompact(score: number): string {
  return Math.max(0, Math.floor(score)).toLocaleString('zh-CN')
}

export type RankPersistence = 'saved' | 'unavailable' | 'recovered'

export interface CollectedRankRecord {
  readonly id: RankId
  count: number
  bestScore: number
  firstEarnedAt: number
}

export interface RankCollectionItem {
  readonly rank: MilitaryRank
  readonly unlocked: boolean
  readonly count: number
  readonly bestScore: number
  readonly firstEarnedAt: number
}

export interface RankCollectionSnapshot {
  readonly items: readonly RankCollectionItem[]
  readonly highestRank: MilitaryRank | null
  readonly unlockedCount: number
  readonly totalRanks: number
  readonly totalRuns: number
  readonly nextTarget: MilitaryRank | null
  readonly persistence: RankPersistence
}

export interface RankAward {
  readonly rank: MilitaryRank
  readonly score: number
  readonly newlyUnlocked: boolean
  readonly promoted: boolean
  readonly earnedCount: number
  readonly unlockedCount: number
  readonly totalRanks: number
  readonly highestRank: MilitaryRank
  readonly nextRank: MilitaryRank | null
  readonly pointsToNext: number
  readonly persistence: RankPersistence
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRankId(value: unknown): value is RankId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(RANK_BY_ID, value)
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export class RankCollection {
  private readonly storage: LeaderboardStorage
  private readonly records = new Map<RankId, CollectedRankRecord>()
  private recovered = false
  private loadUnavailable = false
  private persistence: RankPersistence = 'saved'

  constructor(storage: LeaderboardStorage) {
    this.storage = storage
    this.load()
  }

  get highestRank(): MilitaryRank | null {
    let best: MilitaryRank | null = null
    for (const rank of MILITARY_RANKS) {
      if (this.records.has(rank.id)) best = rank
    }
    return best
  }

  get unlockedCount(): number {
    return this.records.size
  }

  recordRun(score: number, earnedAt = Date.now()): RankAward {
    const safeScore = Number.isFinite(score) && score > 0 ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(score)) : 0
    const rank = evaluateRank(safeScore)
    const previousHighest = this.highestRank
    const existing = this.records.get(rank.id)
    const newlyUnlocked = !existing
    const promoted = previousHighest === null || rank.tier > previousHighest.tier
    if (existing) {
      existing.count += 1
      if (safeScore > existing.bestScore) existing.bestScore = safeScore
    } else {
      this.records.set(rank.id, {
        id: rank.id,
        count: 1,
        bestScore: safeScore,
        firstEarnedAt: Math.max(0, Math.floor(earnedAt))
      })
    }
    this.save()
    const highest = this.highestRank ?? rank
    const nextRank = nextRankAfter(rank)
    const pointsToNext = nextRank ? Math.max(0, nextRank.minScore - safeScore) : 0
    return {
      rank,
      score: safeScore,
      newlyUnlocked,
      promoted,
      earnedCount: this.records.get(rank.id)?.count ?? 1,
      unlockedCount: this.records.size,
      totalRanks: MILITARY_RANKS.length,
      highestRank: highest,
      nextRank,
      pointsToNext,
      persistence: this.persistence
    }
  }

  snapshot(): RankCollectionSnapshot {
    let totalRuns = 0
    const items: RankCollectionItem[] = MILITARY_RANKS.map((rank) => {
      const record = this.records.get(rank.id)
      if (record) totalRuns += record.count
      return {
        rank,
        unlocked: Boolean(record),
        count: record?.count ?? 0,
        bestScore: record?.bestScore ?? 0,
        firstEarnedAt: record?.firstEarnedAt ?? 0
      }
    })
    const highestRank = this.highestRank
    const nextTarget = highestRank ? nextRankAfter(highestRank) : MILITARY_RANKS[0]
    return {
      items,
      highestRank,
      unlockedCount: this.records.size,
      totalRanks: MILITARY_RANKS.length,
      totalRuns,
      nextTarget,
      persistence: this.persistence
    }
  }

  private load(): void {
    let raw: string
    try {
      raw = this.storage.storageGet(RANK_COLLECTION_KEY)
    } catch {
      this.loadUnavailable = true
      this.persistence = 'unavailable'
      return
    }
    if (!raw) return
    try {
      const saved: unknown = JSON.parse(raw)
      if (!isObject(saved) || saved.version !== 1 || !Array.isArray(saved.records)) {
        this.recovered = true
      } else {
        for (const entry of saved.records) {
          if (
            !isObject(entry)
            || !isRankId(entry.id)
            || !isPositiveInt(entry.count)
            || !isNonNegativeInt(entry.bestScore)
            || !isNonNegativeInt(entry.firstEarnedAt)
            || this.records.has(entry.id)
          ) {
            this.recovered = true
            continue
          }
          this.records.set(entry.id, {
            id: entry.id,
            count: entry.count,
            bestScore: entry.bestScore,
            firstEarnedAt: entry.firstEarnedAt
          })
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
      const ordered: CollectedRankRecord[] = []
      for (const rank of MILITARY_RANKS) {
        const record = this.records.get(rank.id)
        if (record) ordered.push(record)
      }
      const serialized = JSON.stringify({ version: 1, records: ordered })
      this.storage.storageSet(RANK_COLLECTION_KEY, serialized)
      this.persistence = this.storage.storageGet(RANK_COLLECTION_KEY) === serialized
        ? this.recovered ? 'recovered' : 'saved'
        : 'unavailable'
    } catch {
      this.persistence = 'unavailable'
    }
  }
}

// Stamped enamel on a 17-dot grid. Draw the colored metal and its relief
// in the existing panel batch, including in the no-texture fallback.
export function drawRankBadge(
  renderer: VectorRenderer,
  rankId: RankId,
  x: number,
  y: number,
  radius: number,
  unlocked: boolean
): void {
  const rank = RANK_BY_ID[rankId]
  const metal = unlocked ? rank.color : '#50708d'
  const shine = unlocked ? '#ffffd8' : '#869fb1'
  const shade = unlocked ? '#152240' : '#1c2b43'
  const pitch = radius / 8.5
  function dots(cx: number, cy: number, w: number, h: number): void {
    renderer.rectFill(x + (cx - w / 2) * pitch, y + (cy - h / 2) * pitch, w * pitch, h * pitch)
  }
  function star(cx: number, cy: number, size: number): void {
    dots(cx, cy, size, 1)
    dots(cx, cy, 1, size)
    if (size >= 7) dots(cx, cy, 3, 3)
  }
  function stripe(top: number): void {
    dots(0, top, 3, 2)
    for (const sign of [-1, 1]) {
      dots(sign * 2.5, top - 1, 2, 2)
      dots(sign * 4.5, top - 2, 2, 2)
    }
  }

  renderer.setColor(metal)
  dots(0, 1, 13, 13)
  dots(0, -6.5, 9, 2)
  dots(0, -8, 5, 1)
  renderer.setColor(shade)
  dots(0, 1, 11, 11)
  dots(0, -5.5, 7, 2)
  dots(0, -7, 3, 1)
  renderer.setColor(shine)
  dots(0, 7, 9, 1)
  if (rank.tier < 3) {
    for (let line = 0; line <= rank.tier; line++) stripe(rank.tier * 2 - line * 4 + 1)
    return
  }
  if (rank.tier === 3) {
    star(0, 1, 7)
    renderer.setColor(metal)
    stripe(-3)
    return
  }
  for (const side of [-1, 1]) {
    renderer.setColor(metal)
    dots(side * 6, 1, 3, 4)
    dots(side * 7, 3, 3, 3)
    renderer.setColor(shine)
    dots(side * 7, 4, 3, 1)
  }
  if (rank.tier <= 5) {
    star(-2, rank.tier === 4 ? 1 : -1, 3)
    star(2, rank.tier === 4 ? 1 : -1, 3)
    if (rank.tier === 5) star(0, 3, 3)
    renderer.setColor(metal)
    stripe(-3)
  } else {
    star(0, 0, 9)
    renderer.setColor(metal)
    for (const i of [-1, 1]) for (const j of [-1, 1]) dots(i * 2, j * 2, 1, 1)
    if (rank.tier === 7) {
      dots(0, 6, 9, 2)
      for (let i = -1; i <= 1; i++) dots(i * 3, 7.5, 2, 2)
    }
  }
}
