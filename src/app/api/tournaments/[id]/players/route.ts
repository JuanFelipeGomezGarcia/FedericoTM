import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const tournamentId = Number(params.id)
    if (!Number.isInteger(tournamentId) || tournamentId <= 0) {
      return NextResponse.json({ error: 'Invalid tournament id' }, { status: 400 })
    }

    const tournamentCheck = await pool.query(
      'SELECT id, name FROM tournaments WHERE id = $1',
      [tournamentId]
    )
    if (tournamentCheck.rows.length === 0) {
      return NextResponse.json({ error: 'Tournament not found' }, { status: 404 })
    }

    const result = await pool.query(
      `SELECT
         p.id,
         p.name AS player_name,
         c.id AS category_id,
         c.name AS category_name,
         c.format AS category_format,
         g.id AS group_id,
         g.name AS group_name,
         EXISTS (
           SELECT 1
           FROM elimination_matches em
           WHERE em.category_id = c.id
             AND (em.player1_id = p.id OR em.player2_id = p.id)
         ) AS in_bracket
       FROM players p
       JOIN categories c ON p.category_id = c.id
       LEFT JOIN group_players gp ON gp.player_id = p.id
       LEFT JOIN groups g ON g.id = gp.group_id
       WHERE c.tournament_id = $1
       ORDER BY p.name ASC, c.id ASC`,
      [tournamentId]
    )

    const players = result.rows.map((row) => {
      let cuadro = row.group_name as string | null
      if (!cuadro) {
        if (row.category_format === 'bracket') {
          cuadro = 'Llave directa'
        } else if (row.in_bracket) {
          cuadro = 'Llave'
        } else {
          cuadro = 'Sin cuadro'
        }
      }

      return {
        id: row.id,
        name: row.player_name,
        categoryId: row.category_id,
        categoryName: row.category_name,
        cuadro,
      }
    })

    return NextResponse.json({
      tournamentId,
      tournamentName: tournamentCheck.rows[0].name,
      players,
    })
  } catch (error) {
    console.error('Error fetching tournament players:', error)
    return NextResponse.json(
      { error: 'Error fetching tournament players' },
      { status: 500 }
    )
  }
}
