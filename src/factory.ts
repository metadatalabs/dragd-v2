import { HTML_FACTORY_BYTECODE } from "./factory-bytecode";
import "./factory.css";

type Provider = { isMetaMask?: boolean; providers?: Provider[]; request<T = unknown>(args: { method: string; params?: unknown[] }): Promise<T>; on?(event: string, listener: (...args: unknown[]) => void): void };
type Chain = { id: number; name: string; currency: string; rpc: string; explorer: string };

const chains: Chain[] = [
  { id: 1, name: "Ethereum", currency: "ETH", rpc: "https://eth.drpc.org", explorer: "https://etherscan.io" },
  { id: 11_155_111, name: "Sepolia", currency: "ETH", rpc: "https://ethereum-sepolia-rpc.publicnode.com", explorer: "https://sepolia.etherscan.io" },
  { id: 42_161, name: "Arbitrum One", currency: "ETH", rpc: "https://arb1.arbitrum.io/rpc", explorer: "https://arbiscan.io" },
  { id: 421_614, name: "Arbitrum Sepolia", currency: "ETH", rpc: "https://sepolia-rollup.arbitrum.io/rpc", explorer: "https://sepolia.arbiscan.io" },
];
const chainSelect = get<HTMLSelectElement>("chain");
const connectButton = get<HTMLButtonElement>("connect");
const deployButton = get<HTMLButtonElement>("deploy");
const status = get<HTMLOutputElement>("status");
const result = get<HTMLAnchorElement>("result");
const injected = window.ethereum as Provider | undefined;
const provider = injected?.providers?.find((item) => item.isMetaMask) || injected;
let account = "";

chainSelect.innerHTML = chains.map((chain) => `<option value="${chain.id}">${chain.name}</option>`).join("");
const defaultChain = Number(import.meta.env.VITE_CHAIN_ID || 11_155_111);
chainSelect.value = String(chains.some((chain) => chain.id === defaultChain) ? defaultChain : 11_155_111);
connectButton.addEventListener("click", () => void connect());
deployButton.addEventListener("click", () => void deploy());
chainSelect.addEventListener("change", () => { if (account) void switchChain().catch((error) => setError(message(error, "The network change failed."))); });
provider?.on?.("accountsChanged", (accounts) => setAccount(Array.isArray(accounts) ? String(accounts[0] || "") : ""));
provider?.on?.("chainChanged", (value) => {
  if (typeof value !== "string") return;
  const id = Number(BigInt(value));
  if (chains.some((chain) => chain.id === id)) {
    chainSelect.value = String(id);
    if (account) status.textContent = `${short(account)} · ${selectedChain().name}`;
  }
});
void restore();

async function restore() {
  if (!provider) return setError("MetaMask is not available.");
  const accounts = await provider.request<string[]>({ method: "eth_accounts" }).catch(() => []);
  const chainId = Number(BigInt(await provider.request<string>({ method: "eth_chainId" })));
  if (chains.some((chain) => chain.id === chainId)) chainSelect.value = String(chainId);
  setAccount(accounts[0] || "");
}

async function connect() {
  if (!provider) return setError("Install MetaMask to deploy HTMLFactory.");
  clearResult();
  try {
    const accounts = await provider.request<string[]>({ method: "eth_requestAccounts" });
    if (!accounts[0]) throw new Error("Select a MetaMask account.");
    setAccount(accounts[0]);
    await switchChain();
  } catch (error) { setError(message(error, "MetaMask did not connect.")); }
}

async function switchChain() {
  if (!provider) throw new Error("MetaMask is not available.");
  const chain = selectedChain();
  const chainId = `0x${chain.id.toString(16)}`;
  try {
    await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (error) {
    if (Number((error as { code?: number }).code) !== 4902) throw error;
    await provider.request({ method: "wallet_addEthereumChain", params: [{ chainId, chainName: chain.name, nativeCurrency: { name: chain.currency, symbol: chain.currency, decimals: 18 }, rpcUrls: [chain.rpc], blockExplorerUrls: [chain.explorer] }] });
  }
  status.className = "";
  status.textContent = `${short(account)} · ${chain.name}`;
}

async function deploy() {
  if (!provider || !account) return;
  clearResult();
  deployButton.disabled = true;
  try {
    await switchChain();
    status.textContent = "Approve the HTMLFactory deployment.";
    const hash = await provider.request<string>({ method: "eth_sendTransaction", params: [{ from: account, data: HTML_FACTORY_BYTECODE }] });
    status.textContent = `Wait for confirmation: ${short(hash)}`;
    const receipt = await waitForReceipt(hash);
    if (receipt.status !== "0x1" || !receipt.contractAddress) throw new Error("The deployment failed.");
    const url = `${selectedChain().explorer}/address/${receipt.contractAddress}`;
    status.textContent = "HTMLFactory is deployed.";
    result.href = url; result.textContent = receipt.contractAddress; result.hidden = false;
  } catch (error) { setError(message(error, "The deployment failed.")); }
  finally { deployButton.disabled = !account; }
}

async function waitForReceipt(hash: string) {
  for (let index = 0; index < 200; index++) {
    const receipt = await provider!.request<{ status: string; contractAddress?: string } | null>({ method: "eth_getTransactionReceipt", params: [hash] });
    if (receipt) return receipt;
    await new Promise((resolve) => setTimeout(resolve, 1_800));
  }
  throw new Error("The transaction was not confirmed in six minutes.");
}

function setAccount(value: string) {
  account = value;
  connectButton.textContent = account ? short(account) : "Connect MetaMask";
  deployButton.disabled = !account;
  if (account) status.textContent = `${short(account)} · ${selectedChain().name}`;
}
function selectedChain() { return chains.find((chain) => chain.id === Number(chainSelect.value)) || chains[1]; }
function short(value: string) { return `${value.slice(0, 6)}…${value.slice(-4)}`; }
function clearResult() { status.className = ""; result.hidden = true; }
function setError(value: string) { status.textContent = value; status.className = "error"; }
function message(error: unknown, fallback: string) { const item = error as { shortMessage?: string; message?: string }; return item.shortMessage || item.message || fallback; }
function get<T extends HTMLElement>(id: string) { const node = document.getElementById(id); if (!node) throw new Error(`A required element is missing: ${id}`); return node as T; }
