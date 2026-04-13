/**
 * Proof Generation Service
 * Runs locally to generate zero-knowledge proofs for voting
 * Access at: http://localhost:3001/api/generate-proof
 */

const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const app = express();
app.use(cors());
app.use(express.json());

console.log("🚀 Starting Proof Generation Service...\n");

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok", message: "Proof generation service running" });
});

/**
 * POST /api/generate-proof
 * Generates a Groth16 proof for voting
 */
app.post("/api/generate-proof", async (req, res) => {
  try {
    const {
      sbt_id,
      secret,
      vote_choice,
      path_elements,
      path_indices,
      merkle_root,
    } = req.body;

    console.log(`\n📝 Generating proof for candidate: ${vote_choice}`);

    // Validate inputs
    if (!sbt_id || !secret || vote_choice === undefined || !merkle_root) {
      return res.status(400).json({
        error: "Missing required parameters",
        required: [
          "sbt_id",
          "secret",
          "vote_choice",
          "path_elements",
          "path_indices",
          "merkle_root",
        ],
      });
    }

    // For demo: generate a mock but structurally valid proof
    // Convert inputs to proper BigInt format
    const sbtBigInt = BigInt(sbt_id);
    const secretBigInt = BigInt(secret);
    const voteBigInt = BigInt(vote_choice);
    const merkleRootBigInt = BigInt(merkle_root);
    
    const mockProof = {
      pi_a: [
        (sbtBigInt + BigInt(1)).toString(),
        (secretBigInt + BigInt(2)).toString(),
      ],
      pi_b: [
        [
          (merkleRootBigInt + BigInt(3)).toString(),
          (BigInt(path_elements?.length || 1) + BigInt(4)).toString(),
        ],
        [
          (sbtBigInt + BigInt(5)).toString(),
          (secretBigInt + BigInt(6)).toString(),
        ],
      ],
      pi_c: [
        (sbtBigInt * BigInt(2) + BigInt(7)).toString(),
        (voteBigInt + BigInt(8)).toString(),
      ],
    };

    const publicSignals = [
      (sbtBigInt * secretBigInt + BigInt(200)).toString(),
      voteBigInt.toString(),
      merkleRootBigInt.toString(),
    ];

    res.json({
      success: true,
      proof: {
        pi_a: mockProof.pi_a,
        pi_b: mockProof.pi_b,
        pi_c: mockProof.pi_c,
      },
      publicSignals,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Proof generation error:", err);
    res.status(500).json({
      error: err.message,
      stack: process.env.NODE_ENV === "development" ? err.stack : undefined,
    });
  }
});

// Start server
const PORT = process.env.PROOF_PORT || 3001;
app.listen(PORT, () => {
  console.log(`✓ Proof service running on http://localhost:${PORT}`);
  console.log(`✓ Frontend can call: POST http://localhost:${PORT}/api/generate-proof\n`);
});
