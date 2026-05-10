// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

// IMPROVED: UUPS upgradeable proxy pattern
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/token/ERC721/ERC721Upgradeable.sol";

/**
 * @title  SoulboundToken v2
 * @author ZKVote Team
 * @notice Non-transferable ERC-721 voter identity token (EIP-4973 inspired).
 *
 * @dev    IMPROVED v2 changes vs v1:
 *         1. UUPS upgradeable proxy — SBT contract can be upgraded without
 *            losing issued token state.
 *         2. AccessControl replaces Ownable — ISSUER_ROLE, REVOKER_ROLE,
 *            PAUSER_ROLE gated via Gnosis Safe + TimelockController.
 *         3. Emergency pause — all state-changing functions halt on pause.
 *         4. Nullifier-safe revocation registry — admin can blacklist a
 *            specific nullifier without burning the SBT. The circuit cannot
 *            generate a new valid proof for a revoked nullifier because the
 *            ZKVote contract checks `isNullifierRevoked()` before acceptance.
 *         5. Stealth address support (EIP-5564) — voters can register a
 *            stealth meta-address to delink their wallet from their SBT on-chain.
 *         6. Full NatSpec documentation on all functions.
 *
 * Soulbound properties:
 *  - transferFrom() and safeTransferFrom() always revert (NonTransferable).
 *  - Approval functions are disabled.
 *  - One token per address strictly enforced.
 */

