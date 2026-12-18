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
    const { categoryId, bracketTier } = await request.json()

    const categoryResult = await client.query('SELECT * FROM categories WHERE id = $1', [categoryId])
    const category = categoryResult.rows[0]
    if (!category) return NextResponse.json({ error: 'Category not found' }, { status: 404 })

    if (category.format === 'federico50') {
      const requestedTier =
        bracketTier === 'B' || bracketTier === 'C' || bracketTier === 'D' ? bracketTier : null

      if (requestedTier) {
        const playedCheck = await client.query(
          'SELECT id FROM elimination_matches WHERE category_id = $1 AND bracket_tier = $2 AND winner_id IS NOT NULL AND bye = false',
          [categoryId, requestedTier]
        )
        if (playedCheck.rows.length > 0) {
          return NextResponse.json(
            { error: 'No se puede reordenar una llave que ya tiene partidos jugados' },
            { status: 400 }
          )
        }
      }

      const groupsResult = await client.query(
        "SELECT id, name FROM groups WHERE category_id = $1 ORDER BY NULLIF(regexp_replace(name, '\\D', '', 'g'), '')::int, name",
        [categoryId]
      )
      const groups = groupsResult.rows

      const firsts: BracketPlayer[] = []
      const seconds: BracketPlayer[] = []
      const thirds: BracketPlayer[] = []
      const fourths: BracketPlayer[] = []

      for (const group of groups) {
        const standings = await getGroupStandings(group.id)
        if (standings[0]) {
          firsts.push({ id: standings[0].id, groupId: group.id, rankInGroup: 1 })
        }
        if (standings[1]) {
          seconds.push({ id: standings[1].id, groupId: group.id, rankInGroup: 1 })
        }
        if (standings[2]) {
          thirds.push({ id: standings[2].id, groupId: group.id, rankInGroup: 2 })
        }
        if (standings[3]) {
          fourths.push({ id: standings[3].id, groupId: group.id, rankInGroup: 1 })
        }
      }

      const tiersToGenerate: Array<{ tier: 'B' | 'C' | 'D'; slots: (number | null)[]; size: number }> = []

      const shouldBuild = (t: 'B' | 'C' | 'D') => !requestedTier || requestedTier === t

      // Llave B: 1ros de cada grupo en orden descendente de grupo (Grupo 1 = Seed 1, Grupo 2 = Seed 2, ...)
      if (shouldBuild('B') && firsts.length >= 1) {
        const sizeB = firsts.length === 1 ? 1 : nextPow2(firsts.length)
        const slotsB =
          firsts.length === 1
            ? [firsts[0].id]
            : assignDirectBracketSlots(firsts.map((p) => p.id), sizeB)
        tiersToGenerate.push({ tier: 'B', slots: slotsB, size: sizeB })
      }

      // Llave C: 2dos (cabezas de serie por orden de grupo) + 3ros (minimizando cruces con su mismo grupo)
      const cTotal = seconds.length + thirds.length
      if (shouldBuild('C') && cTotal >= 1) {
        const sizeC = cTotal === 1 ? 1 : nextPow2(cTotal)
        const slotsC =
          cTotal === 1
            ? [(seconds[0] || thirds[0]).id]
            : assignGroupBracketSlots(seconds, thirds, sizeC)
        tiersToGenerate.push({ tier: 'C', slots: slotsC, size: sizeC })
      }

      // Llave D: 4tos de cada grupo (si hay 1 jugador queda como campeón automático; si 0, no se crea)
      if (shouldBuild('D') && fourths.length >= 1) {
        const sizeD = fourths.length === 1 ? 1 : nextPow2(fourths.length)
        const slotsD =
          fourths.length === 1
            ? [fourths[0].id]
            : assignDirectBracketSlots(fourths.map((p) => p.id), sizeD)
        tiersToGenerate.push({ tier: 'D', slots: slotsD, size: sizeD })
      }

      if (tiersToGenerate.length === 0) {
        return NextResponse.json({ error: 'Not enough players to generate brackets' }, { status: 400 })
      }

      await client.query('BEGIN')
      if (!requestedTier) {
        await client.query('DELETE FROM elimination_matches WHERE category_id = $1', [categoryId])
      }
      for (const t of tiersToGenerate) {
        await createEliminationMatchesInDb(client, Number(categoryId), t.slots, t.size, t.tier)
      }
      await client.query('COMMIT')

      return NextResponse.json({
        message: 'Federico 50 brackets generated successfully',
        tiers: tiersToGenerate.map((t) => ({ tier: t.tier, bracketSize: t.size })),
      })
    }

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
    await createEliminationMatchesInDb(client, Number(categoryId), slots, bracketSize, 'main')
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
