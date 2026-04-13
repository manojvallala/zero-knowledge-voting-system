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
  
  console.log("=== Resetting Election with Updated Voters ===\n");
  
  // Check if voting is open
  const isOpen = await zkvote.votingOpen();
  
  if (isOpen) {
    console.log("Ending current election...");
    const endTx = await zkvote.endVoting();
    await endTx.wait();
    console.log("✓ Election ended\n");
  }
  
  // Get all registered voters
  console.log("Fetching all registered voters...");
  const filter = sbt.filters.SBTIssued();
  const events = await sbt.queryFilter(filter, 0, "latest");
  const sbtIds = events.map(e => BigInt(e.args.tokenId));
  console.log(`  Found ${sbtIds.length} eligible voters\n`);
  
  // Build Merkle tree
  console.log("Building updated Merkle tree...");
  const tree = await buildVoterTree(sbtIds);
  const rootHex = rootToHex(tree.root);
  console.log(`  Root: ${rootHex}\n`);
  
  // Start new election with updated root
  console.log("Starting election with updated voter list...");
  const tx = await zkvote.startVoting(rootHex);
  await tx.wait();
  console.log(`  ✓ Election started with ${sbtIds.length} voters\n`);
  
  // Save updated tree
  const treeData = {
    root: tree.root.toString(),
    rootHex: rootHex,
    voters: sbtIds.map(id => id.toString()),
    depth: 20,
    built: new Date().toISOString(),
  };
  
  const treePath = path.join(__dirname, `../deployments/tree_${networkName}.json`);
  fs.writeFileSync(treePath, JSON.stringify(treeData, null, 2));
  
  const frontendTreePath = path.join(__dirname, `../frontend/public/tree_${networkName}.json`);
  fs.mkdirSync(path.dirname(frontendTreePath), { recursive: true });
  fs.copyFileSync(treePath, frontendTreePath);
  
  console.log("✅ Election ready! All voters can now cast their votes.");
  console.log(`\nRefresh the voting page to try voting again.\n`);
}

main().catch(console.error);
