const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const Module = require('node:module');
const { Interface, parseUnits } = require('ethers');
require.extensions['.ts'] = (m, f) => {
  let source = fs.readFileSync(f, 'utf8');
  if (f.endsWith('bsc-usdt-deposit-indexer.ts')) source += '\nexport const testCreditTransferLog = creditTransferLog;';
  m._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, f);
};
const { BscDepositRpc, BscDepositRpcError, BscDepositRangeLimitError } = require('../src/lib/bsc-deposit-rpc.ts');
const config = require('../src/lib/chain-config.ts');

function fakeProvider({ chainId = '0x38', logs = [], failLogs = false } = {}) {
  return { calls: [], destroyed: false,
    async send(method) { this.calls.push(method); return chainId; },
    async getNetwork() { return { chainId: BigInt(chainId) }; },
    async getBlockNumber() { return 100; },
    async getBlock() { return { hash: '0xabc', timestamp: 2000 }; },
    async getLogs(filter) { this.calls.push(filter); if (failLogs) throw new Error('limit exceeded https://secret.invalid/API_KEY'); return logs; },
    destroy() { this.destroyed = true; },
  };
}
test('getLogs failure switches endpoints, validates chain 56, and retains the exact filter', async () => {
  const primary = fakeProvider({ failLogs: true });
  const wrongChain = fakeProvider({ chainId: '0x61' });
  const fallback = fakeProvider({ logs: [{ transactionHash: 'test' }] });
  const providers = [primary, wrongChain, fallback];
  const rpc = new BscDepositRpc(['a', 'b', 'c'], url => providers[['a','b','c'].indexOf(url)]);
  assert.equal((await rpc.getNetwork()).chainId, BigInt(56));
  const filter = { address: config.DEFAULT_BSC_MAINNET_USDT_CONTRACT, fromBlock: 10, toBlock: 15, topics: ['transfer', null, ['recipient']] };
  assert.equal((await rpc.getLogs(filter)).length, 1);
  await rpc.getLogs(filter);
  assert.equal(primary.calls.filter(x => typeof x === 'object').length, 1);
  assert.deepEqual(wrongChain.calls, ['eth_chainId']);
  assert.deepEqual(fallback.calls, ['eth_chainId', filter, filter]);
  rpc.destroy();
  assert.ok(providers.every(p => p.destroyed));
});
test('RPC outage is a sanitized retryable 503, never a successful empty log range', async () => {
  const rpc = new BscDepositRpc(['https://secret.invalid/API_KEY'], () => fakeProvider({ failLogs: true }));
  await assert.rejects(rpc.getLogs({}), error => error instanceof BscDepositRpcError && error.statusCode === 503 && !error.message.includes('API_KEY'));
  rpc.destroy();
});
test('historical scanning retains a five-block archive provider instead of failing over', async () => {
  const primary = fakeProvider();
  primary.getLogs = async filter => {
    if (filter.toBlock-filter.fromBlock+1>5) throw new Error('eth_getLogs is limited to a 5-block range');
    return [];
  };
  const rpc=new BscDepositRpc(['a'],()=>primary,true);
  await assert.rejects(rpc.getLogs({fromBlock:10,toBlock:100}), error=>error instanceof BscDepositRangeLimitError && error.maxBlocks===5);
  assert.deepEqual(await rpc.getLogs({fromBlock:10,toBlock:14}),[]);
  rpc.destroy();
});
test('deposit defaults use a log-capable mainnet RPC and ignore browser testnet settings', () => {
  const names = ['BSC_DEPOSIT_RPC_URL','BSC_RPC_URL','BNB_TRANSFER_RPC_URL','BSC_DEPOSIT_RPC_FALLBACK_URLS','NEXT_PUBLIC_BSC_RPC_URL'];
  const saved = names.map(name => process.env[name]);
  try {
    names.forEach(name => delete process.env[name]);
    process.env.NEXT_PUBLIC_BSC_RPC_URL = 'https://testnet.invalid';
    assert.deepEqual(config.getBscDepositRpcUrls(), ['https://bsc-rpc.publicnode.com']);
    process.env.BSC_DEPOSIT_RPC_URL = '"https://private.invalid/key"';
    assert.deepEqual(config.getBscDepositRpcUrls(), ['https://private.invalid/key', 'https://bsc-rpc.publicnode.com']);
  } finally { names.forEach((name, i) => saved[i] === undefined ? delete process.env[name] : process.env[name] = saved[i]); }
});

