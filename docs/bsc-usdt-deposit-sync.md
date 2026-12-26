# BSC USDT Deposit Sync

The admin application indexes confirmed BSC mainnet USDT `Transfer` logs sent to addresses in `public.user_wallets`. Each confirmed event is credited once to `user_balances` and written to `ledger_entries`, so it appears in both the user wallet history and **Admin > 전체 거래 내역**.

## Deployment

1. Apply [20260814120000_create_bsc_usdt_deposit_indexer.sql](../supabase/migrations/20260814120000_create_bsc_usdt_deposit_indexer.sql), [20260814121000_schedule_bsc_usdt_deposit_sync.sql](../supabase/migrations/20260814121000_schedule_bsc_usdt_deposit_sync.sql), [20260814122000_add_bsc_usdt_sync_lock.sql](../supabase/migrations/20260814122000_add_bsc_usdt_sync_lock.sql), and [20260814123000_block_legacy_duplicate_bsc_deposits.sql](../supabase/migrations/20260814123000_block_legacy_duplicate_bsc_deposits.sql), in that order.
2. Deploy `apps/admin`.
3. Configure these server-only Vercel environment variables for the admin project:

```dotenv
BSC_DEPOSIT_RPC_URL=https://bsc-rpc.publicnode.com
USDT_CONTRACT_ADDRESS=0x55d398326f99059fF775485246999027B3197955
BSC_DEPOSIT_CONFIRMATIONS=12
BSC_DEPOSIT_SCAN_BLOCK_RANGE=1000
BSC_DEPOSIT_MAX_RANGES_PER_RUN=50
BSC_DEPOSIT_RPC_MIN_INTERVAL_MS=150
BSC_DEPOSIT_LIVE_LOOKBACK_BLOCKS=5000
```

`BSC_DEPOSIT_RPC_URL` may be set instead of `BSC_RPC_URL` when deposit indexing needs a dedicated RPC endpoint. Either value must be BSC **mainnet** (chain ID `56`). The indexer intentionally ignores `NEXT_PUBLIC_BSC_RPC_URL`, so a browser testnet setting cannot be used for live deposits.

`BSC_DEPOSIT_RPC_MIN_INTERVAL_MS` spaces requests to a shared RPC provider (default `150` ms). Binance public dataseed endpoints disable `eth_getLogs` and must not be the only deposit RPC. The indexer now uses PublicNode as its default and last fallback; configured server RPCs remain first. Add comma-separated server-only `BSC_DEPOSIT_RPC_FALLBACK_URLS` for additional log-capable providers. Each candidate must return chain ID 56 before any logs are trusted. Requests time out after three seconds; a failing endpoint is skipped for the rest of that run. Upstream errors/URLs containing API credentials are never returned or logged by the fallback.

Remove obsolete five-block range overrides when using a provider that supports larger windows. Five-block windows cannot keep up with a five-minute schedule. Defaults are now 1,000 blocks per range and at most 50 historical ranges per run. Before starting each range the indexer checks its 18-second work budget, saves only fully processed ranges, and returns `status: partial` when more work remains. Later runs resume from the durable cursor; RPC errors return retryable HTTP 503 without advancing an unread range.

Recent scanning prefers a provider that can serve large windows. Historical scanning retries the configured providers separately and automatically shrinks a rejected range when the provider explicitly reports a numeric block-window limit (for example QuickNode's five-block tier). Only the reduced, fully processed end block is saved; no blocks between the reduced range and the original request are skipped.

If recent scanning completes but historical RPC access fails, the response explicitly reports `status: partial` and `backfillError`; the admin screen displays the archive RPC warning. The historical cursor remains unchanged while recent deposits continue polling. During the December 26 check, PublicNode accepted recent logs but returned HTTP 403 (`Archive requests require a personal token`) for the August historical cursor. Supply an authenticated archive-capable endpoint using the server-only deposit RPC variables to complete that backlog; do not interpret a recent-only successful run as a completed historical reconciliation.

While the historical cursor is behind, a separate recent-block cursor scans the latest `BSC_DEPOSIT_LIVE_LOOKBACK_BLOCKS` (5,000 by default, covering more than one five-minute cron interval). The on-chain event key prevents the later backfill from crediting recent deposits again. Historical backfill is incremental: a successful run does not mean every old block has already been scanned. Never reset the historical cursor to head to clear a backlog.

The existing Supabase internal scheduler reuses `hongbou_admin_cron_url` and `hongbou_admin_cron_secret`. Applying the second migration schedules `/api/cron/bsc-usdt-deposit-sync` every five minutes. This avoids adding a Vercel Cron plan dependency.

The deployed admin transport includes the Next base path (`/admin/api/cron/bsc-usdt-deposit-sync`); HMAC signs the canonical handler path without `/admin`. Apply `20261226060322_fix_admin_auto_draw_cron_base_path.sql` to correct the shared Vault URL on older deployments.

## Historical Deposits

On the first run, the indexer starts near the earliest saved BSC user-wallet timestamp and moves forward in durable block ranges. For a controlled backfill, set this only before the first sync:

```dotenv
BSC_DEPOSIT_START_BLOCK=<earlier BSC mainnet block>
```

After the cursor has caught up, remove `BSC_DEPOSIT_START_BLOCK`; it is ignored once the durable cursor exists.

## Operations

- Use **BSC USDT 동기화** in Admin > 전체 거래 내역 to run the same protected sync immediately.
- An incoming transfer is credited after `BSC_DEPOSIT_CONFIRMATIONS` blocks, twelve by default.
- The raw BSC transaction hash is stored in ledger details as `chain_tx_hash`; the screen links that hash to BscScan.
- The event key is `(chain_id, contract_address, tx_hash, log_index)`, so retries and overlapping scheduler/manual requests cannot add balance twice.
- If the old `workers/rpc-watcher` service is still deployed, stop or redeploy its USDT listener before enabling this indexer. The confirmed-block indexer is the authoritative USDT credit path; the database also rejects a legacy credit after that event has already been indexed.

Verify the internal job after applying the migrations:

```sql
SELECT jobname, schedule
FROM cron.job
WHERE jobname = 'hongbou-bsc-usdt-deposit-sync';
```
