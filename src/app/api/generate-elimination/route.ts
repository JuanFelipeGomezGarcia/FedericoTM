import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isAdminRequest, unauthorizedResponse } from '@/lib/auth'
import {
  assignDirectBracketSlots,
  assignGroupBracketSlots,
  type BracketPlayer,
  createEliminationMatchesInDb,
  nextPow2,
} from '@/lib/elimination'
import { getGroupStandings } from '@/lib/standings'

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return unauthorizedResponse()
  }

  const client = await pool.connect()
  try {
    const { categoryId } = await request.json()

    const categoryResult = await client.query('SELECT * FROM categories WHERE id = $1', [categoryId])
    const category = categoryResult.rows[0]
    if (!category) return NextResponse.json({ error: 'Category not found' }, { status: 404 })

    let slots: (number | null)[] = []
    let totalPlayers = 0
    let bracketSize = 0

    if (category.format === 'bracket') {
      const playersRes = await client.query(
        'SELECT id FROM players WHERE category_id = $1 ORDER BY id ASC',
        [categoryId]
      )
      const playerIds: number[] = playersRes.rows.map((r: any) => r.id)
      totalPlayers = playerIds.length
      if (totalPlayers < 2) {
        return NextResponse.json({ error: 'Not enough players' }, { status: 400 })
      }
      bracketSize = nextPow2(totalPlayers)
      slots = assignDirectBracketSlots(playerIds, bracketSize)
    } else {
      const groupsResult = await client.query(
        "SELECT id, name FROM groups WHERE category_id = $1 ORDER BY NULLIF(regexp_replace(name, '\\D', '', 'g'), '')::int, name",
        [categoryId]
      )
      const groups = groupsResult.rows

      const firstPlaces: BracketPlayer[] = []
      const otherPlaces: BracketPlayer[] = []

      for (const group of groups) {
        const standings = await getGroupStandings(group.id)
        const qualified = standings.slice(0, category.qualified_per_group)
        qualified.forEach((p, idx) => {
          totalPlayers++
          const b: BracketPlayer = { id: p.id, groupId: group.id, rankInGroup: idx + 1 }
          if (idx === 0) firstPlaces.push(b)
          else otherPlaces.push(b)
        })
      }

      if (totalPlayers < 2) {
        return NextResponse.json({ error: 'Not enough qualified players' }, { status: 400 })
      }

      bracketSize = nextPow2(totalPlayers)
      slots = assignGroupBracketSlots(firstPlaces, otherPlaces, bracketSize)
    }

    await client.query('BEGIN')
    await createEliminationMatchesInDb(client, Number(categoryId), slots, bracketSize)
    await client.query('COMMIT')

    return NextResponse.json({
      message: 'Elimination bracket generated perfectly',
      bracketSize,
      totalPlayers,
    })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error(error)
    return NextResponse.json({ error: 'Error generating elimination bracket' }, { status: 500 })
  } finally {
    client.release()
  }
}
