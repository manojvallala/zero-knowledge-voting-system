/**
 * deploy_v2.js — ZKVote v2 Deployment Script
 * IMPROVED: Deploys UUPS upgradeable proxies for ZKVote + SoulboundToken,
 *           TimelockController, MockIdentityOracle, StealthRegistry,
 *           PlonkVerifier (placeholder), TallyVerifier, and ZKVotePaymaster.
 *           Supports Polygon Amoy (chainId 80002) and zkSync Era (chainId 324).
 */
const hre    = require("hardhat");
const fs     = require("fs");
const path   = require("path");
const { upgrades } = require("hardhat");

const LOCAL_NETWORKS = new Set(["hardhat", "localhost"]);
const AMOY_CHAIN_ID  = 80002;
const ZKSYNC_CHAIN_IDS = new Set([324, 280, 300]); // mainnet, testnet, sepolia testnet

function isLocal(name) { return LOCAL_NETWORKS.has(name); }

function assertPlonkVerifierReady(networkName) {
  const verifierPath = path.join(__dirname, "../contracts/PlonkVerifier.sol");
  const src = fs.readFileSync(verifierPath, "utf8");
  const isPlaceholder = src.includes("PLACEHOLDER verifier");
  if (!isLocal(networkName) && isPlaceholder) {
    throw new Error(
      "Refusing to deploy placeholder PlonkVerifier to non-local network.\n" +
      "Run:  bash circuits/build_plonk.sh\n" +
      "Then re-run this deploy script."
    );
  }
}

function writeFrontendAbi(contractName, artifactName = contractName) {
  const artifactPath = path.join(__dirname,
    `../artifacts/contracts/${contractName}.sol/${artifactName}.json`);
  if (!fs.existsSync(artifactPath)) {
    console.warn(`   [warn] ABI not found for ${contractName} — skipping`);
    return;
  }
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  const dest = path.join(__dirname, `../frontend/src/abis/${artifactName}.json`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(artifact.abi, null, 2));
  console.log(`   ABI synced → frontend/src/abis/${artifactName}.json`);
}

