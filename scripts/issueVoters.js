const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const { buildVoterTree, rootToHex } = require("./merkleTree");

const VOTERS = [
  "0x0b7bA5570Bd94a540e140814ea3992042c0f1897",
  "0x912bC1e1DDD5835dED171eb2D3459B2e8f3d43C3"
];

async function main() {
  const networkName = hre.network.name;
  const deployPath = path.join(__dirname, `../deployments/${networkName}_v2.json`);
  if (!fs.existsSync(deployPath)) {
    throw new Error(`Deployment file not found for ${networkName}. Have you deployed yet?`);
  }
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  const signers = await hre.ethers.getSigners();
  // On local networks, the second account is the mock Gnosis Safe/Admin
  const admin = (networkName === "localhost" || networkName === "hardhat") ? signers[0] : signers[0];

  const sbt = await hre.ethers.getContractAt("SoulboundToken", deployment.contracts.SoulboundToken, admin);
  const zkvote = await hre.ethers.getContractAt("ZKVote", deployment.contracts.ZKVote, admin);

  console.log("=== Batch Registering Voters ===\n");

  for (const addr of VOTERS) {
    const already = await sbt.hasToken(addr);
    if (!already) {
      process.stdout.write(`Issuing SBT to ${addr}... `);
      const tx = await sbt.issue(addr);
      await tx.wait();
      console.log("✓ Done");
    } else {
      console.log(`Address ${addr} already has an SBT.`);
    }
  }

  // End current election to update root
  const status = await zkvote.electionStatus();
  if (status.isOpen) {
    console.log("\nClosing current election to update voter list...");
    await (await zkvote.endVoting()).wait();
  }

  // Collect all valid SBT IDs for the new Merkle tree
  const filter = sbt.filters.SBTIssued();
  const events = await sbt.queryFilter(filter, 0, "latest");
  const sbtIds = [];
  
  for (const e of events) {
    const holder = e.args.to;
    const stillHas = await sbt.hasToken(holder);
    if (stillHas) {
      sbtIds.push(BigInt(e.args.tokenId));
    }
  }

  console.log(`\n✓ Rebuilding Merkle tree with ${sbtIds.length} total voters...`);
  const tree = await buildVoterTree(sbtIds);
  const rootHex = rootToHex(tree.root);
  console.log("  New Merkle Root:", rootHex);

  // Restart election with new root
  await (await zkvote.startVoting(rootHex)).wait();
  console.log("✓ Election restarted with updated voter list.");

  // Save tree for frontend
  const treeData = {
    root: tree.root.toString(),
    rootHex,
    voters: sbtIds.map(id => id.toString()),
    depth: 20,
    built: new Date().toISOString(),
  };

  const treePath = path.join(__dirname, `../deployments/tree_${networkName}.json`);
  fs.writeFileSync(treePath, JSON.stringify(treeData, null, 2));

  const frontendPath = path.join(__dirname, `../frontend/public/tree_${networkName}.json`);
  fs.mkdirSync(path.dirname(frontendPath), { recursive: true });
  fs.copyFileSync(treePath, frontendPath);

  console.log(`\n✅ Successfully added ${VOTERS.length} new voters to the election list.`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
