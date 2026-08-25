const MAX_HTML_BYTES = 24_576;
const DEPLOY_SELECTOR = "00774360";
const HTML_SELECTOR = "3730bff5";
const SET_HTML_SELECTOR = "72653d44";
const VIEWER_CREATED_TOPIC = "0x638a6b722ca6549d4a3db5a5664fd212aae00a5bcf3933bb298a96288b4f9323";
const HTML_CREATED_TOPIC = "0xc1619a678095eeca166a03aca9d5e422c41c87b2e31ecc655f0315a1af57d768";

export async function publishHTML({ html, factory, viewer = "", transact, onStatus = () => {} }) {
  const size = new TextEncoder().encode(html).length;
  if (!size) throw new Error("The HTML file is empty.");
  if (size > MAX_HTML_BYTES) throw new Error(`Remove ${size - MAX_HTML_BYTES} bytes from the HTML file.`);
  if (viewer) {
    onStatus("Deploy the HTML contract.");
    const receipt = await transact({ to: factory, data: encodeBytes(HTML_SELECTOR, html) });
    const htmlAddress = parseEventAddress(receipt.logs, factory, HTML_CREATED_TOPIC, 1, "HTMLCreated");
    onStatus("Update the HTMLViewer contract.");
    await transact({ to: viewer, data: `0x${SET_HTML_SELECTOR}${htmlAddress.slice(2).padStart(64, "0")}` });
    return { viewer };
  }

  onStatus("Deploy HTML and HTMLViewer.");
  const receipt = await transact({ to: factory, data: encodeBytes(DEPLOY_SELECTOR, html) });
  return { viewer: parseEventAddress(receipt.logs, factory, VIEWER_CREATED_TOPIC, 2, "HTMLViewerCreated") };
}

export function encodeBytes(selector, source) {
  const bytes = new TextEncoder().encode(source);
  const body = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `0x${selector}${word(32)}${word(bytes.length)}${body}${"0".repeat((64 - body.length % 64) % 64)}`;
}

function parseEventAddress(logs, emitter, topic, index, name) {
  const log = logs.find((item) => item.address.toLowerCase() === emitter.toLowerCase() && item.topics[0]?.toLowerCase() === topic);
  if (!log?.topics[index]) throw new Error(`The ${name} event is missing.`);
  return `0x${log.topics[index].slice(-40)}`;
}

function word(value) { return BigInt(value).toString(16).padStart(64, "0"); }
/* CLI_START */
const isCommand = typeof process !== "undefined" && process.argv[1] && (
  process.argv[1] === "-" || decodeURI(new URL(import.meta.url).pathname).endsWith(`/${process.argv[1].replace(/^\.\//, "")}`)
);

if (isCommand) {
  try {
    const path = process.argv[2];
    if (!path) throw new Error("Set the HTML file path as the first argument.");
    const { readFile } = await import("node:fs/promises");
    const { ethers } = await import("ethers");
    const rpc = process.env.RPC_URL;
    const key = process.env.PRIVATE_KEY || process.env.DEPLOYER_PRIVATE_KEY;
    const factory = process.env.HTML_FACTORY_ADDRESS;
    if (!rpc) throw new Error("Set RPC_URL.");
    if (!key) throw new Error("Set PRIVATE_KEY.");
    if (!factory) throw new Error("Set HTML_FACTORY_ADDRESS.");

    const html = await readFile(path, "utf8");
    const provider = new ethers.JsonRpcProvider(rpc);
    const wallet = new ethers.Wallet(key, provider);
    const result = await publishHTML({
      html,
      factory,
      viewer: process.env.VIEWER_ADDRESS || "",
      onStatus: (message) => console.error(message),
      transact: async (transaction) => {
        const sent = await wallet.sendTransaction(transaction);
        console.error(`Transaction: ${sent.hash}`);
        const receipt = await sent.wait();
        if (!receipt || receipt.status !== 1) throw new Error("The transaction failed.");
        return receipt;
      },
    });
    console.log(result.viewer);
  } catch (error) {
    console.error(error?.shortMessage || error?.message || "The deployment failed.");
    process.exitCode = 1;
  }
}
/* CLI_END */
