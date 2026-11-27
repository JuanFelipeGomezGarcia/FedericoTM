import { NextRequest, NextResponse } from 'next/server'
import { signAdminToken, verifyAdminCredentials } from '@/lib/auth'

export async function POST(request: NextRequest) {
  try {
    const { username, password } = await request.json()

    if (!password) {
      return NextResponse.json({ error: 'Password is required' }, { status: 400 })
    }

    if (verifyAdminCredentials(username, password)) {
      const token = signAdminToken()
      const response = NextResponse.json({ token, message: 'Login successful' })
      response.cookies.set('admin-token', token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 60 * 60 * 24,
      })
      return response
    }

    return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 })
  } catch (error) {
    console.error('Login error:', error)
    return NextResponse.json({ error: 'Authentication error' }, { status: 500 })
  }
}
