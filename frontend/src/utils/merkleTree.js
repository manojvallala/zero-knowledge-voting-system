// utils/poseidon.js
// Wrapper around circomlibjs Poseidon hash for browser use
import { buildPoseidon } from "circomlibjs";

let _poseidon = null;

async function getPoseidon() {
  if (!_poseidon) _poseidon = await buildPoseidon();
  return _poseidon;
}

/**
 * Compute Poseidon hash of an array of BigInts.
 * Returns a BigInt.
 */
export async function poseidonHash(inputs) {
  const p = await getPoseidon();
  return BigInt(p.F.toString(p(inputs.map(BigInt))));
}

// utils/merkleTree.js
// Browser-side Merkle tree (mirrors scripts/merkleTree.js)

async function hashLeaf(sbtId) {
  return poseidonHash([BigInt(sbtId)]);
}

async function hashPair(left, right) {
  return poseidonHash([left, right]);
}

async function computeZeroValues(levels) {
  const zeros = new Array(levels + 1);
  zeros[0] = 0n;
  for (let i = 1; i <= levels; i++) {
    zeros[i] = await hashPair(zeros[i - 1], zeros[i - 1]);
  }
  return zeros;
}

/**
 * Build a Poseidon Merkle tree from an array of SBT IDs.
 * @param {BigInt[]} sbtIds
 * @param {number}   levels  default 20
 */
export async function buildVoterTree(sbtIds, levels = 20) {
  if (sbtIds.length > 2 ** levels) {
    throw new Error(`Too many voters for tree depth ${levels}`);
  }

  const zeros    = await computeZeroValues(levels);
  const leafHashes = await Promise.all(sbtIds.map(hashLeaf));
  const layers = [leafHashes];
  let current  = leafHashes;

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

  return { root: current[0], layers, zeros, sbtIds: sbtIds.map(BigInt) };
}

/**
 * Generate a Merkle proof for a voter's SBT ID.
 */
export async function getMerkleProof(tree, sbtId) {
  const { layers, zeros, sbtIds } = tree;
  const leafHash = await hashLeaf(sbtId);
  const leafIndex = sbtIds.findIndex(id => BigInt(id) === BigInt(sbtId));
  if (leafIndex === -1) throw new Error(`SBT ID ${sbtId} not in voter tree`);

  const pathElements = [];
  const pathIndices  = [];
  let idx = leafIndex;

  for (let level = 0; level < layers.length - 1; level++) {
    const isRight    = idx % 2 === 1;
    const siblingIdx = isRight ? idx - 1 : idx + 1;
    const sibling    = layers[level][siblingIdx] ?? zeros[level];
    pathElements.push(sibling.toString());
    pathIndices.push(isRight ? 1 : 0);
    idx = Math.floor(idx / 2);
  }

  return {
    leaf:         leafHash.toString(),
    pathElements,
    pathIndices,
    root:         tree.root.toString(),
  };
}
