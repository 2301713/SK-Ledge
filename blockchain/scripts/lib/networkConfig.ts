import { ethers } from "ethers";

export const SEPOLIA_CHAIN_ID = 11155111n;
export const BASE_SEPOLIA_CHAIN_ID = 84532n;
export const BASE_MAINNET_CHAIN_ID = 8453n;

export type NetworkProfile = {
  key: "sepolia" | "baseSepolia";
  label: string;
  chainId: bigint;
  rpcEnv: string;
  privateKeyEnvs: string[];
  contractAddressEnv: string;
  explorerBaseUrl: string;
  defaultE2EEvidencePath: string;
};

const SEPOLIA_PROFILE: NetworkProfile = {
  key: "sepolia",
  label: "Sepolia",
  chainId: SEPOLIA_CHAIN_ID,
  rpcEnv: "SEPOLIA_RPC_URL",
  privateKeyEnvs: ["DEPLOYER_PRIVATE_KEY", "SEPOLIA_PRIVATE_KEY"],
  contractAddressEnv: "NEXT_PUBLIC_CONTRACT_ADDRESS",
  explorerBaseUrl: "https://sepolia.etherscan.io",
  defaultE2EEvidencePath: "e2e-evidence.json",
};

const BASE_SEPOLIA_PROFILE: NetworkProfile = {
  key: "baseSepolia",
  label: "Base Sepolia",
  chainId: BASE_SEPOLIA_CHAIN_ID,
  rpcEnv: "BASE_SEPOLIA_RPC_URL",
  privateKeyEnvs: ["BASE_SEPOLIA_PRIVATE_KEY"],
  contractAddressEnv: "BASE_SEPOLIA_CONTRACT_ADDRESS",
  explorerBaseUrl: "https://sepolia.basescan.org",
  defaultE2EEvidencePath: "base-sepolia-e2e-evidence.json",
};

export function getNetworkProfile(networkName: string): NetworkProfile {
  if (networkName === "sepolia") return SEPOLIA_PROFILE;
  if (networkName === "baseSepolia") return BASE_SEPOLIA_PROFILE;

  const mainnetNote =
    networkName === "base" || networkName === "mainnet"
      ? " Base Mainnet (chain ID 8453) is blocked by this test workflow."
      : "";
  throw new Error(
    `Unsupported network "${networkName}". Use "sepolia" or "baseSepolia" (Base Sepolia chain ID 84532).${mainnetNote}`,
  );
}

export function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} must be set in the environment.`);
  }
  return value;
}

export function rpcUrlForProfile(profile: NetworkProfile): string {
  return requiredEnv(profile.rpcEnv);
}

export function privateKeyForProfile(profile: NetworkProfile): string {
  for (const envName of profile.privateKeyEnvs) {
    const value = process.env[envName]?.trim();
    if (value) return value;
  }
  throw new Error(
    `${profile.privateKeyEnvs.join(" or ")} must be set for ${profile.label}.`
  );
}

export function validatePrivateKey(raw: string, envName: string): string {
  const trimmed = raw.trim();
  const normalized = trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`;
  if (/^0x[0-9a-fA-F]{64}$/.test(normalized)) return normalized;
  if (/^0x[0-9a-fA-F]{40}$/.test(normalized)) {
    throw new Error(
      `${envName} is a wallet address, not a private key. ` +
        "Use the 64-hex-character private key for that address (without it the script cannot sign)."
    );
  }
  throw new Error(
    `${envName} must be a 32-byte private key: 64 hex characters, optionally prefixed with 0x.`
  );
}

export function contractAddressFromEnv(envName: string): string {
  const address = requiredEnv(envName);
  if (
    !ethers.isAddress(address) ||
    address.toLowerCase() === ethers.ZeroAddress
  ) {
    throw new Error(`${envName} must be a valid nonzero Ethereum address.`);
  }
  return ethers.getAddress(address);
}

export function assertExpectedChainId(
  profile: NetworkProfile,
  actualChainId: bigint
): void {
  if (actualChainId === BASE_MAINNET_CHAIN_ID) {
    throw new Error(
      `Refusing Base Mainnet (chain ID ${BASE_MAINNET_CHAIN_ID}). ` +
        `This workflow is limited to ${profile.label} (chain ID ${profile.chainId}).`
    );
  }
  if (actualChainId !== profile.chainId) {
    throw new Error(
      `Expected ${profile.label} (chain ID ${profile.chainId}), received ${actualChainId}.`
    );
  }
}

export async function createGuardedProvider(
  profile: NetworkProfile
): Promise<ethers.JsonRpcProvider> {
  const provider = new ethers.JsonRpcProvider(rpcUrlForProfile(profile));
  const network = await provider.getNetwork();
  assertExpectedChainId(profile, network.chainId);
  return provider;
}
