import { expect } from "chai";
import {
  assertExpectedChainId,
  BASE_MAINNET_CHAIN_ID,
  BASE_SEPOLIA_CHAIN_ID,
  contractAddressFromEnv,
  getNetworkProfile,
  privateKeyForProfile,
  SEPOLIA_CHAIN_ID,
} from "../scripts/lib/networkConfig.js";

const VALID_KEY = `0x${"11".repeat(32)}`;

describe("Base Sepolia safety guards", function () {
  const originalEnv = { ...process.env };

  beforeEach(function () {
    delete process.env.DEPLOYER_PRIVATE_KEY;
    delete process.env.SEPOLIA_PRIVATE_KEY;
    delete process.env.BASE_SEPOLIA_PRIVATE_KEY;
    delete process.env.NEXT_PUBLIC_CONTRACT_ADDRESS;
    delete process.env.BASE_SEPOLIA_CONTRACT_ADDRESS;
  });

  afterEach(function () {
    process.env = { ...originalEnv };
  });

  it("uses dedicated Base Sepolia env names and chain ID", function () {
    const profile = getNetworkProfile("baseSepolia");
    expect(profile.chainId).to.equal(BASE_SEPOLIA_CHAIN_ID);
    expect(profile.rpcEnv).to.equal("BASE_SEPOLIA_RPC_URL");
    expect(profile.privateKeyEnvs).to.deep.equal(["BASE_SEPOLIA_PRIVATE_KEY"]);
    expect(profile.contractAddressEnv).to.equal(
      "BASE_SEPOLIA_CONTRACT_ADDRESS"
    );
  });

  it("keeps the existing Sepolia profile working", function () {
    const profile = getNetworkProfile("sepolia");
    expect(profile.chainId).to.equal(SEPOLIA_CHAIN_ID);
    expect(profile.rpcEnv).to.equal("SEPOLIA_RPC_URL");
    expect(profile.contractAddressEnv).to.equal(
      "NEXT_PUBLIC_CONTRACT_ADDRESS"
    );
  });

  it("rejects Base Mainnet and unknown network names", function () {
    expect(() => getNetworkProfile("base")).to.throw(/Base Mainnet/);
    expect(() => getNetworkProfile("mainnet")).to.throw(/Base Mainnet/);
    expect(() => getNetworkProfile("unknown")).to.throw(/Unsupported network/);
  });

  it("accepts only Base Sepolia chain ID 84532 on the Base Sepolia profile", function () {
    const profile = getNetworkProfile("baseSepolia");
    expect(() => assertExpectedChainId(profile, BASE_SEPOLIA_CHAIN_ID)).not.to
      .throw;
    expect(() => assertExpectedChainId(profile, SEPOLIA_CHAIN_ID)).to.throw(
      /Expected Base Sepolia \(chain ID 84532\)/
    );
    expect(() => assertExpectedChainId(profile, 1n)).to.throw(
      /Expected Base Sepolia \(chain ID 84532\)/
    );
  });

  it("blocks Base Mainnet chain ID 8453 even if the profile expects another chain", function () {
    const baseProfile = getNetworkProfile("baseSepolia");
    const sepoliaProfile = getNetworkProfile("sepolia");
    expect(() =>
      assertExpectedChainId(baseProfile, BASE_MAINNET_CHAIN_ID)
    ).to.throw(/Refusing Base Mainnet/);
    expect(() =>
      assertExpectedChainId(sepoliaProfile, BASE_MAINNET_CHAIN_ID)
    ).to.throw(/Refusing Base Mainnet/);
  });

  it("never falls back to deployer or Sepolia keys for Base Sepolia", function () {
    process.env.DEPLOYER_PRIVATE_KEY = VALID_KEY;
    process.env.SEPOLIA_PRIVATE_KEY = VALID_KEY;
    expect(() => privateKeyForProfile(getNetworkProfile("baseSepolia"))).to
      .throw(/BASE_SEPOLIA_PRIVATE_KEY must be set/);

    process.env.BASE_SEPOLIA_PRIVATE_KEY = VALID_KEY;
    expect(privateKeyForProfile(getNetworkProfile("baseSepolia"))).to.equal(
      VALID_KEY
    );
  });

  it("keeps the existing Sepolia deployer-key fallback", function () {
    process.env.DEPLOYER_PRIVATE_KEY = VALID_KEY;
    expect(privateKeyForProfile(getNetworkProfile("sepolia"))).to.equal(
      VALID_KEY
    );
  });

  it("requires the dedicated Base Sepolia contract address variable", function () {
    process.env.NEXT_PUBLIC_CONTRACT_ADDRESS =
      "0x1111111111111111111111111111111111111111";
    expect(() =>
      contractAddressFromEnv(
        getNetworkProfile("baseSepolia").contractAddressEnv
      )
    ).to.throw(/BASE_SEPOLIA_CONTRACT_ADDRESS must be set/);

    process.env.BASE_SEPOLIA_CONTRACT_ADDRESS =
      "0x2222222222222222222222222222222222222222";
    expect(
      contractAddressFromEnv(
        getNetworkProfile("baseSepolia").contractAddressEnv
      )
    ).to.equal("0x2222222222222222222222222222222222222222");
  });
});
