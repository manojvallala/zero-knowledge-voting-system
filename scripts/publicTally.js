/**
 * publicTally.js — ZKVote v2 CLI Tally Verifier
 * IMPROVED: Replays all VoteCast events and recomputes the tally.
 *           Can be run in CI to verify election integrity.
 */
const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const networkName = hre.network.name;
  const deploymentPath = path.join(__dirname, `../deployments/${networkName}_v2.json`);
  
  if (!fs.existsSync(deploymentPath)) {
    console.error(`Deployment file not found for network: ${networkName}`);
    process.exit(1);
  }

  const deployment = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  const zkvoteAddr = deployment.contracts.ZKVote;
  
  const ZKVote = await ethers.getContractAt("ZKVote", zkvoteAddr);
  
  console.log(`\n=== Public Tally Verification ===`);
  console.log(`Network : ${networkName}`);
  console.log(`Address : ${zkvoteAddr}\n`);

  // 1. Get official tally
  const [names, parties, counts, total] = await ZKVote.getResults();
  console.log("Official Tally (from contract):");
  names.forEach((name, i) => {
    console.log(`  ${name} (${parties[i]}): ${counts[i]}`);
  });
  console.log(`Total Votes: ${total}\n`);

  // 2. Replay events
  console.log("Replaying VoteCast events...");
  const filter = ZKVote.filters.VoteCast();
  const events = await ZKVote.queryFilter(filter, 0, "latest");
  
  const replayedCounts = new Array(names.length).fill(0n);
  const seenNullifiers = new Set();
  let replayedTotal = 0n;

  for (const event of events) {
    const nullifier = event.args.nullifier.toString();
    const candidateIdx = Number(event.args.candidateIdx);

    if (seenNullifiers.has(nullifier)) {
      console.warn(`  ⚠ Warning: Duplicate nullifier ignored: ${nullifier}`);
      continue;
    }

    seenNullifiers.add(nullifier);
    replayedCounts[candidateIdx]++;
    replayedTotal++;
  }

  console.log(`Found ${events.length} events. Unique votes: ${replayedTotal}\n`);

  // 3. Compare
  let consistent = (replayedTotal === total);
  if (consistent) {
    for (let i = 0; i < counts.length; i++) {
      if (replayedCounts[i] !== counts[i]) {
        consistent = false;
        break;
      }
    }
  }

  if (consistent) {
    console.log("✅ SUCCESS: Replayed tally matches official contract results.");
    process.exit(0);
  } else {
    console.error("❌ ERROR: TALLY MISMATCH! The replayed results do not match the contract.");
    console.log("Replayed Tally:");
    names.forEach((name, i) => {
      console.log(`  ${name}: ${replayedCounts[i]}`);
    });
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
