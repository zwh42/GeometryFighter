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
  readonly english: string
  readonly minScore: number
  readonly color: string
  readonly motto: string
}

export const MILITARY_RANKS: readonly MilitaryRank[] = [
  {
    id: 'cadet',
    tier: 0,
    grade: 'D',
    title: '矢量列兵',
    english: 'VECTOR CADET',
    minScore: 0,
    color: '#7aa4c4',
    motto: '初入霓虹星域'
  },
  {
    id: 'corporal',
    tier: 1,
    grade: 'C',
    title: '脉冲下士',
    english: 'PULSE CORPORAL',
    minScore: 8000,
    color: COLORS.green,
    motto: '稳定压制前锋敌群'
  },
  {
    id: 'sergeant',
    tier: 2,
    grade: 'B',
    title: '棱镜中士',
    english: 'PRISM SERGEANT',
    minScore: 30000,
    color: COLORS.cyan,
    motto: '突破首领防线'
  },
  {
    id: 'lieutenant',
    tier: 3,
    grade: 'A',
    title: '跃迁少尉',
    english: 'WARP LIEUTENANT',
    minScore: 80000,
    color: '#52a8ff',
    motto: '掌控战局节奏'
  },
  {
    id: 'captain',
    tier: 4,
    grade: 'A+',
    title: '裂相上尉',
    english: 'RIFT CAPTAIN',
    minScore: 160000,
    color: COLORS.violet,
    motto: '几何构造拆解专家'
  },
  {
    id: 'colonel',
    tier: 5,
    grade: 'S',
    title: '星穹上校',
    english: 'ORBITAL COLONEL',
    minScore: 320000,
    color: COLORS.magenta,
    motto: '横扫远征星区'
  },
  {
    id: 'general',
    tier: 6,
    grade: 'SS',
    title: '超新星少将',
    english: 'NOVA GENERAL',
    minScore: 650000,
    color: COLORS.orange,
    motto: '星爆连携主宰者'
  },
  {
    id: 'marshal',
    tier: 7,
    grade: 'SSS',
    title: '几何元帅',
    english: 'GEOMETRY MARSHAL',
    minScore: 1200000,
    color: COLORS.gold,
    motto: '霓虹星域最高荣耀'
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
  return Math.max(0, Math.floor(score)).toLocaleString('en-US')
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

// Geometric vector insignia rendered directly in the panel's alpha batch (zero textures, zero extra draw calls).
export function drawRankBadge(
  renderer: VectorRenderer,
  rankId: RankId,
  x: number,
  y: number,
  radius: number,
  unlocked: boolean
): void {
  const rank = RANK_BY_ID[rankId]
  const primary = unlocked ? rank.color : '#2c4154'
  const core = unlocked ? COLORS.white : '#3a5166'
  const fillAlpha = unlocked ? 36 : 16
  const strokeAlpha = unlocked ? 235 : 105
  const line = Math.max(1.3, radius * 0.09)

  // Outer geometric frame: hexagon for lower tiers, octagonal/shield crest for senior officers.
  renderer.setColor('#05111e', unlocked ? 236 : 200)
  renderer.disc(x, y, radius * 1.06, rank.tier >= 5 ? 8 : 6)
  renderer.setColor(primary, fillAlpha)
  renderer.disc(x, y, radius * 0.96, rank.tier >= 5 ? 8 : 6)
  renderer.setWidth(line)
  renderer.setColor(primary, strokeAlpha)
  renderer.ring(x, y, radius * 0.98, rank.tier >= 5 ? 8 : 6)

  const chevron = (cy: number, span: number, depth: number): void => {
    renderer.polyline([x - span, cy - depth, x, cy + depth, x + span, cy - depth], false)
  }

  const miniStar = (sx: number, sy: number, r: number): void => {
    renderer.polyline([
      sx, sy + r,
      sx + r * 0.35, sy + r * 0.35,
      sx + r, sy,
      sx + r * 0.35, sy - r * 0.35,
      sx, sy - r,
      sx - r * 0.35, sy - r * 0.35,
      sx - r, sy,
      sx - r * 0.35, sy + r * 0.35
    ], true)
  }

  const wingPair = (spread: number, lift: number, inset: number): void => {
    for (const side of [-1, 1] as const) {
      renderer.polyline([
        x + side * inset, y - lift * 0.35,
        x + side * spread, y + lift * 0.55,
        x + side * spread * 0.78, y - lift * 0.52,
        x + side * inset, y - lift * 0.75
      ], false)
    }
  }

  renderer.setWidth(Math.max(1.6, radius * 0.115))
  renderer.setColor(core, unlocked ? 245 : 110)

  if (rank.tier === 0) {
    // Cadet: single sharp chevron.
    chevron(y, radius * 0.48, radius * 0.24)
  } else if (rank.tier === 1) {
    // Corporal: twin stacked chevrons.
    chevron(y + radius * 0.16, radius * 0.48, radius * 0.2)
    chevron(y - radius * 0.18, radius * 0.48, radius * 0.2)
  } else if (rank.tier === 2) {
    // Sergeant: triple chevrons + glowing diamond pip.
    chevron(y + radius * 0.28, radius * 0.46, radius * 0.16)
    chevron(y, radius * 0.46, radius * 0.16)
    chevron(y - radius * 0.28, radius * 0.46, radius * 0.16)
    renderer.setColor(primary, strokeAlpha)
    miniStar(x, y + radius * 0.54, radius * 0.15)
  } else if (rank.tier === 3) {
    // Lieutenant: inner diamond shield + 1 command star.
    renderer.setColor(primary, strokeAlpha)
    renderer.polyline([x, y + radius * 0.64, x + radius * 0.52, y, x, y - radius * 0.64, x - radius * 0.52, y], true)
    renderer.setColor(core, unlocked ? 250 : 110)
    miniStar(x, y, radius * 0.28)
  } else if (rank.tier === 4) {
    // Captain: swept wings + twin stars.
    renderer.setColor(primary, strokeAlpha)
    wingPair(radius * 0.76, radius * 0.44, radius * 0.22)
    renderer.setColor(core, unlocked ? 250 : 110)
    miniStar(x - radius * 0.24, y + radius * 0.12, radius * 0.2)
    miniStar(x + radius * 0.24, y + radius * 0.12, radius * 0.2)
    chevron(y - radius * 0.36, radius * 0.36, radius * 0.14)
  } else if (rank.tier === 5) {
    // Colonel: swept wings + triangular 3-star constellation.
    renderer.setColor(primary, strokeAlpha)
    wingPair(radius * 0.82, radius * 0.5, radius * 0.2)
    renderer.setColor(core, unlocked ? 250 : 110)
    miniStar(x, y + radius * 0.32, radius * 0.2)
    miniStar(x - radius * 0.3, y - radius * 0.18, radius * 0.17)
    miniStar(x + radius * 0.3, y - radius * 0.18, radius * 0.17)
  } else if (rank.tier === 6) {
    // General: double-tier wings + radiant octa-star core.
    renderer.setColor(primary, strokeAlpha)
    wingPair(radius * 0.84, radius * 0.52, radius * 0.2)
    renderer.ring(x, y, radius * 0.44, 8)
    renderer.setColor(core, unlocked ? 255 : 110)
    miniStar(x, y, radius * 0.36)
  } else {
    // Marshal: radiant sun crest + double wings + crown + diamond star.
    renderer.setColor(primary, strokeAlpha)
    wingPair(radius * 0.86, radius * 0.54, radius * 0.18)
    renderer.ring(x, y, radius * 0.68, 8)
    renderer.polyline([
      x - radius * 0.36, y + radius * 0.28,
      x - radius * 0.22, y + radius * 0.58,
      x, y + radius * 0.38,
      x + radius * 0.22, y + radius * 0.58,
      x + radius * 0.36, y + radius * 0.28
    ], false)
    renderer.setColor(core, unlocked ? 255 : 115)
    miniStar(x, y - radius * 0.06, radius * 0.34)
  }
}
