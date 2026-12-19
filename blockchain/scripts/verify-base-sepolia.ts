import "dotenv/config";
import hre from "hardhat";
import { ethers } from "ethers";
import {
  assertExpectedChainId,
  contractAddressFromEnv,
  createGuardedProvider,
  getNetworkProfile,
} from "./lib/networkConfig.js";

/**
 * Read-only Base Sepolia deployment check. It loads no signer and sends no
 * transaction. Required env:
 *   BASE_SEPOLIA_RPC_URL
 *   BASE_SEPOLIA_CONTRACT_ADDRESS
 */
async function main(): Promise<void> {
  const profile = getNetworkProfile("baseSepolia");
  const provider = await createGuardedProvider(profile);
  const network = await provider.getNetwork();
  assertExpectedChainId(profile, network.chainId);
  const contractAddress = contractAddressFromEnv(profile.contractAddressEnv);

  const code = await provider.getCode(contractAddress);
  if (code === "0x") {
    throw new Error(`No contract code found at ${contractAddress}.`);
  }

  const artifact = await hre.artifacts.readArtifact("SkLedge");
  const contract = new ethers.Contract(contractAddress, artifact.abi, provider);
  const owner: string = await contract.owner();
  const canonicalBarangayCount: bigint = await contract.canonicalBarangayCount();
  const records = await contract.getAllRecords();

  console.log(`Network: ${profile.label} (chain ID ${network.chainId})`);
  console.log(`Contract: ${contractAddress}`);
  console.log(`Contract Owner: ${owner}`);
  console.log(`Canonical Barangays: ${canonicalBarangayCount.toString()}`);
  console.log(`Total Records: ${records.length}`);
  console.log("Read-only Base Sepolia deployment verification passed.");
}

main().catch((error: unknown) => {
  console.error("\nBase Sepolia deployment verification failed:");
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
