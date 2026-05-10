/**
 * buildPlonk.js — ZKVote v2 Cross-Platform Circuit Builder
 * IMPROVED: Replaces build_plonk.sh with a Node.js script that works on
 *           Windows, macOS, and Linux.
 *
 * Requirements:
 * - circom (installed globally and in PATH)
 * - snarkjs (installed globally or accessible via npx)
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const BUILD_DIR = path.join(__dirname, "../build");
const CIRCUIT_NAME = "voter_eligibility_v2";
const PTAU_FILE = path.join(BUILD_DIR, "pot16_final.ptau");

function run(cmd) {
  console.log(`\n> ${cmd}`);
  try {
    execSync(cmd, { stdio: 'inherit' });
  } catch (e) {
    if (cmd.startsWith("circom")) {
      console.error(`\n❌ ERROR: 'circom' compiler not found.`);
      console.log("On Windows, download the binary from: https://github.com/iden3/circom/releases");
      console.log("Then rename it to 'circom.exe' and add it to your PATH.\n");
    } else {
      console.error(`FAILED: ${cmd}`);
    }
    process.exit(1);
  }
}

async function main() {
  if (!fs.existsSync(BUILD_DIR)) {
    fs.mkdirSync(BUILD_DIR, { recursive: true });
  }

  // 0. Verify PTAU exists
  if (!fs.existsSync(PTAU_FILE)) {
    console.error(`ERROR: Missing ${PTAU_FILE}`);
    console.log("Please run 'npm run ptau' first.");
    process.exit(1);
  }

  console.log(`\n╔══════════════════════════════════════════════╗`);
  console.log(`║      ZKVote v2 — PLONK Circuit Build         ║`);
  console.log(`╚══════════════════════════════════════════════╝`);

  // 1. Compile Circuit
  console.log("\n[1/5] Compiling circuit with circom...");
  run(`circom circuits/${CIRCUIT_NAME}.circom --r1cs --wasm --sym -o build`);

  // 2. PLONK Setup (Universal Trusted Setup)
  console.log("\n[2/5] Performing PLONK setup (no trusted setup ceremony needed)...");
  run(`npx snarkjs plonk setup build/${CIRCUIT_NAME}.r1cs ${PTAU_FILE} build/${CIRCUIT_NAME}_plonk.zkey`);

  // 3. Export Verification Key
  console.log("\n[3/5] Exporting verification key...");
  run(`npx snarkjs zkey export verificationkey build/${CIRCUIT_NAME}_plonk.zkey build/verification_key.json`);

  // 4. Export Solidity Verifier
  console.log("\n[4/5] Exporting Solidity verifier...");
  run(`npx snarkjs zkey export solidityverifier build/${CIRCUIT_NAME}_plonk.zkey contracts/PlonkVerifier.sol`);

  // Fix the Solidity version in the generated verifier to match project (0.8.28)
  const verifierPath = path.join(__dirname, "../contracts/PlonkVerifier.sol");
  let verifierCode = fs.readFileSync(verifierPath, 'utf8');
  verifierCode = verifierCode.replace(/pragma solidity \^?[0-9.]+/g, "pragma solidity ^0.8.28");
  fs.writeFileSync(verifierPath, verifierCode);

  // 5. Sync artifacts to frontend
  console.log("\n[5/5] Syncing artifacts to frontend...");
  const frontendBuildDir = path.join(__dirname, "../frontend/public/build");
  if (!fs.existsSync(frontendBuildDir)) {
    fs.mkdirSync(frontendBuildDir, { recursive: true });
  }

  // Copy .wasm and .zkey for frontend prover
  const wasmSrc = path.join(BUILD_DIR, `${CIRCUIT_NAME}_js/${CIRCUIT_NAME}.wasm`);
  const zkeySrc = path.join(BUILD_DIR, `${CIRCUIT_NAME}_plonk.zkey`);

  if (fs.existsSync(wasmSrc)) {
    fs.copyFileSync(wasmSrc, path.join(frontendBuildDir, `${CIRCUIT_NAME}.wasm`));
  }
  if (fs.existsSync(zkeySrc)) {
    fs.copyFileSync(zkeySrc, path.join(frontendBuildDir, `${CIRCUIT_NAME}_plonk.zkey`));
  }

  console.log("\n✓ Circuit build complete!");
  console.log("✓ PlonkVerifier.sol updated.");
  console.log("✓ Frontend artifacts synced to public/build/\n");
}

main().catch(console.error);
