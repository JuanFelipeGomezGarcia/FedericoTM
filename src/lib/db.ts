import { Pool } from 'pg'

const globalForPg = globalThis as unknown as { __pgPool?: Pool }

const pool =
  globalForPg.__pgPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
  })

if (process.env.NODE_ENV !== 'production') {
  globalForPg.__pgPool = pool
}

export default pool
