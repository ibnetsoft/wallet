"use client";
import WalletNetworkTabs, { type WalletNetwork } from "@/components/WalletNetworkTabs";
import CompanyTrc20TransferPanel from "@/components/CompanyTrc20TransferPanel";

import React, { useState, useEffect, useCallback } from "react";
import {
  Wallet, ArrowRightLeft, ShieldAlert, CheckCircle, RefreshCw,
  Lock, ArrowDownRight, ArrowUpRight, ShieldCheck, AlertTriangle, Info, Copy, Check
} from "lucide-react";
import { adminApi } from "@/lib/admin-path";
import Trc20SweepPanel from "@/components/Trc20SweepPanel";

interface UserWallet {
  user_id: string;
  email: string;
  wallet_address: string;
  usdt_balance: number;
}

interface VaultTransferLog {
  id: string;
  from_label: string;
  to_label: string;
  amount: number;
  asset: string;
  cold_vault_address: string;
  note: string;
  created_at: string;
}

const MAX_COLD_TRANSFER_RATIO = 0.85;

export default function WalletSweepPage() {
  const [network, setNetwork] = useState<WalletNetwork>('TRC20');
  return <div className="space-y-6">
    <h2 className="text-2xl font-bold text-white">지갑 & 모으기 관리</h2>
    <WalletNetworkTabs value={network} onChange={setNetwork} idPrefix="wallet-network" />
    <div role="tabpanel" id={`wallet-network-panel-${network}`} aria-labelledby={`wallet-network-tab-${network}`} className="space-y-8">
      {network === 'TRC20' ? <Trc20SweepPanel><CompanyTrc20TransferPanel /></Trc20SweepPanel> : <BscWalletSweepPage />}
    </div>
  </div>;
}

