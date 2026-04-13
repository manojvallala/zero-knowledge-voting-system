// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * Placeholder verifier used until a real SnarkJS-generated verifier is added.
 *
 * Regenerate this file after circuit setup with:
 *   snarkjs zkey export solidityverifier circuit_final.zkey contracts/Groth16Verifier.sol
 *
 * This placeholder compiles, but it deliberately rejects every proof.
 */
contract Groth16Verifier {
    function verifyProof(
        uint[2] calldata,
        uint[2][2] calldata,
        uint[2] calldata,
        uint[3] calldata
    ) external pure returns (bool) {
        return false;
    }
}
