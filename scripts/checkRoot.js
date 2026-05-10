const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const networkName = hre.network.name;
  const deployPath = path.join(__dirname, `../deployments/${networkName}_v2.json`);
  if (!fs.existsSync(deployPath)) {
    console.error(`Deployment file not found for ${networkName}`);
    return;
  }
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  const [deployer] = await hre.ethers.getSigners();

  const sbt = await hre.ethers.getContractAt("SoulboundToken", deployment.contracts.SoulboundToken, deployer);
  const zkvote = await hre.ethers.getContractAt("ZKVote", deployment.contracts.ZKVote, deployer);

  const filter = sbt.filters.SBTIssued();
  const events = await sbt.queryFilter(filter, 0, "latest");
  const sbtIds = events.map(e => BigInt(e.args.tokenId));

  const status = await zkvote.electionStatus();
  
  console.log("=== Network Status ===");
  console.log("SBT IDs found:", sbtIds.map(id => id.toString()));
  console.log("On-chain Merkle Root:", "0x" + status.root.toString(16));

  const { buildVoterTree, rootToHex } = require("./merkleTree");
  const tree = await buildVoterTree(sbtIds);
  const calculatedRoot = rootToHex(tree.root);
  
  console.log("Calculated Root for these IDs:", calculatedRoot);
}

main().catch(err => { console.error(err); process.exit(1); });
