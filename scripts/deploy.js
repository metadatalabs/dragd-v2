import { network } from "hardhat";

const { ethers, networkName } = await network.create();
const [deployer] = await ethers.getSigners();

if (!deployer) throw new Error("Set a deployer account.");

console.log("Network:", networkName);
console.log("Deployer:", deployer.address);
const factory = await ethers.deployContract("HTMLFactory");
await factory.waitForDeployment();

console.log("Transaction:", factory.deploymentTransaction()?.hash);
console.log("VITE_HTML_FACTORY_ADDRESS=" + await factory.getAddress());
