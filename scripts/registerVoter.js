const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const deployPath = path.join(__dirname, "../deployments/localhost.json");
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  
  const [deployer, ...signers] = await hre.ethers.getSigners();
  
  console.log("\n=== Voter Registration ===\n");
  console.log("Connecting to contracts...");
  
  const sbt = await hre.ethers.getContractAt(
    "SoulboundToken", 
    deployment.contracts.SoulboundToken,
    deployer
  );
  
  const adminAddr = deployer.address;
  console.log(`Admin address: ${adminAddr}\n`);
  
  // Register all first 10 accounts as eligible voters
  console.log("Registering voters...");
  for (let i = 0; i < Math.min(10, signers.length); i++) {
    const voter = signers[i];
    const addr = voter.address;
    
    try {
      // Check if already has token
      const hasToken = await sbt.balanceOf(addr);
      
      if (hasToken > 0n) {
        console.log(`  ✓ Account #${i+1}: ${addr} (already registered)`);
        continue;
      }
      
      // Issue SBT
      const tx = await sbt.issue(addr);
      const receipt = await tx.wait();
      console.log(`  ✓ Account #${i+1}: ${addr}`);
    } catch (err) {
      console.log(`  ✗ Account #${i+1}: ${addr} - Error: ${err.message}`);
    }
  }
  
  console.log("\n✅ Voter registration complete!");
  console.log("\nRegistered voters can now:");
  console.log("  1. Refresh the frontend page");
  console.log("  2. Switch to any registered account in MetaMask");
  console.log("  3. You'll see your SBT token and can cast votes\n");
}

main().catch(console.error);
