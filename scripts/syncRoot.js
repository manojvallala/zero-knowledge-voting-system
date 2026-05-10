const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const { buildVoterTree, rootToHex } = require("./merkleTree");

async function main() {
  const networkName = hre.network.name;
  const deployPath = path.join(__dirname, `../deployments/${networkName}_v2.json`);
  if (!fs.existsSync(deployPath)) {
    throw new Error(`Deployment file not found for ${networkName}`);
  }
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  const signers = await hre.ethers.getSigners();
  
  // On local networks, the second account is the mock Gnosis Safe/Admin
  const admin = (networkName === "localhost" || networkName === "hardhat") ? signers[0] : signers[0];

  const sbt = await hre.ethers.getContractAt("SoulboundToken", deployment.contracts.SoulboundToken, admin);
  const zkvote = await hre.ethers.getContractAt("ZKVote", deployment.contracts.ZKVote, admin);

  console.log("=== Syncing Merkle Root ===");

  // 1. Fetch all voters
  const filter = sbt.filters.SBTIssued();
  const events = await sbt.queryFilter(filter, 0, "latest");
  const sbtIds = events.map(e => BigInt(e.args.tokenId));
  console.log(`✓ Found ${sbtIds.length} voters.`);

  // 2. Build tree and get root
  const tree = await buildVoterTree(sbtIds);
  const rootHex = rootToHex(tree.root);
  console.log(`✓ New Merkle Root: ${rootHex}`);

  // 3. Update contract
  const status = await zkvote.electionStatus();
  if (!status.isOpen) {
    console.log("Election is closed. Starting voting with new root...");
    await (await zkvote.startVoting(rootHex)).wait();
  } else {
    console.log("Election is open. Updating root mid-election...");
    await (await zkvote.updateMerkleRoot(rootHex)).wait();
  }

  console.log("✅ Contract successfully updated with the latest voter list!");

  // 4. Save tree for frontend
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
  console.log(`✓ Frontend tree snapshot updated: ${frontendPath}`);
}

main().catch(err => {
  console.error("❌ Sync failed:", err.message);
  process.exitCode = 1;
});
