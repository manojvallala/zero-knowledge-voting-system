const hre = require("hardhat");
const path = require("path");
const fs = require("fs");

async function main() {
  const networkName = hre.network.name;
  const deployPath = path.join(__dirname, `../deployments/${networkName}_v2.json`);
  
  if (!fs.existsSync(deployPath)) {
    throw new Error(`Deployment file not found for ${networkName}.`);
  }
  
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  const signers = await hre.ethers.getSigners();
  const admin = (networkName === "localhost" || networkName === "hardhat") ? signers[1] : signers[0];
  
  console.log("=== Funding All Registered Voters ===");
  console.log("Network:", networkName);
  console.log("Admin Address:", admin.address);
  
  const sbt = await hre.ethers.getContractAt("SoulboundToken", deployment.contracts.SoulboundToken, admin);
  
  // Get all SBT issued events
  const filter = sbt.filters.SBTIssued();
  const events = await sbt.queryFilter(filter, 0, "latest");
  
  // Use a Set to avoid funding the same address multiple times if they have multiple tokens (though SBT is usually 1 per addr)
  const targets = new Set();
  for (const e of events) {
    targets.add(e.args.to);
  }
  
  console.log(`Found ${targets.size} unique voters.\n`);
  
  for (const target of targets) {
    const balance = await hre.ethers.provider.getBalance(target);
    const amount = hre.ethers.parseEther("10.0");
    
    // Only fund if they have less than 1 ETH (to avoid wasting gas/admin funds)
    if (balance < hre.ethers.parseEther("1.0")) {
      process.stdout.write(`Funding ${target} with 10 ETH... `);
      const tx = await admin.sendTransaction({
        to: target,
        value: amount,
      });
      await tx.wait();
      console.log("✓ Done");
    } else {
      console.log(`Skipping ${target} (already has ${hre.ethers.formatEther(balance)} ETH)`);
    }
  }
  
  console.log("\n✅ All voters have been checked and funded.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
