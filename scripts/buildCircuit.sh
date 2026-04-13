#!/usr/bin/env bash
# =============================================================================
# buildCircuit.sh — Compile the ZK circuit and generate proving/verification keys
# =============================================================================
# Prerequisites:
#   npm install -g circom snarkjs
#   npm install circomlib
#
# Usage:
#   chmod +x scripts/buildCircuit.sh
#   ./scripts/buildCircuit.sh
#
# Output files:
#   build/circuit.r1cs          — Rank-1 constraint system
#   build/circuit.wasm          — WASM witness generator (used in browser)
#   build/circuit.sym           — Symbol table (for debugging)
#   build/circuit_final.zkey    — Proving key (after trusted setup)
#   build/vkey.json             — Verification key (public)
#   contracts/Groth16Verifier.sol — Auto-generated Solidity verifier
#   frontend/public/circuit.wasm  — Copied for browser use
#   frontend/public/circuit_final.zkey — Copied for browser use
# =============================================================================

set -e  # Exit on any error
CIRCUIT="circuits/voter_eligibility.circom"
BUILD="build"
PTAU_SIZE=16   # 2^16 = 65536 constraints — sufficient for depth-20 Merkle tree

echo "======================================"
echo " ZKVote Circuit Build & Trusted Setup"
echo "======================================"

# ── Create build directory ─────────────────────────────────────────────────
mkdir -p $BUILD

# ── Step 1: Compile Circom circuit ────────────────────────────────────────
echo ""
echo "[1/7] Compiling Circom circuit..."
circom $CIRCUIT \
  --r1cs --wasm --sym \
  --output $BUILD \
  --O2   # Optimise constraint count

echo "      Compiled: $BUILD/voter_eligibility.r1cs"
echo "      WASM:     $BUILD/voter_eligibility_js/voter_eligibility.wasm"

# ── Step 2: Print constraint count ───────────────────────────────────────
echo ""
echo "[2/7] Circuit info:"
snarkjs r1cs info $BUILD/voter_eligibility.r1cs

# ── Step 3: Powers of Tau ceremony (Phase 1) ─────────────────────────────
# In production: use an existing trusted Powers of Tau file from:
# https://github.com/iden3/snarkjs#7-prepare-phase-2
echo ""
echo "[3/7] Starting Powers of Tau ceremony (Phase 1)..."
if [ ! -f "$BUILD/pot${PTAU_SIZE}_0000.ptau" ]; then
  snarkjs powersoftau new bn128 $PTAU_SIZE $BUILD/pot${PTAU_SIZE}_0000.ptau -v
fi

echo "      Contributing to Phase 1..."
snarkjs powersoftau contribute \
  $BUILD/pot${PTAU_SIZE}_0000.ptau \
  $BUILD/pot${PTAU_SIZE}_0001.ptau \
  --name="ZKVote First Contribution" \
  -v -e="random entropy for contribution 1"

# ── Step 4: Phase 2 preparation ──────────────────────────────────────────
echo ""
echo "[4/7] Preparing Phase 2..."
snarkjs powersoftau prepare phase2 \
  $BUILD/pot${PTAU_SIZE}_0001.ptau \
  $BUILD/pot${PTAU_SIZE}_final.ptau \
  -v

# ── Step 5: Groth16 circuit-specific setup ───────────────────────────────
echo ""
echo "[5/7] Running Groth16 circuit setup (Phase 2)..."
snarkjs groth16 setup \
  $BUILD/voter_eligibility.r1cs \
  $BUILD/pot${PTAU_SIZE}_final.ptau \
  $BUILD/voter_eligibility_0000.zkey

echo "      Contributing to Phase 2 (add more contributors for production!)..."
snarkjs zkey contribute \
  $BUILD/voter_eligibility_0000.zkey \
  $BUILD/voter_eligibility_final.zkey \
  --name="ZKVote Phase2 Contribution" \
  -v -e="more random entropy for zkey"

# ── Step 6: Export verification key ──────────────────────────────────────
echo ""
echo "[6/7] Exporting verification key..."
snarkjs zkey export verificationkey \
  $BUILD/voter_eligibility_final.zkey \
  $BUILD/vkey.json

echo "      Verification key: $BUILD/vkey.json"

# ── Step 7: Export Solidity verifier ─────────────────────────────────────
echo ""
echo "[7/7] Generating Solidity verifier..."
snarkjs zkey export solidityverifier \
  $BUILD/voter_eligibility_final.zkey \
  contracts/Groth16Verifier.sol

echo "      Solidity verifier: contracts/Groth16Verifier.sol"

# ── Copy WASM + zkey to frontend/public ───────────────────────────────────
echo ""
echo "Copying artifacts to frontend..."
mkdir -p frontend/public
cp $BUILD/voter_eligibility_js/voter_eligibility.wasm frontend/public/circuit.wasm
cp $BUILD/voter_eligibility_final.zkey                frontend/public/circuit_final.zkey
cp $BUILD/vkey.json                                   frontend/public/vkey.json

echo ""
echo "======================================"
echo " Build complete!"
echo "======================================"
echo " Circuit:      $BUILD/voter_eligibility.r1cs"
echo " WASM:         frontend/public/circuit.wasm"
echo " Proving key:  frontend/public/circuit_final.zkey"
echo " Verif key:    frontend/public/vkey.json"
echo " Verifier.sol: contracts/Groth16Verifier.sol"
echo ""
echo "Next: npx hardhat run scripts/deploy.js --network mumbai"
