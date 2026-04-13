pragma circom 2.0.0;

/*
 * ZKVote — Voter Eligibility Circuit
 * ====================================
 * Proves a voter is eligible (holds a valid SBT in the Merkle tree)
 * and computes a deterministic nullifier to prevent double-voting.
 *
 * Private inputs (never leave the voter's device):
 *   - sbt_id       : the voter's Soulbound Token ID
 *   - secret       : a random salt generated once per voter
 *   - vote_choice  : the candidate index the voter selects
 *   - path_elements: sibling hashes along the Merkle proof path
 *   - path_indices : direction bits (0=left, 1=right) for each level
 *
 * Public inputs / outputs (visible on-chain):
 *   - merkle_root  : root of the registered-voter Merkle tree
 *   - nullifier    : Poseidon(sbt_id, secret) — unique per voter
 *   - candidate    : the chosen candidate index
 */

include "node_modules/circomlib/circuits/poseidon.circom";
include "node_modules/circomlib/circuits/mux1.circom";
include "node_modules/circomlib/circuits/comparators.circom";
include "node_modules/circomlib/circuits/bitify.circom";

// ─────────────────────────────────────────────────────────────────
//  Merkle Tree Membership Checker
//  Verifies that `leaf` is included in a tree with `root`
//  using the provided path. levels = depth of the tree.
// ─────────────────────────────────────────────────────────────────
template MerkleTreeChecker(levels) {
    signal input leaf;
    signal input root;
    signal input pathElements[levels];
    signal input pathIndices[levels];

    component hashers[levels];
    component mux[levels];

    signal levelHashes[levels + 1];
    levelHashes[0] <== leaf;

    for (var i = 0; i < levels; i++) {
        // Each path index must be 0 or 1
        pathIndices[i] * (pathIndices[i] - 1) === 0;

        hashers[i] = Poseidon(2);
        mux[i]     = MultiMux1(2);

        // mux selects order: if pathIndices[i]==0, leaf is left child
        mux[i].c[0][0] <== levelHashes[i];
        mux[i].c[0][1] <== pathElements[i];
        mux[i].c[1][0] <== pathElements[i];
        mux[i].c[1][1] <== levelHashes[i];
        mux[i].s       <== pathIndices[i];

        hashers[i].inputs[0] <== mux[i].out[0];
        hashers[i].inputs[1] <== mux[i].out[1];

        levelHashes[i + 1] <== hashers[i].out;
    }

    // The final hash must equal the publicly known root
    root === levelHashes[levels];
}

// ─────────────────────────────────────────────────────────────────
//  Main: VoterEligibility
//  levels = 20 → supports 2^20 = 1,048,576 registered voters
// ─────────────────────────────────────────────────────────────────
template VoterEligibility(levels, maxCandidates) {

    // ── Private signals ──────────────────────────────────────────
    signal input sbt_id;
    signal input secret;
    signal input vote_choice;
    signal input path_elements[levels];
    signal input path_indices[levels];

    // ── Public signals ───────────────────────────────────────────
    signal input  merkle_root;
    signal output nullifier;
    signal output candidate;

    // ── 1. Compute nullifier = Poseidon(sbt_id, secret) ─────────
    //    This is deterministic per (voter, secret) and prevents
    //    double voting without revealing which SBT was used.
    component nullifierHasher = Poseidon(2);
    nullifierHasher.inputs[0] <== sbt_id;
    nullifierHasher.inputs[1] <== secret;
    nullifier <== nullifierHasher.out;

    // ── 2. Compute SBT leaf = Poseidon(sbt_id) ──────────────────
    component leafHasher = Poseidon(1);
    leafHasher.inputs[0] <== sbt_id;

    // ── 3. Verify Merkle membership ──────────────────────────────
    //    If the SBT is not in the registered-voter tree, the
    //    constraint system is unsatisfiable and proof generation fails.
    component merkleCheck = MerkleTreeChecker(levels);
    merkleCheck.leaf <== leafHasher.out;
    merkleCheck.root <== merkle_root;
    for (var i = 0; i < levels; i++) {
        merkleCheck.pathElements[i] <== path_elements[i];
        merkleCheck.pathIndices[i]  <== path_indices[i];
    }

    // ── 4. Range-check: vote_choice must be in [0, maxCandidates) ─
    component rangeCheck = LessThan(8);
    rangeCheck.in[0] <== vote_choice;
    rangeCheck.in[1] <== maxCandidates;
    rangeCheck.out === 1;

    // ── 5. Output the candidate index publicly ───────────────────
    candidate <== vote_choice;
}

// Instantiate with depth 20, 3 candidates
// Change maxCandidates at compile time to support more candidates
component main { public [merkle_root] } = VoterEligibility(20, 3);
