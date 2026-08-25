import { CHAINS, getChain, WalletController } from "./wallet";
import { publishHTML } from "../deploy.mjs";

const MAX_HTML_BYTES = 24_576;
const DEFAULT_CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 11_155_111);
const HTML_SELECTOR = "0x33c34ac3";
const VERSION_SELECTOR = "0x54fd4d50";
const VERSION_HTML_SELECTOR = "0x814b8801";
const wallet = new WalletController(DEFAULT_CHAIN_ID);

type Receipt = { logs: { address: string; topics: string[]; data: string }[] };
type SavedViewer = [string, number];

const fileInput = required<HTMLInputElement>("file-input");
const htmlInput = required<HTMLTextAreaElement>("html-input");
const dropzone = required<HTMLElement>("dropzone");
const byteCount = required<HTMLElement>("byte-count");
const meterFill = required<HTMLElement>("meter-fill");
const preview = required<HTMLIFrameElement>("preview");
const emptyPreview = required<HTMLElement>("empty-preview");
const previewState = required<HTMLElement>("preview-state");
const viewerInput = required<HTMLInputElement>("viewer-input");
const openViewer = required<HTMLAnchorElement>("open-viewer");
const walletButton = required<HTMLButtonElement>("wallet-button");
const walletPanel = required<HTMLElement>("wallet-panel");
const walletAccount = required<HTMLElement>("wallet-account");
const chainSelect = required<HTMLSelectElement>("chain-select");
const rpcSelect = required<HTMLSelectElement>("rpc-select");
const rpcState = required<HTMLElement>("rpc-state");
const providerList = required<HTMLElement>("provider-list");
const disconnectButton = required<HTMLButtonElement>("disconnect-button");
const networkLabel = required<HTMLElement>("network-label");
const viewerList = required<HTMLElement>("viewer-list");
const deployButton = required<HTMLButtonElement>("deploy-button");
const deployLabel = required<HTMLElement>("deploy-label");
const status = required<HTMLElement>("status");

chainSelect.innerHTML = CHAINS.map((chain) => `<option value="${chain[0]}">${chain[1]}</option>`).join("");

let html = "";
let busy = false;
let rpcTest = 0;
let viewerRun = 0;
let viewers = restoreViewers();
let target: SavedViewer = ["", 0];
renderSites();

fileInput.addEventListener("change", () => { const file = fileInput.files?.[0]; if (file) void loadFile(file); });
htmlInput.addEventListener("input", () => setHTML(htmlInput.value));
for (const name of ["dragenter", "dragover"]) dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.add("is-dragging"); });
for (const name of ["dragleave", "drop"]) dropzone.addEventListener(name, (event) => { event.preventDefault(); dropzone.classList.remove("is-dragging"); });
dropzone.addEventListener("drop", (event) => { const file = event.dataTransfer?.files[0]; if (file) void loadFile(file); });
viewerInput.addEventListener("input", () => {
  const address = viewerInput.value.trim();
  if (validAddress(address)) void loadViewer(address); else viewerRun++;
});
viewerList.addEventListener("click", (event) => void pageAction(event));

walletButton.addEventListener("click", () => { walletPanel.hidden = !walletPanel.hidden; if (!walletPanel.hidden) { wallet.discover(); renderWalletPanel(); } });
required<HTMLButtonElement>("wallet-close").addEventListener("click", () => { walletPanel.hidden = true; });
disconnectButton.addEventListener("click", () => wallet.disconnect());
deployButton.addEventListener("click", () => void deploy());
chainSelect.addEventListener("change", async () => {
  try { await wallet.switchChain(Number(chainSelect.value)); void testRpc(); }
  catch (error) { setError(readError(error, "Cannot change the network.")); renderWallet(); }
});
rpcSelect.addEventListener("change", () => { wallet.selectRpc(Number(rpcSelect.value)); void testRpc(); });
document.addEventListener("pointerdown", (event) => {
  if (!walletPanel.hidden && !walletPanel.contains(event.target as Node) && !walletButton.contains(event.target as Node)) walletPanel.hidden = true;
});
wallet.subscribe(() => { renderWallet(); if (!walletPanel.hidden) renderWalletPanel(); });
void wallet.restore().then(() => { renderWallet(); void testRpc(); });

const initialParams = new URLSearchParams(location.search);
const initialViewer = initialParams.get("address");
if (initialViewer) {
  void loadViewer(initialViewer, Number(initialParams.get("chain")) || 1, Number(initialParams.get("version")) || 0);
}

async function loadFile(file: File) {
  clearStatus();
  if (!file.name.toLowerCase().endsWith(".html") && file.type !== "text/html") return setError("Select an HTML file.");
  htmlInput.value = await file.text();
  setHTML(htmlInput.value);
}

