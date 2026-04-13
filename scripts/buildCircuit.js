#!/usr/bin/env node
/**
 * buildCircuit.js — Compile the ZK circuit and generate proving/verification keys
 * Works on Windows, macOS, and Linux
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const CIRCUIT = "circuits/voter_eligibility.circom";
const BUILD = "build";
const PTAU_SIZE = 16; // 2^16 = 65536 constraints

console.log("======================================");
console.log(" ZKVote Circuit Build & Trusted Setup");
console.log("======================================\n");

// Create build directory
console.log("[0/7] Creating build directory...");
if (!fs.existsSync(BUILD)) {
  fs.mkdirSync(BUILD, { recursive: true });
}

try {
  // Step 1: Compile Circom circuit
  console.log("\n[1/7] Compiling Circom circuit...");
  const outputDir = path.join(BUILD, "circuit");
  execSync(
    `circom ${CIRCUIT} --r1cs --wasm --sym --output ${outputDir} --O2`,
    { stdio: "inherit" }
  );
  console.log(`      ✓ Compiled circuit to ${outputDir}`);

  // Rename for consistency
  const r1csPath = path.join(outputDir, "voter_eligibility.r1cs");
  const wasmDir = path.join(outputDir, "voter_eligibility_js");
  const wasmPath = path.join(wasmDir, "voter_eligibility.wasm");

  // Step 2: Print constraint info
  console.log("\n[2/7] Circuit constraint info:");
  execSync(`snarkjs r1cs info ${r1csPath}`, { stdio: "inherit" });

  // Step 3: Download or use existing PTAU
  const ptauPath = path.join(BUILD, `powersOfTau${PTAU_SIZE}_final.ptau`);
  console.log(`\n[3/7] Trusted setup (PTAU)...`);

  if (!fs.existsSync(ptauPath)) {
    console.log("      Downloading powers of tau (this may take a while)...");
    execSync(
      `snarkjs powersoftau download ${PTAU_SIZE} ${ptauPath}`,
      { stdio: "inherit" }
    );
  } else {
    console.log(`      ✓ Using existing: ${ptauPath}`);
  }

  // Step 4: Create zkey (proving key)
  console.log("\n[4/7] Creating zkey (proving key)...");
  const zkeyPath = path.join(BUILD, "circuit_final.zkey");
  execSync(
    `snarkjs groth16 setup ${r1csPath} ${ptauPath} ${zkeyPath}`,
    { stdio: "inherit" }
  );
  console.log(`      ✓ Created: ${zkeyPath}`);

  // Step 5: Export verification key
  console.log("\n[5/7] Exporting verification key...");
  const vkeyPath = path.join(BUILD, "vkey.json");
  execSync(`snarkjs zkey export verificationkey ${zkeyPath} ${vkeyPath}`, {
    stdio: "inherit",
  });
  console.log(`      ✓ Created: ${vkeyPath}`);

  // Step 6: Generate Solidity verifier
  console.log("\n[6/7] Generating Solidity verifier...");
  const verifierPath = path.join("contracts", "Groth16Verifier.sol");
  execSync(`snarkjs zkey export solidityverifier ${zkeyPath} ${verifierPath}`, {
    stdio: "inherit",
  });
  console.log(`      ✓ Generated: ${verifierPath}`);

  // Step 7: Copy artifacts to frontend
  console.log("\n[7/7] Copying artifacts to frontend...");
  const publicDir = path.join("frontend", "public");
  fs.mkdirSync(publicDir, { recursive: true });

  // Copy WASM
  const wasmDest = path.join(publicDir, "circuit.wasm");
  fs.copyFileSync(wasmPath, wasmDest);
  console.log(`      ✓ Copied: ${wasmDest}`);

  // Copy zkey
  const zkeyDest = path.join(publicDir, "circuit_final.zkey");
  fs.copyFileSync(zkeyPath, zkeyDest);
  console.log(`      ✓ Copied: ${zkeyDest}`);

  console.log("\n✅ Circuit build complete!");
  console.log("\nGenerated artifacts:");
  console.log("  • build/circuit.r1cs — Rank-1 constraint system");
  console.log("  • build/circuit_final.zkey — Proving key");
  console.log("  • build/vkey.json — Verification key");
  console.log("  • contracts/Groth16Verifier.sol — Solidity verifier");
  console.log("  • frontend/public/circuit.wasm — Browser witness generator");
  console.log("  • frontend/public/circuit_final.zkey — Browser proving key");
  console.log("\n✓ Ready to vote!\n");
} catch (err) {
  console.error("\n❌ Build failed:");
  console.error(err.message);
  process.exit(1);
}
