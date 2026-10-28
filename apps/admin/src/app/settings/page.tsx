"use client";

import WalletNetworkTabs, { type WalletNetwork } from "@/components/WalletNetworkTabs";
import React, { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Settings, Shield, UserPlus, Trash2, Key, Calculator, Coins, Percent, Receipt,
  Wallet, Lock, CheckCircle, AlertTriangle, RefreshCw, Eye, EyeOff, Save, PlusCircle
} from "lucide-react";
import { Wallet as EthersWallet } from "ethers";
import {
  SUPER_ADMIN_ROLE,
  getAdminRole,
  isAuthorizedAdmin,
  normalizeEmail,
} from "@/lib/admin-access";
import { adminApi, adminPath } from "@/lib/admin-path";
import { createClient } from "@/lib/supabase/client";

interface MsgState { type: "ok" | "err"; text: string }
interface SubAdminRow {
  id: string | number;
  email: string;
  role: string;
  permissions: string[];
  createdAt: string;
}

interface AllowanceSummary {
  totalProductSales: number;
  totalGameWagers: number;
  salesRate: number;
  gameRate: number;
  salesAllowanceAmount: number;
  gameAllowanceAmount: number;
  totalAllowanceAmount: number;
}

function formatUsdt(value: number) {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function SettingsPage() {
  const router = useRouter();
  const [network, setNetwork] = useState<WalletNetwork>('TRC20');
  // ── 수수료 설정 ──
  const [swapFee, setSwapFee] = useState("0.1");
  const [withdrawalFee, setWithdrawalFee] = useState("3.0");
  const [savingFees, setSavingFees] = useState(false);
  const [feeMsg, setFeeMsg] = useState<MsgState | null>(null);
  const [salesAllowanceRate, setSalesAllowanceRate] = useState("0");
  const [gameAllowanceRate, setGameAllowanceRate] = useState("0");
  const [savingAllowance, setSavingAllowance] = useState(false);
  const [allowanceMsg, setAllowanceMsg] = useState<MsgState | null>(null);
  const [allowanceSummary, setAllowanceSummary] = useState<AllowanceSummary | null>(null);

  // ── 지갑 주소 설정 ──
  const [hotWallet, setHotWallet] = useState("");
  const [hotPrivateKey, setHotPrivateKey] = useState(""); // 핫월렛 개인키
  const [coldVault, setColdVault] = useState("");
  const [hotBalanceUSDT, setHotBalanceUSDT] = useState("");
  const [coldBalanceUSDT, setColdBalanceUSDT] = useState("");
  const [savingWallets, setSavingWallets] = useState(false);
  const [walletMsg, setWalletMsg] = useState<MsgState | null>(null);
  const [showHotPk, setShowHotPk] = useState(false);
  const [showCold, setShowCold] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [walletHistory, setWalletHistory] = useState<{address: string; date: string}[]>([]);
  const [trc20RpcUrls, setTrc20RpcUrls] = useState("");
  const [savingTrc20Rpc, setSavingTrc20Rpc] = useState(false);
  const [trc20RpcMsg, setTrc20RpcMsg] = useState<MsgState | null>(null);
  const [tronHotWallet, setTronHotWallet] = useState("");
  const [tronPrivateKey, setTronPrivateKey] = useState("");
  const [tronSetupSaving, setTronSetupSaving] = useState(false);
  const [tronSetupMsg, setTronSetupMsg] = useState<MsgState | null>(null);

  // ── 자체 지갑 생성 모달 관련 ──
  const [generatedWallet, setGeneratedWallet] = useState<{ address: string; privateKey: string } | null>(null);

  // ── 서브 관리자 ──
  const [subAdmins, setSubAdmins] = useState<SubAdminRow[]>([]);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [addingAdmin, setAddingAdmin] = useState(false);
  const [adminMsg, setAdminMsg] = useState<MsgState | null>(null);

  const [currentUserEmail, setCurrentUserEmail] = useState("admin@hongbou.com");
  const [currentUserRole, setCurrentUserRole] = useState<string | null>(null);

  useEffect(() => {
    const fetchUser = async () => {
      const supabase = createClient();

      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (user && isAuthorizedAdmin(user)) {
          setCurrentUserEmail(normalizeEmail(user.email));
          setCurrentUserRole(getAdminRole(user));
        }

        const response = await fetch(adminApi("/api/admin/me"), { cache: "no-store" });
        const data = await response.json();

        if (!response.ok || !data.success || !data.admin) {
          throw new Error(data.error || "관리자 정보를 불러오지 못했습니다.");
        }

        if (data.admin.email) {
          setCurrentUserEmail(data.admin.email);
        }
        setCurrentUserRole(data.admin.role);

        if (data.admin.role !== SUPER_ADMIN_ROLE) {
          router.replace(adminPath("/"));
        }
      } catch (err) {
        console.error("Failed to fetch user:", err);

        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (user && isAuthorizedAdmin(user)) {
          const resolvedRole = getAdminRole(user);
          setCurrentUserEmail(normalizeEmail(user.email));
          setCurrentUserRole(resolvedRole);

          if (resolvedRole !== SUPER_ADMIN_ROLE) {
            router.replace(adminPath("/"));
          }
          return;
        }

        setCurrentUserRole("SUB_ADMIN");
        router.replace(adminPath("/"));
      }
    };
    void fetchUser();
  }, [router]);

  // ── 설정값 DB 로드 ──
  const loadSettings = useCallback(async () => {
    setSettingsLoading(true);
    try {
      const res = await fetch(adminApi("/api/wallet/status"));
      const data = await res.json();
      
      if (data.success && data.settings) {
        const map: Record<string, string> = {};
        data.settings.forEach((s: { key: string; value: string }) => { map[s.key] = s.value; });
        setSwapFee(map["swap_fee_rate"] ?? "0.1");
        setWithdrawalFee(map["withdrawal_fee_rate"] ?? "3.0");
        setHotWallet(map["master_hot_wallet"] ?? "");
        setColdVault(map["cold_vault_address"] ?? "");
        setHotBalanceUSDT(map["hot_balance_usdt"] ?? "0");
        setColdBalanceUSDT(map["cold_balance_usdt"] ?? "0");
        setTrc20RpcUrls(map["trc20_rpc_urls"] ?? "");
        setTronHotWallet(map["tron_master_hot_wallet"] ?? "");
        if (data.walletSnapshot?.address) setHotWallet(data.walletSnapshot.address);
        if (typeof data.walletSnapshot?.usdtBalance === "number") {
          setHotBalanceUSDT(String(data.walletSnapshot.usdtBalance));
        }
        
        try {
          if (map["hot_wallet_history"]) {
            const history = JSON.parse(map["hot_wallet_history"]);
            if (Array.isArray(history)) {
              setWalletHistory(history
                .filter((entry) => typeof entry?.address === "string" && typeof entry?.date === "string")
                .map((entry) => ({ address: entry.address, date: entry.date }))
                .slice(0, 5));
            }
          }
        } catch (e) {
          console.error("History parse error", e);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setSettingsLoading(false);
    }
  }, []);

  const loadSubAdmins = useCallback(async () => {
    try {
      const res = await fetch(adminApi("/api/admins"), { cache: "no-store" });
      const data = await res.json();
      if (data.success && Array.isArray(data.subAdmins)) {
        setSubAdmins(data.subAdmins);
      }
    } catch (error) {
      console.error("Failed to load sub admins:", error);
    }
  }, []);

  const loadAllowanceSummary = useCallback(async () => {
    try {
      const res = await fetch(adminApi("/api/allowances/summary"), { cache: "no-store" });
      const data = await res.json();
      if (data.success && data.summary) {
        setAllowanceSummary(data.summary);
        setSalesAllowanceRate(String(data.summary.salesRate ?? 0));
        setGameAllowanceRate(String(data.summary.gameRate ?? 0));
      }
    } catch (error) {
      console.error("Failed to load allowance summary:", error);
    }
  }, []);

  useEffect(() => {
    if (currentUserRole !== SUPER_ADMIN_ROLE) {
      return;
    }

    loadSettings();
    loadSubAdmins();
    loadAllowanceSummary();
  }, [currentUserRole, loadSettings, loadSubAdmins, loadAllowanceSummary]);

  const handleCreateSubAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail || !newPassword) return;

    setAddingAdmin(true);
    setAdminMsg(null);

    try {
      const res = await fetch(adminApi("/api/admins"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: newEmail,
          password: newPassword,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || "관리자 계정을 생성하지 못했습니다.");
      }

      await loadSubAdmins();
      setNewEmail("");
      setNewPassword("");
      setAdminMsg({ type: "ok", text: `${newEmail} 서브 관리자 계정을 생성했습니다.` });
    } catch (err: unknown) {
      setAdminMsg({ type: "err", text: err instanceof Error ? err.message : "추가 실패" });
    } finally {
      setAddingAdmin(false);
    }
  };

  const handleRemoveSubAdmin = async (id: string | number) => {
    if (!confirm("?뺣쭚濡????쒕툕 愿由ъ옄 怨꾩젙????젣?섏떆寃좎뒿?덇퉴?")) {
      return;
    }

    try {
      const res = await fetch(adminApi("/api/admins"), {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: String(id) }),
      });
      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || "관리자 계정을 삭제하지 못했습니다.");
      }

      setSubAdmins((prev) => prev.filter((admin) => String(admin.id) !== String(id)));
      setAdminMsg({ type: "ok", text: "서브 관리자 계정을 삭제했습니다." });
    } catch (err: unknown) {
      setAdminMsg({ type: "err", text: err instanceof Error ? err.message : "삭제 실패" });
    }
  };

  // ── 지갑 자체 생성 로직 ──
  const handleGenerateWallet = () => {
    try {
      const randomWallet = EthersWallet.createRandom();
      setGeneratedWallet({
        address: randomWallet.address,
        privateKey: randomWallet.privateKey
      });
    } catch (err) {
      console.error("지갑 생성 실패:", err);
      alert("지갑 생성 과정에서 오류가 발생했습니다.");
    }
  };

  const applyGeneratedWallet = async () => {
    if (!generatedWallet) return;
    const newAddress = generatedWallet.address;
    const newPk = generatedWallet.privateKey;
    const newHistory = [{
      address: newAddress,
      date: new Date().toLocaleString()
    }, ...walletHistory].slice(0, 5); // 최근 5개만 보관

    setWalletMsg({ type: "ok", text: "저장 중..." });
    
    try {
      const rows = [
        { key: "master_hot_wallet_private_key", value: newPk, description: "마스터 핫 지갑 개인키" },
        { key: "hot_wallet_history", value: JSON.stringify(newHistory), description: "핫 지갑 생성 이력" }
      ];
      const saveRes = await fetch(adminApi("/api/settings/save"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows })
      });
      const saveData = await saveRes.json();
      if (!saveData.success) throw new Error(saveData.error);

      // Keep the key in the browser only for the explicit generation/import step.
      setHotWallet(newAddress);
      setHotPrivateKey("");
      setWalletHistory(newHistory);
      setGeneratedWallet(null);
      await loadSettings();
      
      setWalletMsg({ type: "ok", text: "신규 지갑이 생성되고 즉시 DB에 적용 및 자동 저장되었습니다! 지갑 모으기 페이지에도 즉각 반영됩니다." });
    } catch (err: any) {
      setWalletMsg({ type: "err", text: "DB 자동 저장 실패: " + err.message });
    }
  };

  // ── 수수료 저장 ──
  const handleSaveFees = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFees(true);
    setFeeMsg(null);
    try {
      const rows = [
        { key: "swap_fee_rate", value: swapFee, description: "스왑 수수료 (%)" },
        { key: "withdrawal_fee_rate", value: withdrawalFee, description: "출금 수수료 (%)" },
      ];
      const saveRes = await fetch(adminApi("/api/settings/save"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows })
      });
      const saveData = await saveRes.json();
      if (!saveData.success) throw new Error(saveData.error);
      
      setFeeMsg({ type: "ok", text: `수수료율이 저장되었습니다. (출금 ${withdrawalFee}%, 스왑 ${swapFee}%)` });
    } catch (err: unknown) {
      setFeeMsg({ type: "err", text: err instanceof Error ? err.message : "저장 실패" });
    } finally {
      setSavingFees(false);
    }
  };

  // ── 지갑 주소 저장 ──
  const handleSaveAllowance = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAllowance(true);
    setAllowanceMsg(null);
    try {
      const rows = [
        { key: "sales_allowance_rate", value: salesAllowanceRate, description: "매출배당 비율(%)" },
        { key: "game_allowance_rate", value: gameAllowanceRate, description: "게임배당 비율(%)" },
      ];
      const saveRes = await fetch(adminApi("/api/settings/save"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows })
      });
      const saveData = await saveRes.json();
      if (!saveData.success) throw new Error(saveData.error);

      await loadAllowanceSummary();
      setAllowanceMsg({ type: "ok", text: "배당 비율이 저장되었습니다." });
    } catch (err: unknown) {
      setAllowanceMsg({ type: "err", text: err instanceof Error ? err.message : "저장 실패" });
    } finally {
      setSavingAllowance(false);
    }
  };

  const handleSaveTrc20Rpc = async (e: React.FormEvent) => {
    e.preventDefault();
    const urls = trc20RpcUrls
      .split(/[\n,]/)
      .map((url) => url.trim())
      .filter(Boolean);
    if (urls.some((url) => !/^https:\/\/[^\s/]+/i.test(url))) {
      setTrc20RpcMsg({ type: "err", text: "HTTPS 주소만 저장할 수 있습니다." });
      return;
    }

    setSavingTrc20Rpc(true);
    setTrc20RpcMsg(null);
    try {
      const response = await fetch(adminApi("/api/settings/save"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: [{ key: "trc20_rpc_urls", value: urls.join("\n") }] }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "저장하지 못했습니다.");
      setTrc20RpcUrls(urls.join("\n"));
      setTrc20RpcMsg({ type: "ok", text: "TRC20 RPC 보조 주소를 저장했습니다. 기본 무료 주소는 항상 최후의 대체 경로로 사용됩니다." });
    } catch (error) {
      setTrc20RpcMsg({ type: "err", text: error instanceof Error ? error.message : "저장 실패" });
    } finally {
      setSavingTrc20Rpc(false);
    }
  };

  const setupTronHotWallet = async (action: "GENERATE" | "IMPORT") => {
    if (action === "IMPORT" && !tronPrivateKey.trim()) {
      setTronSetupMsg({ type: "err", text: "가져올 TRON 개인키를 입력하세요." });
      return;
    }
    if (action === "GENERATE" && !confirm("새 TRON 핫월렛을 생성합니다. 기존 TRON 핫월렛 설정이 교체됩니다.")) return;
    setTronSetupSaving(true);
    setTronSetupMsg(null);
    try {
      const response = await fetch(adminApi("/api/tron-wallet"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, privateKey: tronPrivateKey }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "TRON 핫월렛을 저장하지 못했습니다.");
      setTronHotWallet(data.address);
      setTronPrivateKey("");
      setTronSetupMsg({ type: "ok", text: "TRON 핫월렛을 저장했습니다. 자동 스윕은 아직 비활성 상태입니다." });
      await loadSettings();
    } catch (error) {
      setTronSetupMsg({ type: "err", text: error instanceof Error ? error.message : "설정 실패" });
    } finally {
      setTronSetupSaving(false);
    }
  };

  const handleSaveWallets = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWallets(true);
    setWalletMsg(null);
    try {
      const rows = [
        { key: "cold_vault_address", value: coldVault.trim(), description: "콜드 금고 주소" },
        { key: "hot_balance_usdt", value: hotBalanceUSDT, description: "핫 지갑 USDT 잔액" },
        { key: "cold_balance_usdt", value: coldBalanceUSDT, description: "콜드 금고 USDT 잔액" },
      ];
      if (hotPrivateKey.trim()) {
        // The server derives and saves the matching public address.
        rows.unshift({
          key: "master_hot_wallet_private_key",
          value: hotPrivateKey.trim(),
          description: "마스터 핫 지갑 개인키",
        });
      }
      const saveRes = await fetch(adminApi("/api/settings/save"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows })
      });
      const saveData = await saveRes.json();
      if (!saveData.success) throw new Error(saveData.error);

      setHotPrivateKey("");
      await loadSettings();
      
      setWalletMsg({ type: "ok", text: "지갑 주소, 개인키 및 잔액 설정이 DB에 저장되었습니다." });
    } catch (err: unknown) {
      setWalletMsg({ type: "err", text: err instanceof Error ? err.message : "저장 실패" });
    } finally {
      setSavingWallets(false);
    }
  };

  const MsgBox = ({ msg }: { msg: MsgState }) => (
    <div className={`flex items-start space-x-2 p-3 rounded-lg text-xs mt-3 ${msg.type === "ok"
      ? "bg-[#30D5C8]/10 border border-[#30D5C8]/30 text-[#30D5C8]"
      : "bg-[#FF453A]/10 border border-[#FF453A]/30 text-[#FF453A]"}`}>
      {msg.type === "ok"
        ? <CheckCircle size={14} className="flex-shrink-0 mt-0.5" />
        : <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />}
      <span>{msg.text}</span>
    </div>
  );

  if (currentUserRole !== SUPER_ADMIN_ROLE) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <div className="rounded-2xl border border-[#26262B] bg-[#16161A] px-6 py-5 text-center shadow-lg">
          <p className="text-sm font-semibold text-white">시스템 환경 설정은 최고 관리자 전용입니다.</p>
          <p className="mt-2 text-xs text-[#8E8E93]">권한을 확인하는 중이거나 접근이 제한된 계정입니다.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 font-sans">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white tracking-tight">시스템 환경 설정</h2>
          <p className="text-sm text-[#8E8E93] mt-1">
            969어드민 마스터 전용 설정 페이지입니다. 지갑 주소, 수수료율, 관리자 계정을 제어합니다.
          </p>
        </div>
        <button
          onClick={() => {
            void loadSettings();
            void loadSubAdmins();
            void loadAllowanceSummary();
          }}
          className="flex items-center space-x-1.5 px-3 py-2 bg-[#26262B] hover:bg-[#3A3A40] text-[#8E8E93] rounded-lg text-xs transition-colors"
        >
          <RefreshCw size={13} />
          <span>새로고침</span>
        </button>
      </div>

      {settingsLoading ? (
        <div className="flex items-center justify-center h-32 text-[#8E8E93] text-sm">
          <RefreshCw className="animate-spin mr-2" size={18} />
          DB에서 설정값 로드 중...
        </div>
      ) : (
        <>
          {/* ━━━━ 자체 지갑 생성 확인 팝업/모달 ━━━━ */}
          {generatedWallet && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
              <div className="bg-[#16161A] border border-[#30D5C8] rounded-2xl p-6 max-w-lg w-full space-y-4 shadow-2xl">
                <div className="flex items-center space-x-2 text-[#30D5C8]">
                  <PlusCircle size={20} />
                  <h3 className="text-base font-bold text-white">마스터 핫 지갑 자체 생성 완료</h3>
                </div>
                <p className="text-xs text-[#8E8E93] leading-relaxed">
                  임의의 보안 지갑 주소와 개인키가 코드로 즉시 생성되었습니다. 
                  <strong className="text-[#FF9F0A] block mt-1">⚠️ [중요] 개인키(Private Key)는 외부로 유출되지 않도록 안전하게 보관하세요!</strong>
                </p>
                <div className="p-3 bg-[#0C0C0E] border border-[#26262B] rounded-lg space-y-2">
                  <div>
                    <span className="text-[10px] text-[#8E8E93] block font-bold">생성된 지갑 주소</span>
                    <span className="text-xs font-mono text-[#30D5C8] break-all">{generatedWallet.address}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[#8E8E93] block font-bold">생성된 개인키 (Private Key)</span>
                    <span className="text-xs font-mono text-[#BF5AF2] break-all">{generatedWallet.privateKey}</span>
                  </div>
                </div>
                <div className="flex space-x-2 pt-2">
                  <button
                    onClick={applyGeneratedWallet}
                    className="flex-1 py-2.5 bg-[#30D5C8] hover:bg-[#25b5a9] text-[#0C0C0E] font-bold rounded-lg text-xs transition-colors"
                  >
                    이 지갑 정보 적용하기
                  </button>
                  <button
                    onClick={() => setGeneratedWallet(null)}
                    className="px-4 py-2.5 bg-[#26262B] hover:bg-[#3A3A40] text-white rounded-lg text-xs transition-colors"
                  >
                    취소
                  </button>
                </div>
              </div>
            </div>
          )}

          <WalletNetworkTabs value={network} onChange={setNetwork} idPrefix="settings-network" />
          <div role="tabpanel" id="settings-network-panel-TRC20" aria-labelledby="settings-network-tab-TRC20" hidden={network !== 'TRC20'}>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg">
                <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center mb-3">
                  <Wallet size={16} className="mr-2 text-[#26A17B]" />
                  TRC20 입금 RPC 설정
                </h4>
                <p className="mb-4 text-[10px] leading-relaxed text-[#8E8E93]">
                  기본 무료 TRON API를 사용합니다. 속도 또는 한도 문제가 있을 때만 보조 주소를 한 줄에 하나씩 추가하세요. 저장한 주소가 실패하면 기본 무료 주소로 자동 대체됩니다.
                </p>
                <form onSubmit={handleSaveTrc20Rpc} className="space-y-3">
                  <textarea
                    value={trc20RpcUrls}
                    onChange={(event) => setTrc20RpcUrls(event.target.value)}
                    rows={3}
                    placeholder="https://api.trongrid.io"
                    className="w-full resize-y rounded-lg border border-[#26262B] bg-[#1C1C21] px-3 py-2.5 font-mono text-xs text-white outline-none focus:border-[#26A17B]"
                  />
                  <p className="text-[10px] text-[#8E8E93]">비워 두면 기본 무료 주소만 사용합니다. API 키는 이 칸에 저장하지 마세요.</p>
                  {trc20RpcMsg && <MsgBox msg={trc20RpcMsg} />}
                  <button
                    type="submit"
                    disabled={savingTrc20Rpc}
                    className="flex w-full items-center justify-center space-x-2 rounded-lg bg-[#26A17B] py-3 text-sm font-bold text-white transition-colors hover:bg-[#208e60] disabled:opacity-50"
                  >
                    {savingTrc20Rpc ? <><RefreshCw size={14} className="animate-spin" /><span>저장 중...</span></> : <><Save size={14} /><span>TRC20 RPC 저장</span></>}
                  </button>
                </form>
              </div>

              <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg">
                <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center mb-3">
                  <Wallet size={16} className="mr-2 text-[#00D2FF]" />
                  TRON 핫월렛 · USDT 모으기
                </h4>
                <p className="mb-4 text-[10px] leading-relaxed text-[#8E8E93]">
                  회원 지갑에 TRX 가스비를 대납하고 TRC20 USDT를 받는 회사 지갑입니다. 지갑 모으기 화면에서 한도 설정, 온체인 검토와 수동 실행을 진행하세요.
                </p>
                <div className="mb-3 rounded-lg border border-[#26262B] bg-[#0C0C0E] p-3">
                  <p className="text-[10px] font-bold text-[#8E8E93]">현재 TRON 핫월렛</p>
                  <p className="mt-1 break-all font-mono text-xs text-[#00D2FF]">{tronHotWallet || "미설정"}</p>
                </div>
                <input
                  type="password"
                  value={tronPrivateKey}
                  onChange={(event) => setTronPrivateKey(event.target.value)}
                  placeholder="기존 TRON 개인키 가져오기 (선택)"
                  className="mb-3 w-full rounded-lg border border-[#26262B] bg-[#1C1C21] px-3 py-2.5 font-mono text-xs text-white outline-none focus:border-[#00D2FF]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" disabled={tronSetupSaving} onClick={() => void setupTronHotWallet("IMPORT")} className="rounded-lg border border-[#00D2FF]/40 py-2.5 text-xs font-bold text-[#00D2FF] disabled:opacity-50">개인키 가져오기</button>
                  <button type="button" disabled={tronSetupSaving} onClick={() => void setupTronHotWallet("GENERATE")} className="rounded-lg bg-[#00D2FF] py-2.5 text-xs font-bold text-[#0B0E11] disabled:opacity-50">새 지갑 생성</button>
                </div>
                {tronSetupMsg && <MsgBox msg={tronSetupMsg} />}
              </div>

</div>
          </div>
          <div role="tabpanel" id="settings-network-panel-BSC20" aria-labelledby="settings-network-tab-BSC20" hidden={network !== 'BSC20'}>
          {/* ━━━━ 섹션 1: 지갑 주소 관리 ━━━━ */}
          <div className="bg-[#16161A] border border-[#30D5C8]/30 rounded-2xl p-6 shadow-lg">
            <div className="flex items-start justify-between mb-4 border-b border-[#26262B] pb-4">
              <div>
                <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center">
                  <Wallet size={16} className="mr-2 text-[#30D5C8]" />
                  BSC 마스터 지갑 주소 관리
                </h4>
                <p className="text-[11px] text-[#8E8E93] mt-1">
                  마스터 핫 지갑과 오프라인 콜드 금고 주소를 등록 및 변경합니다. 저장된 주소는 지갑 관리 페이지에 즉시 반영됩니다.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGenerateWallet}
                className="flex items-center space-x-1 px-3 py-1.5 bg-[#30D5C8]/10 hover:bg-[#30D5C8]/25 text-[#30D5C8] rounded-lg text-xs font-bold border border-[#30D5C8]/30 transition-colors"
              >
                <PlusCircle size={13} />
                <span>핫 지갑 자체 생성</span>
              </button>
            </div>

            <form onSubmit={handleSaveWallets} className="space-y-5">
              {hotWallet && (
                <div className="rounded-xl border border-[#30D5C8]/25 bg-[#30D5C8]/8 px-4 py-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-[#30D5C8]">BSC Master Wallet</p>
                  <p className="mt-1 break-all font-mono text-sm text-white">{hotWallet}</p>
                </div>
              )}
              {/* 핫 지갑 주소 */}
              <div className="p-4 bg-[#0C0C0E] border border-[#26262B] rounded-xl space-y-3">
                <div className="flex items-center space-x-2">
                  <Wallet size={14} className="text-[#00D2FF]" />
                  <span className="text-xs font-bold text-white">마스터 핫 지갑 (온라인 운영용)</span>
                  {hotWallet
                    ? <span className="ml-auto text-[10px] px-2 py-0.5 bg-[#30D5C8]/20 text-[#30D5C8] rounded font-bold">등록됨</span>
                    : <span className="ml-auto text-[10px] px-2 py-0.5 bg-[#FF453A]/20 text-[#FF453A] rounded font-bold">미등록</span>
                  }
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] text-[#8E8E93] uppercase font-bold">BSC 지갑 주소 (0x...)</label>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      value={hotWallet}
                      readOnly
                      placeholder="0x... (BEP-20 마스터 핫 지갑 주소)"
                      className="w-full cursor-not-allowed bg-[#1C1C21] border border-[#26262B] px-3 py-2.5 rounded-lg text-sm text-white font-mono outline-none placeholder:font-normal placeholder:text-[#444]"
                    />
                  </div>
                  {hotWallet && (
                    <p className="text-[10px] text-[#8E8E93] font-mono truncate">
                      현재: {hotWallet.slice(0, 12)}...{hotWallet.slice(-8)}
                    </p>
                  )}
                </div>
                
                {/* 핫 지갑 개인키 */}
                <div className="space-y-1.5">
                  <label className="text-[10px] text-[#8E8E93] uppercase font-bold">핫 지갑 개인키 (Private Key)</label>
                  <div className="relative flex items-center">
                    <input
                      type={showHotPk ? "text" : "password"}
                      value={hotPrivateKey}
                      onChange={e => setHotPrivateKey(e.target.value)}
                      placeholder="0x... (지갑 모으기 서명용 개인키)"
                      className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#00D2FF] pl-3 pr-10 py-2.5 rounded-lg text-sm text-white font-mono outline-none placeholder:font-normal placeholder:text-[#444]"
                    />
                    <button type="button" onClick={() => setShowHotPk(v => !v)}
                      className="absolute right-3 text-[#8E8E93] hover:text-white transition-colors">
                      {showHotPk ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                  <p className="text-[9px] text-[#FF9F0A]">개인키를 저장하면 서버가 일치하는 지갑 주소를 자동 계산합니다. 주소는 직접 변경할 수 없습니다.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] text-[#8E8E93] uppercase font-bold">현재 잔액 기록 (USDT)</label>
                  <input
                    type="number"
                    min="0"
                    value={hotBalanceUSDT}
                    onChange={e => setHotBalanceUSDT(e.target.value)}
                    placeholder="0"
                    className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#00D2FF] px-3 py-2.5 rounded-lg text-sm text-white font-mono outline-none"
                  />
                  <p className="text-[10px] text-[#8E8E93]">※ 실제 온체인 잔액을 수동으로 입력합니다. 자동 조회 기능은 추후 연동 예정</p>
                </div>
              </div>

              {/* 생성 이력 표시 (최근 5개) */}
              <div className="p-4 bg-[#121215] border border-[#26262B] rounded-xl space-y-2 mt-2">
                <label className="text-[10px] text-[#FF9F0A] uppercase font-bold flex items-center space-x-1">
                  <span>⚠️ 마스터 핫 지갑 자체 생성 이력 (최근 5건)</span>
                </label>
                <p className="text-[10px] text-[#8E8E93]">이력에는 지갑 주소와 생성 시각만 남깁니다. 개인키는 이력에 저장하거나 다시 표시하지 않습니다.</p>
                {walletHistory.length > 0 ? (
                  <div className="space-y-3 mt-3">
                    {walletHistory.map((h, i) => (
                      <div key={i} className="p-2 bg-[#0C0C0E] border border-[#26262B] rounded">
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-[9px] text-[#0ECB81] font-bold">생성 일시: {h.date}</span>
                        </div>
                        <div className="text-[10px] text-white font-mono break-all leading-tight"><span className="text-[#8E8E93]">주소:</span> {h.address}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-4 bg-[#0C0C0E] border border-[#26262B] border-dashed rounded text-center mt-3">
                    <p className="text-xs text-[#8E8E93]">생성된 지갑 이력이 없습니다. 지갑을 새로 생성하면 여기에 기록됩니다.</p>
                  </div>
                )}
              </div>

              {/* 콜드 금고 주소 */}
              <div className="p-4 bg-[#0C0C0E] border border-[#26262B] rounded-xl space-y-3">
                <div className="flex items-center space-x-2">
                  <Lock size={14} className="text-[#BF5AF2]" />
                  <span className="text-xs font-bold text-white">오프라인 콜드 금고 (하드웨어 월렛)</span>
                  {coldVault
                    ? <span className="ml-auto text-[10px] px-2 py-0.5 bg-[#BF5AF2]/20 text-[#BF5AF2] rounded font-bold">등록됨</span>
                    : <span className="ml-auto text-[10px] px-2 py-0.5 bg-[#FF9F0A]/20 text-[#FF9F0A] rounded font-bold">미등록 (차후 등록)</span>
                  }
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] text-[#8E8E93] uppercase font-bold">콜드 월렛 BSC 주소 (0x...)</label>
                  <div className="relative flex items-center">
                    <input
                      type={showCold ? "text" : "password"}
                      value={coldVault}
                      onChange={e => setColdVault(e.target.value)}
                      placeholder="하드웨어 월렛 구매 후 등록 (Ledger, Trezor 등)"
                      className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#BF5AF2] pl-3 pr-10 py-2.5 rounded-lg text-sm text-white font-mono outline-none placeholder:font-normal placeholder:text-[#444]"
                    />
                    <button type="button" onClick={() => setShowCold(v => !v)}
                      className="absolute right-3 text-[#8E8E93] hover:text-white transition-colors">
                      {showCold ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                  {!coldVault && (
                    <div className="flex items-start space-x-1.5 mt-1">
                      <AlertTriangle size={12} className="text-[#FF9F0A] flex-shrink-0 mt-0.5" />
                      <p className="text-[10px] text-[#FF9F0A]">
                        콜드 월렛 미등록 상태입니다. 하드웨어 월렛 구매 후 이곳에 주소를 등록하세요.
                      </p>
                    </div>
                  )}
                  {coldVault && (
                    <p className="text-[10px] text-[#8E8E93] font-mono truncate">
                      현재: {coldVault.slice(0, 12)}...{coldVault.slice(-8)}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] text-[#8E8E93] uppercase font-bold">콜드 금고 보관 기록 (USDT)</label>
                  <input
                    type="number"
                    min="0"
                    value={coldBalanceUSDT}
                    onChange={e => setColdBalanceUSDT(e.target.value)}
                    placeholder="0"
                    className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#BF5AF2] px-3 py-2.5 rounded-lg text-sm text-white font-mono outline-none"
                  />
                  <p className="text-[10px] text-[#8E8E93]">※ 이체 로그 기반 누적 보관액 (수동 입력)</p>
                </div>
              </div>

              {walletMsg && <MsgBox msg={walletMsg} />}

              <button
                type="submit"
                disabled={savingWallets}
                className="w-full py-3 bg-gradient-to-r from-[#30D5C8] to-[#BF5AF2] hover:opacity-90 text-white font-bold rounded-xl transition-all flex items-center justify-center space-x-2 disabled:opacity-50 text-sm"
              >
                {savingWallets
                  ? <><RefreshCw size={15} className="animate-spin" /><span>저장 중...</span></>
                  : <><Save size={15} /><span>지갑 주소 설정 저장 (DB)</span></>
                }
              </button>
            </form>
          </div>

          </div>
          <div className="border-t border-[#26262B] pt-6">
            <h3 className="text-lg font-bold text-white">공통 설정</h3>
            <p className="mt-1 text-sm text-[#8E8E93]">플랫폼 수수료, 배당과 관리자 계정은 두 네트워크가 함께 사용하는 설정입니다.</p>
          </div>
          {/* ━━━━ 섹션 2 & 3: 수수료 + 서브관리자 ━━━━ */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="space-y-6">
              <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg">
                <h4 className="mb-6 flex items-center text-sm font-bold uppercase tracking-wider text-white">
                  <Calculator size={16} className="mr-2 text-[#00D2FF]" />
                  추가 보너스 배당 설정
                </h4>
                <div className="mb-5 grid grid-cols-1 gap-3">
                  <div className="rounded-xl border border-[#30D5C8]/20 bg-[#30D5C8]/5 p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#8E8E93]">전체 회원 누적 상품매출</p>
                        <p className="mt-2 font-mono text-xl font-extrabold text-white">
                          {allowanceSummary ? `${formatUsdt(allowanceSummary.totalProductSales)} USDT` : "-"}
                        </p>
                      </div>
                      <Receipt size={18} className="text-[#30D5C8]" />
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#F0B90B]/20 bg-[#F0B90B]/5 p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#8E8E93]">전체 회원 누적 게임배팅금액</p>
                        <p className="mt-2 font-mono text-xl font-extrabold text-white">
                          {allowanceSummary ? `${formatUsdt(allowanceSummary.totalGameWagers)} USDT` : "-"}
                        </p>
                      </div>
                      <Coins size={18} className="text-[#F0B90B]" />
                    </div>
                  </div>
                </div>
                <form onSubmit={handleSaveAllowance} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] text-[#8E8E93] uppercase font-bold">1. 매출배당 : 전체회원들의 상품구매금액의 몇 %</label>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        required
                        value={salesAllowanceRate}
                        onChange={e => setSalesAllowanceRate(e.target.value)}
                        className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#30D5C8] pl-3 pr-8 py-2.5 rounded-lg text-sm text-white outline-none font-mono"
                      />
                      <span className="absolute right-3 top-2.5 text-[#8E8E93] text-sm">%</span>
                    </div>
                    <p className="text-[10px] text-[#8E8E93]">
                      예상 배당금: {allowanceSummary ? `${formatUsdt(allowanceSummary.totalProductSales * (Number.parseFloat(salesAllowanceRate || "0") / 100))} USDT` : "-"}
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] text-[#8E8E93] uppercase font-bold">2. 게임배당 : 전체회원들의 게임배팅금액의 몇 %</label>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max="100"
                        required
                        value={gameAllowanceRate}
                        onChange={e => setGameAllowanceRate(e.target.value)}
                        className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#F0B90B] pl-3 pr-8 py-2.5 rounded-lg text-sm text-white outline-none font-mono"
                      />
                      <span className="absolute right-3 top-2.5 text-[#8E8E93] text-sm">%</span>
                    </div>
                    <p className="text-[10px] text-[#8E8E93]">
                      예상 배당금: {allowanceSummary ? `${formatUsdt(allowanceSummary.totalGameWagers * (Number.parseFloat(gameAllowanceRate || "0") / 100))} USDT` : "-"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#00D2FF]/20 bg-[#00D2FF]/5 px-3 py-2 text-xs text-[#8EDFFF]">
                    배당내역 페이지에서 현재 저장된 비율과 누적 배당 금액을 슈퍼/서브 관리자 모두 확인할 수 있습니다.
                  </div>
                  {allowanceMsg && <MsgBox msg={allowanceMsg} />}
                  <button
                    type="submit"
                    disabled={savingAllowance}
                    className="mt-2 flex w-full items-center justify-center space-x-2 rounded-lg bg-[#00D2FF] py-3 text-sm font-bold text-[#0B0E11] transition-colors hover:bg-[#19bde5] disabled:opacity-50"
                  >
                    {savingAllowance
                      ? <><RefreshCw size={14} className="animate-spin" /><span>저장 중..</span></>
                      : <><Percent size={14} /><span>배당 비율 저장 (DB)</span></>
                    }
                  </button>
                </form>
              </div>
              <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg">
                <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center mb-6">
                  <Settings size={16} className="mr-2 text-[#FCD535]" />
                  플랫폼 수수료 설정
                </h4>
                <form onSubmit={handleSaveFees} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] text-[#8E8E93] uppercase font-bold">스왑 수수료율 (URC ↔ USDT)</label>
                    <div className="relative">
                      <input
                        type="number" step="0.01" min="0" max="100" required
                        value={swapFee}
                        onChange={e => setSwapFee(e.target.value)}
                        className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#FCD535] pl-3 pr-8 py-2.5 rounded-lg text-sm text-white outline-none font-mono"
                      />
                      <span className="absolute right-3 top-2.5 text-[#8E8E93] text-sm">%</span>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] text-[#8E8E93] uppercase font-bold">출금 수수료율 (기본값 3%)</label>
                    <div className="relative">
                      <input
                        type="number" step="0.1" min="0" max="100" required
                        value={withdrawalFee}
                        onChange={e => setWithdrawalFee(e.target.value)}
                        className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#FCD535] pl-3 pr-8 py-2.5 rounded-lg text-sm text-white outline-none font-mono"
                      />
                      <span className="absolute right-3 top-2.5 text-[#8E8E93] text-sm">%</span>
                    </div>
                  </div>
                  {feeMsg && <MsgBox msg={feeMsg} />}
                  <button
                    type="submit"
                    disabled={savingFees}
                    className="w-full py-3 mt-2 bg-[#FCD535] hover:bg-[#F3BA2F] text-[#0B0E11] font-bold rounded-lg transition-colors text-sm disabled:opacity-50 flex items-center justify-center space-x-2"
                  >
                    {savingFees
                      ? <><RefreshCw size={14} className="animate-spin" /><span>저장 중...</span></>
                      : "수수료율 저장 (DB)"
                    }
                  </button>
                </form>
              </div>

              {/* 서브 관리자 추가 */}
              <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg">
                <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center mb-6">
                  <UserPlus size={16} className="mr-2 text-[#BF5AF2]" />
                  서브 관리자 추가
                </h4>
                <form onSubmit={handleCreateSubAdmin} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] text-[#8E8E93] uppercase font-bold">계정 이메일</label>
                    <input
                      type="email" required value={newEmail}
                      onChange={e => setNewEmail(e.target.value)}
                      placeholder="admin@urc969.com"
                      className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#BF5AF2] px-3 py-2.5 rounded-lg text-sm text-white outline-none"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] text-[#8E8E93] uppercase font-bold">초기 비밀번호</label>
                    <input
                      type="password" required value={newPassword}
                      onChange={e => setNewPassword(e.target.value)}
                      placeholder="********"
                      className="w-full bg-[#1C1C21] border border-[#26262B] focus:border-[#BF5AF2] px-3 py-2.5 rounded-lg text-sm text-white outline-none"
                    />
                  </div>
                  <div className="space-y-2 pt-2 border-t border-[#26262B]">
                    <label className="text-[10px] text-[#8E8E93] uppercase font-bold">권한 설정</label>
                    <div className="flex items-center space-x-2">
                      <input type="checkbox" checked disabled className="accent-[#BF5AF2]" />
                      <span className="text-xs text-[#EAECEF]">유저 조회 (기본)</span>
                    </div>
                    <p className="text-[10px] leading-relaxed text-[#8E8E93]">
                      출금 승인, 지갑 관리, BNB 송금은 최고 관리자 전용입니다.
                    </p>
                  </div>
                  {adminMsg && <MsgBox msg={adminMsg} />}
                  <button
                    type="submit"
                    disabled={addingAdmin}
                    className="w-full py-3 mt-2 bg-[#BF5AF2] hover:bg-[#9A3FD0] text-white font-bold rounded-lg transition-colors text-sm disabled:opacity-50"
                  >
                    {addingAdmin ? "추가 중..." : "계정 생성하기"}
                  </button>
                </form>
              </div>
            </div>

            {/* 관리자 계정 목록 */}
            <div className="bg-[#16161A] border border-[#26262B] rounded-2xl p-6 shadow-lg lg:col-span-2">
              <h4 className="text-sm font-bold text-white uppercase tracking-wider flex items-center mb-6">
                <Shield size={16} className="mr-2 text-[#30D5C8]" />
                관리자 계정 목록
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#26262B] text-[#8E8E93] font-semibold uppercase tracking-wider">
                      <th className="py-3 px-4">계정 이메일</th>
                      <th className="py-3 px-4">역할</th>
                      <th className="py-3 px-4">보유 권한</th>
                      <th className="py-3 px-4 text-center">관리</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* 마스터 고정 */}
                    <tr className="border-b border-[#26262B]/40 bg-[#30D5C8]/5">
                      <td className="py-4 px-4 font-bold text-[#30D5C8]">
                        <div className="flex items-center space-x-2">
                          <Key size={12} />
                          <span>{currentUserEmail}</span>
                        </div>
                      </td>
                      <td className="py-4 px-4">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#FF9F0A]/20 text-[#FF9F0A]">
                          {currentUserRole}
                        </span>
                      </td>
                      <td className="py-4 px-4 text-[#8E8E93] text-[10px]">ALL_ACCESS</td>
                      <td className="py-4 px-4 text-center text-[#8E8E93] text-[10px]">—</td>
                    </tr>
                    {subAdmins.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-[#8E8E93] text-xs">
                          등록된 서브 관리자가 없습니다.
                        </td>
                      </tr>
                    ) : subAdmins.map((admin) => (
                      <tr key={admin.id} className="border-b border-[#26262B]/40 hover:bg-[#1C1C21]/30 transition-all">
                        <td className="py-4 px-4 font-medium text-white">{admin.email}</td>
                        <td className="py-4 px-4">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-[#BF5AF2]/20 text-[#BF5AF2]">{admin.role}</span>
                        </td>
                        <td className="py-4 px-4">
                          <div className="flex flex-wrap gap-1">
                            {admin.permissions.map(p => (
                              <span key={p} className="px-1.5 py-0.5 rounded text-[9px] bg-[#26262B] text-[#EAECEF]">{p}</span>
                            ))}
                          </div>
                        </td>
                        <td className="py-4 px-4 text-center">
                          <button onClick={() => void handleRemoveSubAdmin(admin.id)} className="text-[#FF453A] hover:opacity-80 p-1">
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
