import { createHmac,randomUUID,timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { TronWeb,type Types } from "tronweb";
import { TronSweepChain } from "./trc20-sweep-chain";
import { decimal,units,MAX_GAS_SUN,receiptState } from "./trc20-sweep-policy";
import { assertCompanyUsdtTransfer,maxCompanyUsdtTransfer } from "./company-usdt-policy";
import { lockTronCompany,unlockTronCompany } from "./tron-company-lock";

export class CompanyTransferError extends Error {
  constructor(message:string,readonly status=400) {super(message);}
}
type Row={id:string;idempotency_key:string;source_address:string;target_address:string;amount_raw:string;fee_limit_sun:string;status:string;tx_hash:string|null;signed_tx:Types.SignedTransaction|null;error_message:string|null;created_at:string};
type Quote={source:string;target:string;amountRaw:string;feeLimit:string;expires:number};
const active=(status:string)=>['PENDING','BROADCAST'].includes(status);
const uuid=(value:unknown):value is string=>typeof value==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

async function configuration(client:PoolClient) {
  const values=new Map((await client.query<{key:string;value:string}>("SELECT key,value FROM public.system_settings WHERE key=ANY($1::text[])",[['tron_master_hot_wallet','tron_master_hot_wallet_private_key','tron_energy_reserve_trx']])).rows.map(r=>[r.key,r.value]));
  const source=(values.get('tron_master_hot_wallet')||'').trim();
  const key=(values.get('tron_master_hot_wallet_private_key')||process.env.TRON_MASTER_HOT_WALLET_PRIVATE_KEY||'').trim().replace(/^0x/i,'');
  const issues:string[]=[];
  if(!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(source)||!TronWeb.isAddress(source))issues.push('회사 TRON 지갑을 먼저 등록하세요.');
  try {if(!/^[0-9a-f]{64}$/i.test(key)||TronWeb.address.fromPrivateKey(key)!==source)issues.push('회사 지갑 주소와 서버 서명키가 일치하지 않습니다.');}
  catch{issues.push('회사 지갑 서명키를 확인하세요.');}
  let reserve=BigInt(0);
  try{reserve=units(values.get('tron_energy_reserve_trx')||'50');if(reserve<BigInt(1000000))throw new Error();}
  catch{issues.push('회사 지갑 TRX 최소 보유량을 확인하세요.');}
  if(!process.env.CRON_SECRET)issues.push('서버의 송금 검토 인증 설정이 필요합니다.');
  return {source,key,reserve,issues};
}
function ready(config:Awaited<ReturnType<typeof configuration>>) {
  if(config.issues.length)throw new CompanyTransferError(config.issues.join(' '),503);
}
function targetAddress(value:unknown,source:string) {
  if(typeof value!=='string'||!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(value.trim())||!TronWeb.isAddress(value.trim()))throw new CompanyTransferError('올바른 TRON(TRC20) 수신 주소를 입력하세요.');
  const target=value.trim();
  if(target===source||target===TronWeb.address.fromHex('410000000000000000000000000000000000000000'))throw new CompanyTransferError('회사 지갑과 다른 유효한 수신 주소를 입력하세요.');
  return target;
}
function amountValue(value:unknown) {
  if(typeof value!=='string'||value.length>36)throw new CompanyTransferError('USDT 수량을 소수점 6자리 이하로 입력하세요.');
  try {const amount=units(value.trim());if(amount<=BigInt(0)||amount.toString().length>36)throw new Error();return amount;}
  catch{throw new CompanyTransferError('0보다 큰 USDT 수량을 소수점 6자리 이하로 입력하세요.');}
}
function enforceLimit(amount:bigint,balance:bigint) {
  try{assertCompanyUsdtTransfer(amount,balance);}
  catch{throw new CompanyTransferError(`외부 송금 한도는 현재 잔고의 90%인 ${decimal(maxCompanyUsdtTransfer(balance))} USDT입니다.`);}
}
function signQuote(quote:Quote) {
  const data=Buffer.from(JSON.stringify(quote)).toString('base64url');
  return data+'.'+createHmac('sha256',process.env.CRON_SECRET!).update('company-trc20-transfer:'+data).digest('hex');
}
function readQuote(token:unknown):Quote {
  if(typeof token!=='string'||token.length>3000||!process.env.CRON_SECRET)throw new CompanyTransferError('송금 내용을 다시 검토하세요.');
  const [data,sig,extra]=token.split('.');
  const expected=createHmac('sha256',process.env.CRON_SECRET).update('company-trc20-transfer:'+data).digest('hex');
  if(extra||!sig||!/^[a-f0-9]{64}$/.test(sig)||!timingSafeEqual(Buffer.from(sig),Buffer.from(expected)))throw new CompanyTransferError('송금 검토 인증이 올바르지 않습니다.');
  try{return JSON.parse(Buffer.from(data,'base64url').toString()) as Quote;}
  catch{throw new CompanyTransferError('송금 검토 인증이 올바르지 않습니다.');}
}
export function publicCompanyTransfer(row:Row) {
  return {id:row.id,source:row.source_address,target:row.target_address,amount:decimal(BigInt(row.amount_raw)),feeLimitTrx:decimal(BigInt(row.fee_limit_sun)),status:row.status,txHash:row.tx_hash,message:row.error_message,createdAt:row.created_at};
}
export async function companyTransferDashboard(client:PoolClient,chain=new TronSweepChain()) {
  const config=await configuration(client);
  const requests=(await client.query<Row>('SELECT * FROM public.company_trc20_usdt_transfers ORDER BY created_at DESC LIMIT 20')).rows.map(publicCompanyTransfer);
  let balance:string|null=null,maximum:string|null=null,trx:string|null=null,activated=false;
  if(TronWeb.isAddress(config.source)) {
    try {
      const raw=await chain.tokenBalance(config.source),account=await chain.trxBalance(config.source);
      balance=decimal(raw);maximum=decimal(maxCompanyUsdtTransfer(raw));trx=decimal(account.balance);activated=account.activated;
    }catch{config.issues.push('회사 지갑의 실제 잔액을 조회하지 못했습니다. 새로고침해 주세요.');}
  }
  return {source:config.source,balance,maximum,trx,activated,reserveTrx:decimal(config.reserve),maxPercent:90,issues:config.issues,requests};
}
export async function previewCompanyTransfer(client:PoolClient,input:{address:unknown;amount:unknown},chain=new TronSweepChain()) {
  const config=await configuration(client);ready(config);
  const target=targetAddress(input.address,config.source),amount=amountValue(input.amount);
  const balance=await chain.tokenBalance(config.source);enforceLimit(amount,balance);
  const account=await chain.trxBalance(config.source);
  if(!account.activated)throw new CompanyTransferError('회사 TRON 지갑에 TRX를 충전해 먼저 활성화하세요.');
  const estimate=await chain.estimate(config.source,target,amount);
  if(estimate.feeLimit<=BigInt(0)||estimate.feeLimit>MAX_GAS_SUN)throw new CompanyTransferError('예상 에너지 수수료가 서버 한도를 초과합니다.');
  if(account.balance<estimate.requiredTrx+config.reserve)throw new CompanyTransferError('수수료를 지불한 뒤 회사 지갑의 TRX 최소 보유량을 유지할 수 없습니다.');
  const quote:Quote={source:config.source,target,amountRaw:amount.toString(),feeLimit:estimate.feeLimit.toString(),expires:Date.now()+300000};
  return {source:config.source,target,amount:decimal(amount),balance:decimal(balance),maximum:decimal(maxCompanyUsdtTransfer(balance)),feeLimitTrx:decimal(estimate.feeLimit),reserveTrx:decimal(config.reserve),token:signQuote(quote)};
}
export async function createCompanyTransfer(client:PoolClient,input:{token:unknown;idempotencyKey:unknown;confirmation:unknown},adminId:string,chain=new TronSweepChain()) {
  if(input.confirmation!=='SEND COMPANY TRC20 USDT'||!uuid(input.idempotencyKey))throw new CompanyTransferError('수신 주소·수량을 확인하고 송금을 승인하세요.');
  const quote=readQuote(input.token);
  const existing=(await client.query<Row>('SELECT * FROM public.company_trc20_usdt_transfers WHERE idempotency_key=$1',[input.idempotencyKey])).rows[0];
  if(existing) {
    if(existing.source_address!==quote.source||existing.target_address!==quote.target||existing.amount_raw!==quote.amountRaw||String(existing.fee_limit_sun)!==quote.feeLimit)throw new CompanyTransferError('같은 요청 번호의 송금 내용이 다릅니다.',409);
    return existing.id;
  }
  if(quote.expires<=Date.now())throw new CompanyTransferError('검토 후 5분이 지났습니다. 다시 검토하세요.');
  const config=await configuration(client);ready(config);
  if(quote.source!==config.source)throw new CompanyTransferError('회사 지갑이 변경됐습니다. 다시 검토하세요.',409);
  targetAddress(quote.target,config.source);
  const amount=BigInt(quote.amountRaw);enforceLimit(amount,await chain.tokenBalance(config.source));
  try {
    const result=await client.query<{id:string}>(`INSERT INTO public.company_trc20_usdt_transfers
      (idempotency_key,requested_by,source_address,target_address,amount_raw,fee_limit_sun)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[input.idempotencyKey,adminId,quote.source,quote.target,quote.amountRaw,quote.feeLimit]);
    return result.rows[0].id;
  } catch(error) {
    if((error as {code?:string}).code==='23505') {
      const retry=(await client.query<Row>('SELECT * FROM public.company_trc20_usdt_transfers WHERE idempotency_key=$1',[input.idempotencyKey])).rows[0];
      if(retry&&retry.source_address===quote.source&&retry.target_address===quote.target&&retry.amount_raw===quote.amountRaw&&String(retry.fee_limit_sun)===quote.feeLimit)return retry.id;
      throw new CompanyTransferError('진행 중인 회사 USDT 송금이 있습니다. 완료 후 새 송금을 요청하세요.',409);
    }
    throw error;
  }
}

export async function advanceCompanyTransfer(client:PoolClient,id:string,chain=new TronSweepChain()) {
  if(!uuid(id))throw new CompanyTransferError('송금 요청 번호를 확인하세요.');
  if(!await lockTronCompany(client)) {
    const row=(await client.query<Row>('SELECT * FROM public.company_trc20_usdt_transfers WHERE id=$1',[id])).rows[0];
    if(!row)throw new CompanyTransferError('송금 요청을 찾지 못했습니다.',404);
    return {transfer:publicCompanyTransfer(row),busy:true};
  }
  try{return await advanceLocked(client,id,chain);}
  finally{await unlockTronCompany(client);}
}
async function advanceLocked(client:PoolClient,id:string,chain:TronSweepChain) {
  const lease=randomUUID();
  let row=(await client.query<Row>(`UPDATE public.company_trc20_usdt_transfers SET lease_token=$2,lease_until=now()+interval '90 seconds'
    WHERE id=$1 AND status IN ('PENDING','BROADCAST') AND (lease_until IS NULL OR lease_until<now()) RETURNING *`,[id,lease])).rows[0];
  if(!row) {
    row=(await client.query<Row>('SELECT * FROM public.company_trc20_usdt_transfers WHERE id=$1',[id])).rows[0];
    if(!row)throw new CompanyTransferError('송금 요청을 찾지 못했습니다.',404);
    return {transfer:publicCompanyTransfer(row),busy:active(row.status)};
  }
  const update=async(sql:string,params:unknown[]=[])=>{
    const result=await client.query<Row>(`UPDATE public.company_trc20_usdt_transfers SET ${sql},updated_at=now() WHERE id=$1 AND lease_token=$2 RETURNING *`,[id,lease,...params]);
    if(!result.rows[0])throw new CompanyTransferError('송금 처리 잠금이 변경됐습니다.',409);
    row=result.rows[0];
  };
  try {
    if(row.status==='PENDING') {
      const member=(await client.query("SELECT id FROM public.trc20_sweep_requests WHERE status IN ('PENDING','GAS_FUNDED','SWEEPING') LIMIT 1")).rows[0];
      if(member)throw new Error('Waiting for approved member collection before spending company TRX');
      const config=await configuration(client);ready(config);
      if(config.source!==row.source_address)throw new CompanyTransferError('승인한 회사 지갑이 현재 설정과 다릅니다.');
      targetAddress(row.target_address,config.source);
      const amount=BigInt(row.amount_raw),feeLimit=BigInt(row.fee_limit_sun);
      // Enforce against a fresh chain balance under the shared company lock,
      // immediately before signing, not merely against the preview snapshot.
      enforceLimit(amount,await chain.tokenBalance(config.source));
      const account=await chain.trxBalance(config.source);
      if(!account.activated)throw new CompanyTransferError('회사 TRON 지갑을 먼저 활성화하세요.');
      const estimate=await chain.estimate(config.source,row.target_address,amount);
      if(feeLimit<=BigInt(0)||feeLimit>MAX_GAS_SUN||estimate.feeLimit>feeLimit)throw new CompanyTransferError('예상 수수료가 승인한 상한을 초과합니다. 다시 검토하세요.');
      if(account.balance<estimate.requiredTrx+config.reserve)throw new CompanyTransferError('회사 지갑의 TRX 최소 보유량을 유지할 수 없습니다.');
      const signed=await chain.signSweep(config.source,row.target_address,amount,feeLimit,config.key);
      await update("status='BROADCAST',tx_hash=$3,signed_tx=$4::jsonb,error_message=NULL",[signed.txID,JSON.stringify(signed)]);
      await chain.broadcast(signed);
      return {transfer:publicCompanyTransfer(row)};
    }
    if(row.status==='BROADCAST'&&row.signed_tx&&row.tx_hash) {
      const state=receiptState(await chain.confirmed(row.tx_hash),row.tx_hash,{source:row.source_address,target:row.target_address,amount:BigInt(row.amount_raw)});
      if(state==='confirmed')await update("status='COMPLETED',completed_at=now(),signed_tx=NULL,error_message=NULL");
      else if(state==='failed')await update("status='FAILED',error_message='USDT 전송이 실패했거나 확정된 전송 이벤트가 승인 내용과 다릅니다.'");
      else if(row.signed_tx.raw_data.expiration<=Date.now())await update("error_message='TX 전파 유효기간이 지났습니다. 새 송금 없이 기존 TX의 확정 여부를 자동 확인 중입니다.'");
      else await chain.broadcast(row.signed_tx);
    }
    return {transfer:publicCompanyTransfer(row)};
  } catch(error) {
    const message=error instanceof CompanyTransferError?error.message:'TRON 응답을 확인하지 못했습니다. 같은 송금 요청을 자동 재시도합니다.';
    if(error instanceof CompanyTransferError && !row.signed_tx && !row.tx_hash)await update("status='FAILED',error_message=$3",[message]);
    else await update('error_message=$3',[message]);
    return {transfer:publicCompanyTransfer(row)};
  } finally {await client.query('UPDATE public.company_trc20_usdt_transfers SET lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2',[id,lease]);}
}
export async function runAutomaticCompanyTransfers(client:PoolClient,step=advanceCompanyTransfer) {
  const row=(await client.query<{id:string}>(`SELECT id FROM public.company_trc20_usdt_transfers
    WHERE (status='BROADCAST' OR (status='PENDING' AND NOT EXISTS (
      SELECT 1 FROM public.trc20_sweep_requests WHERE status IN ('PENDING','GAS_FUNDED','SWEEPING')
    ))) AND (lease_until IS NULL OR lease_until<now()) ORDER BY created_at,id LIMIT 1`)).rows[0];
  if(!row)return {checked:0,busy:false,transfers:[]};
  const result=await step(client,row.id);
  return {checked:1,busy:Boolean(result.busy),transfers:[result.transfer]};
}
