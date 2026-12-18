import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isAdminRequest, unauthorizedResponse } from '@/lib/auth'
import { advanceWinner, buildStandardSlots } from '@/lib/elimination'

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return unauthorizedResponse()
  }

  const client = await pool.connect()
  try {
    const { categoryId, playerName, bracketTier } = await request.json()
    const tier =
      bracketTier === 'B' || bracketTier === 'C' || bracketTier === 'D'
        ? bracketTier
        : 'main'

    const winnersRes = await client.query(
      'SELECT id FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2 AND winner_id IS NOT NULL AND bye = false',
      [categoryId, tier]
    )
    if (winnersRes.rows.length > 0) {
      return NextResponse.json({ error: 'Cannot add players once results are recorded' }, { status: 400 })
    }

    await client.query('BEGIN')

    const playerRes = await client.query(
      'INSERT INTO players (category_id, name) VALUES ($1, $2) RETURNING id',
      [categoryId, playerName]
    )
    const newPlayerId = playerRes.rows[0].id

    const r1MatchesRes = await client.query(
      'SELECT id, player1_id, player2_id, match_number FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2 AND round = 1 ORDER BY match_number',
      [categoryId, tier]
    )
    const r1Matches = r1MatchesRes.rows
    const bracketSize = r1Matches.length * 2
    const slots = buildStandardSlots(bracketSize)

    const candidateMatches = r1Matches
      .filter((m) => !m.player1_id || !m.player2_id)
      .map((m) => {
        const s1 = slots[(m.match_number - 1) * 2]
        const s2 = slots[(m.match_number - 1) * 2 + 1]
        const existingSeed = m.player1_id ? s1 : s2
        return { ...m, existingSeed }
      })
      .sort((a, b) => b.existingSeed - a.existingSeed)

    const targetMatch = candidateMatches[0]

    if (targetMatch) {
      const field = !targetMatch.player1_id ? 'player1_id' : 'player2_id'

      await client.query(
        `UPDATE elimination_matches SET ${field} = $1, bye = false, winner_id = NULL WHERE id = $2`,
        [newPlayerId, targetMatch.id]
      )

      const nextMatchResult = await client.query(
        'SELECT next_match_number FROM elimination_matches WHERE id = $1',
        [targetMatch.id]
      )
      const nmn = nextMatchResult.rows[0]?.next_match_number
      if (nmn) {
        const isP1 = targetMatch.match_number % 2 === 1
        const nfield = isP1 ? 'player1_id' : 'player2_id'
        await client.query(
          `UPDATE elimination_matches SET ${nfield} = NULL WHERE category_id = $1 AND bracket_tier = $2 AND round = 2 AND match_number = $3`,
          [categoryId, tier, nmn]
        )
      }
    } else {
      const currentPlayersRes = await client.query(
        `SELECT em.round, em.match_number, em.player1_id, em.player2_id
         FROM elimination_matches em
         WHERE em.category_id = $1 AND em.bracket_tier = $2 AND em.round = 1
         ORDER BY em.match_number`,
        [categoryId, tier]
      )

      const currentR1 = currentPlayersRes.rows
      const curBracketSize = currentR1.length * 2
      const newBracketSize = curBracketSize * 2
      const oldSlots = buildStandardSlots(curBracketSize)
      const newSlots = buildStandardSlots(newBracketSize)

      const seedToPlayer = new Map<number, number>()
      currentR1.forEach((m, idx) => {
        const s1 = oldSlots[idx * 2]
        const s2 = oldSlots[idx * 2 + 1]
        if (m.player1_id) seedToPlayer.set(s1, m.player1_id)
        if (m.player2_id) seedToPlayer.set(s2, m.player2_id)
      })

      const nextSeed =
        Array.from({ length: newBracketSize }, (_, i) => i + 1).find((s) => !seedToPlayer.has(s)) ||
        curBracketSize + 1
      seedToPlayer.set(nextSeed, newPlayerId)

      await client.query(
        'DELETE FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2',
        [categoryId, tier]
      )

      const hasNextRound = Math.log2(newBracketSize) > 1
      for (let i = 0; i < newBracketSize / 2; i++) {
        const seed1 = newSlots[i * 2]
        const seed2 = newSlots[i * 2 + 1]
        const p1 = seedToPlayer.get(seed1) || null
        const p2 = seedToPlayer.get(seed2) || null
        const isMatchBye = !p1 || !p2
        const nextMatchNumber = hasNextRound ? Math.floor(i / 2) + 1 : null
        await client.query(
          'INSERT INTO elimination_matches (category_id, bracket_tier, round, match_number, player1_id, player2_id, bye, next_match_number) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
          [categoryId, tier, 1, i + 1, p1, p2, isMatchBye, nextMatchNumber]
        )
      }

      const numRounds = Math.log2(newBracketSize)
      for (let r = 2; r <= numRounds; r++) {
        const matchesInRound = newBracketSize / Math.pow(2, r)
        for (let m = 1; m <= matchesInRound; m++) {
          await client.query(
            'INSERT INTO elimination_matches (category_id, bracket_tier, round, match_number, player1_id, player2_id, bye, next_match_number) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
            [categoryId, tier, r, m, null, null, false, r < numRounds ? Math.ceil(m / 2) : null]
          )
        }
      }

      const byeMatches = await client.query(
        'SELECT * FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2 AND round = 1 AND bye = true',
        [categoryId, tier]
      )
      for (const bm of byeMatches.rows) {
        const winnerId = bm.player1_id || bm.player2_id
        if (winnerId) {
          await client.query('UPDATE elimination_matches SET winner_id = $1 WHERE id = $2', [winnerId, bm.id])
          await advanceWinner(categoryId, 1, bm.match_number, winnerId, client, tier)
        }
      }
    }

    await client.query('COMMIT')

    const result = await pool.query(
      `SELECT em.*,
              p1.name as player1_name,
              p2.name as player2_name,
              w.name as winner_name
       FROM elimination_matches em
       LEFT JOIN players p1 ON em.player1_id = p1.id
       LEFT JOIN players p2 ON em.player2_id = p2.id
       LEFT JOIN players w ON em.winner_id = w.id
       WHERE em.category_id = $1
       ORDER BY em.round, em.match_number`,
      [categoryId]
    )

    return NextResponse.json(
      result.rows.map((r: any) => ({ ...r, bye: r.bye === true || r.bye === 't' || r.bye === 'true' }))
    )
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error(error)
    return NextResponse.json({ error: 'Error adding player to bracket' }, { status: 500 })
  } finally {
    client.release()
  }
}
