import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const docs = resolve(root, "docs");
let html = await readFile(resolve(docs, "index.html"), "utf8");

for (const match of [...html.matchAll(/<link rel="stylesheet" crossorigin href="([^"]+)">/g)]) {
  const css = await readFile(resolve(docs, match[1].replace(/^\//, "")), "utf8");
  html = html.replace(match[0], `<style>${css}</style>`);
}

for (const match of [...html.matchAll(/<script type="module" crossorigin src="([^"]+)"><\/script>/g)]) {
  const js = await readFile(resolve(docs, match[1].replace(/^\//, "")), "utf8");
  if (/\bimport(?:[^;]*from)?["']|\bimport\(/.test(js)) throw new Error("The onchain build has an external JavaScript chunk.");
  html = html.replace(match[0], `<script>${js}</script>`);
}

html = html.replace(/>\s+</g, "><").trim();
const bytes = Buffer.byteLength(html);
await writeFile(resolve(docs, "onchain.html"), html);
console.log(`onchain.html: ${bytes.toLocaleString()} / 24,576 bytes`);
if (bytes > 24_576) {
  console.error(`The build is ${(bytes - 24_576).toLocaleString()} bytes larger than the EIP-170 limit.`);
  process.exitCode = 1;
}
