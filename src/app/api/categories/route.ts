import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isAdminRequest, unauthorizedResponse } from '@/lib/auth'
import { generateBergerSchedule } from '@/lib/berger'
import {
  assignDirectBracketSlots,
  createEliminationMatchesInDb,
  nextPow2,
} from '@/lib/elimination'

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url)
    const tournamentId = url.searchParams.get('tournamentId')

    let query = `
      SELECT c.*, t.name as tournament_name
      FROM categories c
      JOIN tournaments t ON c.tournament_id = t.id
    `
    const params: Array<string | number> = []

    if (tournamentId) {
      const id = Number(tournamentId)
      if (Number.isNaN(id)) {
        return NextResponse.json({ error: 'Invalid tournamentId' }, { status: 400 })
      }
      query += ' WHERE c.tournament_id = $1'
      params.push(id)
    }

    query += ' ORDER BY c.id'

    const result = await pool.query(query, params)
    return NextResponse.json(result.rows)
  } catch (error) {
    return NextResponse.json({ error: 'Error fetching categories' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return unauthorizedResponse()
  }

  const client = await pool.connect()
  try {
    const {
      tournament_id,
      name,
      format: rawFormat,
      players_per_group,
      qualified_per_group,
      players,
    } = await request.json()

    const format =
      rawFormat === 'bracket'
        ? 'bracket'
        : rawFormat === 'federico50'
          ? 'federico50'
          : 'groups'
    const playerNames: string[] = (players || '')
      .split('\n')
      .map((n: string) => n.trim())
      .filter((n: string) => n)

    if (format === 'federico50' && playerNames.length < 4) {
      return NextResponse.json(
        { error: 'Se requieren al menos 4 participantes para esta modalidad' },
        { status: 400 }
      )
    }

    if (playerNames.length < 2) {
      return NextResponse.json(
        { error: 'Se requieren al menos 2 participantes' },
        { status: 400 }
      )
    }

    const ppg = format === 'bracket' ? 0 : format === 'federico50' ? 4 : Number(players_per_group)
    const qpg = format === 'bracket' ? 0 : format === 'federico50' ? 4 : Number(qualified_per_group)

    if (format === 'groups' && (!ppg || ppg < 2 || !qpg || qpg < 1)) {
      return NextResponse.json(
        { error: 'Configuración de grupos inválida' },
        { status: 400 }
      )
    }

    await client.query('BEGIN')

    const categoryResult = await client.query(
      'INSERT INTO categories (tournament_id, name, format, players_per_group, qualified_per_group) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [tournament_id, name, format, ppg, qpg]
    )
    const category = categoryResult.rows[0]

    const playerIds: number[] = []
    for (const playerName of playerNames) {
      const pRes = await client.query(
        'INSERT INTO players (category_id, name) VALUES ($1, $2) RETURNING id',
        [category.id, playerName]
      )
      playerIds.push(pRes.rows[0].id)
    }

    if (format === 'bracket') {
      const bracketSize = nextPow2(playerIds.length)
      const slots = assignDirectBracketSlots(playerIds, bracketSize)
      await createEliminationMatchesInDb(client, category.id, slots, bracketSize)
    } else {
      const numGroups = Math.ceil(playerNames.length / ppg)
      const groupIds: number[] = []
      for (let i = 0; i < numGroups; i++) {
        const groupResult = await client.query(
          'INSERT INTO groups (category_id, name) VALUES ($1, $2) RETURNING id',
          [category.id, `Grupo ${i + 1}`]
        )
        groupIds.push(groupResult.rows[0].id)
      }

      const blockSize = numGroups
      for (let i = 0; i < playerNames.length; i++) {
        const blockIndex = Math.floor(i / blockSize)
        const inBlockIndex = i % blockSize
        const isReverse = blockIndex % 2 === 1
        const groupIndex = isReverse ? blockSize - 1 - inBlockIndex : inBlockIndex
        await client.query(
          'INSERT INTO group_players (group_id, player_id, position) VALUES ($1, $2, $3)',
          [groupIds[groupIndex], playerIds[i], Math.floor(i / numGroups) + 1]
        )
      }

      for (const groupId of groupIds) {
        const playersResult = await client.query(
          `SELECT p.* FROM players p
           JOIN group_players gp ON p.id = gp.player_id
           WHERE gp.group_id = $1 ORDER BY gp.position`,
          [groupId]
        )
        const groupPlayersList = playersResult.rows
        const schedule = generateBergerSchedule(groupPlayersList.length)

        for (const round of schedule) {
          for (const matchIdx of round.matches) {
            const p1 = groupPlayersList[matchIdx.p1Idx]
            const p2 = groupPlayersList[matchIdx.p2Idx]

            await client.query(
              'INSERT INTO round_robin_matches (category_id, group_id, player1_id, player2_id) VALUES ($1, $2, $3, $4)',
              [category.id, groupId, p1.id, p2.id]
            )
          }
        }
      }
    }

    const tournamentResult = await client.query('SELECT status FROM tournaments WHERE id = $1', [tournament_id])
    const tournament = tournamentResult.rows[0]
    if (tournament && tournament.status === 'Finalizado') {
      await client.query("UPDATE tournaments SET status = 'En curso' WHERE id = $1", [tournament_id])
    }

    await client.query('COMMIT')
    return NextResponse.json(category, { status: 201 })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error(error)
    return NextResponse.json({ error: 'Error creating category' }, { status: 500 })
  } finally {
    client.release()
  }
}
