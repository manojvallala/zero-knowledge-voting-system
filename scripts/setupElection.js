const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const deployPath = path.join(__dirname, "../deployments/localhost.json");
  const deployment = JSON.parse(fs.readFileSync(deployPath));
  
  const [admin] = await hre.ethers.getSigners();
  
  const zkvote = await hre.ethers.getContractAt(
    "ZKVote", 
    deployment.contracts.ZKVote,
    admin
  );
  
  console.log("=== Setting up Election ===\n");
  
  // Add candidates
  console.log("Adding candidates...");
  const candidates = [
    { name: "Candidate A", party: "Progressive Alliance" },
    { name: "Candidate B", party: "Unity Party" },
    { name: "Candidate C", party: "Reform Coalition" },
  ];
  
  for (const candidate of candidates) {
    try {
      const tx = await zkvote.addCandidate(candidate.name, candidate.party);
      await tx.wait();
      console.log(`  ✓ Added: ${candidate.name} (${candidate.party})`);
    } catch (err) {
      if (err.message.includes("Already added")) {
        console.log(`  • ${candidate.name} already added`);
      } else {
        console.log(`  ✗ Error adding ${candidate.name}: ${err.message}`);
      }
    }
  }
  
  console.log("\n✅ Election setup complete!");
  console.log("\nNext step: Build Merkle tree and start voting");
  console.log("Run: node scripts/startElection.js --network localhost");
}

main().catch(console.error);
