# dra.gd — HTML on Ethereum

Use dra.gd to publish one complete HTML file as Ethereum contract bytecode.

`HTMLFactory` deploys two contracts when you publish HTML:

1. `HTML` is a contract whose runtime bytecode contains the exact HTML bytes.
2. `HTMLViewer` stores the owner, current HTML address, and version history. It provides `html()`.

The browser application does not use a backend. It shows a local preview and applies the 24,576-byte Ethereum limit. It finds browser wallets with EIP-6963. A public RPC reads data. The wallet provider sends transactions with EIP-1193.

## Deployments

Ethereum mainnet HTMLFactory: [`0xff228259deeedba7047c758cf5b798bdb0f70787`](https://etherscan.io/address/0xff228259deeedba7047c758cf5b798bdb0f70787)

Arbitrum One HTMLFactory: [`0xa8ca4d705d61d3ab438dbf0aae0b8ad147d0b45f`](https://arbiscan.io/address/0xa8ca4d705d61d3ab438dbf0aae0b8ad147d0b45f)

## Run the application

Install Node.js 20 or later. Then run these commands:

```bash
npm install
cp .env.example .env
npm run dev
```

You can open the application without a wallet or an HTMLFactory. `VITE_HTML_FACTORY_ADDRESS` sets the Ethereum factory. `VITE_ARBITRUM_HTML_FACTORY_ADDRESS` sets the Arbitrum factory. `VITE_CHAIN_ID` selects the default network. The network widget selects the network that dra.gd uses to read and publish.

Open `/factory.html` to connect MetaMask and deploy HTMLFactory. The build generates the deployment bytecode from `contracts/HTMLFactory.sol`.

The preview bar reads an HTMLViewer. Enter its address. You can share a URL such as `?address=0x…`; Ethereum is the default, so `chain` is only included for other networks.

Use [`examples/hello.html`](examples/hello.html) to test the upload procedure, or [`examples/page-generator.html`](examples/page-generator.html) to create a profile with links and wallet tips.

## Generate a viewer gateway

Open `gateway.html` in the dra.gd site. Enter an HTMLViewer address, select the default network, and optionally enter an RPC gateway. Select **Download viewer.html**.

The generator does not call the HTMLViewer. It creates a small HTML file with the address and RPC gateway in the file. Upload `viewer.html` to a domain. Rename it to `index.html` if your host requires that name. The RPC gateway must permit browser CORS requests.

When a visitor opens the file, it calls `html()` and replaces the viewer with the returned application. It does not navigate to another URL. The loaded application receives the same pathname, query parameters, and URL hash.

The returned HTML controls the domain page. Use a separate origin. Load only HTML that you trust.

## Build one HTML file

```bash
npm run build:onchain
```

This command creates `docs/onchain.html`. The file contains all HTML, CSS, and JavaScript. The command stops with an error if the file is larger than 24,576 bytes.

The build also creates `docs/index.html`, `docs/factory.html`, `docs/gateway.html`, `docs/AGENTS.md`, and `docs/deploy.mjs`. The published `deploy.mjs` is an exact copy of the module that the browser application uses.

## Publish with GitHub Pages

Run `npm run build:onchain` and commit the `docs` folder. In the GitHub repository settings, open **Pages**. Select **Deploy from a branch**, select the branch, and select `/docs` as the folder.

The build uses relative links. It works at a GitHub project URL or a custom domain.

## Test the contracts and application

```bash
npm run contract:compile
npm run contract:test
```

The test command builds the current application. It deploys the build through HTMLFactory on a temporary Hardhat network. It then compares the returned HTML and the HTML contract bytecode with the build.

## Deploy HTMLFactory

Add an RPC URL and a separate deployer private key to `.env`. Use a test wallet for Sepolia. Then run these commands:

```bash
set -a
source .env
set +a
npm run contract:deploy:sepolia
```

The command prints a `VITE_HTML_FACTORY_ADDRESS` line. Copy this line to `.env`. Restart the browser application. You can then publish HTML.

## Publish with Node.js

[`deploy.mjs`](deploy.mjs) contains the deployment logic. The browser application imports this file. You can also run the file with Node.js 20 or later.

Install the one command-line dependency in your working directory:

```bash
npm install ethers
```

Set the RPC URL, private key, and HTMLFactory address. Then send the script to Node.js with `curl`:

```bash
export RPC_URL=https://ethereum-sepolia-rpc.publicnode.com
export PRIVATE_KEY=0x...
export HTML_FACTORY_ADDRESS=0x...

curl -fsSL https://dra.gd/deploy.mjs \
  | node --input-type=module - ./index.html
```

Node.js prints each transaction hash to standard error. It prints the new HTMLViewer address to standard output.

To revise HTML, set the HTMLViewer address and run the same command:

```bash
export VIEWER_ADDRESS=0x...
curl -fsSL https://dra.gd/deploy.mjs \
  | node --input-type=module - ./index.html
```

Before the custom domain is active, use `https://metadatalabs.github.io/dragd-v2/deploy.mjs`. The command reads `DEPLOYER_PRIVATE_KEY` if `PRIVATE_KEY` is not set. Do not put a private key in the command or in the HTML file. Use a test wallet first.

Agent-readable instructions are available at `https://dra.gd/AGENTS.md` or `https://metadatalabs.github.io/dragd-v2/AGENTS.md`.

## Read and revise HTML

Call `html()` on an `HTMLViewer` contract with an Ethereum RPC.

To revise HTML, first call `deployHTML(bytes)` on HTMLFactory. Then the HTMLViewer owner calls `setHTML(newHTMLAddress)`. Each HTMLViewer provides its version history through `html(version)`. The design does not use a shared registry or a canonical singleton.

After publication, dra.gd stores each HTMLViewer address and chain ID in browser local storage. A reload restores pages from all supported chains in **My pages**. Each `(chain ID, address)` pair is independent. Select **Revisions** to view a page's past versions. Select **Update** to use that HTMLViewer and its network as the revision target. Select **Clear** to create a new page.

A revision requires two wallet confirmations. The first confirmation deploys the new HTML contract. The second confirmation updates HTMLViewer. The local history stays on the device. It does not contain keys or private data.

## Limits and safety

- The HTML file must contain at least one byte.
- The HTML file must not be larger than 24,576 UTF-8 bytes.
- Put all required assets in the HTML file. The protocol does not store external assets.
- A larger file has a higher deployment cost.
- The contracts are a prototype. Audit the contracts before you use them on Ethereum mainnet.

## Design references

The wallet and RPC design uses ideas from [zFi](https://github.com/z-fi/zFi/tree/main/dapp). The version design uses ideas from [html-registry](https://github.com/ndavd/html-registry). Each HTMLViewer stores its versions. The design does not use a singleton registry.
