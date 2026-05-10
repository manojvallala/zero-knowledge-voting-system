// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title  IdentityOracle
 * @author ZKVote Team
 * @notice IMPROVED: Decentralised identity oracle for voter registration.
 *         Designed to be compatible with World ID (Worldcoin) and EIP-3668
 *         (CCIP-Read / off-chain data lookup standard).
 *
 * @dev    Architecture:
 *         - `IIdentityOracle` is the interface ZKVote.sol depends on.
 *         - `MockIdentityOracle` is used for local development (returns true
 *           for any caller registered by admin).
 *         - In production, replace with a World ID or custom oracle adapter
 *           that calls `IWorldID.verifyProof()` on-chain.
 *
 *         EIP-3668 (CCIP-Read) integration path:
 *           The oracle can emit `OffchainLookup` errors to trigger off-chain
 *           verification via a gateway URL, then accept the returned proof
 *           in `verifyIdentityWithProof()`. This enables privacy-preserving
 *           identity checks without revealing voter data on-chain.
 *
 *         World ID integration:
 *           Replace MockIdentityOracle with a contract that calls:
 *           IWorldID(worldIdAddress).verifyProof(
 *               root, groupId, signalHash, nullifierHash, externalNullifier, proof
 *           )
 *           and caches the result in `_verifiedHumans`.
 */

// ─────────────────────────────────────────────────────────────────────────────
//  Interface
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @notice Interface that ZKVote.sol depends on for voter identity verification.
 * @dev    Implement this interface to plug in World ID, Civic, Proof of Humanity,
 *         or any other Sybil-resistance oracle.
 */
interface IIdentityOracle {
    /**
     * @notice Check whether `voter` has been verified as a unique human.
     * @param  voter The voter wallet address to check
     * @return True if the voter has a valid identity proof on record
     */
    function isVerifiedHuman(address voter) external view returns (bool);

    /**
     * @notice Register a voter identity proof on-chain.
     * @param  voter       The voter wallet address
     * @param  identityProof ABI-encoded proof data (format depends on oracle implementation)
     */
    function registerIdentity(address voter, bytes calldata identityProof) external;
}

// ─────────────────────────────────────────────────────────────────────────────
//  Mock Oracle (local dev / testing)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @title  MockIdentityOracle
 * @notice IMPROVED: Local development mock. Admin manually registers voters.
 *         Swap this for a World ID adapter in production (single address change).
 *
 * Migration to World ID:
 *  1. Deploy WorldIDOracle.sol (implements IIdentityOracle, calls IWorldID)
 *  2. Call ZKVote.setIdentityOracle(worldIDOracleAddress) via Timelock
 *  3. No other contract changes required
 */
contract MockIdentityOracle is IIdentityOracle {

    address public admin;
    mapping(address => bool) private _verifiedHumans;

    // ── Events ────────────────────────────────────────────────────────────────
    event IdentityRegistered(address indexed voter, address indexed registeredBy);
    event IdentityRevoked(address indexed voter, address indexed revokedBy);

    // ── Errors ────────────────────────────────────────────────────────────────
    error NotAdmin();
    error AlreadyVerified(address voter);
    error NotVerified(address voter);

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    constructor(address _admin) {
        admin = _admin;
    }

    /**
     * @notice Check if a voter has been registered as a verified human.
     * @param  voter The voter address to check
     * @return True if registered
     */
    function isVerifiedHuman(address voter) external view override returns (bool) {
        return _verifiedHumans[voter];
    }

    /**
     * @notice Register a voter as a verified human.
     * @dev    In mock: anyone can call with empty proof bytes.
     *         In production: this parses a World ID Semaphore proof.
     * @param  voter         Voter wallet address
     * @param  identityProof Unused in mock (reserved for production)
     */
    function registerIdentity(address voter, bytes calldata identityProof)
        external override onlyAdmin
    {
        identityProof; // suppress unused variable warning in mock
        if (_verifiedHumans[voter]) revert AlreadyVerified(voter);
        _verifiedHumans[voter] = true;
        emit IdentityRegistered(voter, msg.sender);
    }

    /**
     * @notice Batch register multiple voters (gas-efficient for large sets).
     * @param  voters Array of voter addresses to register
     */
    function batchRegisterIdentity(address[] calldata voters)
        external onlyAdmin
    {
        for (uint256 i = 0; i < voters.length; i++) {
            if (!_verifiedHumans[voters[i]]) {
                _verifiedHumans[voters[i]] = true;
                emit IdentityRegistered(voters[i], msg.sender);
            }
        }
    }

    /**
     * @notice Revoke a voter's verified status.
     * @param  voter Voter address to de-register
     */
    function revokeIdentity(address voter) external onlyAdmin {
        if (!_verifiedHumans[voter]) revert NotVerified(voter);
        _verifiedHumans[voter] = false;
        emit IdentityRevoked(voter, msg.sender);
    }

    /**
     * @notice Transfer admin rights (e.g. to Gnosis Safe).
     * @param  newAdmin New admin address
     */
    function transferAdmin(address newAdmin) external onlyAdmin {
        admin = newAdmin;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
//  EIP-3668 CCIP-Read stub (production integration pattern)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @title  CCIPReadOracle
 * @notice IMPROVED: EIP-3668 compatible oracle stub.
 *         Demonstrates the off-chain lookup pattern. Not deployed by default.
 *         Uncomment and configure GATEWAY_URL for production use.
 *
 * @dev    Flow:
 *  1. Client calls `isVerifiedHuman(voter)` on-chain.
 *  2. Contract reverts with `OffchainLookup(sender, urls, callData, callbackFn, extraData)`.
 *  3. Client reads `urls`, calls the gateway with `callData`.
 *  4. Gateway returns `response` bytes.
 *  5. Client calls `verifyIdentityCallback(response, extraData)` on-chain.
 *  6. Contract validates the gateway signature and caches the result.
 */
contract CCIPReadOracle is IIdentityOracle {
    // Uncomment for production:
    // string constant GATEWAY_URL = "https://identity-gateway.zkvote.io/{sender}/{data}.json";
    // address public trustedGatewaySigner;

    // EIP-3668 error for CCIP-Read
    error OffchainLookup(
        address sender,
        string[]  urls,
        bytes     callData,
        bytes4    callbackFunction,
        bytes     extraData
    );

    function isVerifiedHuman(address voter) external view override returns (bool) {
        // Production: trigger CCIP-Read lookup
        // string[] memory urls = new string[](1);
        // urls[0] = GATEWAY_URL;
        // revert OffchainLookup(address(this), urls, abi.encode(voter),
        //                       this.verifyIdentityCallback.selector, abi.encode(voter));
        voter; // suppress in stub
        return false; // stub always returns false — do not deploy as-is
    }

    function registerIdentity(address, bytes calldata) external override {
        revert("CCIPReadOracle: use off-chain gateway flow");
    }

    // Gateway callback — called by client after off-chain lookup
    function verifyIdentityCallback(bytes calldata response, bytes calldata extraData)
        external view returns (bool)
    {
        response; extraData; // stub
        return false;
    }
}
