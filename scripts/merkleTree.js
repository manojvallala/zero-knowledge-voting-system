/**
 * merkleTree.js — Off-chain Merkle tree for voter registration
 * ==============================================================
 * Builds a Poseidon-hashed Merkle tree of registered voter SBT IDs.
 * The root is committed to the ZKVote contract before voting begins.
 * Each voter retrieves their Merkle proof to use as a private input
 * to the ZK circuit.
 *
 * Usage:
 *   const { buildVoterTree, getMerkleProof } = require('./merkleTree')
 *   const tree = buildVoterTree([1n, 2n, 3n, ...])
 *   const proof = getMerkleProof(tree, sbtId)
 *
 * Dependencies:
 *   npm install circomlibjs
 */

const { buildPoseidon } = require("circomlibjs");

let poseidon;

async function initPoseidon() {
  if (!poseidon) {
    poseidon = await buildPoseidon();
  }
  return poseidon;
}

/**
 * Hash a single field element (leaf = Poseidon(sbtId))
 */
async function hashLeaf(sbtId) {
  const p = await initPoseidon();
  return BigInt(p.F.toString(p([BigInt(sbtId)])));
}

/**
 * Hash two children to produce a parent node
 */
async function hashPair(left, right) {
  const p = await initPoseidon();
  return BigInt(p.F.toString(p([left, right])));
}

/**
 * Compute the zero value at each level of the tree.
 * Zero values fill empty leaves so the tree has a consistent structure.
 */
async function computeZeroValues(levels) {
  const zeros = new Array(levels + 1);
  zeros[0] = 0n; // empty leaf
  for (let i = 1; i <= levels; i++) {
    zeros[i] = await hashPair(zeros[i - 1], zeros[i - 1]);
  }
  return zeros;
}

/**
 * Build a Merkle tree of depth `levels` from an array of SBT IDs.
 *
 * @param {BigInt[]} sbtIds  Array of registered voter SBT IDs
 * @param {number}   levels  Tree depth (default: 20, supports 1M+ voters)
 * @returns {Object}  { root, layers, zeros, sbtIds }
 */
async function buildVoterTree(sbtIds, levels = 20) {
  if (sbtIds.length > 2 ** levels) {
    throw new Error(`Too many voters for tree depth ${levels}`);
  }

  const zeros    = await computeZeroValues(levels);
  const leafHashes = await Promise.all(sbtIds.map(id => hashLeaf(id)));

  // Build tree layer by layer
  const layers = [leafHashes];
  let current = leafHashes;

  if (current.length === 0) {
    for (let level = 0; level < levels; level++) {
      layers.push([zeros[level + 1]]);
    }
    return { root: zeros[levels], layers, zeros, sbtIds: [] };
  }

  for (let level = 0; level < levels; level++) {
    const next = [];
    for (let i = 0; i < current.length; i += 2) {
      const left  = current[i];
      const right = current[i + 1] !== undefined ? current[i + 1] : zeros[level];
      next.push(await hashPair(left, right));
    }
    layers.push(next);
    current = next;
  }

  const root = current[0];

  return { root, layers, zeros, sbtIds: sbtIds.map(BigInt) };
}

/**
 * Generate a Merkle proof for a given SBT ID.
 * Returns the path elements and indices needed by the ZK circuit.
 *
 * @param {Object}  tree   Result from buildVoterTree()
 * @param {BigInt}  sbtId  The voter's SBT ID
 * @returns {Object} { leaf, pathElements, pathIndices, root }
 */
async function getMerkleProof(tree, sbtId) {
  const { layers, sbtIds } = tree;

  // Find index of this voter in the leaf layer
  const leafHash = await hashLeaf(sbtId);
  const leafIndex = sbtIds.findIndex(id => BigInt(id) === BigInt(sbtId));

  if (leafIndex === -1) {
    throw new Error(`SBT ID ${sbtId} not found in voter tree`);
  }

  const pathElements = [];
  const pathIndices  = [];

  let idx = leafIndex;
  for (let level = 0; level < layers.length - 1; level++) {
    const isRight  = idx % 2 === 1;
    const siblingIdx = isRight ? idx - 1 : idx + 1;
    const sibling  = layers[level][siblingIdx] ?? tree.zeros[level];

    pathElements.push(sibling);
    pathIndices.push(isRight ? 1 : 0);

    idx = Math.floor(idx / 2);
  }

  return {
    leaf:         leafHash,
    pathElements: pathElements.map(e => e.toString()),
    pathIndices:  pathIndices,
    root:         tree.root.toString(),
  };
}

/**
 * Generate the full circuit input for a voter.
 * This object is passed directly to snarkjs.groth16.fullProve().
 *
 * @param {Object} params
 *   sbtId      : BigInt — voter's SBT token ID
 *   secret     : BigInt — voter's private random salt (store in localStorage)
 *   voteChoice : number — selected candidate index
 *   tree       : result from buildVoterTree()
 */
async function buildCircuitInput({ sbtId, secret, voteChoice, tree }) {
  const proof = await getMerkleProof(tree, sbtId);

  return {
    // Private inputs
    sbt_id:        sbtId.toString(),
    secret:        secret.toString(),
    vote_choice:   voteChoice.toString(),
    path_elements: proof.pathElements,
    path_indices:  proof.pathIndices,

    // Public input
    merkle_root:   proof.root,
  };
}

/**
 * Serialise a tree root to hex for on-chain use.
 */
function rootToHex(root) {
  return "0x" + root.toString(16).padStart(64, "0");
}

module.exports = {
  buildVoterTree,
  getMerkleProof,
  buildCircuitInput,
  hashLeaf,
  hashPair,
  rootToHex,
};
