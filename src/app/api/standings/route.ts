import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { getGroupStandings } from '@/lib/standings'

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const categoryId = searchParams.get('categoryId')
    const groupId = searchParams.get('groupId')

    if (!categoryId) return NextResponse.json({ error: 'Category ID is required' }, { status: 400 })

    if (groupId) {
      const standings = await getGroupStandings(parseInt(groupId, 10))
      return NextResponse.json(standings)
    }

    const groupsResult = await pool.query(
      "SELECT id FROM groups WHERE category_id = $1 ORDER BY NULLIF(regexp_replace(name, '\\D', '', 'g'), '')::int, name",
      [categoryId]
    )
    const groupStandings = []
    for (const group of groupsResult.rows) {
      groupStandings.push({ groupId: group.id, standings: await getGroupStandings(group.id) })
    }
    return NextResponse.json(groupStandings)
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: 'Error calculating standings' }, { status: 500 })
  }
}