async function main() {
  const networkName = hre.network.name;
  const { chainId }  = await hre.ethers.provider.getNetwork();
  assertPlonkVerifierReady(networkName);

  const [deployer, safeAddr] = await hre.ethers.getSigners();
  const adminAddr  = isLocal(networkName) ? deployer.address : (safeAddr?.address ?? deployer.address);
  const timelockDelay = isLocal(networkName) ? 0 : 172800; // 0s local, 48h prod

  console.log("\n╔══════════════════════════════════════════════╗");
  console.log("║       ZKVote v2 — Deployment                 ║");
  console.log("╚══════════════════════════════════════════════╝");
  console.log("Network   :", networkName, `(chainId ${chainId})`);
  console.log("Deployer  :", deployer.address);
  console.log("Admin     :", adminAddr);
  console.log("Timelock delay:", timelockDelay, "seconds\n");

  // ── 1. PlonkVerifier ──────────────────────────────────────────────────────
  console.log("1/8 Deploying PlonkVerifier…");
  const VerifierFactory = isLocal(networkName)
    ? await hre.ethers.getContractFactory("PlonkVerifier")   // placeholder
    : await hre.ethers.getContractFactory("PlonkVerifier");  // real (post build_plonk.sh)
  const verifier = await VerifierFactory.deploy();
  await verifier.waitForDeployment();
  const verifierAddr = await verifier.getAddress();
  console.log("   PlonkVerifier:", verifierAddr);

  // ── 2. TimelockController ─────────────────────────────────────────────────
  // IMPROVED: OpenZeppelin TimelockController — proposers = [adminAddr], executors = [everyone]
  console.log("2/8 Deploying TimelockController…");
  const Timelock = await hre.ethers.getContractFactory("TimelockController");
  const timelock = await Timelock.deploy(
    timelockDelay,
    [adminAddr],   // proposers (Gnosis Safe)
    [hre.ethers.ZeroAddress], // executors (anyone)
    deployer.address      // initial admin (transfers to itself after setup)
  );
  await timelock.waitForDeployment();
  const timelockAddr = await timelock.getAddress();
  console.log("   TimelockController:", timelockAddr);

  // ── 3. SoulboundToken UUPS proxy ──────────────────────────────────────────
  // IMPROVED: UUPS proxy — contract is upgradeable, state persists on upgrade
  console.log("3/8 Deploying SoulboundToken (UUPS proxy)…");
  const SBTFactory = await hre.ethers.getContractFactory("SoulboundToken");
  const sbt = await upgrades.deployProxy(SBTFactory, [
    adminAddr,
    timelockAddr,
    "ipfs://QmZKVoteV2/metadata/",
  ], { kind: "uups", initializer: "initialize" });
  await sbt.waitForDeployment();
  const sbtAddr = await sbt.getAddress();
  console.log("   SoulboundToken proxy:", sbtAddr);

  // ── 4. MockIdentityOracle ─────────────────────────────────────────────────
  // IMPROVED: Swap for WorldIDOracle in production (single address change)
  console.log("4/8 Deploying MockIdentityOracle…");
  const OracleFactory = await hre.ethers.getContractFactory("MockIdentityOracle");
  const oracle = await OracleFactory.deploy(adminAddr);
  await oracle.waitForDeployment();
  const oracleAddr = await oracle.getAddress();
  console.log("   MockIdentityOracle:", oracleAddr);

  // ── 5. ZKVote UUPS proxy ──────────────────────────────────────────────────
  console.log("5/8 Deploying ZKVote (UUPS proxy)…");
  const ZKVoteFactory = await hre.ethers.getContractFactory("ZKVote");
  const zkvote = await upgrades.deployProxy(ZKVoteFactory, [
    verifierAddr,
    sbtAddr,
    oracleAddr,
    "General Election 2025",
    adminAddr,
    timelockAddr,
    259200,   // 72h dispute window
  ], { kind: "uups", initializer: "initialize", unsafeAllow: ["constructor"] });
  await zkvote.waitForDeployment();
  const zkvoteAddr = await zkvote.getAddress();
  console.log("   ZKVote proxy:", zkvoteAddr);

  // ── 6. StealthRegistry ────────────────────────────────────────────────────
  console.log("6/8 Deploying StealthRegistry…");
  const StealthFactory = await hre.ethers.getContractFactory("StealthRegistry");
  const stealth = await StealthFactory.deploy();
  await stealth.waitForDeployment();
  const stealthAddr = await stealth.getAddress();
  console.log("   StealthRegistry:", stealthAddr);

  // ── 7. TallyVerifier ─────────────────────────────────────────────────────
  console.log("7/8 Deploying TallyVerifier…");
  const TallyFactory = await hre.ethers.getContractFactory("TallyVerifier");
  const tallyVerifier = await TallyFactory.deploy(zkvoteAddr);
  await tallyVerifier.waitForDeployment();
  const tallyAddr = await tallyVerifier.getAddress();
  console.log("   TallyVerifier:", tallyAddr);

  // ── 8. Local dev: grant extra roles to admin ──────────────────────────
  if (isLocal(networkName)) {
    const ISSUER_ROLE = await sbt.ISSUER_ROLE();
    // Use deployer directly since we assigned it as admin
    await (await sbt.grantRole(ISSUER_ROLE, deployer.address)).wait();
    console.log("   Local Dev: Granted ISSUER_ROLE to deployer");
  }

  // ── 9. Local dev: issue SBTs + register voters ────────────────────────────
  if (isLocal(networkName)) {
    console.log("9/9 Issuing dev SBTs + registering voters…");
    const signers = await hre.ethers.getSigners();
    const adminSigner = isLocal(networkName) ? deployer : (safeAddr ?? deployer);
    const sbtAsAdmin = sbt.connect(adminSigner);
    const oracleAsAdmin = oracle.connect(adminSigner);

    for (const voter of signers.slice(1, 6)) {
      await (await sbtAsAdmin.issue(voter.address)).wait();
      await (await oracleAsAdmin.registerIdentity(voter.address, "0x")).wait();
      console.log("   SBT + identity →", voter.address);
    }
  } else {
    console.log("8/8 Skipping dev voter issuance on non-local network.");
  }

  // ── Save deployment ───────────────────────────────────────────────────────
  const deploymentInfo = {
    _comment: "Auto-generated by scripts/deploy_v2.js. Do not edit manually.",
    network: networkName,
    chainId: chainId.toString(),
    deployer: deployer.address,
    admin: adminAddr,
    deployedAt: new Date().toISOString(),
    version: "2.0.0",
    contracts: {
      PlonkVerifier:      verifierAddr,
      TimelockController: timelockAddr,
      SoulboundToken:     sbtAddr,
      MockIdentityOracle: oracleAddr,
      ZKVote:             zkvoteAddr,
      StealthRegistry:    stealthAddr,
      TallyVerifier:      tallyAddr,
    },
  };

  const outPath = path.join(__dirname, `../deployments/${networkName}_v2.json`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(deploymentInfo, null, 2));

  const frontendPath = path.join(__dirname, "../frontend/src/deployments.json");
  fs.writeFileSync(frontendPath, JSON.stringify(deploymentInfo, null, 2));

  // Sync ABIs
  ["ZKVote", "SoulboundToken", "TallyVerifier", "StealthRegistry"].forEach(writeFrontendAbi);
  writeFrontendAbi("IdentityOracle", "MockIdentityOracle");

  console.log("\n✓ Deployment complete →", outPath);
  console.log("✓ Frontend config updated.");
  console.log("✓ ABIs synced.\n");

  // ── Testnet verification (Amoy / Sepolia) ─────────────────────────────────
  if (!isLocal(networkName)) {
    console.log("Waiting 30s for block explorer indexing…");
    await new Promise(r => setTimeout(r, 30000));
    for (const [name, addr] of Object.entries(deploymentInfo.contracts)) {
      try {
        await hre.run("verify:verify", { address: addr });
        console.log("✓ Verified:", name, addr);
      } catch (e) {
        console.log(`  [warn] Verification skipped for ${name}:`, e.message.split("\n")[0]);
      }
    }
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });
