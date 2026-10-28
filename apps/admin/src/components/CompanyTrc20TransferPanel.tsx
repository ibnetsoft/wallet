'use client';
import { useCallback,useEffect,useRef,useState } from 'react';
type Transfer={id:string;target:string;amount:string;status:string;txHash:string|null;message:string|null};
type Dashboard={source:string;balance:string|null;maximum:string|null;trx:string|null;reserveTrx:string;issues:string[];requests:Transfer[]};
type Preview={source:string;target:string;amount:string;balance:string;maximum:string;feeLimitTrx:string;reserveTrx:string;token:string};
const endpoint='/admin/api/wallet/company-trc20-transfer';
export default function CompanyTrc20TransferPanel() {
  const [data,setData]=useState<Dashboard|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [address,setAddress]=useState(''),[amount,setAmount]=useState(''),[preview,setPreview]=useState<Preview|null>(null);
  const requestKey=useRef('');
  const load=useCallback(async()=>{
    try {const response=await fetch(endpoint,{cache:'no-store'});const result=await response.json();if(!response.ok||!result.success)throw new Error(result.error);setData(result);}
    catch(e){setError(e instanceof Error?e.message:'잔액 조회 실패');}
  },[]);
  useEffect(()=>{void load();},[load]);
  const active=data?.requests.some(row=>['PENDING','BROADCAST'].includes(row.status));
  useEffect(()=>{if(!active)return;const timer=setInterval(()=>void load(),5000);return()=>clearInterval(timer);},[active,load]);
  async function submit(execute:boolean) {
    setBusy(true);setError('');
    try {
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(execute?{action:'EXECUTE',token:preview?.token,idempotencyKey:requestKey.current,confirmation:'SEND COMPANY TRC20 USDT'}:{action:'PREVIEW',address,amount})});
      const result=await response.json();if(!response.ok||!result.success)throw new Error(result.error);
      if(execute){setPreview(null);setAmount('');await load();}
      else {requestKey.current=crypto.randomUUID();setPreview(result.preview);}
    }catch(e){setError(e instanceof Error?e.message:'송금 처리 실패');if(execute)await load();}
    finally{setBusy(false);}
  }
  return <section className="rounded-xl border border-slate-700 bg-slate-900 p-6 text-slate-100 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">회사 TRC20 USDT 외부 송금</h2><button type="button" onClick={()=>void load()} disabled={busy} className="rounded border px-3 py-2">잔액 새로고침</button></div>
    <p className="break-all text-sm text-slate-300">회사 주소: {data?.source||'조회 중'}</p>
    <div className="flex flex-wrap gap-6"><p>실제 잔고: <strong>{data?.balance??'—'} USDT</strong></p><p>이번 송금 한도 (90%): <strong>{data?.maximum??'—'} USDT</strong></p><p>TRX: {data?.trx??'—'} / 최소 보유 {data?.reserveTrx??'—'}</p></div>
    <p className="text-sm text-slate-400">송금 직전 실제 잔고의 90%까지 전송합니다. 최소 10%를 남기며, TRON(TRC20) 주소만 지원합니다.</p>
    {data?.issues.map(issue=><p key={issue} role="status" className="text-amber-300">{issue}</p>)}
    {error&&<p role="alert" className="text-red-300">{error}</p>}
    <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto]">
      <label className="space-y-1">수신 TRON 주소<input value={address} onChange={e=>{setAddress(e.target.value);setPreview(null);}} disabled={busy||active} className="block w-full rounded bg-slate-800 p-3" placeholder="T로 시작하는 외부 지갑 주소" autoComplete="off"/></label>
      <label className="space-y-1">USDT 수량<input value={amount} onChange={e=>{setAmount(e.target.value);setPreview(null);}} disabled={busy||active} className="block w-full rounded bg-slate-800 p-3" inputMode="decimal" placeholder="소수점 6자리까지"/></label>
      <button type="button" disabled={busy||active||!data?.maximum} onClick={()=>{setAmount(data?.maximum||'');setPreview(null);}} className="self-end rounded border px-3 py-3">최대 90%</button>
    </div>
    <button type="button" disabled={busy||active||!address||!amount||Boolean(data?.issues.length)} onClick={()=>void submit(false)} className="rounded bg-cyan-700 px-4 py-2 disabled:opacity-40">{busy?'처리 중…':'송금 내용 검토'}</button>
    {preview&&<div className="rounded border border-amber-600 p-4 space-y-3">
      <h3 className="font-semibold">외부 송금 최종 확인</h3><p className="break-all">보내는 주소: {preview.source}</p><p className="break-all">받는 주소: {preview.target}</p>
      <p>전송: <strong>{preview.amount} USDT</strong> / 조회 잔고: {preview.balance} / 한도: {preview.maximum}</p><p>에너지 수수료 상한: {preview.feeLimitTrx} TRX · 회사 TRX 최소 보유: {preview.reserveTrx}</p>
      <p>주소와 네트워크를 확인하세요. 실행하면 실제 USDT가 전송됩니다.</p>
      <button type="button" disabled={busy||active} onClick={()=>void submit(true)} className="rounded bg-red-700 px-4 py-2 disabled:opacity-40">위 주소로 실제 송금 실행</button>
    </div>}
    {active&&<p role="status" className="text-cyan-300">승인한 송금이 진행 중입니다. 화면을 닫아도 서버에서 계속 확인합니다.</p>}
    <div className="overflow-x-auto"><table className="w-full min-w-[700px] text-sm"><caption className="text-left py-3">최근 회사 TRC20 송금 내역</caption><thead><tr className="text-left"><th className="p-2">수신 주소</th><th className="p-2">USDT</th><th className="p-2">상태 / 거래</th></tr></thead><tbody>{data?.requests.map(row=><tr key={row.id} className="border-t border-slate-700"><td className="p-2 font-mono">{row.target}</td><td className="p-2">{row.amount}</td><td className="p-2">{({PENDING:'전송 준비',BROADCAST:'확정 확인 중',COMPLETED:'완료',FAILED:'실패'} as Record<string,string>)[row.status]||row.status}{row.txHash&&<a className="ml-3 text-cyan-300 underline" href={'https://tronscan.org/#/transaction/'+row.txHash} target="_blank" rel="noopener noreferrer">TX 확인</a>}{row.message&&<p className="max-w-md text-amber-300">{row.message}</p>}</td></tr>)}</tbody></table>{data?.requests.length===0&&<p className="text-slate-400">회사 외부 송금 내역이 없습니다.</p>}</div>
  </section>;
}
