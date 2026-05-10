const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const deployPath = path.join(__dirname, "../deployments/localhost_v2.json");
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  
  const signers = await hre.ethers.getSigners();
  const sbt = await hre.ethers.getContractAt("SoulboundToken", deployment.contracts.SoulboundToken);
  
  const ISSUER_ROLE = await sbt.ISSUER_ROLE();
  const DEFAULT_ADMIN_ROLE = await sbt.DEFAULT_ADMIN_ROLE();
  
  console.log("SBT Address:", deployment.contracts.SoulboundToken);
  console.log("ISSUER_ROLE:", ISSUER_ROLE);
  
  for (let i = 0; i < 2; i++) {
    const hasIssuer = await sbt.hasRole(ISSUER_ROLE, signers[i].address);
    const hasAdmin = await sbt.hasRole(DEFAULT_ADMIN_ROLE, signers[i].address);
    console.log(`Account #${i} (${signers[i].address}): Issuer? ${hasIssuer}, Admin? ${hasAdmin}`);
  }
}

main().catch(console.error);
