import { FetchRequest, JsonRpcProvider } from "ethers";
import { getBscDepositRpcUrls } from "./chain-config";

export type DepositProvider = Pick<JsonRpcProvider, "getNetwork" | "getBlockNumber" | "getBlock" | "getLogs">;
type RpcProvider = DepositProvider & Pick<JsonRpcProvider, "send" | "destroy">;
type ProviderFactory = (url: string) => RpcProvider;

export class BscDepositRpcError extends Error {
  readonly statusCode = 503;
  constructor(method: string) {
    // Never include ethers errors: their messages can contain authenticated URLs.
    super(`BSC deposit RPC unavailable for ${method}. No unread blocks were skipped; retry the sync.`);
    this.name = "BscDepositRpcError";
  }
}

export class BscDepositRangeLimitError extends Error {
  constructor(public readonly maxBlocks: number) {
    super(`The deposit RPC requires ranges of at most ${maxBlocks} blocks.`);
    this.name = "BscDepositRangeLimitError";
  }
}

function createProvider(url: string): RpcProvider {
  const request = new FetchRequest(url);
  request.timeout = 3_000;
  return new JsonRpcProvider(request, 56, {
    staticNetwork: true,
    batchMaxCount: 1,
    cacheTimeout: -1,
  });
}

// Read-only failover: validate the actual chain ID before trusting every endpoint.
// Once an endpoint fails (including getLogs limits), do not select it again in
// this run. The next scheduled run can retry it after the provider recovers.
export class BscDepositRpc implements DepositProvider {
  private active = 0;
  private readonly providers = new Map<number, RpcProvider>();
  private readonly verified = new Set<number>();

  constructor(
    private readonly urls = getBscDepositRpcUrls(),
    private readonly factory: ProviderFactory = createProvider,
    private readonly allowRangeReduction = false,
  ) {}

  private async read<T>(method: string, run: (provider: RpcProvider) => Promise<T>): Promise<T> {
    while (this.active < this.urls.length) {
      const index = this.active;
      try {
        let provider = this.providers.get(index);
        if (!provider) {
          provider = this.factory(this.urls[index]);
          this.providers.set(index, provider);
        }
        if (!this.verified.has(index)) {
          const chainId = await provider.send("eth_chainId", []);
          if (BigInt(chainId) !== BigInt(56)) throw new Error("Wrong chain");
          this.verified.add(index);
        }
        return await run(provider);
      } catch (error) {
        if (error instanceof BscDepositRangeLimitError) throw error;
        // Deliberately log neither the URL nor the upstream exception.
        console.warn(`BSC deposit RPC endpoint ${index + 1} failed at ${method}; trying the next endpoint.`);
        this.active += 1;
      }
    }
    throw new BscDepositRpcError(method);
  }

  getNetwork() {
    return this.read("eth_chainId", (provider) => provider.getNetwork());
  }
  getBlockNumber() {
    return this.read("eth_blockNumber", (provider) => provider.getBlockNumber());
  }
  getBlock(...args: Parameters<DepositProvider["getBlock"]>) {
    return this.read("eth_getBlockByNumber", (provider) => provider.getBlock(...args));
  }
  getLogs(...args: Parameters<DepositProvider["getLogs"]>) {
    return this.read("eth_getLogs", async (provider) => {
      try {
        return await provider.getLogs(...args);
      } catch (error) {
        // Archive-capable paid/free tiers can impose a five-block window.
        // Reduce the caller's range without discarding that useful endpoint.
        const message = error instanceof Error ? error.message : "";
        const match = message.match(/(\d+)[ -]+blocks?(?:\s+range)?/i);
        const limit = match ? Number(match[1]) : 0;
        if (this.allowRangeReduction && /limit|maximum|max range/i.test(message)
          && limit >= 1 && limit <= 2_000) {
          throw new BscDepositRangeLimitError(limit);
        }
        throw error;
      }
    });
  }
  destroy() {
    for (const provider of this.providers.values()) provider.destroy();
  }
}
