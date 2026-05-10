// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title  StealthRegistry
 * @author ZKVote Team
 * @notice IMPROVED: EIP-5564 compatible stealth meta-address registry.
 *         Allows voters to delink their real wallet from their SBT on-chain
 *         by receiving their SBT at a stealth address.
 *
 * @dev    EIP-5564 stealth address scheme:
 *         1. Recipient generates a stealth meta-address: (spending key, viewing key).
 *         2. Sender calls `announce()` with a fresh ephemeral key and encrypted metadata.
 *         3. Recipient scans `Announcement` events, tries to decrypt with their viewing key.
 *         4. If decryption succeeds, the recipient can spend from the stealth address.
 *
 *         In ZKVote v2:
 *         - Voters register their stealth meta-address via SoulboundToken.setStealthMetaAddress()
 *           (stored in SBT contract) and optionally here for public discoverability.
 *         - The election registrar can issue SBTs to stealth addresses, making the
 *           SBT-to-wallet link computationally unlinkable on-chain.
 *         - The ZK circuit uses the SBT ID (not the wallet address) as the private input,
 *           so stealth addresses don't break proof generation.
 *
 *         EIP-5564 scheme identifiers:
 *           0 = secp256k1 + AES-128-CTR (standard)
 *           1 = secp256k1 + AES-256-GCM
 *
 * @custom:eip EIP-5564
 */
contract StealthRegistry {

    // ── Structs ───────────────────────────────────────────────────────────────

    /**
     * @notice Stealth meta-address record for a voter.
     * @dev    Follows EIP-5564 § 2 — meta-address format:
     *         `st:<chainId>:<schemeId>:<spendingPublicKey>:<viewingPublicKey>`
     *         Encoded as bytes for on-chain storage flexibility.
     */
    struct StealthMetaAddress {
        uint256 schemeId;      ///< EIP-5564 scheme identifier
        bytes   metaAddress;   ///< Packed spending + viewing public keys
        uint256 registeredAt;  ///< Block timestamp of registration
    }

    // ── State ─────────────────────────────────────────────────────────────────

    /// @notice Voter address → stealth meta-address record.
    mapping(address => StealthMetaAddress) public stealthRecords;

    /// @notice Stealth address → ephemeral public key (for scanning).
    mapping(address => bytes) public ephemeralKeys;

    // ── Events ────────────────────────────────────────────────────────────────

    /**
     * @notice IMPROVED: EIP-5564 compliant announcement event.
     * @dev    Scanners listen to this event to find stealth payments directed at them.
     *         `schemeId`      — Key derivation scheme
     *         `stealthAddress`— The one-time stealth address funds were sent to
     *         `caller`        — Sender (registrar or voter themselves)
     *         `ephemeralPubKey` — One-time public key for ECDH
     *         `metadata`      — Encrypted view tag + optional payload
     */
    event Announcement(
        uint256 indexed schemeId,
        address indexed stealthAddress,
        address indexed caller,
        bytes   ephemeralPubKey,
        bytes   metadata
    );

    /**
     * @notice Emitted when a voter registers their stealth meta-address.
     */
    event StealthMetaAddressRegistered(
        address indexed voter,
        uint256         schemeId,
        bytes           metaAddress
    );

    // ── Errors ────────────────────────────────────────────────────────────────
    error InvalidScheme(uint256 schemeId);
    error EmptyMetaAddress();
    error EmptyEphemeralKey();

    // ── Core: announce a stealth transaction ──────────────────────────────────

    /**
     * @notice IMPROVED: Announce a stealth transfer so the recipient can discover it.
     * @dev    Called by the registrar when issuing an SBT to a stealth address.
     *         The recipient scans `Announcement` events and tries ECDH with their
     *         viewing key to find their stealth address.
     * @param  schemeId       EIP-5564 scheme identifier (0 = secp256k1+AES-128-CTR)
     * @param  stealthAddress The stealth address that received the SBT
     * @param  ephemeralPubKey One-time ephemeral public key for ECDH derivation
     * @param  metadata       Encrypted metadata bytes (view tag, optional payload)
     */
    function announce(
        uint256 schemeId,
        address stealthAddress,
        bytes   calldata ephemeralPubKey,
        bytes   calldata metadata
    ) external {
        if (schemeId > 1) revert InvalidScheme(schemeId);
        if (ephemeralPubKey.length == 0) revert EmptyEphemeralKey();

        ephemeralKeys[stealthAddress] = ephemeralPubKey;

        emit Announcement(
            schemeId,
            stealthAddress,
            msg.sender,
            ephemeralPubKey,
            metadata
        );
    }

    // ── Core: register a stealth meta-address ─────────────────────────────────

    /**
     * @notice IMPROVED: Register your stealth meta-address for discoverability.
     * @dev    Callers post their stealth meta-address so senders (registrars)
     *         can look it up to issue SBTs to the correct stealth address.
     *         This does NOT reveal which stealth address is yours — only the
     *         public keys needed to DERIVE stealth addresses for you.
     * @param  schemeId    EIP-5564 scheme identifier
     * @param  metaAddress Packed spending + viewing public key bytes
     */
    function registerStealthMetaAddress(
        uint256 schemeId,
        bytes   calldata metaAddress
    ) external {
        if (schemeId > 1) revert InvalidScheme(schemeId);
        if (metaAddress.length == 0) revert EmptyMetaAddress();

        stealthRecords[msg.sender] = StealthMetaAddress({
            schemeId:     schemeId,
            metaAddress:  metaAddress,
            registeredAt: block.timestamp
        });

        emit StealthMetaAddressRegistered(msg.sender, schemeId, metaAddress);
    }

    // ── View helpers ──────────────────────────────────────────────────────────

    /**
     * @notice Look up a voter's stealth meta-address record.
     * @param  voter Voter wallet address
     * @return schemeId     EIP-5564 scheme identifier
     * @return metaAddress  Packed public keys
     * @return registeredAt Block timestamp of registration (0 if not registered)
     */
    function getStealthRecord(address voter)
        external view
        returns (uint256 schemeId, bytes memory metaAddress, uint256 registeredAt)
    {
        StealthMetaAddress storage rec = stealthRecords[voter];
        return (rec.schemeId, rec.metaAddress, rec.registeredAt);
    }

    /**
     * @notice Check whether a voter has registered a stealth meta-address.
     * @param  voter Voter wallet address
     * @return True if a stealth meta-address is on record
     */
    function hasStealthRecord(address voter) external view returns (bool) {
        return stealthRecords[voter].registeredAt > 0;
    }

    /**
     * @notice Retrieve the ephemeral public key stored for a stealth address.
     * @param  stealthAddress The stealth address to look up
     * @return The ephemeral public key bytes (empty if not announced)
     */
    function getEphemeralKey(address stealthAddress)
        external view returns (bytes memory)
    {
        return ephemeralKeys[stealthAddress];
    }
}
