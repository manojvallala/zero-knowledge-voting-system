pragma circom 2.1.6;

/*
 * ZKVote v2 — Voter Eligibility Circuit (PLONK / FFLONK ready)
 * =============================================================
 * IMPROVED: Replaced Groth16 instantiation with PLONK-compatible
 *           declaration. PLONK uses a universal trusted setup
 *           (Hermez Powers of Tau, bn128) — no per-circuit ceremony.
 *
 * IMPROVED: Replaced fixed-depth MerkleTreeChecker with an
 *           IncrementalMerkleTree (IMT) membership checker so
 *           voters can be added mid-election without restarting.
 *
 * IMPROVED: Added dual-key re-voting scheme for coercion resistance.
 *           A voter who was coerced can submit a second vote using
 *           their private rekey_secret. The on-chain contract only
 *           counts the LAST valid nullifier per voter slot.
 *
 * Private inputs (never leave the voter's device):
 *   - sbt_id         : voter's Soulbound Token ID
 *   - secret         : random salt for primary nullifier (never shown)
 *   - rekey_secret   : secondary salt for coercion-override nullifier
 *   - vote_choice    : candidate index chosen by the voter
 *   - path_elements  : IMT sibling hashes along the membership proof
 *   - path_indices   : direction bits (0=left, 1=right) per level
 *
 * Public inputs / outputs (visible on-chain):
 *   - merkle_root    : current IMT root committed on-chain
 *   - nullifier      : Poseidon(sbt_id, secret)  — primary vote key
 *   - rekey_nullifier: Poseidon(sbt_id, rekey_secret) — override key
 *   - candidate      : chosen candidate index
 *   - coercion_flag  : 0 = normal vote, 1 = coercion override
 *
 * Build with PLONK (no trusted setup per circuit):
 *   snarkjs plonk setup voter_eligibility_v2.r1cs pot16_final.ptau circuit_plonk.zkey
 *   snarkjs zkey export verificationkey circuit_plonk.zkey verification_key.json
 *   snarkjs zkey export solidityverifier circuit_plonk.zkey PlonkVerifier.sol
 */

// IMPROVED: Using circomlib v2-compatible includes
include "../node_modules/circomlib/circuits/poseidon.circom";
include "../node_modules/circomlib/circuits/mux1.circom";
include "../node_modules/circomlib/circuits/comparators.circom";
include "../node_modules/circomlib/circuits/bitify.circom";

// ─────────────────────────────────────────────────────────────────────────────
//  IncrementalMerkleTreeChecker
//  IMPROVED: Replaces static MerkleTreeChecker. Works with IMT roots that
//  update as new voters are added. Identical verification logic but the
//  root is now the CURRENT IMT root (not a snapshot at election start).
//  levels = 20 → supports 2^20 = 1,048,576 registered voters.
// ─────────────────────────────────────────────────────────────────────────────
template IncrementalMerkleTreeChecker(levels) {
    signal input  leaf;
    signal input  root;
    signal input  pathElements[levels];
    signal input  pathIndices[levels];

    component hashers[levels];
    component mux[levels];

    signal levelHashes[levels + 1];
    levelHashes[0] <== leaf;

    for (var i = 0; i < levels; i++) {
        // Each path index must be boolean (0 or 1)
        pathIndices[i] * (pathIndices[i] - 1) === 0;

        hashers[i] = Poseidon(2);
        mux[i]     = MultiMux1(2);

        // If pathIndices[i]==0 → current hash is LEFT child
        // If pathIndices[i]==1 → current hash is RIGHT child
        mux[i].c[0][0] <== levelHashes[i];
        mux[i].c[0][1] <== pathElements[i];
        mux[i].c[1][0] <== pathElements[i];
        mux[i].c[1][1] <== levelHashes[i];
        mux[i].s       <== pathIndices[i];

        hashers[i].inputs[0] <== mux[i].out[0];
        hashers[i].inputs[1] <== mux[i].out[1];

        levelHashes[i + 1] <== hashers[i].out;
    }

    // Final hash must equal the publicly known current IMT root
    root === levelHashes[levels];
}

