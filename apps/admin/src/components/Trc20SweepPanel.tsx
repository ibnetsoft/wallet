"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Wallet, Info, ArrowDownRight, RefreshCw, CheckCircle } from "lucide-react";
import { adminApi } from "@/lib/admin-path";

type SweepRequest = { id:string; source:string; target:string; amount:string; gasTrx:string; status:string; gasTx:string|null; sweepTx:string|null; message:string|null };
type Dashboard = {
  wallets:Array<{id:string;address:string;email:string;nickname:string|null}>;
  requests:SweepRequest[];
  settings:{target:string;enabled:boolean;reserveTrx:string;maxFundingTrx:string;issues:string[]};
};
type Preview = {source:string;target:string;amount:string;sourceTrx:string;masterTrx:string;maxGasTrx:string;feeLimitTrx:string;issues:string[];enabled:boolean;token:string|null};
type BalanceScan = {wallets:Array<{id:string;address:string;email:string;nickname:string|null;balance:string}>;totalUsdt:string;checked:number;totalWallets:number;failed:number;unchecked:number;checkedAt:string};
const active = (status:string) => ['PENDING','GAS_FUNDED','SWEEPING'].includes(status);
const labels:Record<string,string> = {PENDING:'TRX 대납 확정 대기',GAS_FUNDED:'USDT 전송 준비',SWEEPING:'USDT 확정 대기',COMPLETED:'모으기 완료',FAILED:'실패',CANCELLED:'취소'};
const inputClass = "w-full rounded-lg border border-[#36363B] bg-[#0C0C0E] p-2 text-sm text-white";

