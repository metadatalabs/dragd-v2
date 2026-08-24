import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { publishHTML } from "../deploy.mjs";

const { ethers } = await network.create();

describe("HTMLFactory", function () {
  async function fixture() {
    const [owner, stranger] = await ethers.getSigners();
    const factory = await ethers.deployContract("HTMLFactory");
    await factory.waitForDeployment();
    return { factory, owner, stranger };
  }

  function findEvent(contract, receipt, name) {
    const event = receipt.logs
      .map((log) => {
        try { return contract.interface.parseLog(log); } catch { return null; }
      })
      .find((log) => log?.name === name);
    assert.ok(event, `${name} event not found`);
    return event;
  }

  async function deployViewer(factory, html) {
    const receipt = await (await factory.deploy(ethers.toUtf8Bytes(html))).wait();
    const created = findEvent(factory, receipt, "HTMLViewerCreated");
    const viewer = await ethers.getContractAt("HTMLViewer", created.args.viewer);
    return { created, viewer };
  }

  async function expectCustomError(promise, contract, name, expectedArgs = []) {
    await assert.rejects(promise, (error) => {
      const parsed = contract.interface.parseError(error.data);
      assert.equal(parsed?.name, name);
      assert.deepEqual(parsed?.args.toArray() ?? [], expectedArgs);
      return true;
    });
  }

  it("stores the exact HTML bytes and assigns viewer ownership", async function () {
    const { factory, owner } = await fixture();
    const html = "<!doctype html><html><body>Hello, chain.</body></html>";

    const { created, viewer } = await deployViewer(factory, html);

    assert.equal(await viewer.owner(), owner.address);
    assert.equal(await viewer.HTML(), created.args.htmlAddress);
    assert.equal(await viewer.version(), 1n);
    assert.equal(await viewer.htmlAt(1), created.args.htmlAddress);
    assert.equal(await viewer.html(), html);
    assert.equal(await ethers.provider.getCode(created.args.htmlAddress), ethers.hexlify(ethers.toUtf8Bytes(html)));
  });

  it("deploys the built dra.gd app and returns it byte-for-byte", async function () {
    const { factory } = await fixture();
    const app = await readFile(new URL("../docs/onchain.html", import.meta.url));
    const { created, viewer } = await deployViewer(factory, app.toString("utf8"));

    assert.ok(app.length <= 24_576);
    assert.equal(await viewer.html(), app.toString("utf8"));
    assert.equal(await ethers.provider.getCode(created.args.htmlAddress), ethers.hexlify(app));
  });

  it("uses the shared deployment file", async function () {
    const { factory } = await fixture();
    const html = "<p>shared deployment</p>";
    const transact = async (transaction) => {
      const sent = await ethers.provider.getSigner().then((signer) => signer.sendTransaction(transaction));
      return sent.wait();
    };
    const result = await publishHTML({
      html,
      factory: await factory.getAddress(),
      transact,
    });

    const viewer = await ethers.getContractAt("HTMLViewer", result.viewer);
    assert.equal(await viewer.html(), html);

    await publishHTML({
      html: "<p>shared revision</p>",
      factory: await factory.getAddress(),
      viewer: result.viewer,
      transact,
    });
    assert.equal(await viewer.html(), "<p>shared revision</p>");
    assert.equal(await viewer.version(), 2n);
  });

  it("rejects empty and oversized content", async function () {
    const { factory } = await fixture();
    await expectCustomError(factory.deploy("0x"), factory, "EmptyHTML");

    const oversized = new Uint8Array(24_577).fill(0x61);
    await expectCustomError(factory.deploy(oversized), factory, "HTMLTooLarge", [24_577n]);
  });

  it("accepts content at the exact runtime-code limit", async function () {
    const { factory } = await fixture();
    const maximum = new Uint8Array(24_576).fill(0x61);
    const receipt = await (await factory.deployHTML(maximum)).wait();
    const created = findEvent(factory, receipt, "HTMLCreated");

    assert.equal((await ethers.provider.getCode(created.args.htmlAddress)).length, 2 + 24_576 * 2);
  });

  it("lets only the owner update the HTML address", async function () {
    const { factory, stranger } = await fixture();
    const { created, viewer } = await deployViewer(factory, "<p>first</p>");

    const secondReceipt = await (await factory.deployHTML(ethers.toUtf8Bytes("<p>second</p>"))).wait();
    const htmlCreated = findEvent(factory, secondReceipt, "HTMLCreated");

    await expectCustomError(viewer.connect(stranger).setHTML(htmlCreated.args.htmlAddress), viewer, "NotOwner");

    const updateReceipt = await (await viewer.setHTML(htmlCreated.args.htmlAddress)).wait();
    const updated = findEvent(viewer, updateReceipt, "HTMLUpdated");
    assert.equal(updated.args.oldHTML, created.args.htmlAddress);
    assert.equal(updated.args.newHTML, htmlCreated.args.htmlAddress);
    assert.equal(updated.args.version, 2n);
    assert.equal(await viewer.version(), 2n);
    assert.equal(await viewer["html(uint256)"](1), "<p>first</p>");
    assert.equal(await viewer["html(uint256)"](2), "<p>second</p>");
    assert.equal(await viewer.html(), "<p>second</p>");
  });

  it("serves the current HTML through ERC-5219 without immutable caching", async function () {
    const { factory } = await fixture();
    const { viewer } = await deployViewer(factory, "<p>gateway</p>");
    const response = await viewer.request([], []);

    assert.equal(response.statusCode, 200n);
    assert.equal(response.body, "<p>gateway</p>");
    assert.equal(response.headers[0].key, "Content-Type");
    assert.equal(response.headers[0].value, "text/html");
    assert.equal(response.headers[1].value, "no-cache");
    assert.equal(await viewer.resolveMode(), ethers.encodeBytes32String("5219"));
  });
});
