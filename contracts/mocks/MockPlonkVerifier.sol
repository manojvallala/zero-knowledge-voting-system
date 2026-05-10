// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title  MockPlonkVerifier
 * @notice IMPROVED: Test mock for the PLONK verifier (replaces MockGroth16Verifier).
 *         Exposes `setShouldVerify(bool)` to test both acceptance and rejection paths.
 *
 * @dev    Matches the IPlonkVerifier interface expected by ZKVote v2:
 *           verifyProof(bytes proof, uint[] pubSignals) → bool
 *
 *         Used exclusively in test/ZKVote.test.js and Hardhat local network.
 *         Never deployed to testnet or mainnet.
 */
contract MockPlonkVerifier {

    bool private _shouldVerify = true;

    /**
     * @notice Verify a PLONK proof.
     * @dev    Mock: returns `_shouldVerify` regardless of proof content.
     * @param  proof       Packed proof bytes (ignored in mock)
     * @param  pubSignals  Public signals array (ignored in mock)
     * @return True if `_shouldVerify == true`
     */
    function verifyProof(
        bytes  calldata proof,
        uint[] calldata pubSignals
    ) external view returns (bool) {
        proof; pubSignals; // suppress unused warnings
        return _shouldVerify;
    }

    /**
     * @notice Toggle proof acceptance for testing rejection paths.
     * @param  value true = accept all proofs, false = reject all proofs
     */
    function setShouldVerify(bool value) external {
        _shouldVerify = value;
    }
}
