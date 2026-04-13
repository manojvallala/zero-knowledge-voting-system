const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const deployPath = path.join(__dirname, "../deployments/localhost.json");
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  
  const [deployer] = await hre.ethers.getSigners();
  
  const sbt = await hre.ethers.getContractAt(
    "SoulboundToken", 
    deployment.contracts.SoulboundToken,
    deployer
  );
  
  console.log("Registering admin account as voter...");
  console.log("Account:", deployer.address);
  
  try {
    const tx = await sbt.issue(deployer.address);
    const receipt = await tx.wait();
    console.log("✅ Admin account is now registered as an eligible voter!");
    console.log("Tx Hash:", tx.hash);
  } catch (err) {
    if (err.message.includes("Already issued")) {
      console.log("✓ Admin account already has SBT token");
    } else {
      throw err;
    }
  }
}

main().catch(console.error);
