import type { PoolClient } from 'pg'
import pool from '@/lib/db'

type Queryable = Pick<PoolClient, 'query'>

export interface BracketPlayer {
  id: number
  groupId: number
  rankInGroup: number
}

export function nextPow2(n: number): number {
  let p = 1
  while (p < n) p *= 2
  return p
}

export function buildStandardSlots(size: number): number[] {
  if (size === 1) return [1]
  let slots = [1, 2]
  const rounds = Math.log2(size)
  for (let r = 1; r < rounds; r++) {
    const nextSlots: number[] = []
    const sum = Math.pow(2, r + 1) + 1
    for (let i = 0; i < slots.length; i++) {
      const val = slots[i]
      if (i % 2 === 0) {
        nextSlots.push(val, sum - val)
      } else {
        nextSlots.push(sum - val, val)
      }
    }
    slots = nextSlots
  }
  return slots
}

/**
 * Generates ITTF seeding pots dynamically for any number of seeds:
 * [1], [2], [3,4], [5..8], [9..16], [17..32], ...
 */
export function buildSeedPools(maxSeeds: number): number[][] {
  if (maxSeeds <= 0) return []
  const pools: number[][] = [[1]]
  if (maxSeeds >= 2) pools.push([2])

  let start = 3
  let size = 2
  while (start <= maxSeeds) {
    const end = Math.min(start + size - 1, maxSeeds)
    const pot: number[] = []
    for (let s = start; s <= end; s++) {
      pot.push(s)
    }
    pools.push(pot)
    start += size
    size *= 2
  }
  return pools
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/**
 * ITTF Direct Knockout Draw:
 * - playerIds must be ordered from best (Seed 1) to worst (Seed N).
 * - Seed 1 is fixed at top of 1st half, Seed 2 at bottom of 2nd half.
 * - Seeds 3-4, 5-8, 9-16, ... are drawn randomly within their ITTF seeding pots.
 * - Any BYEs (seeds N+1..bracketSize) are automatically placed against the top seeds first.
 */
export function assignDirectBracketSlots(playerIds: number[], bracketSize: number): (number | null)[] {
  const totalPlayers = playerIds.length
  const standardSlots = buildStandardSlots(bracketSize)
  const pots = buildSeedPools(totalPlayers)
  const seedToPlayer = new Map<number, number>()

  let playerIdx = 0
  for (const pot of pots) {
    const shuffledPot = shuffle(pot)
    for (const seed of shuffledPot) {
      if (playerIdx >= totalPlayers) break
      seedToPlayer.set(seed, playerIds[playerIdx])
      playerIdx++
    }
  }

  return standardSlots.map((seed) => seedToPlayer.get(seed) ?? null)
}

function getConflictScore(
  groupId: number,
  rankInGroup: number,
  seed: number,
  assignments: Map<number, number>,
  seedToSlotIdx: Map<number, number>,
  bracketSize: number,
  allPlayers: BracketPlayer[]
): number {
  const idx = seedToSlotIdx.get(seed)!
  const half = idx < bracketSize / 2 ? 0 : 1
  const quarter = bracketSize >= 4 ? Math.floor(idx / (bracketSize / 4)) : 0
  const eighth = bracketSize >= 8 ? Math.floor(idx / (bracketSize / 8)) : 0
  const r1Match = Math.floor(idx / 2)

  let score = 0
  for (const other of allPlayers) {
    if (other.groupId !== groupId) continue
    const otherSeed = assignments.get(other.id)
    if (otherSeed === undefined) continue

    const oIdx = seedToSlotIdx.get(otherSeed)!
    const oHalf = oIdx < bracketSize / 2 ? 0 : 1
    const oQuarter = bracketSize >= 4 ? Math.floor(oIdx / (bracketSize / 4)) : 0
    const oEighth = bracketSize >= 8 ? Math.floor(oIdx / (bracketSize / 8)) : 0
    const oR1Match = Math.floor(oIdx / 2)

    if (r1Match === oR1Match) score += 10000
    if (eighth === oEighth) score += 100
    if (quarter === oQuarter) score += 10
    if (half === oHalf) {
      // ITTF strict priority: 1st and 2nd from same group should be in opposite halves
      score += rankInGroup === 2 && other.rankInGroup === 1 ? 500 : 1
    }
  }
  return score
}

/**
 * ITTF Post-Group Knockout Draw supporting 1, 2, 3, or N qualifiers per group:
 * - 1st-place finishers occupy top seeds (1..G) via ITTF seeding pots.
 * - Remaining qualifiers are placed by rank wave (2nd, then 3rd, ..., then Nth)
 *   minimizing same-group collisions hierarchically: R1 match -> Eighth -> Quarter -> Half.
 */
export function assignGroupBracketSlots(
  firstPlaces: BracketPlayer[],
  otherPlaces: BracketPlayer[],
  bracketSize: number
): (number | null)[] {
  const totalPlayers = firstPlaces.length + otherPlaces.length
  const standardSlots = buildStandardSlots(bracketSize)
  const seedToSlotIdx = new Map<number, number>()
  standardSlots.forEach((seed, idx) => seedToSlotIdx.set(seed, idx))

  // Active seeds are 1..totalPlayers; seeds totalPlayers+1..bracketSize are BYEs
  const assignments = new Map<number, number>()
  const assignedSeeds = new Set<number>()

  const firstPots = buildSeedPools(firstPlaces.length)
  let fpIdx = 0
  for (const pot of firstPots) {
    for (const seed of shuffle(pot)) {
      if (fpIdx >= firstPlaces.length) break
      assignments.set(firstPlaces[fpIdx].id, seed)
      assignedSeeds.add(seed)
      fpIdx++
    }
  }

  let availableSeeds: number[] = []
  for (let s = 1; s <= totalPlayers; s++) {
    if (!assignedSeeds.has(s)) availableSeeds.push(s)
  }

  // Group remaining qualifiers by rankInGroup ascending (2nd, then 3rd, etc.), shuffled within each rank
  const byRank = new Map<number, BracketPlayer[]>()
  for (const p of otherPlaces) {
    const list = byRank.get(p.rankInGroup) ?? []
    list.push(p)
    byRank.set(p.rankInGroup, list)
  }
  const orderedOthers: BracketPlayer[] = []
  for (const rank of Array.from(byRank.keys()).sort((a, b) => a - b)) {
    orderedOthers.push(...shuffle(byRank.get(rank)!))
  }

  const allPlayers = [...firstPlaces, ...orderedOthers]

  for (const p of orderedOthers) {
    const scored = shuffle(availableSeeds).map((seed) => ({
      seed,
      score: getConflictScore(p.groupId, p.rankInGroup, seed, assignments, seedToSlotIdx, bracketSize, allPlayers),
    }))
    scored.sort((a, b) => a.score - b.score)

    const bestSeed = scored[0].seed
    assignments.set(p.id, bestSeed)
    availableSeeds = availableSeeds.filter((s) => s !== bestSeed)
  }

  const seedToPlayer = new Map<number, number>()
  for (const [playerId, seed] of Array.from(assignments.entries())) {
    seedToPlayer.set(seed, playerId)
  }

  return standardSlots.map((seed) => seedToPlayer.get(seed) ?? null)
}

export async function createEliminationMatchesInDb(
  db: Queryable,
  categoryId: number,
  slots: (number | null)[],
  bracketSize: number,
  bracketTier = 'main'
): Promise<void> {
  await db.query(
    'DELETE FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2',
    [categoryId, bracketTier]
  )

  // Caso especial: llave con un único jugador (campeón automático, p. ej. Llave D con 1 jugador)
  if (bracketSize === 1) {
    const solePlayer = slots[0] ?? null
    if (solePlayer !== null) {
      await db.query(
        'INSERT INTO elimination_matches (category_id, bracket_tier, round, match_number, player1_id, player2_id, winner_id, bye, next_match_number) VALUES ($1, $2, 1, 1, $3, NULL, $3, true, NULL)',
        [categoryId, bracketTier, solePlayer]
      )
    }
    return
  }

  const round1Matches = bracketSize / 2
  const numRounds = Math.log2(bracketSize)
  const hasNextRound = numRounds > 1

  for (let i = 0; i < round1Matches; i++) {
    const p1 = slots[i * 2]
    const p2 = slots[i * 2 + 1]
    const isMatchBye = p1 === null || p2 === null
    const nextMatchNumber = hasNextRound ? Math.floor(i / 2) + 1 : null

    await db.query(
      'INSERT INTO elimination_matches (category_id, bracket_tier, round, match_number, player1_id, player2_id, bye, next_match_number) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [categoryId, bracketTier, 1, i + 1, p1 || null, p2 || null, isMatchBye, nextMatchNumber]
    )
  }

  for (let r = 2; r <= numRounds; r++) {
    const matchesInRound = bracketSize / Math.pow(2, r)
    for (let m = 1; m <= matchesInRound; m++) {
      await db.query(
        'INSERT INTO elimination_matches (category_id, bracket_tier, round, match_number, player1_id, player2_id, bye, next_match_number) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        [categoryId, bracketTier, r, m, null, null, false, r < numRounds ? Math.ceil(m / 2) : null]
      )
    }
  }

  const byeMatches = await db.query(
    'SELECT * FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2 AND round = 1 AND bye = true',
    [categoryId, bracketTier]
  )
  for (const bm of byeMatches.rows) {
    const winnerId = bm.player1_id || bm.player2_id
    if (winnerId) {
      await db.query('UPDATE elimination_matches SET winner_id = $1 WHERE id = $2', [winnerId, bm.id])
      await advanceWinner(categoryId, 1, bm.match_number, winnerId, db, bracketTier)
    }
  }
}

export async function advanceWinner(
  categoryId: number,
  round: number,
  matchNumber: number,
  winnerId: number,
  db: Queryable = pool,
  bracketTier = 'main'
): Promise<void> {
  const currentMatch = await db.query(
    'SELECT next_match_number FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2 AND round = $3 AND match_number = $4',
    [categoryId, bracketTier, round, matchNumber]
  )
  if (currentMatch.rows.length === 0) return
  const nextMatchNum = currentMatch.rows[0].next_match_number
  if (!nextMatchNum) return

  const nextRound = round + 1
  const isPlayer1Slot = matchNumber % 2 === 1

  const nextMatch = await db.query(
    'SELECT id FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2 AND round = $3 AND match_number = $4',
    [categoryId, bracketTier, nextRound, nextMatchNum]
  )
  if (nextMatch.rows.length === 0) return

  const field = isPlayer1Slot ? 'player1_id' : 'player2_id'
  await db.query(
    `UPDATE elimination_matches SET ${field} = $1 WHERE category_id = $2 AND bracket_tier = $3 AND round = $4 AND match_number = $5`,
    [winnerId, categoryId, bracketTier, nextRound, nextMatchNum]
  )
}

export async function clearWinnerInNextRound(
  categoryId: number,
  round: number,
  matchNumber: number,
  db: Queryable = pool,
  bracketTier = 'main'
): Promise<void> {
  const currentMatch = await db.query(
    'SELECT next_match_number FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2 AND round = $3 AND match_number = $4',
    [categoryId, bracketTier, round, matchNumber]
  )
  if (currentMatch.rows.length === 0) return
  const nextMatchNum = currentMatch.rows[0].next_match_number
  if (!nextMatchNum) return

  const nextRound = round + 1
  const isPlayer1Slot = matchNumber % 2 === 1
  const field = isPlayer1Slot ? 'player1_id' : 'player2_id'

  await db.query(
    `UPDATE elimination_matches SET ${field} = NULL WHERE category_id = $1 AND bracket_tier = $2 AND round = $3 AND match_number = $4`,
    [categoryId, bracketTier, nextRound, nextMatchNum]
  )
}
