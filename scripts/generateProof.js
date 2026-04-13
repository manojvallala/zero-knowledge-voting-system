/**
 * generateProof.js — CLI proof generation for testing
 * =====================================================
 * Generates a Groth16 proof for a given voter without using the browser.
 * Useful for testing the circuit and verifier contract.
 *
 * Usage:
 *   node scripts/generateProof.js <sbtId> <secret> <voteChoice>
 *
 * Example:
 *   node scripts/generateProof.js 1 123456789 0
 *
 * Output:
 *   build/proof.json        — Groth16 proof
 *   build/publicSignals.json — Public signals (nullifier, candidate)
 *   build/calldata.txt      — Solidity castVote() calldata
 */

const snarkjs  = require("snarkjs");
const path     = require("path");
const fs       = require("fs");
const { buildVoterTree, getMerkleProof, buildCircuitInput } = require("./merkleTree");

const WASM_PATH = path.join(__dirname, "../build/voter_eligibility_js/voter_eligibility.wasm");
const ZKEY_PATH = path.join(__dirname, "../build/voter_eligibility_final.zkey");
const VKEY_PATH = path.join(__dirname, "../build/vkey.json");
const OUT_DIR   = path.join(__dirname, "../build");

async function main() {
  const [,, sbtIdArg, secretArg, choiceArg] = process.argv;

  if (!sbtIdArg || !secretArg || choiceArg === undefined) {
    console.log("Usage: node scripts/generateProof.js <sbtId> <secret> <voteChoice>");
    console.log("  sbtId      : integer (voter's SBT token ID)");
    console.log("  secret     : large integer (voter's private salt)");
    console.log("  voteChoice : 0, 1, or 2 (candidate index)");
    process.exit(1);
  }

  // Check circuit files exist
  if (!fs.existsSync(WASM_PATH) || !fs.existsSync(ZKEY_PATH)) {
    console.error("Circuit files not found. Run: ./scripts/buildCircuit.sh");
    process.exit(1);
  }

  const sbtId      = BigInt(sbtIdArg);
  const secret     = BigInt(secretArg);
  const voteChoice = parseInt(choiceArg, 10);

  console.log("=== ZKVote Proof Generation ===");
  console.log(`SBT ID:      ${sbtId}`);
  console.log(`Vote choice: ${voteChoice}`);

  // Build a small test Merkle tree containing this voter
  // In production, fetch all SBT IDs from the contract event log
  console.log("\nBuilding Merkle tree...");
  const voterIds = [sbtId, sbtId + 1n, sbtId + 2n]; // minimal test tree
  const tree     = await buildVoterTree(voterIds);
  console.log(`  Root: 0x${tree.root.toString(16).padStart(64,"0")}`);

  // Build circuit input
  console.log("\nBuilding circuit input...");
  const input = await buildCircuitInput({ sbtId, secret, voteChoice, tree });
  console.log("  Private inputs prepared (not shown)");
  console.log(`  Public: merkle_root = ${input.merkle_root}`);

  // Generate proof
  console.log("\nGenerating Groth16 proof...");
  const startTime = Date.now();
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(
    input,
    WASM_PATH,
    ZKEY_PATH
  );
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
  console.log(`  Proof generated in ${elapsed}s`);

  // Verify locally
  console.log("\nVerifying proof locally...");
  const vkey   = JSON.parse(fs.readFileSync(VKEY_PATH));
  const isValid = await snarkjs.groth16.verify(vkey, publicSignals, proof);
  console.log(`  Local verification: ${isValid ? "✓ VALID" : "✗ INVALID"}`);

  if (!isValid) {
    console.error("Proof is invalid! Check your circuit and inputs.");
    process.exit(1);
  }

  // Export Solidity calldata
  const calldataStr = await snarkjs.groth16.exportSolidityCallData(proof, publicSignals);

  // Save outputs
  fs.writeFileSync(path.join(OUT_DIR, "proof.json"),         JSON.stringify(proof, null, 2));
  fs.writeFileSync(path.join(OUT_DIR, "publicSignals.json"), JSON.stringify(publicSignals, null, 2));
  fs.writeFileSync(path.join(OUT_DIR, "calldata.txt"),       calldataStr);

  console.log("\n=== Outputs ===");
  console.log(`  Proof:         build/proof.json`);
  console.log(`  Public signals:build/publicSignals.json`);
  console.log(`  Calldata:      build/calldata.txt`);

  // Show public signals
  console.log("\n=== Public Signals ===");
  console.log(`  nullifier : ${publicSignals[0]}`);
  console.log(`  candidate : ${publicSignals[1]}`);

  console.log("\nTo submit on-chain:");
  console.log("  npx hardhat run scripts/submitVote.js --network localhost");
}

main().catch(err => {
  console.error("Error:", err);
  process.exit(1);
});