let database;
let chain;
const originalLoad = Module._load;
Module._load = function(name, ...args) {
  if (name === 'pg') return { Pool: class { async connect() { return database; } } };
  if (name === './bsc-deposit-rpc' && args[0]?.filename.endsWith('bsc-usdt-deposit-indexer.ts')) return { BscDepositRpcError, BscDepositRangeLimitError, BscDepositRpc: class { constructor() { return chain; } } };
  return originalLoad.call(this, name, ...args);
};
const { syncBscUsdtDeposits, testCreditTransferLog } = require('../src/lib/bsc-usdt-deposit-indexer.ts');
Module._load = originalLoad;
const recipient = '0x0000000000000000000000000000000000000123';
const contract = config.DEFAULT_BSC_MAINNET_USDT_CONTRACT;
const abi = new Interface(['event Transfer(address indexed from,address indexed to,uint256 value)']);
const encoded = abi.encodeEventLog('Transfer', [recipient, recipient, parseUnits('201',18)]);
const log = { ...encoded, address: contract, blockNumber: 100, blockHash: '0xabc', transactionHash: '0x'+'12'.repeat(32), index: 1 };
function creditArgs(client) {
  return { client, provider: fakeProvider(), runRpcRequest: fn => fn(), blockCache: new Map(), log,
    walletOwners: new Map([[recipient, { userId:'user-1', createdAtMs:1000 }]]),
    asset:{ id:2, decimals:18 }, activationSettings:{ minimumDeposit:'100' }, chainId:56, contractAddress:contract };
}
class CreditDb {
  event = false; legacy = false; credits = 0; rollbacks = 0;
  async query(sql, params = []) {
    if (sql === 'ROLLBACK') { this.rollbacks++; return { rows:[] }; }
    if (sql.includes('SELECT id') && sql.includes('FROM public.bsc_usdt_deposits')) return { rows:this.event?[{ id:'event' }]:[] };
    if (sql.includes('FROM public.ledger_entries')) return { rows:this.legacy?[{ id:'old-ledger' }]:[] };
    if (sql.includes('INSERT INTO public.bsc_usdt_deposits')) { this.event=true; return { rows:[{ id:'event' }] }; }
    if (sql.includes('INSERT INTO public.user_balances')) { assert.equal(params[2], '201.0'); this.credits++; }
    if (sql.includes('INSERT INTO public.ledger_entries')) return { rows:[{ id:'ledger' }] };
    return { rows:[] };
  }
}
test('replaying a 201 USDT event credits only once; existing legacy credit adds no balance', async () => {
  const db = new CreditDb();
  assert.equal(await testCreditTransferLog(creditArgs(db)), 'credited');
  assert.equal(await testCreditTransferLog(creditArgs(db)), 'duplicate');
  assert.equal(db.credits, 1);
  const legacy = new CreditDb(); legacy.legacy = true;
  assert.equal(await testCreditTransferLog(creditArgs(legacy)), 'legacy');
  assert.equal(legacy.credits, 0);
});
test('block hash disagreement prevents any credit', async () => {
  const db = new CreditDb(); const args=creditArgs(db); args.log={...log, blockHash:'0xdef'};
  await assert.rejects(testCreditTransferLog(args), /reorganized/);
  assert.equal(db.credits, 0); assert.equal(db.event, false);
});
test('failed getLogs never advances either cursor and always releases the lock', async () => {
  const saved=[]; let released=false; let unlocked=false;
  database={ async query(sql, params=[]) {
    if (sql.includes('INSERT INTO public.bsc_usdt_deposit_sync_locks')) return {rows:[{lock_token:params[1]}]};
    if (sql.includes('FROM public.user_wallets')) return {rows:[{user_id:'user-1',address:recipient,created_at:new Date(1000)}]};
    if (sql.includes('FROM public.assets')) return {rows:[{id:2,decimals:18}]};
    if (sql.includes('FROM public.system_settings')) return {rows:[]};
    if (sql.includes('SELECT last_scanned_block')) return {rows:[{last_scanned_block:10}]};
    if (sql.includes('INSERT INTO public.chain_sync_cursors')) saved.push(params);
    if (sql.includes('DELETE FROM public.bsc_usdt_deposit_sync_locks')) unlocked=true;
    return {rows:[]};
  }, release(){released=true;} };
  chain=fakeProvider(); chain.getLogs=async()=>{throw new BscDepositRpcError('eth_getLogs');};
  await assert.rejects(syncBscUsdtDeposits(), BscDepositRpcError);
  assert.deepEqual(saved, []); assert.ok(released && unlocked && chain.destroyed);
});
test('archive outage preserves historical cursor while completed recent polling remains explicit partial', async () => {
  const saved=[];
  database={ async query(sql, params=[]) {
    if (sql.includes('INSERT INTO public.bsc_usdt_deposit_sync_locks')) return {rows:[{lock_token:params[1]}]};
    if (sql.includes('FROM public.user_wallets')) return {rows:[{user_id:'user-1',address:recipient,created_at:new Date(1000)}]};
    if (sql.includes('FROM public.assets')) return {rows:[{id:2,decimals:18}]};
    if (sql.includes('SELECT last_scanned_block')) return {rows:[{last_scanned_block:10}]};
    if (sql.includes('INSERT INTO public.chain_sync_cursors')) saved.push(params);
    return {rows:[]};
  }, release(){} };
  chain=fakeProvider();chain.getBlockNumber=async()=>10000;
  chain.getLogs=async filter=>{if(filter.fromBlock<100)throw new BscDepositRpcError('eth_getLogs');return [];};
  const result=await syncBscUsdtDeposits();
  assert.equal(result.status,'partial');assert.match(result.backfillError,/RPC unavailable/);
  assert.ok(result.liveRangesScanned>0);
  assert.ok(saved.length>0 && saved.every(([key])=>key.endsWith(':live')));
  assert.equal(saved.at(-1)[1],9988);
});
test('reduced archive ranges save their actual ends and scan without gaps', async () => {
  const saved=[]; const scanned=[];
  database={async query(sql,params=[]){
    if(sql.includes('INSERT INTO public.bsc_usdt_deposit_sync_locks'))return {rows:[{lock_token:params[1]}]};
    if(sql.includes('FROM public.user_wallets'))return {rows:[{user_id:'user-1',address:recipient,created_at:new Date(1000)}]};
    if(sql.includes('FROM public.assets'))return {rows:[{id:2,decimals:18}]};
    if(sql.includes('SELECT last_scanned_block'))return {rows:[{last_scanned_block:10}]};
    if(sql.includes('INSERT INTO public.chain_sync_cursors'))saved.push(params[1]);
    return {rows:[]};
  },release(){}};
  chain=fakeProvider();chain.getLogs=async filter=>{
    if(filter.toBlock-filter.fromBlock+1>5)throw new BscDepositRangeLimitError(5);
    scanned.push([filter.fromBlock,filter.toBlock]);return [];
  };
  const result=await syncBscUsdtDeposits();
  assert.equal(result.status,'completed');assert.equal(saved[0],15);assert.equal(saved.at(-1),88);
  for(let i=1;i<scanned.length;i++)assert.equal(scanned[i][0],scanned[i-1][1]+1);
  assert.deepEqual(saved,scanned.map(range=>range[1]));
});