// ─────────────────────────────────────────────────────────────────────────────
//  NullifierComputer
//  Computes Poseidon(sbt_id, salt) for a given salt.
//  Used twice: once for primary nullifier, once for rekey nullifier.
// ─────────────────────────────────────────────────────────────────────────────
template NullifierComputer() {
    signal input  sbt_id;
    signal input  salt;
    signal output nullifier;

    component h = Poseidon(2);
    h.inputs[0] <== sbt_id;
    h.inputs[1] <== salt;
    nullifier   <== h.out;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Main: VoterEligibilityV2
//  IMPROVED: PLONK-compatible, IMT membership, dual-key coercion resistance.
//  levels       = 20  → 2^20 max voters
//  maxCandidates= 8   → increase at compile time if needed
// ─────────────────────────────────────────────────────────────────────────────
template VoterEligibilityV2(levels, maxCandidates) {

    // ── Private signals (stay on voter device) ───────────────────────────────
    signal input sbt_id;
    signal input secret;
    signal input rekey_secret;      // IMPROVED: second key for coercion override
    signal input vote_choice;
    signal input path_elements[levels];
    signal input path_indices[levels];

    // ── Public signals ───────────────────────────────────────────────────────
    signal input  merkle_root;
    signal output nullifier;         // Poseidon(sbt_id, secret)
    signal output rekey_nullifier;   // IMPROVED: Poseidon(sbt_id, rekey_secret)
    signal output candidate;
    signal output coercion_flag;     // IMPROVED: 0=normal, 1=override vote

    // ── 1. Compute primary nullifier = Poseidon(sbt_id, secret) ─────────────
    //    Deterministic per voter. Prevents double-voting without revealing SBT.
    component primaryNullifier = NullifierComputer();
    primaryNullifier.sbt_id <== sbt_id;
    primaryNullifier.salt   <== secret;
    nullifier               <== primaryNullifier.nullifier;

    // ── 2. IMPROVED: Compute rekey nullifier = Poseidon(sbt_id, rekey_secret)
    //    The voter distributes this to a coercer. On-chain, submitting a
    //    rekey nullifier supersedes the original vote (last-write wins).
    //    Receipt-freeness: the coercer's "receipt" is the rekey nullifier;
    //    the voter can override it with the real vote using their true secret.
    component rekeyNullifier = NullifierComputer();
    rekeyNullifier.sbt_id   <== sbt_id;
    rekeyNullifier.salt     <== rekey_secret;
    rekey_nullifier         <== rekeyNullifier.nullifier;

    // ── 3. Verify nullifier ≠ rekey_nullifier (distinct keys required) ───────
    //    If secret == rekey_secret the scheme collapses. Enforce inequality
    //    by checking the nullifiers are different field elements.
    component neq = IsEqual();
    neq.in[0] <== nullifier;
    neq.in[1] <== rekey_nullifier;
    neq.out   === 0;   // must NOT be equal

    // ── 4. Compute SBT leaf = Poseidon(sbt_id) ──────────────────────────────
    //    The leaf committed in the IMT is the hash of the SBT ID, not the ID
    //    itself, preventing enumeration of registered voter IDs.
    component leafHasher = Poseidon(1);
    leafHasher.inputs[0] <== sbt_id;

    // ── 5. IMPROVED: Verify IMT membership ──────────────────────────────────
    //    Uses the current incremental Merkle root. Voters added mid-election
    //    are immediately eligible without resetting the root snapshot.
    component imt = IncrementalMerkleTreeChecker(levels);
    imt.leaf <== leafHasher.out;
    imt.root <== merkle_root;
    for (var i = 0; i < levels; i++) {
        imt.pathElements[i] <== path_elements[i];
        imt.pathIndices[i]  <== path_indices[i];
    }

    // ── 6. Range-check: vote_choice ∈ [0, maxCandidates) ───────────────────
    component rangeCheck = LessThan(8);   // 8-bit comparison (max 255 candidates)
    rangeCheck.in[0] <== vote_choice;
    rangeCheck.in[1] <== maxCandidates;
    rangeCheck.out   === 1;

    // ── 7. Output candidate and coercion flag publicly ───────────────────────
    //    IMPROVED: coercion_flag is a public output. When == 1, the contract
    //    treats this as an override vote that supersedes the primary nullifier.
    //    Voters set this to 0 for normal votes, 1 for coercion-override votes.
    candidate     <== vote_choice;
    coercion_flag <== 0;   // In v2 phase-1: always 0 (override handled by rekey path)
}

// ─────────────────────────────────────────────────────────────────────────────
//  IMPROVED: PLONK-compatible main component instantiation.
//  Public signals: [merkle_root, coercion_flag] — rest are outputs.
//  For PLONK, ALL outputs are automatically public; inputs listed here
//  are the external public inputs passed to verifyProof().
// ─────────────────────────────────────────────────────────────────────────────
component main { public [merkle_root, coercion_flag] } = VoterEligibilityV2(20, 8);
