import type { PoolClient } from "pg";

// Shared by member gas sponsorship and company USDT sends, so simultaneous
// operations cannot each spend against the same company TRX reserve snapshot.
export async function lockTronCompany(client:PoolClient) {
  return Boolean((await client.query('SELECT pg_try_advisory_lock(969, 1950001) AS locked')).rows[0]?.locked);
}
export async function unlockTronCompany(client:PoolClient) {
  await client.query('SELECT pg_advisory_unlock(969, 1950001)');
}