function setHTML(contents: string) {
  openViewer.hidden = true;
  const size = new TextEncoder().encode(contents).length;
  meterFill.style.width = `${Math.min(size / MAX_HTML_BYTES * 100, 100)}%`;
  meterFill.classList.toggle("over-limit", size > MAX_HTML_BYTES);
  byteCount.textContent = `${size.toLocaleString()} / ${MAX_HTML_BYTES.toLocaleString()} B`;
  if (!size || size > MAX_HTML_BYTES) {
    html = "";
    preview.hidden = true;
    emptyPreview.hidden = false;
    previewState.textContent = size ? "HTML not accepted" : "No preview";
    if (size) setError(`Remove ${(size - MAX_HTML_BYTES).toLocaleString()} bytes.`); else clearStatus();
  } else {
    html = contents;
    showHTML(contents, "Ready");
  }
  renderDeployButton();
}

async function loadViewer(value: string, chainHint = 0, version = 0) {
  openViewer.hidden = true;
  const address = value.trim();
  if (!validAddress(address)) {
    previewState.textContent = "Address is not valid";
    return;
  }
  const run = ++viewerRun;
  if (!Number.isSafeInteger(version) || version < 1) version = 0;
  viewerInput.value = address;
  previewState.textContent = `Read ${version ? `revision ${version}` : "html()"}…`;
  const chains = [...CHAINS].sort((a, b) => rank(a[0], chainHint) - rank(b[0], chainHint));
  for (const chain of chains) {
    if (run !== viewerRun) return;
    try {
      const data = version ? VERSION_HTML_SELECTOR + BigInt(version).toString(16).padStart(64, "0") : HTML_SELECTOR;
      const source = decodeString(await readSite(address, chain[0], data));
      if (run !== viewerRun) return;
      if (!source) throw new Error("The html() result is empty.");
      const linkVersion = version && BigInt(await readSite(address, chain[0], VERSION_SELECTOR)) !== BigInt(version) ? version : 0;
      showHTML(source, `${chain[1]}${version ? ` · v${version}` : ""}`);
      openViewer.href = runnerURL(address, chain[0], linkVersion);
      openViewer.hidden = false;
      history.replaceState(null, "", viewURL(address, chain[0], linkVersion));
      return;
    } catch { /* Try the next chain. */ }
  }
  if (run !== viewerRun) return;
  previewState.textContent = `Cannot read ${version ? "revision" : "html()"}`;
}

async function connectProvider(id: string) {
  try {
    clearStatus();
    rpcState.textContent = "Approve the wallet connection.";
    await wallet.connect(id);
    walletPanel.hidden = true;
  } catch (error) { rpcState.textContent = readError(error, "Cannot connect the wallet."); }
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
    const chainId = target[1] || wallet.selectedChainId;
    const factory = getChain(chainId)?.[4] || "";
    if (!validAddress(factory)) throw new Error(`${chainName(chainId)} has no HTMLFactory.`);
    if (wallet.chainId !== chainId) await wallet.switchChain(chainId);
    if (await wallet.read<string>("eth_getCode", [factory, "latest"]) === "0x") throw new Error(`${chainName(chainId)} has no HTMLFactory code.`);
    clearStatus();
    const selected = target[0];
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
    void loadViewer(viewerAddress, chainId);
  } catch (error) { setError(readError(error, "The deployment failed.")); }
  finally { busy = false; renderDeployButton(); }
}

function renderWallet() {
  const label = wallet.account ? `${wallet.account.slice(0, 6)}…${wallet.account.slice(-4)}` : "Connect";
  walletButton.querySelector("span")!.textContent = label;
  walletButton.classList.toggle("connected", Boolean(wallet.account));
  networkLabel.textContent = `${target[0] ? `Revise ${short(target[0])}` : "New HTML"} · ${chainName(target[1] || wallet.selectedChainId)}`;
  renderDeployButton();
}

function renderWalletPanel() {
  chainSelect.value = String(wallet.selectedChainId);
  rpcSelect.innerHTML = wallet.chain[3].map((url, index) => `<option value="${index}">${new URL(url).hostname}</option>`).join("");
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
    button.className = "spread";
    button.innerHTML = `<span></span><b>→</b>`;
    button.querySelector("span")!.textContent = provider.name;
    button.addEventListener("click", () => void connectProvider(provider.id));
    providerList.append(button);
  }
}

function renderDeployButton() {
  const chain = target[1] || wallet.selectedChainId;
  deployButton.disabled = !html || busy;
  deployLabel.textContent = busy ? "Wait…" : !html ? "Publish" : !wallet.account ? "Connect wallet" : wallet.chainId !== chain ? `Change to ${chainName(chain)}` : target[0] ? "Revise HTML" : "Publish HTML";
}

