import { CHAINS, WalletController } from "./wallet";
import { publishHTML } from "../deploy.mjs";
import "./styles.css";

const MAX_HTML_BYTES = 24_576;
const HTML_FACTORIES: Record<number, string> = {
  1: import.meta.env.VITE_HTML_FACTORY_ADDRESS || "0xff228259deeedba7047c758cf5b798bdb0f70787",
  42_161: import.meta.env.VITE_ARBITRUM_HTML_FACTORY_ADDRESS || "0xa8ca4d705d61d3ab438dbf0aae0b8ad147d0b45f",
};
const DEFAULT_CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 11_155_111);
const HTML_SELECTOR = "0x33c34ac3";
const VERSION_SELECTOR = "0x54fd4d50";
const VERSION_HTML_SELECTOR = "0x814b8801";
const wallet = new WalletController(DEFAULT_CHAIN_ID);

type Receipt = { logs: { address: string; topics: string[]; data: string }[] };
type SavedViewer = [string, number];

const fileInput = required<HTMLInputElement>("#file-input");
const dropzone = required<HTMLLabelElement>("#dropzone");
const fileTitle = required<HTMLElement>("#file-title");
const fileSubtitle = required<HTMLElement>("#file-subtitle");
const byteCount = required<HTMLElement>("#byte-count");
const meterFill = required<HTMLElement>("#meter-fill");
const preview = required<HTMLIFrameElement>("#preview");
const emptyPreview = required<HTMLElement>("#empty-preview");
const previewState = required<HTMLElement>("#preview-state");
const viewerForm = required<HTMLFormElement>("#viewer-form");
const viewerInput = required<HTMLInputElement>("#viewer-input");
const walletButton = required<HTMLButtonElement>("#wallet-button");
const walletPanel = required<HTMLElement>("#wallet-panel");
const walletAccount = required<HTMLElement>("#wallet-account");
const chainSelect = required<HTMLSelectElement>("#chain-select");
const rpcSelect = required<HTMLSelectElement>("#rpc-select");
const rpcState = required<HTMLElement>("#rpc-state");
const providerList = required<HTMLElement>("#provider-list");
const disconnectButton = required<HTMLButtonElement>("#disconnect-button");
const networkLabel = required<HTMLElement>("#network-label");
const viewerList = required<HTMLElement>("#viewer-list");
const deployButton = required<HTMLButtonElement>("#deploy-button");
const deployLabel = required<HTMLElement>("#deploy-label");
const status = required<HTMLElement>("#status");

chainSelect.innerHTML = CHAINS.map((chain) => `<option value="${chain.id}">${chain.name}</option>`).join("");

let html = "";
let busy = false;
let rpcTest = 0;
let viewers = restoreViewers();
let selectedViewer = "";
renderSites();

fileInput.addEventListener("change", () => { const file = fileInput.files?.[0]; if (file) void loadFile(file); });
for (const name of ["dragenter", "dragover"]) dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.add("is-dragging"); });
for (const name of ["dragleave", "drop"]) dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.remove("is-dragging"); });
dropzone.addEventListener("drop", (event) => { const file = event.dataTransfer?.files[0]; if (file) void loadFile(file); });
viewerForm.addEventListener("submit", (event) => { event.preventDefault(); void loadViewer(viewerInput.value); });
viewerList.addEventListener("click", (event) => void pageAction(event));

walletButton.addEventListener("click", () => { walletPanel.hidden = !walletPanel.hidden; if (!walletPanel.hidden) { wallet.discover(); renderWalletPanel(); } });
required<HTMLButtonElement>("#wallet-close").addEventListener("click", () => { walletPanel.hidden = true; });
disconnectButton.addEventListener("click", () => wallet.disconnect());
deployButton.addEventListener("click", () => void deploy());
chainSelect.addEventListener("change", async () => {
  try { await wallet.switchChain(Number(chainSelect.value)); void testRpc(); }
  catch (error) { setError(readError(error, "The network change failed.")); renderWallet(); }
});
rpcSelect.addEventListener("change", () => { wallet.selectRpc(Number(rpcSelect.value)); void testRpc(); });
document.addEventListener("pointerdown", (event) => {
  if (!walletPanel.hidden && !walletPanel.contains(event.target as Node) && !walletButton.contains(event.target as Node)) walletPanel.hidden = true;
});
wallet.subscribe(() => { renderWallet(); if (!walletPanel.hidden) renderWalletPanel(); });
void wallet.restore().then(() => { renderWallet(); void testRpc(); });

