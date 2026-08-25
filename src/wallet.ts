export type EIP1193Provider = {
  request<T = unknown>(args: { method: string; params?: unknown[] }): Promise<T>;
  on?(event: string, listener: (...args: unknown[]) => void): void;
  removeListener?(event: string, listener: (...args: unknown[]) => void): void;
};

type Chain = [id: number, name: string, explorer: string, rpcs: string[], factory?: string];

export const CHAINS: Chain[] = [
  [1, "Ethereum", "https://etherscan.io", ["https://eth.drpc.org", "https://ethereum.publicnode.com"], import.meta.env.VITE_HTML_FACTORY_ADDRESS || "0xff228259deeedba7047c758cf5b798bdb0f70787"],
  [11_155_111, "Sepolia", "https://sepolia.etherscan.io", ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.drpc.org"]],
  [42_161, "Arbitrum One", "https://arbiscan.io", ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com"], import.meta.env.VITE_ARBITRUM_HTML_FACTORY_ADDRESS || "0xa8ca4d705d61d3ab438dbf0aae0b8ad147d0b45f"],
  [421_614, "Arbitrum Sepolia", "https://sepolia.arbiscan.io", ["https://sepolia-rollup.arbitrum.io/rpc", "https://arbitrum-sepolia-rpc.publicnode.com"]],
];

export function getChain(id: number) { return CHAINS.find((chain) => chain[0] === id); }

type ProviderDetail = {
  info: { uuid: string; name: string; rdns?: string };
  provider: EIP1193Provider;
};

type ProviderChoice = { id: string; name: string; provider: EIP1193Provider; rdns: string };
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
    this.selectedChainId = getChain(defaultChainId)?.[0] || CHAINS[0][0];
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
    return getChain(this.selectedChainId)!;
  }

  get rpcUrl() {
    return this.chain[3][this.rpcIndex] || this.chain[3][0];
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
    const saved = stored("dra.gd.wallet");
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
  }

  async switchChain(chainId: number) {
    const chain = getChain(chainId);
    if (!chain) throw new Error("Unsupported network.");
    this.selectedChainId = chainId;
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
        params: [{ chainId: hexId, chainName: chain[1], nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, rpcUrls: chain[3], blockExplorerUrls: [chain[2]] }],
      });
    }
    this.chainId = Number(BigInt(await this.provider.request<string>({ method: "eth_chainId" })));
    this.emit();
  }

  selectRpc(index: number) {
    this.rpcIndex = Math.max(0, Math.min(index, this.chain[3].length - 1));
    store(`dra.gd.rpc.${this.selectedChainId}`, String(this.rpcIndex));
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
    if (liveChain !== this.selectedChainId) throw new Error(`Change the wallet network to ${this.chain[1]}.`);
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
    store("dra.gd.wallet");
    this.emit();
  }

  private async attach(provider: EIP1193Provider, account: string, rdns: string) {
    this.detach();
    this.provider = provider;
    this.account = account;
    this.chainId = Number(BigInt(await provider.request<string>({ method: "eth_chainId" })));
    store("dra.gd.wallet", rdns);
    this.accountHandler = (accounts: unknown) => {
      this.account = Array.isArray(accounts) && typeof accounts[0] === "string" ? accounts[0] : "";
      this.emit();
    };
    this.chainHandler = (chainId: unknown) => {
      if (typeof chainId === "string") {
        this.chainId = Number(BigInt(chainId));
        if (getChain(this.chainId)) {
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
    const saved = Number(stored(`dra.gd.rpc.${this.selectedChainId}`));
    this.rpcIndex = Number.isInteger(saved) && saved >= 0 && saved < this.chain[3].length ? saved : 0;
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }
}

function stored(key: string) { try { return localStorage.getItem(key); } catch { return null; } }
function store(key: string, value?: string) { try { value === undefined ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* Storage is unavailable in sandboxed previews. */ } }
