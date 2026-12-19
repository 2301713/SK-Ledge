import "dotenv/config";
import hre from "hardhat";
import { ethers } from "ethers";
import {
  assertExpectedChainId,
  contractAddressFromEnv as guardedContractAddressFromEnv,
  createGuardedProvider,
  getNetworkProfile,
  type NetworkProfile,
  privateKeyForProfile,
  requiredEnv,
  SEPOLIA_CHAIN_ID as SEPOLIA_CHAIN_ID_VALUE,
  validatePrivateKey,
} from "./networkConfig.js";

export const SEPOLIA_CHAIN_ID = SEPOLIA_CHAIN_ID_VALUE;
export { requiredEnv };

/**
 * Resolves the live contract from the network's dedicated address variable so
 * operational scripts never fall back to a stale Ignition deployment folder.
 */
export function contractAddressFromEnv(
  envName = "NEXT_PUBLIC_CONTRACT_ADDRESS"
): string {
  return guardedContractAddressFromEnv(envName);
}

export async function sepoliaProvider(): Promise<ethers.JsonRpcProvider> {
  return createGuardedProvider(getNetworkProfile("sepolia"));
}

export async function providerForProfile(
  profile: NetworkProfile
): Promise<ethers.JsonRpcProvider> {
  return createGuardedProvider(profile);
}

export function deployerPrivateKey(
  profile: NetworkProfile = getNetworkProfile("sepolia")
): string {
  return validatePrivateKey(
    privateKeyForProfile(profile),
    profile.privateKeyEnvs[0]
  );
}

export function parseAuthorizationStatus(name: string): boolean {
  const value = process.env[name]?.trim().toLowerCase() ?? "true";
  if (value === "true" || value === "1") {
    return true;
  }
  if (value === "false" || value === "0") {
    return false;
  }
  throw new Error(`${name} must be true, false, 1, or 0.`);
}

/**
 * Connects the deployer wallet to the configured live contract and refuses to
 * continue unless that wallet is the contract owner (every authorization call
 * is onlyOwner). The network comes from `--network` (sepolia or baseSepolia).
 */
export async function connectAsOwner(profile?: NetworkProfile): Promise<{
  contract: ethers.Contract;
  signer: ethers.Wallet;
  provider: ethers.JsonRpcProvider;
  contractAddress: string;
  profile: NetworkProfile;
}> {
  const selectedProfile =
    profile ?? getNetworkProfile(hre.globalOptions.network);
  const provider = await providerForProfile(selectedProfile);
  const signer = new ethers.Wallet(
    deployerPrivateKey(selectedProfile),
    provider
  );
  const contractAddress = guardedContractAddressFromEnv(
    selectedProfile.contractAddressEnv
  );
  const artifact = await hre.artifacts.readArtifact("SkLedge");
  const contract = new ethers.Contract(contractAddress, artifact.abi, signer);

  const owner: string = await contract.owner();
  if (owner.toLowerCase() !== signer.address.toLowerCase()) {
    throw new Error(
      `Deployer ${signer.address} is not the contract owner (${owner}) on ${contractAddress}`
    );
  }

  return {
    contract,
    signer,
    provider,
    contractAddress,
    profile: selectedProfile,
  };
}

export { assertExpectedChainId };