function restoreViewers(): SavedViewer[] { try { return JSON.parse(localStorage.getItem("dra.gd.viewers") || "[]"); } catch { return []; } }
function renderSites() {
  viewerList.innerHTML = viewers.length ? viewers.map(([address, chain]) => `<div class="page${isTarget(address, chain) ? " selected" : ""}" data-v="${address}" data-chain="${chain}"><span>${short(address)} · ${chainName(chain)}</span><a href="${runnerURL(address, chain)}">link</a><button name="history">Revisions</button><button name="target">${isTarget(address, chain) ? "Clear" : "Update"}</button><div class="revisions" hidden>Loading…</div></div>`).join("") : `<p class="empty-pages">No saved pages.</p>`;
}
function saveViewer(address: string, chain = wallet.selectedChainId) {
  viewers = [[address, chain], ...viewers.filter(([viewer, savedChain]) => viewer.toLowerCase() !== address.toLowerCase() || savedChain !== chain)];
  try { localStorage.setItem("dra.gd.viewers", JSON.stringify(viewers)); } catch { /* Storage is unavailable in sandboxed previews. */ }
  renderSites();
}

async function pageAction(event: Event) {
  const clicked = event.target as Element, row = clicked.closest<HTMLElement>("[data-v]");
  if (!row || clicked.closest("a")) return;
  const address = row.dataset.v!;
  const chain = Number(row.dataset.chain);
  const revision = clicked.closest<HTMLElement>("[data-n]");
  if (revision) { location.href = viewURL(address, chain, Number(revision.dataset.n)); return; }
  const button = clicked.closest<HTMLButtonElement>("button");
  if (!button) { if (!clicked.closest(".revisions")) location.href = viewURL(address, chain); return; }
  if (button.name === "target") {
    target = isTarget(address, chain) ? ["", 0] : [address, chain];
    renderSites(); renderWallet();
    if (target[0]) {
      try { await wallet.switchChain(chain); }
      catch (error) { setError(readError(error, "Cannot change the network.")); }
    }
    return;
  }
  const box = row.querySelector<HTMLElement>(".revisions")!;
  box.hidden = !box.hidden;
  if (!box.hidden && !box.children.length) await renderRevisions(box, address, chain);
}

async function renderRevisions(box: HTMLElement, address: string, chain: number) {
  try {
    const count = Number(BigInt(await readSite(address, chain, VERSION_SELECTOR)));
    box.innerHTML = Array.from({ length: count }, (_, index) => { const version = count - index; return `<div data-n="${version}">v${version}${index ? "" : " · latest"}<a href="${runnerURL(address, chain, version)}">permalink</a></div>`; }).join("");
  } catch { box.textContent = "Cannot read revisions."; }
}

async function readSite(address: string, chainId: number, data: string) {
  const chain = getChain(chainId);
  if (!chain) throw new Error("Unsupported network.");
  const urls = chain[0] === wallet.selectedChainId ? [wallet.rpcUrl, ...chain[3]] : chain[3];
  for (const url of [...new Set(urls)]) {
    try { return await wallet.readAt<string>(url, "eth_call", [{ to: address, data }, "latest"]); } catch { /* Try another RPC. */ }
  }
  throw new Error("The RPC cannot read this page.");
}

function showHTML(source: string, label: string) {
  preview.srcdoc = source; preview.hidden = false; emptyPreview.hidden = true;
  previewState.textContent = label;
}

function rank(chainId: number, hint: number) { return chainId === hint ? 0 : chainId === wallet.selectedChainId ? 1 : 2; }
function decodeString(data: string) {
  if (!/^0x[0-9a-f]*$/i.test(data) || data.length < 130) throw new Error("The ABI response is invalid.");
  const hex = data.slice(2);
  const offset = Number(BigInt(`0x${hex.slice(0, 64)}`)) * 2;
  const length = Number(BigInt(`0x${hex.slice(offset, offset + 64)}`));
  if (!Number.isSafeInteger(length) || length > 1_000_000 || hex.length < offset + 64 + length * 2) throw new Error("The HTML length is invalid.");
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) bytes[i] = parseInt(hex.slice(offset + 64 + i * 2, offset + 66 + i * 2), 16);
  return new TextDecoder().decode(bytes);
}
function short(address: string) { return `${address.slice(0, 6)}…${address.slice(-4)}`; }
function validAddress(value: string) { return /^0x[0-9a-f]{40}$/i.test(value) && !/^0x0{40}$/i.test(value); }
function isTarget(address: string, chain: number) { return target[0] === address && target[1] === chain; }
function viewURL(address: string, chain: number, version = 0) {
  return location.pathname + query(address, chain, version);
}
function runnerURL(address: string, chain: number, version = 0) {
  return new URL("run/", location.href).href + query(address, chain, version);
}
function query(address: string, chain: number, version: number) {
  return `?address=${address}${chain === 1 ? "" : `&chain=${chain}`}${version ? `&version=${version}` : ""}`;
}
function chainName(id: number) { return getChain(id)?.[1] || `chain ${id}`; }
function clearStatus() { status.textContent = ""; status.classList.remove("error"); }
function setError(message: string) { status.textContent = message; status.classList.add("error"); }
function readError(error: unknown, fallback: string) {
  const item = error as { shortMessage?: string; message?: string };
  return item?.shortMessage || item?.message || fallback;
}
function required<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element: ${id}`);
  return element as T;
}
