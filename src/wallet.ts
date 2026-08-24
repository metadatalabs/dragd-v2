export type EIP1193Provider = {
  request<T = unknown>(args: { method: string; params?: unknown[] }): Promise<T>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
};

export type Chain = {
  id: number;
  name: string;
  currency: string;
  explorer: string;
  rpcs: string[];
};

export const CHAINS: Chain[] = [
  { id: 1, name: "Ethereum", currency: "ETH", explorer: "https://etherscan.io", rpcs: ["https://eth.drpc.org", "https://ethereum.publicnode.com"] },
  { id: 11_155_111, name: "Sepolia", currency: "ETH", explorer: "https://sepolia.etherscan.io", rpcs: ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.drpc.org"] },
  { id: 42_161, name: "Arbitrum One", currency: "ETH", explorer: "https://arbiscan.io", rpcs: ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com"] },
  { id: 421_614, name: "Arbitrum Sepolia", currency: "ETH", explorer: "https://sepolia.arbiscan.io", rpcs: ["https://sepolia-rollup.arbitrum.io/rpc", "https://arbitrum-sepolia-rpc.publicnode.com"] },
];

type ProviderDetail = {
  info: { uuid: string; name: string; rdns?: string };
  provider: EIP1193Provider;
};

export type ProviderChoice = { id: string; name: string; provider: EIP1193Provider; rdns: string };
type Listener = () => void;

export class WalletController {
  account = "";
  chainId = 0;
  selectedChainId: number;
  rpcIndex = 0;
  provider?: EIP1193Provider;

  private announced = new Map<string, ProviderDetail>();
  private listeners = new Set<Listener>();
  private accountHandler?: (...args: unknown[]) => void;
  private chainHandler?: (...args: unknown[]) => void;

  constructor(defaultChainId: number) {
    this.selectedChainId = CHAINS.some((chain) => chain.id === defaultChainId) ? defaultChainId : CHAINS[0].id;
    this.loadRpcIndex();
    window.addEventListener("eip6963:announceProvider", ((event: CustomEvent<ProviderDetail>) => {
      const detail = event.detail;
      if (detail?.info?.uuid && detail.provider) {
        this.announced.set(detail.info.uuid, detail);
        this.emit();
      }
    }) as EventListener);
    this.discover();
  }

  get chain() {
    return CHAINS.find((chain) => chain.id === this.selectedChainId)!;
  }

  get rpcUrl() {
    return this.chain.rpcs[this.rpcIndex] || this.chain.rpcs[0];
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  discover() {
    window.dispatchEvent(new Event("eip6963:requestProvider"));
  }

  providers(): ProviderChoice[] {
    const choices: ProviderChoice[] = [];
    const seen = new Set<EIP1193Provider>();
    for (const [uuid, detail] of this.announced) {
      if (seen.has(detail.provider)) continue;
      seen.add(detail.provider);
      choices.push({ id: uuid, name: detail.info.name || "Browser wallet", provider: detail.provider, rdns: detail.info.rdns || detail.info.name || uuid });
    }
    if (window.ethereum && !seen.has(window.ethereum)) {
      choices.push({ id: "injected", name: "Browser wallet", provider: window.ethereum, rdns: "injected" });
    }
    return choices;
  }

  async restore() {
    await new Promise((resolve) => setTimeout(resolve, 180));
    const saved = localStorage.getItem("dra.gd.wallet");
    const choice = this.providers().find((item) => item.rdns === saved) || this.providers()[0];
    if (!choice) return;
    const accounts = await choice.provider.request<string[]>({ method: "eth_accounts" }).catch(() => []);
    if (accounts[0]) await this.attach(choice.provider, accounts[0], choice.rdns);
  }

  async connect(id: string) {
    this.discover();
    const choice = this.providers().find((item) => item.id === id);
    if (!choice) throw new Error("The wallet provider is not available.");
    const accounts = await choice.provider.request<string[]>({ method: "eth_requestAccounts" });
    if (!accounts[0]) throw new Error("Select a wallet account.");
    await this.attach(choice.provider, accounts[0], choice.rdns);
    if (this.chainId !== this.selectedChainId) await this.switchChain(this.selectedChainId);
    return this.account;
  }

  async switchChain(chainId: number) {
    const chain = CHAINS.find((item) => item.id === chainId);
    if (!chain) throw new Error("This network is not supported.");
    this.selectedChainId = chainId;
    this.rpcIndex = 0;
    this.loadRpcIndex();
    this.emit();
    if (!this.provider) return;

    const hexId = `0x${chainId.toString(16)}`;
    try {
      await this.provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexId }] });
    } catch (error) {
      const code = Number((error as { code?: number }).code);
      if (code !== 4902) throw error;
      await this.provider.request({
        method: "wallet_addEthereumChain",
        params: [{ chainId: hexId, chainName: chain.name, nativeCurrency: { name: chain.currency, symbol: chain.currency, decimals: 18 }, rpcUrls: chain.rpcs, blockExplorerUrls: [chain.explorer] }],
      });
    }
    this.chainId = Number(BigInt(await this.provider.request<string>({ method: "eth_chainId" })));
    this.emit();
  }

  selectRpc(index: number) {
    this.rpcIndex = Math.max(0, Math.min(index, this.chain.rpcs.length - 1));
    localStorage.setItem(`dra.gd.rpc.${this.selectedChainId}`, String(this.rpcIndex));
    this.emit();
  }

  async read<T = unknown>(method: string, params: unknown[] = []): Promise<T> {
    return this.readAt(this.rpcUrl, method, params);
  }

  async readAt<T = unknown>(url: string, method: string, params: unknown[] = []): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
        signal: controller.signal,
      });
      const body = await response.json();
      if (!response.ok || body.error) throw new Error(body.error?.message || `The RPC returned status ${response.status}.`);
      return body.result as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async send(transaction: { to: string; data: string; value?: string }) {
    if (!this.provider || !this.account) throw new Error("Connect a wallet.");
    const liveChain = Number(BigInt(await this.provider.request<string>({ method: "eth_chainId" })));
    if (liveChain !== this.selectedChainId) throw new Error(`Change the wallet network to ${this.chain.name}.`);
    const accounts = await this.provider.request<string[]>({ method: "eth_accounts" });
    if (accounts[0]?.toLowerCase() !== this.account.toLowerCase()) throw new Error("The wallet account changed.");
    return this.provider.request<string>({ method: "eth_sendTransaction", params: [{ from: this.account, ...transaction }] });
  }

  async waitForReceipt(hash: string) {
    const deadline = Date.now() + 10 * 60_000;
    while (Date.now() < deadline) {
      let receipt: Record<string, unknown> | null = null;
      try { receipt = await this.read<Record<string, unknown> | null>("eth_getTransactionReceipt", [hash]); }
      catch { receipt = await this.provider?.request<Record<string, unknown> | null>({ method: "eth_getTransactionReceipt", params: [hash] }) || null; }
      if (receipt) {
        if (receipt.status !== "0x1") throw new Error("The transaction failed.");
        return receipt;
      }
      await new Promise((resolve) => setTimeout(resolve, 1_800));
    }
    throw new Error("The transaction was not confirmed in 10 minutes.");
  }

  disconnect() {
    this.detach();
    this.provider = undefined;
    this.account = "";
    this.chainId = 0;
    localStorage.removeItem("dra.gd.wallet");
    this.emit();
  }

  private async attach(provider: EIP1193Provider, account: string, rdns: string) {
    this.detach();
    this.provider = provider;
    this.account = account;
    this.chainId = Number(BigInt(await provider.request<string>({ method: "eth_chainId" })));
    localStorage.setItem("dra.gd.wallet", rdns);
    this.accountHandler = (accounts: unknown) => {
      this.account = Array.isArray(accounts) && typeof accounts[0] === "string" ? accounts[0] : "";
      this.emit();
    };
    this.chainHandler = (chainId: unknown) => {
      if (typeof chainId === "string") {
        this.chainId = Number(BigInt(chainId));
        if (CHAINS.some((chain) => chain.id === this.chainId)) {
          this.selectedChainId = this.chainId;
          this.loadRpcIndex();
        }
      }
      this.emit();
    };
    provider.on?.("accountsChanged", this.accountHandler);
    provider.on?.("chainChanged", this.chainHandler);
    this.emit();
  }

  private detach() {
    if (this.provider && this.accountHandler) this.provider.removeListener?.("accountsChanged", this.accountHandler);
    if (this.provider && this.chainHandler) this.provider.removeListener?.("chainChanged", this.chainHandler);
    this.accountHandler = undefined;
    this.chainHandler = undefined;
  }

  private loadRpcIndex() {
    const saved = Number(localStorage.getItem(`dra.gd.rpc.${this.selectedChainId}`));
    this.rpcIndex = Number.isInteger(saved) && saved >= 0 && saved < this.chain.rpcs.length ? saved : 0;
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}
