import crypto from 'crypto'
import jwt from 'jsonwebtoken'
import { NextRequest, NextResponse } from 'next/server'

function getJwtSecret(): string {
  if (process.env.JWT_SECRET) {
    return process.env.JWT_SECRET
  }
  const adminPass = process.env.ADMIN_PASS
  if (!adminPass) {
    throw new Error('Server misconfiguration: ADMIN_PASS or JWT_SECRET must be set')
  }
  return crypto.createHmac('sha256', 'federico-tm-jwt-secret').update(adminPass).digest('hex')
}

function safeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest()
  const hashB = crypto.createHash('sha256').update(b).digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

export function verifyAdminCredentials(username: string | undefined, password: string): boolean {
  const expectedPass = process.env.ADMIN_PASS
  if (!expectedPass) {
    throw new Error('Server misconfiguration: ADMIN_PASS must be set')
  }

  const expectedUser = process.env.ADMIN_USER
  if (expectedUser && !safeEqual((username || '').trim(), expectedUser.trim())) {
    return false
  }

  return safeEqual(password, expectedPass)
}

export function signAdminToken(): string {
  return jwt.sign({ role: 'admin' }, getJwtSecret(), { expiresIn: '24h' })
}

export function verifyAdminToken(token: string | undefined): boolean {
  if (!token) return false
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as { role?: string }
    return decoded?.role === 'admin'
  } catch {
    return false
  }
}

export function isAdminRequest(request: NextRequest): boolean {
  const authHeader = request.headers.get('authorization')
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined
  const cookieToken = request.cookies.get('admin-token')?.value
  return verifyAdminToken(bearerToken || cookieToken)
}

export function unauthorizedResponse() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}
