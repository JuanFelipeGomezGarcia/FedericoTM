import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isAdminRequest, unauthorizedResponse } from '@/lib/auth'

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return unauthorizedResponse()
  }

  const client = await pool.connect()
  try {
    const { groupId, tiebreaks } = await request.json()

    await client.query('BEGIN')
    await client.query('DELETE FROM manual_tiebreaks WHERE group_id = $1', [groupId])

    for (const tb of tiebreaks) {
      await client.query(
        'INSERT INTO manual_tiebreaks (group_id, player_id, position) VALUES ($1, $2, $3)',
        [groupId, tb.playerId, tb.position]
      )
    }

    await client.query('COMMIT')
    return NextResponse.json({ success: true })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error(error)
    return NextResponse.json({ error: 'Error saving tiebreak' }, { status: 500 })
  } finally {
    client.release()
  }
}