const initialParams = new URLSearchParams(location.search);
const initialViewer = initialParams.get("viewer");
if (initialViewer) {
  viewerInput.value = initialViewer;
  void loadViewer(initialViewer, Number(initialParams.get("chain")) || 0);
}

async function loadFile(file: File) {
  clearStatus();
  if (!file.name.toLowerCase().endsWith(".html") && file.type !== "text/html") return setError("Select an HTML file.");
  const contents = await file.text();
  const size = new TextEncoder().encode(contents).length;
  meterFill.style.width = `${Math.min(size / MAX_HTML_BYTES * 100, 100)}%`;
  meterFill.classList.toggle("over-limit", size > MAX_HTML_BYTES);
  byteCount.textContent = `${size.toLocaleString()} / ${MAX_HTML_BYTES.toLocaleString()} B`;
  fileTitle.textContent = file.name;
  fileSubtitle.textContent = size > MAX_HTML_BYTES ? "The file is too large" : "The file is ready";
  if (!size || size > MAX_HTML_BYTES) {
    html = "";
    preview.hidden = true;
    emptyPreview.hidden = false;
    previewState.innerHTML = "<i></i> File not accepted";
    setError(!size ? "The file is empty." : `Remove ${(size - MAX_HTML_BYTES).toLocaleString()} bytes.`);
  } else {
    html = contents;
    showHTML(contents, "Ready");
  }
  renderDeployButton();
}

async function loadViewer(value: string, chainHint = 0) {
  const address = value.trim();
  if (!validAddress(address)) {
    previewState.innerHTML = "<i></i> Address is not valid";
    return;
  }
  viewerInput.value = address;
  previewState.innerHTML = "<i></i> Read html()…";
  const chains = [...CHAINS].sort((a, b) => rank(a.id, chainHint) - rank(b.id, chainHint));
  for (const chain of chains) {
    try {
      const source = decodeString(await readSite(address, chain.id, HTML_SELECTOR));
      if (!source) throw new Error("The html() result is empty.");
      showHTML(source, chain.name);
      const params = new URLSearchParams(location.search);
      params.set("viewer", address); params.set("chain", String(chain.id));
      history.replaceState(null, "", `${location.pathname}?${params}${location.hash}`);
      return;
    } catch { /* Try the next chain. */ }
  }
  previewState.innerHTML = "<i></i> Cannot read html()";
}

async function connectProvider(id: string) {
  try {
    clearStatus();
    rpcState.textContent = "Approve the wallet connection.";
    await wallet.connect(id);
    walletPanel.hidden = true;
  } catch (error) { rpcState.textContent = readError(error, "The wallet connection failed."); }
}

async function testRpc() {
  const test = ++rpcTest;
  rpcState.textContent = "Check the RPC.";
  try {
    const chainId = Number(BigInt(await wallet.read<string>("eth_chainId")));
    if (test !== rpcTest) return;
    rpcState.textContent = chainId === wallet.selectedChainId ? "The RPC is available. The wallet sends transactions." : "The RPC uses a different network.";
  } catch { if (test === rpcTest) rpcState.textContent = "The RPC is not available. Select another RPC."; }
}

