import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isAdminRequest, unauthorizedResponse } from '@/lib/auth'
import { advanceWinner, clearWinnerInNextRound } from '@/lib/elimination'

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return unauthorizedResponse()
  }

  const client = await pool.connect()
  try {
    const { matchAId, slotA, matchBId, slotB } = await request.json()

    const resA = await client.query('SELECT * FROM elimination_matches WHERE id = $1', [matchAId])
    const resB = await client.query('SELECT * FROM elimination_matches WHERE id = $1', [matchBId])

    const matchA = resA.rows[0]
    const matchB = resB.rows[0]

    if (!matchA || !matchB) {
      return NextResponse.json({ error: 'Matches not found' }, { status: 404 })
    }

    const categoryId = matchA.category_id
    const tier = matchA.bracket_tier || 'main'
    if ((matchB.bracket_tier || 'main') !== tier) {
      return NextResponse.json({ error: 'Cannot swap players across different brackets' }, { status: 400 })
    }
    const winnersRes = await client.query(
      'SELECT id FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2 AND winner_id IS NOT NULL AND bye = false',
      [categoryId, tier]
    )
    if (winnersRes.rows.length > 0) {
      return NextResponse.json({ error: 'Cannot swap players after tournament has started results' }, { status: 400 })
    }

    const playerAId = slotA === 'p1' ? matchA.player1_id : matchA.player2_id
    const playerBId = slotB === 'p1' ? matchB.player1_id : matchB.player2_id

    const updates: Record<number, any> = {
      [matchAId]: { ...matchA },
    }
    if (matchBId !== matchAId) {
      updates[matchBId] = { ...matchB }
    }

    if (slotA === 'p1') updates[matchAId].player1_id = playerBId
    else updates[matchAId].player2_id = playerBId

    if (slotB === 'p1') updates[matchBId].player1_id = playerAId
    else updates[matchBId].player2_id = playerAId

    await client.query('BEGIN')

    for (const mIdStr of Object.keys(updates)) {
      const mId = parseInt(mIdStr, 10)
      const m = updates[mId]

      m.bye = !m.player1_id || !m.player2_id
      m.winner_id = m.bye ? m.player1_id || m.player2_id : null

      await client.query(
        'UPDATE elimination_matches SET player1_id = $1, player2_id = $2, bye = $3, winner_id = $4 WHERE id = $5',
        [m.player1_id, m.player2_id, m.bye, m.winner_id, mId]
      )

      if (m.winner_id) {
        await advanceWinner(categoryId, m.round, m.match_number, m.winner_id, client, tier)
      } else {
        await clearWinnerInNextRound(categoryId, m.round, m.match_number, client, tier)
      }
    }

    await client.query('COMMIT')

    const updatedMatches = await pool.query(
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
      updatedMatches.rows.map((r: any) => ({ ...r, bye: r.bye === true || r.bye === 't' || r.bye === 'true' }))
    )
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error(error)
    return NextResponse.json({ error: 'Error swapping players' }, { status: 500 })
  } finally {
    client.release()
  }
}
