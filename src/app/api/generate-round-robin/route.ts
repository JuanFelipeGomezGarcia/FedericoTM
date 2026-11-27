import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isAdminRequest, unauthorizedResponse } from '@/lib/auth'
import { generateBergerSchedule } from '@/lib/berger'

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return unauthorizedResponse()
  }

  const client = await pool.connect()
  try {
    const { categoryId } = await request.json()

    const categoryResult = await client.query('SELECT * FROM categories WHERE id = $1', [categoryId])
    const category = categoryResult.rows[0]

    if (!category) {
      return NextResponse.json({ error: 'Category not found' }, { status: 404 })
    }

    await client.query('BEGIN')

    const groupsResult = await client.query(
      "SELECT * FROM groups WHERE category_id = $1 ORDER BY NULLIF(regexp_replace(name, '\\D', '', 'g'), '')::int, name",
      [categoryId]
    )
    const groups = groupsResult.rows

    for (const group of groups) {
      const playersResult = await client.query(
        `SELECT p.* FROM players p
         JOIN group_players gp ON p.id = gp.player_id
         WHERE gp.group_id = $1
         ORDER BY gp.position`,
        [group.id]
      )
      const players = playersResult.rows
      const schedule = generateBergerSchedule(players.length)

      for (const round of schedule) {
        for (const matchIdx of round.matches) {
          const p1 = players[matchIdx.p1Idx]
          const p2 = players[matchIdx.p2Idx]

          await client.query(
            'INSERT INTO round_robin_matches (category_id, group_id, player1_id, player2_id) VALUES ($1, $2, $3, $4)',
            [categoryId, group.id, p1.id, p2.id]
          )
        }
      }
    }

    await client.query('COMMIT')
    return NextResponse.json({ message: 'Round robin matches generated successfully' })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error(error)
    return NextResponse.json({ error: 'Error generating round robin matches' }, { status: 500 })
  } finally {
    client.release()
  }
}