async function deploy() {
  if (busy || !html) return;
  if (!wallet.account) { walletPanel.hidden = false; renderWalletPanel(); return; }
  busy = true;
  renderDeployButton();
  try {
    const chainId = wallet.selectedChainId;
    const factory = HTML_FACTORIES[chainId];
    if (!validAddress(factory)) throw new Error(`HTMLFactory is not configured on ${chainName(chainId)}.`);
    if (wallet.chainId !== chainId) await wallet.switchChain(chainId);
    if (await wallet.read<string>("eth_getCode", [factory, "latest"]) === "0x") throw new Error(`HTMLFactory is not deployed on ${chainName(chainId)}.`);
    clearStatus();
    const selected = selectedViewer;
    const result = await publishHTML({
      html,
      factory,
      viewer: selected,
      onStatus: (message) => { status.textContent = `${message} Approve the transaction.`; },
      transact: async (transaction) => {
        const hash = await wallet.send(transaction);
        return await wallet.waitForReceipt(hash) as unknown as Receipt;
      },
    });
    const viewerAddress = result.viewer;
    saveViewer(viewerAddress);
    status.textContent = `${selected ? "Revised" : "Published"} ${short(viewerAddress)}`;
    viewerInput.value = viewerAddress;
    void loadViewer(viewerAddress, chainId);
  } catch (error) { setError(readError(error, "The deployment failed.")); }
  finally { busy = false; renderDeployButton(); }
}

function renderWallet() {
  const label = wallet.account ? `${wallet.account.slice(0, 6)}…${wallet.account.slice(-4)}` : "Connect";
  walletButton.querySelector("span")!.textContent = label;
  walletButton.classList.toggle("connected", Boolean(wallet.account));
  networkLabel.textContent = `${selectedViewer ? `Revise ${short(selectedViewer)}` : "New HTML"} · ${chainName(wallet.selectedChainId)}`;
  renderDeployButton();
}

function renderWalletPanel() {
  chainSelect.value = String(wallet.selectedChainId);
  rpcSelect.innerHTML = wallet.chain.rpcs.map((url, index) => `<option value="${index}">${new URL(url).hostname}</option>`).join("");
  rpcSelect.value = String(wallet.rpcIndex);
  walletAccount.textContent = wallet.account ? `${wallet.account} · ${chainName(wallet.chainId)}` : "Select a wallet provider.";
  disconnectButton.hidden = !wallet.account;
  providerList.replaceChildren();
  if (wallet.account) return;
  const providers = wallet.providers();
  if (!providers.length) {
    const note = document.createElement("p");
    note.textContent = "No browser wallet was found.";
    providerList.append(note);
  }
  for (const provider of providers) {
    const button = document.createElement("button");
    button.innerHTML = `<i></i><span></span><b>→</b>`;
    button.querySelector("span")!.textContent = provider.name;
    button.addEventListener("click", () => void connectProvider(provider.id));
    providerList.append(button);
  }
}

function renderDeployButton() {
  deployButton.disabled = !html || busy;
  deployLabel.textContent = busy ? "Wait…" : !html ? "Publish" : !wallet.account ? "Connect wallet" : wallet.chainId !== wallet.selectedChainId ? `Change to ${chainName(wallet.selectedChainId)}` : selectedViewer ? "Revise HTML" : "Publish HTML";
}

function restoreViewers(): SavedViewer[] { try { return JSON.parse(localStorage.getItem("dra.gd.viewers") || "[]"); } catch { return []; } }
function renderSites() {
  viewerList.innerHTML = viewers.length ? viewers.map(([address, chain]) => `<div class="page${address === selectedViewer ? " selected" : ""}" data-v="${address}" data-chain="${chain}"><span>${short(address)} · ${chainName(chain)}</span><button name="history">Revisions</button><button name="target">${address === selectedViewer ? "Clear" : "Update"}</button><div class="revisions" hidden></div></div>`).join("") : `<p class="empty-pages">No saved pages.</p>`;
}
function saveViewer(address: string, chain = wallet.selectedChainId) {
  viewers = [[address, chain], ...viewers.filter(([viewer]) => viewer.toLowerCase() !== address.toLowerCase())];
  localStorage.setItem("dra.gd.viewers", JSON.stringify(viewers));
  selectedViewer = address;
  renderSites();
}

