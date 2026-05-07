const hre = require("hardhat");
const fs = require("fs");
const path = require("path");
const { buildVoterTree, rootToHex } = require("./merkleTree");

const TARGET = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

async function main() {
  const networkName = hre.network.name;
  const deployPath = path.join(__dirname, `../deployments/${networkName}.json`);
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  const [admin] = await hre.ethers.getSigners();

  const sbt = await hre.ethers.getContractAt("SoulboundToken", deployment.contracts.SoulboundToken, admin);
  const zkvote = await hre.ethers.getContractAt("ZKVote", deployment.contracts.ZKVote, admin);

  console.log("=== Registering Voter ===\n");
  console.log("Target:", TARGET);

  const already = await sbt.hasToken(TARGET);
  if (!already) {
    const tx = await sbt.issue(TARGET);
    await tx.wait();
    console.log("✓ SBT issued to", TARGET);
  } else {
    console.log("✓ Already has SBT");
  }

  const tokenId = await sbt.tokenOf(TARGET);
  console.log("  Token ID:", tokenId.toString());

  // End current election
  const status = await zkvote.electionStatus();
  if (status.isOpen) {
    await (await zkvote.endVoting()).wait();
    console.log("✓ Previous election ended");
  }

  // Collect all non-revoked SBT IDs
  const filter = sbt.filters.SBTIssued();
  const events = await sbt.queryFilter(filter, 0, "latest");
  const sbtIds = [];
  for (const e of events) {
    const holder = e.args.to;
    const stillHas = await sbt.hasToken(holder);
    if (stillHas) sbtIds.push(BigInt(e.args.tokenId));
  }
  console.log(`\n✓ Building Merkle tree with ${sbtIds.length} voters...`);
  const tree = await buildVoterTree(sbtIds);
  const rootHex = rootToHex(tree.root);
  console.log("  Root:", rootHex);

  await (await zkvote.startVoting(rootHex)).wait();
  console.log("✓ Election restarted with new Merkle root");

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

  console.log(`\n✅ Done!`);
  console.log(`   Address: ${TARGET}`);
  console.log(`   Token ID: ${tokenId.toString()}`);
  console.log(`   Voters in tree: ${sbtIds.length}`);
  console.log(`   Merkle root committed on-chain`);
}

main().catch(console.error);