function BscWalletSweepPage() {
  const [loading, setLoading] = useState(true);

  // ── 실제 DB 데이터 ──
  const [userWallets, setUserWallets] = useState<UserWallet[]>([]);
  const [vaultLogs, setVaultLogs] = useState<VaultTransferLog[]>([]);

  // ── 설정값 (DB system_settings 또는 vault_settings에서 로드) ──
  const [masterHotWallet, setMasterHotWallet] = useState("");
  const [coldVaultAddress, setColdVaultAddress] = useState("");
  const [hotBalanceUSDT, setHotBalanceUSDT] = useState<number | null>(null);
  const [coldBalanceUSDT, setColdBalanceUSDT] = useState<number | null>(null);
  
  // ── 수수료 지갑 상태 ──
  const [feeWalletAddress, setFeeWalletAddress] = useState<string | null>(null);
  const [feeWalletBalance, setFeeWalletBalance] = useState<number | null>(null);
  const [feeWalletBalanceLookupFailed, setFeeWalletBalanceLookupFailed] = useState(false);

  // ── 이체 폼 ──
  const [vaultAsset, setVaultAsset] = useState<"USDT" | "BNB">("USDT");
  const [vaultAmount, setVaultAmount] = useState("");
  const [loadingSweep, setLoadingSweep] = useState(false);
  const [loadingVault, setLoadingVault] = useState(false);
  const [sweepMsg, setSweepMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [vaultMsg, setVaultMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [masterWalletCopied, setMasterWalletCopied] = useState(false);

  // ── 자체 지갑 생성 상태 ──


  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Both endpoints call BSC. Start them together so a slow RPC affects the
      // initial dashboard load once rather than serially.
      const [statusResult, feeResult] = await Promise.allSettled([
        fetch(adminApi("/api/wallet/status")).then(async (response) => ({
          ok: response.ok,
          data: await response.json(),
        })),
        fetch(adminApi("/api/wallet/fee-status")).then(async (response) => ({
          ok: response.ok,
          data: await response.json(),
        })),
      ]);
      const statusData = statusResult.status === "fulfilled" && statusResult.value.ok
        ? statusResult.value.data
        : null;
      
      if (statusData?.success) {
        // 1. 유저 지갑 및 잔고 설정
        const mappedWallets = (Array.isArray(statusData.usersWithBalances) ? statusData.usersWithBalances : []).map((u: any) => {
          const usdtBalanceObj = u.user_balances?.find((b: any) => b.asset_id === 2);
          const usdt_balance = usdtBalanceObj ? parseFloat(usdtBalanceObj.available_balance) : 0;
          
          const wallet_address = u.user_wallets && u.user_wallets.length > 0
            ? u.user_wallets[0].address
            : "—";

          return {
            user_id: u.id,
            email: u.email ?? "—",
            wallet_address: wallet_address,
            usdt_balance: usdt_balance
          };
        });
        mappedWallets.sort((a: any, b: any) => b.usdt_balance - a.usdt_balance);
        setUserWallets(mappedWallets);

        // 2. 시스템 설정 설정
        if (statusData.settings) {
          const map: Record<string, string> = {};
          statusData.settings.forEach((s: { key: string; value: string }) => { map[s.key] = s.value; });
          setMasterHotWallet(map["master_hot_wallet"] ?? "");
          setColdVaultAddress(map["cold_vault_address"] ?? "");
          setHotBalanceUSDT(map["hot_balance_usdt"] ? parseFloat(map["hot_balance_usdt"]) : null);
          setColdBalanceUSDT(map["cold_balance_usdt"] ? parseFloat(map["cold_balance_usdt"]) : null);
        }

        // 3. 콜드 금고 이체 로그
        if (statusData.logs) setVaultLogs(statusData.logs as VaultTransferLog[]);
      }

      // 4. 수수료 지갑 잔액 조회
      if (feeResult.status === "fulfilled" && feeResult.value.ok) {
        const feeData = feeResult.value.data;
        if (feeData?.success) {
          setFeeWalletAddress(feeData.address);
          setFeeWalletBalance(typeof feeData.balance === "number" ? feeData.balance : null);
          setFeeWalletBalanceLookupFailed(Boolean(feeData.balanceLookupFailed));
          if (typeof feeData.usdtBalance === "number") {
            setHotBalanceUSDT(feeData.usdtBalance);
          }
        }
      } else if (feeResult.status === "rejected") {
        console.error("Fee wallet fetch error:", feeResult.reason);
      }

      if (statusResult.status === "rejected") {
        console.error("Wallet status fetch error:", statusResult.reason);
      }
    } catch (err) {
      console.error("데이터 로드 오류:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const totalSweepable = userWallets.reduce((acc, w) => acc + (w.usdt_balance ?? 0), 0);
  const maxTransferableUsdt = hotBalanceUSDT !== null
    ? Number((hotBalanceUSDT * MAX_COLD_TRANSFER_RATIO).toFixed(6))
    : null;

  const handleCopyMasterWallet = async () => {
    const address = masterHotWallet || feeWalletAddress || "";
    if (!address) return;

    await navigator.clipboard.writeText(address);
    setMasterWalletCopied(true);
    setTimeout(() => setMasterWalletCopied(false), 2000);
  };



  // ── 스윕: API를 통해 DB 트랜잭션 수행 ──
  const handleSweep = async () => {
    if (userWallets.length === 0) {
      setSweepMsg({ type: "err", text: "등록된 BSC 회원 지갑이 없습니다." });
      return;
    }
    if (!masterHotWallet) {
      setSweepMsg({ type: "err", text: "마스터 핫 지갑 주소가 생성되지 않았습니다." });
      return;
    }
    if (!confirm(`BSC 회원 지갑의 실제 온체인 USDT를 회사 지갑(${masterHotWallet})으로 모읍니다.\n\n실제 블록체인 송금이며 회원의 앱 잔액은 차감하지 않습니다. 계속하시겠습니까?`)) return;

    setLoadingSweep(true);
    setSweepMsg(null);
    try {
      const res = await fetch(adminApi("/api/wallet/sweep"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_wallet: masterHotWallet })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);

      setSweepMsg({ 
        type: "ok", 
        text: `BSC 온체인 USDT ${Number(data.sweptAmount).toLocaleString()} 모으기가 완료됐습니다. 회원 장부 잔액은 유지됩니다.`
      });
      fetchData();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setSweepMsg({ type: "err", text: `오류: ${msg}` });
    } finally {
      setLoadingSweep(false);
    }
  };

  // ── 콜드 금고 이체: 실제 블록체인 TX 없음 → vault_transfers에 기록 저장 ──
  const handleColdTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(vaultAmount);
    if (isNaN(val) || val <= 0) {
      setVaultMsg({ type: "err", text: "올바른 이체 수량을 입력해주세요." });
      return;
    }
    if (!coldVaultAddress || coldVaultAddress.trim() === "") {
      setVaultMsg({ type: "err", text: "콜드 금고 수신 지갑 주소를 입력해주세요." });
      return;
    }
    if (hotBalanceUSDT !== null && vaultAsset === "USDT" && val > hotBalanceUSDT) {
      setVaultMsg({ type: "err", text: `핫 지갑 잔액(${hotBalanceUSDT.toLocaleString()} USDT)을 초과합니다.` });
      return;
    }
    if (maxTransferableUsdt !== null && vaultAsset === "USDT" && val > maxTransferableUsdt) {
      setVaultMsg({
        type: "err",
        text: `한 번에 이체 가능한 최대 수량은 보유 USDT의 85%인 ${maxTransferableUsdt.toLocaleString()} USDT입니다.`,
      });
      return;
    }

    if (!confirm(
      `[마스터 핫 지갑 ➔ 오프라인 콜드 금고 이체 기록]\n\n이체 수량: ${val.toLocaleString()} ${vaultAsset}\n수신 지갑: ${coldVaultAddress}\n\n⚠️ 이 버튼은 DB에 이체 기록만 저장합니다.\n실제 블록체인 송금은 해당 지갑 앱에서 직접 실행하세요.\n\n계속하시겠습니까?`
    )) return;

    setLoadingVault(true);
    setVaultMsg(null);
    try {
      const response = await fetch(adminApi("/api/wallet/cold-vault-log"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: val,
          asset: vaultAsset,
          coldVaultAddress,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "콜드 금고 이체 기록을 저장하지 못했습니다.");
      }

      setVaultMsg({
        type: "ok",
        text: `📋 이체 기록(${val.toLocaleString()} ${vaultAsset} → 콜드 금고)이 저장되었습니다. 실제 블록체인 송금은 지갑 앱에서 직접 실행하세요.`,
      });
      setVaultAmount("");
      fetchData();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setVaultMsg({ type: "err", text: `오류: ${msg}` });
    } finally {
      setLoadingVault(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-[#8E8E93] text-sm">
        <RefreshCw className="animate-spin mr-2" size={18} />
        DB에서 실제 데이터를 불러오는 중...
      </div>
    );
  }

  return (
    <div className="space-y-8 font-sans relative">
      {/* Page Header */}
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white tracking-tight flex items-center space-x-2">
            <Wallet className="text-[#00D2FF]" />
            <span>BSC 지갑 모으기 &amp; 콜드 금고 이체 기록</span>
          </h2>
          <p className="text-sm text-[#8E8E93] mt-1">
            유저 지갑 자산 모으기(Sweep) 및 마스터 핫 지갑과 오프라인 콜드 금고(Cold Vault) 간의 안전 자산 이체 기록을 제어합니다.
          </p>
        </div>
        <button
          onClick={fetchData}
          className="flex items-center space-x-1.5 px-3 py-2 bg-[#26262B] hover:bg-[#3A3A40] text-[#8E8E93] rounded-lg text-xs transition-colors cursor-pointer"
        >
          <RefreshCw size={13} />
          <span>새로고침</span>
        </button>
      </div>

      {/* ⚠️ 실제 데이터 안내 배너 */}
      <div className="flex items-start space-x-3 p-4 bg-[#FF9F0A]/10 border border-[#FF9F0A]/30 rounded-xl">
        <Info size={16} className="text-[#FF9F0A] flex-shrink-0 mt-0.5" />
        <div className="text-xs text-[#EAECEF] leading-relaxed">
          <span className="font-bold text-[#FF9F0A]">[중요] </span>
          이 페이지의 모든 잔액과 지갑 주소는 <strong>DB의 실제 데이터</strong>입니다.
          BSC 모으기는 <strong>실제 블록체인 송금</strong>이며 회원의 앱 잔액을 유지합니다.
          &nbsp;콜드 금고 이체는 별도로 수행한 송금의 기록만 저장합니다.
        </div>
      </div>

      {/* Main Control Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Panel 1: User Wallets → Master Hot Wallet Sweep */}
        <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg space-y-5">
          <div className="flex items-center justify-between border-b border-[#26262B] pb-4">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center space-x-2">
              <ArrowDownRight size={18} className="text-[#00D2FF]" />
              <span>1단계: 유저 지갑 ➔ 마스터 핫 지갑 모으기</span>
            </h4>
            <span className="text-[10px] font-bold px-2 py-0.5 bg-[#30D5C8]/10 text-[#30D5C8] rounded border border-[#30D5C8]/20">BSC BEP-20</span>
          </div>

          {/* 통합 마스터 핫 지갑 정보 */}
          <div className="p-4 bg-[#121215] rounded-xl border border-[#26262B] space-y-3">
            <div className="flex justify-between items-center border-b border-[#26262B] pb-2">
              <label className="text-[10px] text-[#00D2FF] uppercase font-bold">통합 마스터 핫 지갑 정보</label>
              <span className="text-[10px] px-2 py-0.5 bg-[#00D2FF]/10 text-[#00D2FF] rounded font-bold">마스터 지갑 단일화</span>
            </div>
            
            <div className="space-y-1">
              <p className="text-[10px] text-[#8E8E93] uppercase font-bold flex items-center space-x-1">
                <span>마스터 지갑 주소 (USDT 수집 및 BNB 가스비 대납)</span>
              </p>
              <div className="flex items-center space-x-2 mt-1">
                <button
                  type="button"
                  onClick={handleCopyMasterWallet}
                  disabled={!masterHotWallet && !feeWalletAddress}
                  className="flex-shrink-0 text-[#00D2FF] hover:text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  title="지갑 주소 복사"
                >
                  {masterWalletCopied ? <Check size={16} className="text-[#0ECB81]" /> : <Wallet size={16} />}
                </button>
                <span className="text-white font-mono text-xs break-all">
                  {masterHotWallet || feeWalletAddress || "⚠️ 미등록 (시스템 설정에서 생성/등록 필요)"}
                </span>
                {(masterHotWallet || feeWalletAddress) && (
                  <span className="text-[10px] text-[#8E8E93]">
                    {masterWalletCopied ? "복사됨!" : <Copy size={12} />}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="p-2.5 bg-[#1C1C21] rounded-lg border border-[#26262B]">
                <p className="text-[9px] text-[#8E8E93] uppercase font-bold">보유 BNB (가스비 잔액)</p>
                <p className="text-sm font-bold text-[#30D5C8] font-mono mt-1">
                  {feeWalletBalance !== null ? `${feeWalletBalance.toFixed(4)} BNB` : "조회 실패"}
                </p>
              </div>
              <div className="p-2.5 bg-[#1C1C21] rounded-lg border border-[#26262B]">
                <p className="text-[9px] text-[#8E8E93] uppercase font-bold">보유 USDT (회사 자산)</p>
                <p className="text-sm font-bold text-white font-mono mt-1">
                  {hotBalanceUSDT !== null ? hotBalanceUSDT.toLocaleString() : "0"} USDT
                </p>
              </div>
            </div>

            {feeWalletBalance !== null && feeWalletBalance < (userWallets.length * 0.0005) && userWallets.length > 0 && (
              <p className="text-[10px] text-[#FF453A] font-semibold mt-2 flex items-start gap-1">
                <span>⚠️ 경고: 마스터 핫 지갑의 BNB 잔액이 부족하여 스윕이 실패할 수 있습니다. 위 주소로 BNB를 입금하세요.</span>
              </p>
            )}
            {feeWalletBalanceLookupFailed && (
              <p className="text-[10px] text-[#FF9F0A] font-semibold mt-2 flex items-start gap-1">
                <span>RPC유료사이트결제 체크해주세요</span>
              </p>
            )}
          </div>

          {/* 모으기 가능 잔액 정보 */}
          <div className="p-4 bg-[#1C1C21] rounded-xl border border-[#FF9F0A]/30 space-y-4">
            <div className="flex justify-between items-center">
              <div>
                <p className="text-[10px] text-[#8E8E93] uppercase font-bold flex items-center space-x-1">
                  <ShieldAlert size={12} className="text-[#FF9F0A]" />
                  <span>유저 지갑 총 잔액 (DB 실제값)</span>
                </p>
                <p className="text-xl font-extrabold text-white mt-1 font-mono">
                  {totalSweepable.toLocaleString()} <span className="text-xs text-[#8E8E93]">USDT</span>
                </p>
                <p className="text-[10px] text-[#8E8E93] mt-0.5">{userWallets.length}개 유저 지갑 합산</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] text-[#8E8E93] uppercase font-bold">총 필요 예상 가스비</p>
                <p className="text-sm font-bold text-[#FF9F0A] mt-1 font-mono">~{(userWallets.length * 0.0005).toFixed(4)} BNB</p>
                <p className="text-[10px] text-[#8E8E93] mt-0.5">{userWallets.length} x 0.0005 BNB</p>
              </div>
            </div>
          </div>

          {/* 유저 지갑 목록 */}
          {userWallets.length > 0 ? (
            <div className="overflow-x-auto max-h-40 overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[#8E8E93] border-b border-[#26262B]">
                    <th className="py-2 px-2 text-left font-semibold">이메일</th>
                    <th className="py-2 px-2 text-right font-semibold">잔액 (USDT)</th>
                  </tr>
                </thead>
                <tbody>
                  {userWallets.map((w) => (
                    <tr key={w.user_id} className="border-b border-[#26262B]/30">
                      <td className="py-1.5 px-2 text-[#EAECEF]">{w.email}</td>
                      <td className="py-1.5 px-2 text-right font-mono font-bold text-white">{w.usdt_balance.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-[#8E8E93] text-center py-4">유저 지갑 데이터 없음</p>
          )}

          {sweepMsg && (
            <div className={`flex items-start space-x-2 p-3 rounded-lg text-xs ${sweepMsg.type === "ok" ? "bg-[#30D5C8]/10 border border-[#30D5C8]/30 text-[#30D5C8]" : "bg-[#FF453A]/10 border border-[#FF453A]/30 text-[#FF453A]"}`}>
              {sweepMsg.type === "ok" ? <CheckCircle size={14} className="flex-shrink-0 mt-0.5" /> : <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />}
              <span>{sweepMsg.text}</span>
            </div>
          )}

          <button
            onClick={handleSweep}
            disabled={loadingSweep || userWallets.length === 0}
            className="w-full py-3.5 bg-gradient-to-r from-[#00D2FF] to-[#BF5AF2] hover:opacity-90 text-white font-bold rounded-xl transition-all flex items-center justify-center space-x-2 shadow-[0_0_15px_rgba(0,210,255,0.2)] disabled:opacity-40 text-xs cursor-pointer"
          >
            {loadingSweep ? <RefreshCw size={16} className="animate-spin" /> : (
              <>
                <span>BSC 온체인 USDT 모으기 실행</span>
                <ArrowRightLeft size={16} />
              </>
            )}
          </button>
        </div>

        {/* Panel 2: Master Hot Wallet → Cold Vault Transfer */}
        <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg space-y-5">
          <div className="flex items-center justify-between border-b border-[#26262B] pb-4">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center space-x-2">
              <Lock size={18} className="text-[#30D5C8]" />
              <span>2단계: 핫 지갑 ➔ 오프라인 콜드 금고 이체</span>
            </h4>
            <span className="text-[10px] font-bold px-2 py-0.5 bg-[#BF5AF2]/10 text-[#BF5AF2] rounded border border-[#BF5AF2]/20">기록만 저장</span>
          </div>

          {/* 핫/콜드 잔액 */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-[#121215] rounded-xl border border-[#26262B]">
              <p className="text-[10px] text-[#8E8E93] uppercase font-bold">핫 지갑 잔액</p>
              {hotBalanceUSDT !== null ? (
                <p className="text-base font-extrabold text-[#30D5C8] mt-1 font-mono">{hotBalanceUSDT.toLocaleString()} USDT</p>
              ) : (
                <p className="text-xs text-[#8E8E93] mt-1">미설정</p>
              )}
              <p className="text-[10px] text-[#8E8E93] mt-0.5">system_settings</p>
            </div>
            <div className="p-3 bg-[#121215] rounded-xl border border-[#26262B]">
              <p className="text-[10px] text-[#8E8E93] uppercase font-bold">콜드 금고 보관 기록</p>
              {coldBalanceUSDT !== null ? (
                <p className="text-base font-extrabold text-[#BF5AF2] mt-1 font-mono">{coldBalanceUSDT.toLocaleString()} USDT</p>
              ) : (
                <p className="text-xs text-[#8E8E93] mt-1">미설정</p>
              )}
              <p className="text-[10px] text-[#8E8E93] mt-0.5">누적 이체 기록 합산</p>
            </div>
          </div>

          <form onSubmit={handleColdTransfer} className="space-y-4">
            {/* 콜드 금고 수신 주소 */}
            <div className="space-y-1.5">
              <label className="text-[10px] text-[#8E8E93] uppercase font-bold">
                콜드 금고 수신 지갑 주소 <span className="text-[#FF453A]">(직접 입력)</span>
              </label>
              <div className="flex items-center space-x-2 p-2.5 bg-[#1C1C21] border border-[#26262B] focus-within:border-[#30D5C8] rounded-xl transition-colors">
                <ShieldCheck size={16} className="text-[#30D5C8] flex-shrink-0" />
                <input
                  type="text"
                  value={coldVaultAddress}
                  onChange={(e) => setColdVaultAddress(e.target.value)}
                  placeholder="0x... (실제 오프라인 콜드 지갑 주소 입력)"
                  className="bg-transparent border-none text-white font-mono text-xs focus:outline-none w-full placeholder:text-[#555]"
                />
              </div>
              {!coldVaultAddress && (
                <p className="text-[10px] text-[#FF9F0A]">⚠️ 주소가 비어 있습니다. 실제 콜드 지갑 주소를 입력하세요.</p>
              )}
            </div>

            {/* 이체 수량 */}
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-[10px] text-[#8E8E93]">
                <label className="uppercase font-bold">이체 수량</label>
                {maxTransferableUsdt !== null && vaultAsset === "USDT" && (
                  <button
                    type="button"
                    onClick={() => setVaultAmount(maxTransferableUsdt.toString())}
                    className="text-[#00D2FF] font-bold hover:underline cursor-pointer"
                  >
                    [최대 선택: {maxTransferableUsdt.toLocaleString()} USDT]
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={vaultAmount}
                  onChange={(e) => setVaultAmount(e.target.value)}
                  placeholder="이체할 수량 입력"
                  className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#30D5C8] pl-3 pr-20 py-2.5 rounded-xl text-sm font-bold text-white font-mono outline-none placeholder:font-normal placeholder:text-[#555]"
                />
                <select
                  value={vaultAsset}
                  onChange={(e) => setVaultAsset(e.target.value as "USDT" | "BNB")}
                  className="absolute right-2 top-2 bg-[#26262B] text-xs font-bold text-[#30D5C8] rounded px-2 py-1 border-none focus:outline-none"
                >
                  <option value="USDT">USDT</option>
                  <option value="BNB">BNB</option>
                </select>
              </div>
              {maxTransferableUsdt !== null && vaultAsset === "USDT" && (
                <p className="text-[10px] text-[#FF9F0A]">
                  한 번에 전액 이체는 불가합니다. 현재 보유 USDT의 85%인 최대 {maxTransferableUsdt.toLocaleString()} USDT까지만 기록 저장할 수 있습니다.
                </p>
              )}
            </div>

            {/* 오류/성공 메시지 */}
            {vaultMsg && (
              <div className={`flex items-start space-x-2 p-3 rounded-lg text-xs ${vaultMsg.type === "ok" ? "bg-[#30D5C8]/10 border border-[#30D5C8]/30 text-[#30D5C8]" : "bg-[#FF453A]/10 border border-[#FF453A]/30 text-[#FF453A]"}`}>
                {vaultMsg.type === "ok" ? <CheckCircle size={14} className="flex-shrink-0 mt-0.5" /> : <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />}
                <span>{vaultMsg.text}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loadingVault || !coldVaultAddress}
              className="w-full py-3.5 bg-gradient-to-r from-[#30D5C8] to-[#BF5AF2] hover:opacity-90 text-white font-black rounded-xl transition-all flex items-center justify-center space-x-2 shadow-[0_0_15px_rgba(48,213,200,0.2)] disabled:opacity-40 text-xs cursor-pointer"
            >
              {loadingVault ? <RefreshCw size={16} className="animate-spin" /> : (
                <>
                  <Lock size={16} />
                  <span>이체 기록 저장 (실제 TX는 지갑 앱에서 직접 실행)</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>

      {/* Transfer History Log */}
      <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg space-y-4">
        <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center space-x-2">
          <CheckCircle size={16} className="text-[#30D5C8]" />
          <span>콜드 금고 이체 기록 로그 (DB vault_transfers)</span>
        </h4>

        {vaultLogs.length === 0 ? (
          <div className="py-10 text-center text-[#8E8E93] text-xs">
            <ArrowUpRight size={24} className="mx-auto mb-2 opacity-30" />
            아직 이체 기록이 없습니다.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#26262B] text-[#8E8E93] font-semibold uppercase tracking-wider">
                  <th className="py-3 px-4">출발 지갑</th>
                  <th className="py-3 px-4">도착 (콜드 금고)</th>
                  <th className="py-3 px-4">이체 수량</th>
                  <th className="py-3 px-4">수신 주소</th>
                  <th className="py-3 px-4 text-right">이체 시각</th>
                </tr>
              </thead>
              <tbody>
                {vaultLogs.map((log) => (
                  <tr key={log.id} className="border-b border-[#26262B]/40 hover:bg-[#1C1C21]/30 transition-all">
                    <td className="py-3 px-4 text-white font-medium">{log.from_label}</td>
                    <td className="py-3 px-4 text-[#BF5AF2] font-medium">{log.to_label}</td>
                    <td className="py-3 px-4 font-mono font-extrabold text-[#30D5C8]">
                      {log.amount.toLocaleString()} {log.asset}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#8E8E93] text-[10px]">
                      {log.cold_vault_address
                        ? `${log.cold_vault_address.slice(0, 10)}...${log.cold_vault_address.slice(-6)}`
                        : "—"}
                    </td>
                    <td className="py-3 px-4 text-right text-[#8E8E93]">
                      {new Date(log.created_at).toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>


    </div>
  );
}
