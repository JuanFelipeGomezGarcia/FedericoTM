import { createServer } from 'http'
import { parse } from 'url'
import crypto from 'crypto'
import next from 'next'
import jwt from 'jsonwebtoken'
import { Server } from 'socket.io'
import pool from './src/lib/db.ts'

const dev = process.env.NODE_ENV !== 'production'
const hostname = 'localhost'
const port = parseInt(process.env.PORT || '3000', 10)

function getJwtSecret() {
  if (process.env.JWT_SECRET) {
    return process.env.JWT_SECRET
  }
  const adminPass = process.env.ADMIN_PASS
  if (!adminPass) {
    throw new Error('Server misconfiguration: ADMIN_PASS or JWT_SECRET must be set')
  }
  return crypto.createHmac('sha256', 'federico-tm-jwt-secret').update(adminPass).digest('hex')
}

function verifySocketAdmin(token) {
  if (!token) return false
  try {
    const decoded = jwt.verify(token, getJwtSecret())
    return decoded?.role === 'admin'
  } catch {
    return false
  }
}

const app = next({ dev, hostname, port })
const handle = app.getRequestHandler()

app.prepare().then(() => {
  const httpServer = createServer((req, res) => {
    const parsedUrl = parse(req.url, true)
    handle(req, res, parsedUrl)
  })

  const io = new Server(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGIN || '*',
      methods: ['GET', 'POST'],
    },
  })

  io.on('connection', (socket) => {
    console.log('Client connected:', socket.id)

    socket.on('join-tournament', (tournamentId) => {
      socket.join(`tournament-${tournamentId}`)
    })

    socket.on('join-category', (categoryId) => {
      socket.join(`category-${categoryId}`)
    })

    socket.on('match-result', async (data) => {
      try {
        const token = data?.token || socket.handshake.auth?.token
        if (!verifySocketAdmin(token)) {
          socket.emit('error', { message: 'Unauthorized' })
          return
        }

        const { matchId, result, winnerId, matchType } = data

        if (matchType === 'round-robin') {
          const check = await pool.query(
            `SELECT c.is_finished FROM round_robin_matches rrm
             JOIN categories c ON rrm.category_id = c.id
             WHERE rrm.id = $1`,
            [matchId]
          )
          if (!check.rows[0] || check.rows[0].is_finished) {
            socket.emit('error', { message: 'Category is finished or match not found' })
            return
          }
          await pool.query(
            'UPDATE round_robin_matches SET result = $1, winner_id = $2 WHERE id = $3',
            [result, winnerId, matchId]
          )
        } else if (matchType === 'elimination') {
          const check = await pool.query(
            `SELECT c.is_finished FROM elimination_matches em
             JOIN categories c ON em.category_id = c.id
             WHERE em.id = $1`,
            [matchId]
          )
          if (!check.rows[0] || check.rows[0].is_finished) {
            socket.emit('error', { message: 'Category is finished or match not found' })
            return
          }
          await pool.query(
            'UPDATE elimination_matches SET result = $1, winner_id = $2 WHERE id = $3',
            [result, winnerId, matchId]
          )
        } else {
          socket.emit('error', { message: 'Invalid matchType' })
          return
        }

        let matchData
        if (matchType === 'round-robin') {
          const res = await pool.query(
            `SELECT rrm.*, p1.name as player1_name, p2.name as player2_name,
                    g.name as group_name, c.name as category_name, c.tournament_id
             FROM round_robin_matches rrm
             JOIN players p1 ON rrm.player1_id = p1.id
             LEFT JOIN players p2 ON rrm.player2_id = p2.id
             JOIN groups g ON rrm.group_id = g.id
             JOIN categories c ON rrm.category_id = c.id
             WHERE rrm.id = $1`,
            [matchId]
          )
          matchData = res.rows[0]
        } else {
          const res = await pool.query(
            `SELECT em.*, p1.name as player1_name, p2.name as player2_name,
                    c.name as category_name, c.tournament_id
             FROM elimination_matches em
             LEFT JOIN players p1 ON em.player1_id = p1.id
             LEFT JOIN players p2 ON em.player2_id = p2.id
             JOIN categories c ON em.category_id = c.id
             WHERE em.id = $1`,
            [matchId]
          )
          matchData = res.rows[0]
        }

        if (matchData) {
          socket.to(`category-${matchData.category_id}`).emit('match-updated', {
            matchId,
            matchData,
            matchType,
          })

          socket.to(`tournament-${matchData.tournament_id}`).emit('match-updated', {
            matchId,
            matchData,
            matchType,
          })
        }
      } catch (error) {
        console.error('Error updating match result:', error)
        socket.emit('error', { message: 'Failed to update match result' })
      }
    })

    socket.on('disconnect', () => {
      console.log('Client disconnected:', socket.id)
    })
  })

  httpServer.listen(port, () => {
    console.log(`> Ready on http://${hostname}:${port}`)
  })
})
