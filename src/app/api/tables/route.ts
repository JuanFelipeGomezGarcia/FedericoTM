import { NextRequest, NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isAdminRequest, unauthorizedResponse } from '@/lib/auth'

// GET /api/tables?tournamentId=X → devuelve { tablesCount, assignments }
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const tournamentId = searchParams.get('tournamentId')
  if (!tournamentId) return NextResponse.json({ error: 'Missing tournamentId' }, { status: 400 })

  try {
    // tablesCount directo del torneo
    const tRes = await pool.query('SELECT tables_count FROM tournaments WHERE id = $1', [tournamentId])
    const tablesCount = tRes.rows[0]?.tables_count ?? 0

    // Asignaciones activas
    const aRes = await pool.query(
      'SELECT * FROM table_assignments WHERE tournament_id = $1 ORDER BY table_number',
      [tournamentId]
    )

    const assignments: Record<number, any> = {}
    for (const row of aRes.rows) {
      assignments[row.table_number] = {
        categoryId: row.category_id != null ? String(row.category_id) : '',
        categoryName: row.category_name,
        groupId: row.group_id,
        groupName: row.group_name,
        matchId: row.match_id,
        matchType: row.match_type,
        p1Name: row.p1_name,
        p2Name: row.p2_name,
        time: row.assigned_at
          ? new Date(row.assigned_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : ''
      }
    }

    return NextResponse.json({ tablesCount, assignments })
  } catch (error) {
    console.error('GET /api/tables error:', error)
    return NextResponse.json({ error: 'Error fetching tables' }, { status: 500 })
  }
}

function normalizePlayerName(name: string | null | undefined): string {
  const cleaned = (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
  return cleaned === '?' ? '' : cleaned
}

// POST /api/tables → asigna una mesa (solo admin)
export async function POST(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return unauthorizedResponse()
  }

  try {
    const {
      tournamentId, tableNumber, categoryId, categoryName,
      groupId, groupName, matchId, matchType, p1Name, p2Name
    } = await request.json()

    if (!tournamentId || !tableNumber) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    // ── Verificar conflicto: ¿alguno de los jugadores ya está en otra mesa? ──
    // Comparamos por nombre normalizado (sin distinción de mayúsculas, tildes ni espacios extra)
    if (p1Name || p2Name) {
      const existingAssignments = await pool.query(
        `SELECT table_number, p1_name, p2_name, match_id, match_type, category_name, group_name
         FROM table_assignments
         WHERE tournament_id = $1
           AND match_type != 'manual'
         ORDER BY table_number ASC`,
        [tournamentId]
      )

      const candidatePlayers = [p1Name, p2Name]
        .filter((n): n is string => typeof n === 'string' && normalizePlayerName(n).length > 0)
        .map((raw) => ({ raw: raw.trim(), norm: normalizePlayerName(raw) }))

      const conflicts: Array<{
        player: string
        tableNumber: number
        categoryName: string | null
        groupName: string | null
      }> = []
      const seenNorms = new Set<string>()

      for (const row of existingAssignments.rows) {
        // Ignorar si es la misma asignación de este partido (reasignación de mesa)
        if (Number(row.match_id) === Number(matchId) && row.match_type === (matchType || 'round-robin')) continue

        const existingNames = [
          normalizePlayerName(row.p1_name),
          normalizePlayerName(row.p2_name)
        ].filter(Boolean)

        for (const candidate of candidatePlayers) {
          if (seenNorms.has(candidate.norm)) continue
          if (existingNames.includes(candidate.norm)) {
            seenNorms.add(candidate.norm)
            conflicts.push({
              player: candidate.raw,
              tableNumber: row.table_number,
              categoryName: row.category_name || null,
              groupName: row.group_name || null,
            })
          }
        }
      }

      if (conflicts.length > 0) {
        const message =
          conflicts.length === 1
            ? `${conflicts[0].player} ya está jugando en la Mesa ${conflicts[0].tableNumber}.`
            : conflicts.map((c) => `${c.player} (Mesa ${c.tableNumber})`).join(' y ') +
              ' ya están jugando en otra mesa.'

        return NextResponse.json(
          {
            error: 'conflict',
            message,
            player: conflicts[0].player,
            conflictTable: conflicts[0].tableNumber,
            conflicts,
          },
          { status: 409 }
        )
      }
    }

    // Si el partido ya estaba asignado a otra mesa, liberarla
    await pool.query(
      'DELETE FROM table_assignments WHERE tournament_id = $1 AND match_id = $2 AND match_type = $3',
      [tournamentId, matchId, matchType || 'round-robin']
    )

    // Insertar / actualizar asignación (upsert por table_number)
    await pool.query(
      `INSERT INTO table_assignments
         (tournament_id, table_number, category_id, category_name, group_id, group_name, match_id, match_type, p1_name, p2_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (tournament_id, table_number)
       DO UPDATE SET
         category_id   = EXCLUDED.category_id,
         category_name = EXCLUDED.category_name,
         group_id      = EXCLUDED.group_id,
         group_name    = EXCLUDED.group_name,
         match_id      = EXCLUDED.match_id,
         match_type    = EXCLUDED.match_type,
         p1_name       = EXCLUDED.p1_name,
         p2_name       = EXCLUDED.p2_name,
         assigned_at   = NOW()`,
      [
        tournamentId, tableNumber,
        categoryId || null, categoryName || null,
        groupId || null, groupName || null,
        matchId, matchType || 'round-robin',
        p1Name, p2Name
      ]
    )

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('POST /api/tables error:', error)
    return NextResponse.json({ error: 'Error assigning table' }, { status: 500 })
  }
}

