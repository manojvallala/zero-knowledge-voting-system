/**
 * admin.js — CLI tool for election administrators
 * ================================================
 * Commands:
 *   node scripts/admin.js register   <address>          Issue SBT to a voter
 *   node scripts/admin.js batch      <csv_path>         Batch-register voters from CSV
 *   node scripts/admin.js buildtree                     Compute & save Merkle tree
 *   node scripts/admin.js start                         Open voting (commits Merkle root)
 *   node scripts/admin.js end                           Close voting
 *   node scripts/admin.js results                       Print live results
 *   node scripts/admin.js status                        Print election status
 *
 * Usage:
 *   node scripts/admin.js status --network mumbai
 */

require("dotenv").config();
const { ethers }  = require("hardhat");
const fs          = require("fs");
const path        = require("path");
const { buildVoterTree, rootToHex } = require("./merkleTree");

async function loadContracts(network) {
  const deployPath = path.join(__dirname, `../deployments/${network}.json`);
  if (!fs.existsSync(deployPath)) {
    console.error(`No deployment found for network: ${network}`);
    console.error(`Run: npx hardhat run scripts/deploy.js --network ${network}`);
    process.exit(1);
  }

  const deployment = JSON.parse(fs.readFileSync(deployPath));
  const [signer]   = await ethers.getSigners();
  const provider   = signer.provider;

  const sbt    = await ethers.getContractAt("SoulboundToken", deployment.contracts.SoulboundToken,  signer);
  const zkvote = await ethers.getContractAt("ZKVote",         deployment.contracts.ZKVote,          signer);

  return { sbt, zkvote, deployment, signer, provider };
}

async function cmdRegister(address) {
  const { sbt } = await loadContracts(process.env.NETWORK || "localhost");

  console.log(`Issuing SBT to ${address}...`);
  const already = await sbt.hasToken(address);
  if (already) { console.log("  Already has SBT. Skipping."); return; }

  const tx = await sbt.issue(address);
  const receipt = await tx.wait();
  const event = receipt.logs.find(l => l.fragment?.name === "SBTIssued");
  const tokenId = event?.args?.tokenId;
  console.log(`  ✓ SBT issued. Token ID: ${tokenId}  Tx: ${tx.hash}`);
}

async function cmdBatchRegister(csvPath) {
  const { sbt } = await loadContracts(process.env.NETWORK || "localhost");

  const lines   = fs.readFileSync(csvPath, "utf8").trim().split("\n");
  const addresses = lines.map(l => l.split(",")[0].trim()).filter(ethers.isAddress);
  console.log(`Batch registering ${addresses.length} voters...`);

  const CHUNK = 50;
  for (let i = 0; i < addresses.length; i += CHUNK) {
    const chunk = addresses.slice(i, i + CHUNK);
    const tx    = await sbt.batchIssue(chunk);
    await tx.wait();
    console.log(`  ✓ Chunk ${Math.floor(i/CHUNK)+1}: registered ${chunk.length} voters`);
  }
  console.log(`Done. Total: ${addresses.length} SBTs issued.`);
}

async function cmdBuildTree() {
  const { sbt, deployment } = await loadContracts(process.env.NETWORK || "localhost");

  console.log("Fetching all SBTIssued events...");
  const filter = sbt.filters.SBTIssued();
  const events = await sbt.queryFilter(filter, 0, "latest");
  const sbtIds = events.map(e => BigInt(e.args.tokenId));
  console.log(`  Found ${sbtIds.length} registered voters.`);

  console.log("Building Merkle tree (depth 20)...");
  const tree = await buildVoterTree(sbtIds);
  console.log(`  Root: ${rootToHex(tree.root)}`);

  // Save tree to disk (for voters to fetch Merkle proofs)
  const treePath = path.join(__dirname, `../deployments/tree_${deployment.network}.json`);
  const treeData = {
    root:   tree.root.toString(),
    rootHex: rootToHex(tree.root),
    voters: sbtIds.map(id => id.toString()),
    depth:  20,
    built:  new Date().toISOString(),
  };
  fs.writeFileSync(treePath, JSON.stringify(treeData, null, 2));
  console.log(`  Tree saved to deployments/tree_${deployment.network}.json`);
  const frontendPublicDir = path.join(__dirname, "../frontend/public");
  fs.mkdirSync(frontendPublicDir, { recursive: true });
  fs.writeFileSync(
    path.join(frontendPublicDir, `tree_${deployment.network}.json`),
    JSON.stringify(treeData, null, 2)
  );
  fs.writeFileSync(
    path.join(frontendPublicDir, "tree.json"),
    JSON.stringify(treeData, null, 2)
  );
  console.log(`  Frontend snapshot updated in frontend/public.`);

  return tree.root;
}

