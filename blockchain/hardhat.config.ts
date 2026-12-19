import "dotenv/config";
import { defineConfig } from "hardhat/config";
import hardhatToolboxMochaEthers from "@nomicfoundation/hardhat-toolbox-mocha-ethers";

const ETHERSCAN_API_KEY = process.env.ETHERSCAN_API_KEY ?? "";
const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL ?? "";
const PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY || process.env.SEPOLIA_PRIVATE_KEY || "";
const BASE_SEPOLIA_RPC_URL = process.env.BASE_SEPOLIA_RPC_URL ?? "";
const BASE_SEPOLIA_PRIVATE_KEY = process.env.BASE_SEPOLIA_PRIVATE_KEY ?? "";

export default defineConfig({
  plugins: [hardhatToolboxMochaEthers],
  solidity: {
    profiles: {
      default: {
        version: "0.8.28",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
      production: {
        version: "0.8.28",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
    },
  },
  networks: {
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },
    hardhatOp: {
      type: "edr-simulated",
      chainType: "op",
    },
    // Only expose Sepolia when its RPC URL is set, so Base Sepolia commands do
    // not require Sepolia variables in the environment.
    ...(SEPOLIA_RPC_URL
      ? {
          sepolia: {
            type: "http" as const,
            chainType: "l1" as const,
            url: SEPOLIA_RPC_URL,
            accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
          },
        }
      : {}),
    // Only expose the Base Sepolia network when its dedicated RPC URL is set.
    // This keeps Sepolia and local Hardhat commands working without Base env.
    ...(BASE_SEPOLIA_RPC_URL
      ? {
          baseSepolia: {
            type: "http" as const,
            chainType: "op" as const,
            url: BASE_SEPOLIA_RPC_URL,
            // Base Sepolia never falls back to the Sepolia or deployer key.
            accounts: BASE_SEPOLIA_PRIVATE_KEY
              ? [BASE_SEPOLIA_PRIVATE_KEY]
              : [],
          },
        }
      : {}),
  },
  verify: {
    etherscan: {
      apiKey: ETHERSCAN_API_KEY,
      enabled: true,
    },
    blockscout: {
      enabled: false,
    },
    sourcify: {
      enabled: false,
    },
  },
} as any);