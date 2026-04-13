const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const deployPath = path.join(__dirname, "../deployments/localhost.json");
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  
  const [admin] = await hre.ethers.getSigners();
  
  const sbt = await hre.ethers.getContractAt(
    "SoulboundToken", 
    deployment.contracts.SoulboundToken,
    admin
  );
  
  const balance = await sbt.balanceOf(admin.address);
  const hasToken = balance > 0n;
  
  console.log("\n=== Voter Status ===");
  console.log("Address:", admin.address);
  console.log("SBT Balance:", balance.toString());
  console.log("Status:", hasToken ? "✓ Registered as voter" : "✗ Not registered");
  console.log("\nYou can now vote! Refresh the page to see your voting status.\n");
}

main().catch(console.error);
