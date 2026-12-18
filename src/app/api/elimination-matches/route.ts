import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isAdminRequest, unauthorizedResponse } from '@/lib/auth'
import { advanceWinner } from '@/lib/elimination'

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const categoryId = searchParams.get('categoryId')
    if (!categoryId) return NextResponse.json({ error: 'categoryId required' }, { status: 400 })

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
    return NextResponse.json({ error: 'Error fetching elimination matches' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return unauthorizedResponse()
  }

  const client = await pool.connect()
  try {
    const { id, winner_id } = await request.json()

    const matchResult = await client.query('SELECT * FROM elimination_matches WHERE id = $1', [id])
    const match = matchResult.rows[0]
    if (!match) return NextResponse.json({ error: 'Match not found' }, { status: 404 })

    const catResult = await client.query('SELECT is_finished FROM categories WHERE id = $1', [match.category_id])
    if (catResult.rows[0]?.is_finished) {
      return NextResponse.json({ error: 'Category is finished' }, { status: 403 })
    }

    const tier = match.bracket_tier || 'main'

    await client.query('BEGIN')

    await client.query(
      'UPDATE elimination_matches SET winner_id = $1 WHERE id = $2 RETURNING *',
      [winner_id, id]
    )

    await advanceWinner(match.category_id, match.round, match.match_number, winner_id, client, tier)

    const finalCheck = await client.query(
      'SELECT next_match_number FROM elimination_matches WHERE id = $1',
      [id]
    )
    const isFinal = !finalCheck.rows[0]?.next_match_number

    if (isFinal) {
      // Solo finalizar la categoría cuando TODAS sus llaves (ej. B, C y D en Federico 50) hayan terminado su final
      const remainingFinals = await client.query(
        'SELECT COUNT(*) AS remaining FROM elimination_matches WHERE category_id = $1 AND next_match_number IS NULL AND winner_id IS NULL',
        [match.category_id]
      )
      if (parseInt(remainingFinals.rows[0]?.remaining ?? '0', 10) === 0) {
        await client.query('UPDATE categories SET is_finished = true WHERE id = $1', [match.category_id])

        const tournamentRes = await client.query('SELECT tournament_id FROM categories WHERE id = $1', [match.category_id])
        const tournamentId = tournamentRes.rows[0]?.tournament_id
        if (tournamentId) {
          const allRes = await client.query(
            'SELECT COUNT(*) as total, COUNT(CASE WHEN is_finished THEN 1 END) as finished FROM categories WHERE tournament_id = $1',
            [tournamentId]
          )
          const { total, finished } = allRes.rows[0]
          if (parseInt(total, 10) > 0 && parseInt(total, 10) === parseInt(finished, 10)) {
            await client.query("UPDATE tournaments SET status = 'Finalizado' WHERE id = $1", [tournamentId])
          }
        }
      }
    }

    await client.query('COMMIT')

    const updated = await pool.query(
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
      [match.category_id]
    )

    return NextResponse.json(
      updated.rows.map((r: any) => ({ ...r, bye: r.bye === true || r.bye === 't' || r.bye === 'true' }))
    )
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('[PUT elimination] ERROR:', error)
    return NextResponse.json({ error: 'Error updating match' }, { status: 500 })
  } finally {
    client.release()
  }
}
