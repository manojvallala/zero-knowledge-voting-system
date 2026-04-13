// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title  SoulboundToken
 * @notice Non-transferable ERC-721 voter identity token (EIP-4973 inspired).
 *
 * Each verified citizen receives exactly one SBT minted to their wallet.
 * The token cannot be transferred, listed, or sold — it is permanently
 * "soul-bound" to the recipient. The SBT ID is used as a *private* input
 * to the ZK circuit; only the Poseidon hash (nullifier) ever appears on-chain.
 *
 * Deployment:
 *   - Deploy by an authorised registrar (e.g. election commission)
 *   - Call `issue(address)` once per verified citizen
 *   - The merkle root of all issued token IDs is computed off-chain
 *     and stored in the ZKVote contract before voting begins
 */
contract SoulboundToken is ERC721, Ownable {

    // ── State ──────────────────────────────────────────────────────
    uint256 private _nextTokenId;
    mapping(address => bool)    public hasToken;
    mapping(address => uint256) public tokenOf;    // address → token ID
    mapping(uint256 => bool)    public isRevoked;  // admin can revoke

    // ── Events ─────────────────────────────────────────────────────
    event SBTIssued  (address indexed to,  uint256 indexed tokenId);
    event SBTRevoked (address indexed from, uint256 indexed tokenId);

    // ── Errors ─────────────────────────────────────────────────────
    error AlreadyHasToken(address account);
    error TokenNotFound(address account);
    error TokenRevoked(uint256 tokenId);
    error NonTransferable();

    constructor() ERC721("VoterSBT", "vSBT") Ownable(msg.sender) {}

    // ── Admin functions ────────────────────────────────────────────

    /**
     * @notice Issue a single SBT to a verified citizen.
     * @dev    Can only be called by the contract owner (registrar).
     *         One SBT per address is strictly enforced.
     * @param  to  The wallet address of the verified voter
     */
    function issue(address to) external onlyOwner returns (uint256 tokenId) {
        if (hasToken[to]) revert AlreadyHasToken(to);

        tokenId = _nextTokenId++;
        hasToken[to]   = true;
        tokenOf[to]    = tokenId;
        _safeMint(to, tokenId);

        emit SBTIssued(to, tokenId);
    }

    /**
     * @notice Batch-issue SBTs to multiple voters in one transaction.
     * @dev    Saves gas for large-scale registration events.
     */
    function batchIssue(address[] calldata voters) external onlyOwner {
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

    /**
     * @notice Revoke a voter's SBT (e.g. citizenship revoked).
     * @dev    The nullifier derived from a revoked SBT is still stored
     *         on-chain from any past votes; this only blocks future proofs
     *         IF the circuit also checks the revocation Merkle tree.
     */
    function revoke(address from) external onlyOwner {
        if (!hasToken[from]) revert TokenNotFound(from);
        uint256 tokenId = tokenOf[from];
        isRevoked[tokenId] = true;
        hasToken[from] = false;
        _burn(tokenId);
        emit SBTRevoked(from, tokenId);
    }

    // ── Soulbound: disable ALL transfers ──────────────────────────

    function transferFrom(address, address, uint256)
        public pure override
    {
        revert NonTransferable();
    }

    function safeTransferFrom(address, address, uint256, bytes memory)
        public pure override
    {
        revert NonTransferable();
    }

    // ── View helpers ───────────────────────────────────────────────

    function totalIssued() external view returns (uint256) {
        return _nextTokenId;
    }

    function tokenURI(uint256 tokenId)
        public view override
        returns (string memory)
    {
        require(_ownerOf(tokenId) != address(0), "Token does not exist");
        return string(
            abi.encodePacked(
                "ipfs://QmZKVote/metadata/",
                _toString(tokenId),
                ".json"
            )
        );
    }

    // ── Internal helpers ───────────────────────────────────────────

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
}