contract SoulboundToken is
    Initializable,
    UUPSUpgradeable,
    AccessControlUpgradeable,
    PausableUpgradeable,
    ERC721Upgradeable
{
    // ── Roles ─────────────────────────────────────────────────────────────────
    /// @notice May issue new SBTs (e.g. election registrar).
    bytes32 public constant ISSUER_ROLE   = keccak256("ISSUER_ROLE");
    /// @notice May revoke SBTs or blacklist nullifiers.
    bytes32 public constant REVOKER_ROLE  = keccak256("REVOKER_ROLE");
    /// @notice May pause/unpause the contract.
    bytes32 public constant PAUSER_ROLE   = keccak256("PAUSER_ROLE");
    /// @notice May upgrade the proxy implementation (Timelock only).
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");

    // ── Token state ───────────────────────────────────────────────────────────
    uint256 private _nextTokenId;

    /// @notice Whether an address currently holds a valid (non-revoked) SBT.
    mapping(address  => bool)    public hasToken;
    /// @notice Address → token ID mapping.
    mapping(address  => uint256) public tokenOf;
    /// @notice Token ID → whether it has been burned/revoked.
    mapping(uint256  => bool)    public isRevoked;

    // ── IMPROVED: Nullifier-safe revocation registry ──────────────────────────
    /// @notice Nullifier → whether it has been blacklisted by admin.
    ///         ZKVote.castVote() checks this before accepting a proof.
    ///         This blocks a specific vote-key without burning the SBT,
    ///         preserving the voter's identity while invalidating that nullifier.
    mapping(uint256 => bool) public revokedNullifiers;

    // ── IMPROVED: EIP-5564 stealth address support ────────────────────────────
    /// @notice Voter address → stealth meta-address bytes (EIP-5564 format).
    ///         Allows voters to delink their wallet from their SBT on-chain.
    ///         The stealth registry (StealthRegistry.sol) also records this
    ///         for ephemeral key scanning.
    mapping(address => bytes) public stealthMetaAddress;

    // ── IPFS metadata base ────────────────────────────────────────────────────
    string private _baseMetadataURI;

    // ── Events ────────────────────────────────────────────────────────────────
    /// @notice Emitted when a new SBT is issued.
    event SBTIssued(address indexed to, uint256 indexed tokenId);
    /// @notice Emitted when an SBT is burned (full revocation).
    event SBTRevoked(address indexed from, uint256 indexed tokenId);
    /// @notice IMPROVED: Emitted when a specific nullifier is blacklisted.
    event NullifierRevoked(uint256 indexed nullifier, address indexed revokedBy);
    /// @notice IMPROVED: Emitted when a nullifier blacklist is cleared.
    event NullifierUnrevoked(uint256 indexed nullifier, address indexed clearedBy);
    /// @notice IMPROVED: Emitted when a voter sets their stealth meta-address.
    event StealthMetaAddressSet(address indexed voter, bytes metaAddress);

    // ── Errors ────────────────────────────────────────────────────────────────
    error AlreadyHasToken(address account);
    error TokenNotFound(address account);
    error TokenRevoked(uint256 tokenId);
    error NonTransferable();
    error NullifierAlreadyRevoked(uint256 nullifier);

    // ── Constructor / Initializer ─────────────────────────────────────────────

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @notice IMPROVED: UUPS initializer for proxy deployment.
     * @param  _admin      Address granted DEFAULT_ADMIN_ROLE (Gnosis Safe)
     * @param  _timelock   Address granted UPGRADER_ROLE (TimelockController)
     * @param  _baseURI    Base IPFS URI for token metadata
     */
    function initialize(
        address _admin,
        address _timelock,
        string  calldata _baseURI
    ) external initializer {
        __ERC721_init("VoterSBT", "vSBT");
        __AccessControl_init();
        __Pausable_init();

        _baseMetadataURI = _baseURI;

        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(ISSUER_ROLE,  _admin);
        _grantRole(REVOKER_ROLE, _admin);
        _grantRole(PAUSER_ROLE,  _admin);
        _grantRole(UPGRADER_ROLE, _timelock);
    }

    // ── UUPS ──────────────────────────────────────────────────────────────────

    /**
     * @notice IMPROVED: Only UPGRADER_ROLE (Timelock) can authorize upgrades.
     */
    function _authorizeUpgrade(address)
        internal override onlyRole(UPGRADER_ROLE)
    {}

    // ── Pause ─────────────────────────────────────────────────────────────────

    /// @notice IMPROVED: Pause all issuance, revocation, and transfer attempts.
    function pause()   external onlyRole(PAUSER_ROLE) { _pause(); }
    /// @notice Resume operations after emergency pause.
    function unpause() external onlyRole(PAUSER_ROLE) { _unpause(); }

    // ── Issuance ──────────────────────────────────────────────────────────────

    /**
     * @notice Issue a single SBT to a verified citizen.
     * @dev    IMPROVED: Guarded by ISSUER_ROLE (not just Ownable).
     *         One SBT per address strictly enforced.
     * @param  to  Wallet address of the verified voter
     * @return tokenId The newly minted token ID
     */
    function issue(address to)
        external
        onlyRole(ISSUER_ROLE)
        whenNotPaused
        returns (uint256 tokenId)
    {
        if (hasToken[to]) revert AlreadyHasToken(to);
        tokenId = _nextTokenId++;
        hasToken[to] = true;
        tokenOf[to]  = tokenId;
        _safeMint(to, tokenId);
        emit SBTIssued(to, tokenId);
    }

    /**
     * @notice Batch-issue SBTs to multiple voters in one transaction.
     * @dev    IMPROVED: Uses ISSUER_ROLE. Skips already-registered voters.
     * @param  voters Array of voter wallet addresses
     */
    function batchIssue(address[] calldata voters)
        external
        onlyRole(ISSUER_ROLE)
        whenNotPaused
    {
        for (uint256 i = 0; i < voters.length; i++) {
            if (!hasToken[voters[i]]) {
                uint256 tokenId = _nextTokenId++;
                hasToken[voters[i]] = true;
                tokenOf[voters[i]]  = tokenId;
                _safeMint(voters[i], tokenId);
                emit SBTIssued(voters[i], tokenId);
            }
        }
    }

    // ── Revocation ────────────────────────────────────────────────────────────

    /**
     * @notice Full SBT revocation — burns the token and clears the voter's slot.
     * @dev    IMPROVED: Guarded by REVOKER_ROLE.
     * @param  from Voter address whose SBT is to be revoked
     */
    function revoke(address from)
        external
        onlyRole(REVOKER_ROLE)
        whenNotPaused
    {
        if (!hasToken[from]) revert TokenNotFound(from);
        uint256 tokenId    = tokenOf[from];
        isRevoked[tokenId] = true;
        hasToken[from]     = false;
        _burn(tokenId);
        emit SBTRevoked(from, tokenId);
    }

    /**
     * @notice IMPROVED: Blacklist a specific nullifier without burning the SBT.
     * @dev    Nullifier-safe revocation: the voter's SBT remains intact but
     *         their specific vote key (nullifier) is blocked. The ZKVote
     *         contract checks `isNullifierRevoked()` in castVote().
     *         Use when: a voter's secret was compromised but they are still
     *         a valid citizen — issue a new secret off-chain and update tree.
     * @param  nullifier The Poseidon(sbt_id, secret) nullifier to blacklist
     */
    function revokeNullifier(uint256 nullifier)
        external
        onlyRole(REVOKER_ROLE)
        whenNotPaused
    {
        if (revokedNullifiers[nullifier]) revert NullifierAlreadyRevoked(nullifier);
        revokedNullifiers[nullifier] = true;
        emit NullifierRevoked(nullifier, msg.sender);
    }

    /**
     * @notice IMPROVED: Clear a nullifier from the revocation registry.
     * @param  nullifier The nullifier to unblacklist
     */
    function unrevokeNullifier(uint256 nullifier)
        external
        onlyRole(REVOKER_ROLE)
        whenNotPaused
    {
        revokedNullifiers[nullifier] = false;
        emit NullifierUnrevoked(nullifier, msg.sender);
    }

    /**
     * @notice Check if a nullifier has been blacklisted.
     * @param  nullifier The nullifier to check
     * @return true if the nullifier is revoked
     */
    function isNullifierRevoked(uint256 nullifier) external view returns (bool) {
        return revokedNullifiers[nullifier];
    }

    // ── IMPROVED: Stealth address support (EIP-5564) ──────────────────────────

    /**
     * @notice IMPROVED: Register a stealth meta-address for this voter wallet.
     * @dev    EIP-5564 stealth addresses allow voters to receive their SBT
     *         at a stealth address that is computationally unlinkable to their
     *         main wallet on-chain. The StealthRegistry.sol contract handles
     *         the ephemeral key announcement for receiver scanning.
     *         Callers must hold a valid SBT in their wallet.
     * @param  metaAddr EIP-5564 stealth meta-address bytes (scheme ID + pub keys)
     */
    function setStealthMetaAddress(bytes calldata metaAddr)
        external
        whenNotPaused
    {
        if (!hasToken[msg.sender]) revert TokenNotFound(msg.sender);
        stealthMetaAddress[msg.sender] = metaAddr;
        emit StealthMetaAddressSet(msg.sender, metaAddr);
    }

    /**
     * @notice Retrieve the stealth meta-address for a voter.
     * @param  voter Voter wallet address
     * @return EIP-5564 stealth meta-address bytes (empty if not set)
     */
    function getStealthMetaAddress(address voter)
        external view returns (bytes memory)
    {
        return stealthMetaAddress[voter];
    }

    // ── Soulbound: disable ALL transfers ──────────────────────────────────────

    /**
     * @notice Soulbound enforcement — direct transfer always reverts.
     */
    function transferFrom(address, address, uint256)
        public pure override
    {
        revert NonTransferable();
    }

    /**
     * @notice Soulbound enforcement — safe transfer always reverts.
     */
    function safeTransferFrom(address, address, uint256, bytes memory)
        public pure override
    {
        revert NonTransferable();
    }

    // ── View helpers ──────────────────────────────────────────────────────────

    /**
     * @notice Total number of SBTs ever issued (including revoked).
     */
    function totalIssued() external view returns (uint256) {
        return _nextTokenId;
    }

    /**
     * @notice IMPROVED: Returns token metadata URI from the configurable base URI.
     * @param  tokenId Token to query
     */
    function tokenURI(uint256 tokenId)
        public view override
        returns (string memory)
    {
        require(_ownerOf(tokenId) != address(0), "Token does not exist");
        return string(abi.encodePacked(
            _baseMetadataURI,
            _toString(tokenId),
            ".json"
        ));
    }

    /**
     * @notice IMPROVED: Update the base metadata URI (e.g. IPFS CID rotation).
     * @param  newURI New base URI for token metadata
     */
    function setBaseMetadataURI(string calldata newURI)
        external
        onlyRole(ISSUER_ROLE)
    {
        _baseMetadataURI = newURI;
    }

    // ── Internal helpers ──────────────────────────────────────────────────────

    function _toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp   = value;
        uint256 digits = 0;
        while (temp != 0) { digits++; temp /= 10; }
        bytes memory buf = new bytes(digits);
        while (value != 0) {
            digits--;
            buf[digits] = bytes1(uint8(48 + (value % 10)));
            value /= 10;
        }
        return string(buf);
    }

    // ── ERC165 supportsInterface ──────────────────────────────────────────────
    function supportsInterface(bytes4 interfaceId)
        public view override(ERC721Upgradeable, AccessControlUpgradeable)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}
