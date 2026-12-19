import "dotenv/config";
import * as fs from "fs";
import * as path from "path";
import hre from "hardhat";
import { ethers } from "ethers";
import {
  assertExpectedChainId,
  createGuardedProvider,
  getNetworkProfile,
  privateKeyForProfile,
  validatePrivateKey,
} from "./lib/networkConfig.js";

type DeploymentEvidence = {
  network: "baseSepolia";
  chainId: 84532;
  freshDedicatedTestDeployment: true;
  contractAddress: string;
  deployerAddress: string;
  transactionHash: string;
  blockNumber: number;
  gasUsed: string;
  deployedAt: string;
  note: string;
};

/**
 * Deploys a fresh, dedicated SkLedge test contract to Base Sepolia.
 *
 * Required env:
 *   BASE_SEPOLIA_RPC_URL
 *   BASE_SEPOLIA_PRIVATE_KEY (funded with Base Sepolia test ETH)
 *
 * The RPC must report chain ID 84532 before any signature is created. This
 * script always creates a new contract; it never writes to an existing one.
 */
async function main(): Promise<void> {
  const profile = getNetworkProfile("baseSepolia");
  const privateKey = validatePrivateKey(
    privateKeyForProfile(profile),
    profile.privateKeyEnvs.join(" or ")
  );
  const provider = await createGuardedProvider(profile);
  const network = await provider.getNetwork();
  assertExpectedChainId(profile, network.chainId);

  const signer = new ethers.Wallet(privateKey, provider);
  const balance = await provider.getBalance(signer.address);
  if (balance <= 0n) {
    throw new Error(
      `Deployer ${signer.address} has no Base Sepolia test ETH. ` +
        "Fund it from a Base Sepolia faucet before deploying."
    );
  }

  console.log(`Network: ${profile.label} (chain ID ${network.chainId})`);
  console.log(`Deployer: ${signer.address}`);
  console.log(`Balance: ${ethers.formatEther(balance)} ETH`);
  console.log("Deploying a fresh, dedicated SkLedge test contract...");

  const artifact = await hre.artifacts.readArtifact("SkLedge");
  const factory = new ethers.ContractFactory(
    artifact.abi,
    artifact.bytecode,
    signer
  );
  const contract = await factory.deploy();
  const deploymentTx = contract.deploymentTransaction();
  if (!deploymentTx) {
    throw new Error("Deployment transaction was not created.");
  }

  const contractAddress = await contract.getAddress();
  console.log(`Contract: ${contractAddress}`);
  console.log(`Transaction: ${deploymentTx.hash}`);

  await contract.waitForDeployment();
  const receipt = await deploymentTx.wait();
  if (!receipt || receipt.status !== 1) {
    throw new Error("Deployment transaction failed or was not confirmed.");
  }

  const code = await provider.getCode(contractAddress);
  if (code === "0x") {
    throw new Error(`No contract code found at ${contractAddress}.`);
  }

  const evidence: DeploymentEvidence = {
    network: "baseSepolia",
    chainId: 84532,
    freshDedicatedTestDeployment: true,
    contractAddress,
    deployerAddress: signer.address,
    transactionHash: deploymentTx.hash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    deployedAt: new Date().toISOString(),
    note: "Fresh dedicated Base Sepolia test contract. Do not reuse for Base Mainnet.",
  };
  const evidencePath = path.resolve(
    process.env.BASE_SEPOLIA_DEPLOYMENT_EVIDENCE_PATH?.trim() ||
      "base-sepolia-deployment-evidence.json"
  );
  fs.mkdirSync(path.dirname(evidencePath), { recursive: true });
  fs.writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);

  console.log("Fresh Base Sepolia deployment passed.");
  console.log(`Evidence: ${evidencePath}`);
  console.log(
    `Next: set BASE_SEPOLIA_CONTRACT_ADDRESS=${contractAddress}, then run npm run register-barangays:base-sepolia.`
  );
}

main().catch((error: unknown) => {
  console.error("\nBase Sepolia deployment failed:");
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