export default function Trc20SweepPanel({ children }: { children?: ReactNode }) {
  const [data,setData] = useState<Dashboard|null>(null);
  const [balanceScan,setBalanceScan] = useState<BalanceScan|null>(null);
  const [scanning,setScanning] = useState(true);
  const [previews,setPreviews] = useState<Preview[]>([]);
  const [enabled,setEnabled] = useState(false);
  const [maxFunding,setMaxFunding] = useState('25');
  const [reserve,setReserve] = useState('50');
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  // Keep the same key after a timeout. Never create another transfer merely
  // because the browser did not receive the first response.
  const operationKeys = useRef<Record<string,string>>({});

  const refreshRequests = useCallback(async () => {
    const response = await fetch(adminApi('/api/wallet/trc20-sweep'),{cache:'no-store'});
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || 'TRC20 모으기 내역을 조회하지 못했습니다.');
    setData(result as Dashboard);
    return result as Dashboard;
  },[]);
  const load = useCallback(async () => {
    setScanning(true);setBalanceScan(null);
    try {
    await refreshRequests();
    const balances = await fetch(adminApi('/api/wallet/trc20-sweep?balances=1'),{cache:'no-store'});
    const scan = await balances.json();
    if (!balances.ok || !scan.success) throw new Error(scan.error || 'TRON 온체인 잔액 조회에 실패했습니다. 다시 새로고침해 주세요.');
    setBalanceScan(scan);
    } finally {setScanning(false);}
  },[refreshRequests]);
  useEffect(() => { void load().catch(error => setMessage(error.message)); },[load]);
  const savedEnabled=data?.settings.enabled;
  const savedMaxFunding=data?.settings.maxFundingTrx;
  const savedReserve=data?.settings.reserveTrx;
  useEffect(() => {
    if (savedEnabled!==undefined && savedMaxFunding!==undefined && savedReserve!==undefined) {
      setEnabled(savedEnabled);setMaxFunding(savedMaxFunding);setReserve(savedReserve);
    }
  },[savedEnabled,savedMaxFunding,savedReserve]);
  const hasPending = Boolean(data?.requests.some(row=>active(row.status)));
  useEffect(()=>{
    if (!hasPending) return;
    let refreshing=false;
    const timer=setInterval(async()=>{
      if (refreshing) return;
      refreshing=true;
      try {
        const next=await refreshRequests();
        if (!next.requests.some(row=>active(row.status))) await load();
      } catch { setMessage('진행 상태를 조회하지 못했습니다. 서버의 자동 처리는 계속됩니다.'); }
      finally {refreshing=false;}
    },5000);
    return ()=>clearInterval(timer);
  },[hasPending,refreshRequests,load]);
  async function post(body:object) {
    const response = await fetch(adminApi('/api/wallet/trc20-sweep'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || '모으기 요청을 처리하지 못했습니다.');
    return result;
  }
  async function perform(action:()=>Promise<void>) {
    setBusy(true);setMessage('');
    try { await action(); }
    catch(error) { setMessage(error instanceof Error ? error.message : '요청 결과를 확인하지 못했습니다.');void refreshRequests().catch(()=>undefined); }
    finally { setBusy(false); }
  }
  const pending = data?.requests.find(row=>active(row.status));
  async function review(ids:string[]) {
    setPreviews([]);
    for (const walletId of ids) {
      const result = await post({action:'PREVIEW',walletId});
      setPreviews(previous=>[...previous,result.preview]);
    }
  }
  async function execute(preview:Preview) {
    if (!preview?.token) return;
    if (!confirm(`TRON 메인넷에서 ${preview.amount} USDT를 회사 지갑으로 모읍니다.\n\n출발: ${preview.source}\n수신: ${preview.target}\nTRX 대납 상한: ${preview.maxGasTrx} TRX\n\n실제 온체인 송금입니다. 회원 장부 잔액은 유지됩니다. 계속하시겠습니까?`)) return;
    operationKeys.current[preview.token] ??= crypto.randomUUID();
    const result = await post({action:'EXECUTE',token:preview.token,idempotencyKey:operationKeys.current[preview.token],confirmation:'COLLECT TRC20'});
    setMessage(result.request.status==='COMPLETED' ? 'TRC20 모으기가 확정됐습니다. 회원 잔액은 그대로 유지됩니다.' : '요청이 저장됐습니다. 서버가 가스비 대납부터 USDT 모으기 확정까지 자동 진행합니다. 화면을 닫아도 계속 처리됩니다.');
    setPreviews(previous=>previous.filter(item=>item.source!==preview.source));await refreshRequests();
  }
  return (
    <section aria-labelledby="trc20-sweep-title" className="space-y-8 font-sans min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="trc20-sweep-title" className="text-2xl font-bold text-white tracking-tight flex items-center gap-2"><Wallet className="text-[#00D2FF] shrink-0" />TRC20 지갑 모으기</h3>
          <p className="mt-1 text-xs text-[#A5A5AD]">회원 주소의 실제 USDT를 TRON 회사 지갑으로 옮깁니다. 회원의 앱 잔액은 차감하지 않습니다.</p>
          <p className="mt-1 text-xs text-[#30D5C8]">한 번 실행하면 가스비 대납 → 확정 확인 → USDT 모으기 완료까지 서버가 자동 진행합니다.</p>
        </div>
        <button disabled={busy || scanning} onClick={()=>void perform(load)} className="flex items-center gap-1.5 rounded-lg bg-[#26262B] hover:bg-[#3A3A40] px-3 py-2 text-xs text-[#8E8E93] disabled:opacity-40"><RefreshCw size={13} className={scanning ? "animate-spin" : ""} />{scanning ? '온체인 잔액 조회 중…' : '잔액·내역 새로고침'}</button>
      </div>
      <div className="flex items-start gap-3 p-4 bg-[#FF9F0A]/10 border border-[#FF9F0A]/30 rounded-xl">
        <Info size={16} className="text-[#FF9F0A] shrink-0 mt-0.5" />
        <p className="text-xs text-[#EAECEF] leading-relaxed"><strong className="text-[#FF9F0A]">[중요] </strong>잔액은 TRON 메인넷의 실제 조회값입니다. 모으기는 실제 블록체인 송금이며 회원의 앱 잔액을 유지합니다. TRX 대납부터 USDT 확정까지 서버가 자동 진행합니다.</p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      {data && <>
        <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg space-y-5 min-w-0 order-1">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#26262B] pb-4">
            <h4 className="text-sm font-bold text-white tracking-wider flex items-center gap-2"><ArrowDownRight size={18} className="text-[#00D2FF]" />1단계: 유저 지갑 ➔ 마스터 핫 지갑 모으기</h4>
            <span className="text-[10px] font-bold px-2 py-0.5 bg-[#30D5C8]/10 text-[#30D5C8] rounded border border-[#30D5C8]/20">TRON TRC20</span>
          </div>
        <div className="p-4 bg-[#121215] rounded-xl border border-[#26262B] space-y-3 text-xs text-[#C8C8CE]">
          <div className="flex flex-wrap justify-between gap-2 border-b border-[#26262B] pb-2"><p className="text-[10px] text-[#00D2FF] font-bold">통합 마스터 핫 지갑 정보</p><span className="text-[10px] px-2 py-0.5 bg-[#00D2FF]/10 text-[#00D2FF] rounded font-bold">USDT 수집 · TRX 대납</span></div><p className="text-[10px] text-[#8E8E93] font-bold">마스터 지갑 주소 (TRC20 USDT 수집 및 TRX 가스비 대납)</p><p className="mt-1 break-all font-mono text-[#30D5C8]">{data.settings.target || '미등록'}</p>
          {data.settings.issues.map(issue=><p key={issue} className="mt-2 text-[#FFB45A]">{issue}</p>)}
          <Link href="/settings" className="mt-2 inline-block text-[#00D2FF] underline">시스템 설정에서 TRON 회사 지갑 등록</Link>
        </div>
        <details className="rounded-xl border border-[#36363B] p-4 text-sm text-white">
          <summary className="cursor-pointer">모으기 활성화·TRX 대납 한도</summary>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <label className="text-xs">요청당 TRX 대납 상한<input aria-label="요청당 TRX 대납 상한" className={inputClass} value={maxFunding} onChange={event=>setMaxFunding(event.target.value)} inputMode="decimal" /></label>
            <label className="text-xs">회사 지갑 TRX 최소 보유량<input aria-label="회사 지갑 TRX 최소 보유량" className={inputClass} value={reserve} onChange={event=>setReserve(event.target.value)} inputMode="decimal" /></label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={enabled} onChange={event=>setEnabled(event.target.checked)} />TRC20 모으기 활성화</label>
          </div>
          <p className="mt-3 text-xs text-[#A5A5AD]">TRX는 주소 활성화·대역폭·에너지 비용에 사용됩니다. 검토 시 대납액과 회사 지갑의 최소 보유량을 확인합니다.</p>
          <button disabled={busy} onClick={()=>void perform(async()=>{await post({action:'CONFIGURE',enabled,maxFundingTrx:maxFunding,reserveTrx:reserve});setPreviews([]);await load();setMessage('TRC20 모으기 설정을 저장했습니다.');})} className="mt-3 rounded-lg bg-[#26262B] px-4 py-2 text-xs disabled:opacity-40">설정 저장</button>
        </details>
        <div className="grid gap-3 sm:grid-cols-2 p-4 bg-[#1C1C21] rounded-xl border border-[#FF9F0A]/30">
          <div className="min-w-0"><p className="text-xs text-[#A5A5AD]">모으기 가능 온체인 USDT</p><p className="mt-1 text-xl font-extrabold font-mono text-white break-words">{balanceScan ? `${balanceScan.totalUsdt} USDT` : scanning ? '조회 중…' : '조회 실패'}</p><p className="mt-1 text-xs text-[#A5A5AD]">잔액이 있는 TRON 지갑 {balanceScan?.wallets.length ?? '—'}개</p></div>
          <div className="min-w-0 text-xs text-[#8E8E93] sm:text-right"><p>TRC20 USDT 잔액이 0보다 큰 주소만 표시합니다.</p><p className="mt-2">{balanceScan ? `${balanceScan.totalWallets}개 중 ${balanceScan.checked}개 조회 완료 · ${new Date(balanceScan.checkedAt).toLocaleTimeString()}` : 'TRON 메인넷에서 각 주소의 실제 잔액을 확인합니다.'}</p></div>
        </div>
        {balanceScan && (balanceScan.failed+balanceScan.unchecked)>0 && <p role="status" className="text-xs text-[#FFB45A]">{balanceScan.failed+balanceScan.unchecked}개 지갑의 잔액을 확인하지 못했습니다. 합계와 목록은 조회에 성공한 주소만 포함합니다. 새로고침해 다시 확인하세요.</p>}
        <div className="max-w-full max-h-72 overflow-auto">
          <table className="min-w-[680px] w-full text-left text-xs text-[#C8C8CE]">
            <caption className="p-3 text-left font-bold text-white">잔액이 있는 TRON 회원 지갑</caption>
            <thead className="sticky top-0 bg-[#16161A]"><tr className="border-b border-[#26262B] text-[#8E8E93]"><th className="p-3">회원</th><th className="p-3">TRON 주소</th><th className="p-3 text-right">온체인 USDT</th><th className="p-3 text-right">모으기</th></tr></thead>
            <tbody>{balanceScan?.wallets.map(wallet=><tr key={wallet.id} className="border-t border-[#36363B]">
              <td className="p-3"><p className="font-bold text-white">{wallet.nickname || '—'}</p><p className="mt-1 text-[10px] text-[#A5A5AD]">{wallet.email}</p></td>
              <td className="p-3 font-mono text-[11px] text-[#30D5C8] whitespace-nowrap"><a href={`https://tronscan.org/#/address/${wallet.address}`} target="_blank" rel="noreferrer">{wallet.address}</a></td>
              <td className="p-3 text-right font-mono font-bold whitespace-nowrap">{wallet.balance}</td>
              <td className="p-3 text-right"><button disabled={busy || scanning || Boolean(pending)} onClick={()=>void perform(()=>review([wallet.id]))} className="whitespace-nowrap rounded-lg border border-[#36363B] px-3 py-2 disabled:opacity-40">잔액·수수료 검토</button></td>
            </tr>)}</tbody>
          </table>
          {(!balanceScan || balanceScan.wallets.length===0) && <p className="p-4 text-xs text-[#A5A5AD]">{scanning ? 'TRON 주소별 USDT 잔액을 조회하고 있습니다…' : !balanceScan ? '잔액을 조회하지 못했습니다. 새로고침해 주세요.' : balanceScan.failed+balanceScan.unchecked>0 ? '조회에 성공한 주소 중 잔액이 있는 지갑이 없습니다.' : '모을 USDT 잔액이 있는 TRON 회원 지갑이 없습니다.'}</p>}
        </div>
        <button disabled={busy || scanning || !balanceScan?.wallets.length || Boolean(pending)} onClick={()=>void perform(()=>review(balanceScan!.wallets.map(wallet=>wallet.id)))} className="w-full rounded-xl bg-gradient-to-r from-[#00D2FF] to-[#BF5AF2] hover:opacity-90 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-[#00D2FF]/10 disabled:opacity-40">{busy ? '처리 중…' : '잔액 지갑 전체 모으기 검토'}</button>
        {pending && <p role="status" className="text-xs text-[#30D5C8]">{data.settings.enabled ? '서버에서 자동 처리 중입니다. 상태는 5초마다 갱신되며 화면을 닫아도 계속 진행합니다. 완료 후 다음 지갑을 모을 수 있습니다.' : '모으기가 비활성화되어 자동 처리를 일시 중지했습니다. 다시 활성화하면 기존 요청을 이어서 처리합니다.'}</p>}
        {previews.map(preview=><div key={preview.source} className="space-y-2 rounded-xl border border-[#30D5C8]/30 p-4 text-sm text-white">
          <p className="break-all text-xs">출발: {preview.source}</p><p className="break-all text-xs">수신: {preview.target}</p>
          <p className="font-bold">모을 수량: {preview.amount} USDT</p>
          <p className="text-xs">회원 지갑 TRX: {preview.sourceTrx} · 회사 지갑 TRX: {preview.masterTrx}</p>
          <p className="text-xs">TRX 대납 상한: {preview.maxGasTrx} · 계약 에너지 수수료 상한: {preview.feeLimitTrx} TRX</p>
          {preview.issues.map(issue=><p key={issue} className="text-xs text-[#FFB45A]">{issue}</p>)}
          {!data.settings.enabled && <p className="text-xs text-[#FFB45A]">설정에서 모으기를 활성화해야 실행할 수 있습니다.</p>}
          <button disabled={busy || !preview.token || !data.settings.enabled || Boolean(pending)} onClick={()=>void perform(()=>execute(preview))} className="rounded-lg bg-[#30D5C8] px-4 py-2 font-bold text-black disabled:opacity-40">검토한 수량 모으기 실행</button>
        </div>)}
        </div>
        <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg overflow-x-auto min-w-0 order-3 lg:col-span-2">
          <table className="w-full text-left text-xs text-[#C8C8CE]">
            <caption className="pb-4 text-left font-bold text-white"><span className="inline-flex items-center gap-2"><CheckCircle size={16} className="text-[#30D5C8]" />TRC20 모으기 내역</span></caption>
            <thead><tr><th className="p-2">수량·출발 주소</th><th className="p-2">상태</th><th className="p-2">온체인 내역</th><th className="p-2">진행</th></tr></thead>
            <tbody>{data.requests.map(row=><tr key={row.id} className="border-t border-[#36363B]">
              <td className="p-2">{row.amount} USDT<p className="max-w-52 break-all font-mono text-[10px]">{row.source}</p></td>
              <td className="p-2">{labels[row.status] || row.status}{row.message && <p className="max-w-64 text-[#FFB45A]">{row.message}</p>}</td>
              <td className="space-y-1 p-2">{row.gasTx && <a className="block text-[#00D2FF] underline" href={`https://tronscan.org/#/transaction/${row.gasTx}`} target="_blank" rel="noreferrer">TRX 대납 TX</a>}{row.sweepTx && <a className="block text-[#00D2FF] underline" href={`https://tronscan.org/#/transaction/${row.sweepTx}`} target="_blank" rel="noreferrer">USDT 모으기 TX</a>}</td>
              <td className="p-2">{active(row.status) ? <span className="text-[#30D5C8]">{data.settings.enabled ? '자동 처리 중' : '일시 중지'}</span> : row.status==='COMPLETED' ? <span className="text-[#30D5C8]">완료</span> : '—'}</td>
            </tr>)}</tbody>
          </table>
          {data.requests.length===0 && <p className="py-3 text-xs text-[#A5A5AD]">아직 모으기 요청이 없습니다.</p>}
        </div>
      </>}
      <div className="min-w-0 order-2">{children}</div>
      </div>
      {message && <p role="status" className="rounded-lg bg-[#0C0C0E] p-3 text-xs text-[#EAECEF]">{message}</p>}
    </section>
  );
}
