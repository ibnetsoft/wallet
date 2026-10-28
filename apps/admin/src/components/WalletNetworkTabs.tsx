'use client';

export type WalletNetwork = 'TRC20' | 'BSC20';
type Props = {
  value: WalletNetwork;
  onChange: (network: WalletNetwork) => void;
  idPrefix: string;
};

const networks: WalletNetwork[] = ['TRC20', 'BSC20'];

export default function WalletNetworkTabs({ value, onChange, idPrefix }: Props) {
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="지갑 네트워크" className="flex gap-2 rounded-xl border border-[#26262B] bg-[#16161A] p-2">
        {networks.map((network, index) => (
          <button
            key={network}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${network}`}
            aria-controls={`${idPrefix}-panel-${network}`}
            aria-selected={value === network}
            tabIndex={value === network ? 0 : -1}
            onClick={() => onChange(network)}
            onKeyDown={(event) => {
              let next: WalletNetwork;
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = networks[1 - index];
              else if (event.key === 'Home') next = networks[0];
              else if (event.key === 'End') next = networks[1];
              else return;
              event.preventDefault();
              onChange(next);
              document.getElementById(`${idPrefix}-tab-${next}`)?.focus();
            }}
            className={`flex-1 rounded-lg px-4 py-3 text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${value === network ? 'bg-[#00D2FF]/15 text-[#00D2FF] ring-1 ring-[#00D2FF]/40' : 'text-[#8E8E93] hover:bg-[#26262B] hover:text-white'}`}
          >
            {network} USDT <span className="ml-1 text-xs font-normal">{network === 'TRC20' ? 'TRON · TRX' : 'BNB Smart Chain · BEP-20'}</span>
          </button>
        ))}
      </div>
      <p className="text-sm text-[#8E8E93]">
        {value === 'TRC20' ? 'TRON 네트워크의 USDT 지갑과 TRX 가스비 설정입니다.' : 'BNB Smart Chain 네트워크의 USDT 지갑과 BNB 가스비 설정입니다.'}
      </p>
    </div>
  );
}