async function pageAction(event: Event) {
  const button = (event.target as Element).closest<HTMLButtonElement>("button");
  const row = button?.closest<HTMLElement>("[data-v]");
  if (!button || !row) return;
  const address = row.dataset.v!;
  const chain = Number(row.dataset.chain);
  if (button.name === "target") {
    selectedViewer = selectedViewer === address ? "" : address;
    renderSites(); renderWallet();
    if (selectedViewer) void loadViewer(address, chain);
    return;
  }
  const box = row.querySelector<HTMLElement>(".revisions")!;
  if (button.name === "history") {
    if (box.childElementCount) { box.hidden = !box.hidden; return; }
    box.hidden = false; box.textContent = "Read revisions…";
    try {
      const result = await readSite(address, chain, VERSION_SELECTOR);
      const count = Math.min(Number(BigInt(result)), 100);
      box.innerHTML = Array.from({ length: count }, (_, index) => `<button name="version" value="${count - index}">v${count - index}</button>`).join("");
    } catch { box.textContent = "Cannot read revisions."; }
  } else if (button.name === "version") {
    previewState.innerHTML = `<i></i> Read revision ${button.value}…`;
    try {
      const data = VERSION_HTML_SELECTOR + BigInt(button.value).toString(16).padStart(64, "0");
      showHTML(decodeString(await readSite(address, chain, data)), `${chainName(chain)} · v${button.value}`);
    } catch { previewState.innerHTML = "<i></i> Cannot read revision"; }
  }
}

async function readSite(address: string, chainId: number, data: string) {
  const chain = CHAINS.find((item) => item.id === chainId);
  if (!chain) throw new Error("The network is not supported.");
  const urls = chain.id === wallet.selectedChainId ? [wallet.rpcUrl, ...chain.rpcs] : chain.rpcs;
  for (const url of [...new Set(urls)]) {
    try { return await wallet.readAt<string>(url, "eth_call", [{ to: address, data }, "latest"]); } catch { /* Try another RPC. */ }
  }
  throw new Error("The RPC cannot read HTMLViewer.");
}

function showHTML(source: string, label: string) {
  preview.srcdoc = source; preview.hidden = false; emptyPreview.hidden = true;
  previewState.innerHTML = `<i></i> ${label}`;
}

function rank(chainId: number, hint: number) { return chainId === hint ? 0 : chainId === wallet.selectedChainId ? 1 : 2; }
function decodeString(data: string) {
  if (!/^0x[0-9a-f]*$/i.test(data) || data.length < 130) throw new Error("The ABI response is not valid.");
  const hex = data.slice(2);
  const offset = Number(BigInt(`0x${hex.slice(0, 64)}`)) * 2;
  const length = Number(BigInt(`0x${hex.slice(offset, offset + 64)}`));
  if (!Number.isSafeInteger(length) || length > 1_000_000 || hex.length < offset + 64 + length * 2) throw new Error("The HTML length is not valid.");
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) bytes[i] = parseInt(hex.slice(offset + 64 + i * 2, offset + 66 + i * 2), 16);
  return new TextDecoder().decode(bytes);
}
function short(address: string) { return `${address.slice(0, 6)}…${address.slice(-4)}`; }
function validAddress(value: string) { return /^0x[0-9a-f]{40}$/i.test(value) && !/^0x0{40}$/i.test(value); }
function chainName(id: number) { return CHAINS.find((chain) => chain.id === id)?.name || `chain ${id}`; }
function clearStatus() { status.textContent = ""; status.classList.remove("error"); }
function setError(message: string) { status.textContent = message; status.classList.add("error"); }
function readError(error: unknown, fallback: string) {
  const item = error as { shortMessage?: string; message?: string };
  return item?.shortMessage || item?.message || fallback;
}
function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`A required element is missing: ${selector}`);
  return element;
}
