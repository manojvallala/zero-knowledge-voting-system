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
  
  console.log("\n=== Issuing SBT (Voter Registration) ===\n");
  console.log("Target Address:", admin.address);
  
  try {
    const tx = await sbt.issue(admin.address);
    await tx.wait();
    console.log("✅ SBT Successfully Issued!");
    console.log("Tx Hash:", tx.hash);
    console.log("\nYour account is now registered as a voter!");
    console.log("Refresh the voting page to start voting.\n");
  } catch (err) {
    if (err.message.includes("AlreadyHasToken")) {
      console.log("✓ Account already has SBT token");
      console.log("No action needed - you can already vote!\n");
    } else {
      throw err;
    }
  }
}

main().catch(console.error);
