/*
 * game persistence
 */

import * as pg from 'pg'

import assert from 'utils/assert'
import log from 'utils/logger'

import format from 'pg-format'
export { format };

// without DATABASE_URL, this uses the standard PG* environment variables
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

// an idle connection dropping (e.g., a database restart) is not fatal; the
// pool replaces it
pool.on('error', err => log.error('db connection lost: ', err));

type Query = (text: string, values?: any[]) => Promise<pg.QueryResult>;

/*
 * run `fn`'s queries so that either all or none of them take effect
 */
export async function transaction<T>(
  fn: (query: Query) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn((text, values) => client.query(text, values));
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/*
 * run `fn` while no other server is doing the same
 */
export async function exclusively(fn: () => Promise<void>) {
  const lock_id = 0x2b7e; // arbitrary
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [lock_id]);
    await fn();
  } finally {
    // closing the connection releases the lock
    client.release(true);
  }
}

/*
 * wait for the database to come up
 */
export async function wait_until_ready(attempts: number = 10) {
  for (let i = 1; ; ++i) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      if (i >= attempts) throw err;
      log.error('db not ready; retrying: ', err);
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
}
