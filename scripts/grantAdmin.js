const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const networkName = hre.network.name;
  const deployPath = path.join(__dirname, `../deployments/${networkName}_v2.json`);
  if (!fs.existsSync(deployPath)) return;
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  
  const signers = await hre.ethers.getSigners();
  const deployer = signers[0];
  const admin    = signers[1];

  const zkvote = await hre.ethers.getContractAt("ZKVote", deployment.contracts.ZKVote, admin);
  const sbt    = await hre.ethers.getContractAt("SoulboundToken", deployment.contracts.SoulboundToken, admin);

  console.log("=== Granting Roles to Deployer ===");
  
  const ADMIN_ROLE = await zkvote.ADMIN_ROLE();
  const ELECTION_ROLE = await zkvote.ELECTION_ROLE();
  const ISSUER_ROLE = await sbt.ISSUER_ROLE();

  console.log(`Granting roles to ${deployer.address}...`);
  
  await (await zkvote.grantRole(ADMIN_ROLE, deployer.address)).wait();
  await (await zkvote.grantRole(ELECTION_ROLE, deployer.address)).wait();
  await (await sbt.grantRole(ISSUER_ROLE, deployer.address)).wait();

  console.log("✅ Roles granted! Deployer is now an Admin.");
}

main().catch(err => { console.error(err); process.exit(1); });
