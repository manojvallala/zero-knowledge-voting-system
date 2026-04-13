const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const { buildVoterTree, rootToHex } = require("./merkleTree");

async function main() {
  const networkName = hre.network.name;
  const deployPath = path.join(__dirname, `../deployments/${networkName}.json`);
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  
  const [admin] = await hre.ethers.getSigners();
  
  const sbt = await hre.ethers.getContractAt(
    "SoulboundToken", 
    deployment.contracts.SoulboundToken,
    admin
  );
  
  const zkvote = await hre.ethers.getContractAt(
    "ZKVote", 
    deployment.contracts.ZKVote,
    admin
  );
  
  console.log("=== Starting Election ===\n");
  
  // Get all registered voters (SBT token holders)
  console.log("Fetching registered voters...");
  const filter = sbt.filters.SBTIssued();
  const events = await sbt.queryFilter(filter, 0, "latest");
  const sbtIds = events.map(e => BigInt(e.args.tokenId));
  console.log(`  Found ${sbtIds.length} eligible voters\n`);
  
  // Build Merkle tree
  console.log("Building Merkle tree...");
  const tree = await buildVoterTree(sbtIds);
  const rootHex = rootToHex(tree.root);
  console.log(`  Root: ${rootHex}\n`);
  
  // Start voting (commits Merkle root)
  console.log("Starting election and committing Merkle root...");
  const tx = await zkvote.startVoting(rootHex);
  await tx.wait();
  console.log(`  ✓ Voting opened`);
  console.log(`  ✓ Merkle root committed\n`);
  
  // Save tree for frontend
  const treeData = {
    root: tree.root.toString(),
    rootHex: rootHex,
    voters: sbtIds.map(id => id.toString()),
    depth: 20,
    built: new Date().toISOString(),
  };
  
  const treePath = path.join(__dirname, `../deployments/tree_${networkName}.json`);
  fs.writeFileSync(treePath, JSON.stringify(treeData, null, 2));
  console.log(`✓ Tree saved to: deployments/tree_${networkName}.json`);
  
  // Also copy to frontend public
  const frontendTreePath = path.join(__dirname, `../frontend/public/tree_${networkName}.json`);
  fs.mkdirSync(path.dirname(frontendTreePath), { recursive: true });
  fs.copyFileSync(treePath, frontendTreePath);
  
  console.log(`✓ Tree copied to frontend\n`);
  console.log("✅ Election is now open! Voters can cast their votes.");
}

main().catch(console.error);
