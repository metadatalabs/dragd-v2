import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const artifact = JSON.parse(await readFile(resolve(root, "artifacts/contracts/HTMLFactory.sol/HTMLFactory.json"), "utf8"));
if (!/^0x[0-9a-f]+$/i.test(artifact.bytecode)) throw new Error("HTMLFactory bytecode is not available.");
await writeFile(resolve(root, "src/factory-bytecode.ts"), `// Generated from contracts/HTMLFactory.sol.\nexport const HTML_FACTORY_BYTECODE = "${artifact.bytecode}" as const;\n`);
