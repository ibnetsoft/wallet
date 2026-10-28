export const COMPANY_USDT_MAX_PERCENT = 90;

// Work in the token's smallest units; rounding up could breach the 90% limit.
export function maxCompanyUsdtTransfer(balance:bigint):bigint {
  if (balance < BigInt(0)) throw new Error('USDT 잔액이 올바르지 않습니다.');
  return balance * BigInt(COMPANY_USDT_MAX_PERCENT) / BigInt(100);
}

export function assertCompanyUsdtTransfer(amount:bigint,balance:bigint) {
  const maximum=maxCompanyUsdtTransfer(balance);
  if (amount<=BigInt(0)) throw new Error('0보다 큰 USDT 수량을 입력하세요.');
  if (amount>maximum) throw new Error('회사 USDT 외부 송금은 현재 지갑 잔고의 90%까지만 가능합니다.');
  return maximum;
}