// PATCH /api/tables → toggle manual libre/ocupado (solo admin)
export async function PATCH(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return unauthorizedResponse()
  }

  try {
    const { tournamentId, tableNumber, occupied, label } = await request.json()
    if (!tournamentId || !tableNumber) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
    }

    if (!occupied) {
      await pool.query(
        'DELETE FROM table_assignments WHERE tournament_id = $1 AND table_number = $2',
        [tournamentId, tableNumber]
      )
    } else {
      // Marcar como ocupada manualmente (sin partido específico, match_id = 0)
      await pool.query(
        `INSERT INTO table_assignments
           (tournament_id, table_number, match_id, match_type, p1_name, p2_name)
         VALUES ($1, $2, 0, 'manual', $3, '')
         ON CONFLICT (tournament_id, table_number)
         DO UPDATE SET
           match_id    = 0,
           match_type  = 'manual',
           p1_name     = EXCLUDED.p1_name,
           p2_name     = '',
           category_id = NULL,
           category_name = NULL,
           group_id    = NULL,
           group_name  = NULL,
           assigned_at = NOW()`,
        [tournamentId, tableNumber, label || 'Ocupada']
      )
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('PATCH /api/tables error:', error)
    return NextResponse.json({ error: 'Error updating table' }, { status: 500 })
  }
}

// DELETE /api/tables?tournamentId=X&tableNumber=Y  → libera por número de mesa
// DELETE /api/tables?tournamentId=X&matchId=Y&matchType=Z → libera por partido
export async function DELETE(request: NextRequest) {
  if (!isAdminRequest(request)) {
    return unauthorizedResponse()
  }

  const { searchParams } = new URL(request.url)
  const tournamentId = searchParams.get('tournamentId')
  const tableNumber = searchParams.get('tableNumber')
  const matchId = searchParams.get('matchId')
  const matchType = searchParams.get('matchType')

  try {
    if (tableNumber) {
      await pool.query(
        'DELETE FROM table_assignments WHERE tournament_id = $1 AND table_number = $2',
        [tournamentId, tableNumber]
      )
    } else if (matchId) {
      await pool.query(
        'DELETE FROM table_assignments WHERE tournament_id = $1 AND match_id = $2 AND match_type = $3',
        [tournamentId, matchId, matchType || 'round-robin']
      )
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('DELETE /api/tables error:', error)
    return NextResponse.json({ error: 'Error releasing table' }, { status: 500 })
  }
}