async function cmdStart() {
  const { zkvote } = await loadContracts(process.env.NETWORK || "localhost");

  const status = await zkvote.electionStatus();
  if (status.isOpen) { console.log("Voting is already open."); return; }

  // Build tree first
  console.log("Building voter Merkle tree...");
  const root = await cmdBuildTree();

  console.log("\nOpening voting with Merkle root:", rootToHex(root));
  const tx = await zkvote.startVoting(root);
  await tx.wait();
  console.log(`✓ Voting is now OPEN.  Tx: ${tx.hash}`);
}

async function cmdEnd() {
  const { zkvote } = await loadContracts(process.env.NETWORK || "localhost");

  const status = await zkvote.electionStatus();
  if (!status.isOpen) { console.log("Voting is already closed."); return; }

  const tx = await zkvote.endVoting();
  await tx.wait();
  console.log(`✓ Voting is now CLOSED.  Tx: ${tx.hash}`);
  console.log(`  Total votes cast: ${status.votes}`);
}

async function cmdResults() {
  const { zkvote } = await loadContracts(process.env.NETWORK || "localhost");
  const [names, parties, counts, total] = await zkvote.getResults();

  console.log("\n=== Election Results ===");
  const t = Number(total);
  names.forEach((name, i) => {
    const count = Number(counts[i]);
    const pct   = t === 0 ? "0.0" : ((count / t) * 100).toFixed(1);
    const bar   = "█".repeat(Math.round(count / t * 30));
    console.log(`  ${name} (${parties[i]})`);
    console.log(`    ${bar} ${count} votes (${pct}%)`);
  });
  console.log(`\n  Total votes: ${total}`);
}

async function cmdStatus() {
  const { zkvote, sbt } = await loadContracts(process.env.NETWORK || "localhost");

  const status  = await zkvote.electionStatus();
  const issued  = await sbt.totalIssued();

  console.log("\n=== ZKVote Election Status ===");
  console.log(`  Election:      ${status.name}`);
  console.log(`  Status:        ${status.isOpen ? "OPEN" : "CLOSED"}`);
  console.log(`  Voters issued: ${issued} SBTs`);
  console.log(`  Votes cast:    ${status.votes}`);
  console.log(`  Merkle root:   ${status.root ? rootToHex(BigInt(status.root)) : "not set"}`);
  if (Number(status.start) > 0) {
    console.log(`  Started at:    ${new Date(Number(status.start) * 1000).toISOString()}`);
  }
  if (Number(status.end) > 0) {
    console.log(`  Ended at:      ${new Date(Number(status.end) * 1000).toISOString()}`);
  }
}

// ── CLI entry point ────────────────────────────────────────────────────────
const [,, cmd, ...args] = process.argv;

const commands = {
  register:  () => cmdRegister(args[0]),
  batch:     () => cmdBatchRegister(args[0]),
  buildtree: () => cmdBuildTree(),
  start:     () => cmdStart(),
  end:       () => cmdEnd(),
  results:   () => cmdResults(),
  status:    () => cmdStatus(),
};

if (!commands[cmd]) {
  console.log("Usage: node scripts/admin.js <command> [args]");
  console.log("Commands: register, batch, buildtree, start, end, results, status");
  process.exit(1);
}

commands[cmd]().catch(err => {
  console.error("Error:", err.message);
  process.exit(1);
});
