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
  
  // Target address (Account 3)
  const targetAddress = "0x912bC1e1DDD5835dED171eb2D3459B2e8f3d43C3";
  
  console.log("\n=== Issuing SBT to Account 3 ===\n");
  console.log("Target Address:", targetAddress);
  
  try {
    const tx = await sbt.issue(targetAddress);
    const receipt = await tx.wait();
    console.log("✅ SBT Successfully Issued!");
    console.log("Tx Hash:", tx.hash);
    console.log("Block:", receipt.blockNumber);
    console.log("\nAccount 3 is now registered as a voter!");
    console.log("Next: Switch to Account 3 in MetaMask and refresh the voting page.\n");
  } catch (err) {
    if (err.message.includes("AlreadyHasToken")) {
      console.log("✓ Account 3 already has an SBT token");
      console.log("It's already registered to vote!\n");
    } else {
      console.error("Error:", err.message);
      throw err;
    }
  }
}

main().catch(console.error);
