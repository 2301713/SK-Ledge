import { baseSepolia } from "viem/chains";

/**
 * Active blockchain network for the web app.
 * Base Sepolia is the test network for Base (chain ID 84532).
 */
export const ACTIVE_CHAIN = baseSepolia;
export const ACTIVE_CHAIN_ID = baseSepolia.id;
export const ACTIVE_CHAIN_NAME = "Base Sepolia";
export const ACTIVE_EXPLORER_URL = "https://sepolia.basescan.org";

export function explorerTxUrl(hash: string): string {
  return `${ACTIVE_EXPLORER_URL}/tx/${hash}`;
}

export function explorerAddressUrl(address: string): string {
  return `${ACTIVE_EXPLORER_URL}/address/${address}`;
}
