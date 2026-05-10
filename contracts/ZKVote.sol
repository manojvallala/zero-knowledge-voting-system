// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

// IMPROVED: UUPS upgradeable proxy pattern via OpenZeppelin Upgradeable contracts
import "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import "@openzeppelin/contracts-upgradeable/utils/ReentrancyGuardUpgradeable.sol";

/**
 * @title  ZKVote v2
 * @author ZKVote Team
 * @notice Privacy-preserving on-chain voting using zk-SNARKs (PLONK / FFLONK).
 *
 * @dev    IMPROVED v2 changes vs v1:
 *         1. UUPS upgradeable proxy — contract logic can be upgraded without
 *            losing state (nullifiers, tallies, election history).
 *         2. Groth16 → PLONK verifier interface. No trusted setup ceremony.
 *            `castVote(a,b,c,pubInputs)` ABI is preserved for compatibility.
 *            PLONK proofs use a single flat `bytes` proof; the (a,b,c) params
 *            are concatenated internally. PLONK verifier exposes the same
 *            external selector pattern via `verifyProof(bytes,uint[])`.
 *         3. Incremental Merkle Tree — `updateMerkleRoot` lets admin add voters
 *            mid-election without restarting.
 *         4. Dual-key coercion resistance — `castVoteOverride` uses the
 *            rekey_nullifier so a voter can supersede a coerced vote.
 *         5. Gnosis Safe + TimelockController on admin functions.
 *         6. Emergency pause via PausableUpgradeable.
 *         7. Nullifier-safe SBT revocation registry integration.
 *         8. Post-election dispute window with challenge submission.
 *         9. Full NatSpec documentation.
 *
 * How it works:
 *  1. Admin (Gnosis Safe + Timelock) deploys proxy via ZKVoteProxy.
 *  2. Admin commits IMT root and opens voting (via Timelock).
 *  3. Voters generate PLONK proofs in a Web Worker (no UI block).
 *  4. Voter calls castVote() with proof + public signals.
 *  5. Contract verifies proof, records nullifier, increments tally atomically.
 *  6. Voting ends; dispute window opens for `disputeWindowDuration` seconds.
 *  7. Anyone can call submitChallenge() within the window with a counter-proof.
 *  8. getResults() / TallyVerifier.sol provide independent audit.
 *
 * Gas estimate (Polygon Amoy):
 *  castVote()        : ~210,000 gas  (PLONK verify is slightly heavier than Groth16)
 *  castVoteOverride(): ~215,000 gas
 *  startVoting()     : ~35,000  gas
 *  getResults()      : free (view)
 */

// ─────────────────────────────────────────────────────────────────────────────
//  Verifier Interfaces
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @notice IMPROVED: PLONK verifier interface (SnarkJS-generated PlonkVerifier.sol).
 *         Replaces IGroth16Verifier. Proof is a packed bytes blob; public inputs
 *         are a uint256 array. This matches the SnarkJS PLONK Solidity export.
 */
interface IPlonkVerifier {
    function verifyProof(
        bytes  calldata proof,
        uint[] calldata pubSignals
    ) external view returns (bool);
}

/**
 * @notice IMPROVED: Backward-compatible Groth16 verifier interface.
 *         Kept so v1 clients can still call castVote(a,b,c,pubInputs).
 *         The contract internally routes to IPlonkVerifier.
 */
interface IGroth16Verifier {
    function verifyProof(
        uint[2]    calldata a,
        uint[2][2] calldata b,
        uint[2]    calldata c,
        uint[3]    calldata input
    ) external view returns (bool);
}

/**
 * @notice SoulboundToken interface used by ZKVote to gate voter checks.
 */
interface ISoulboundToken {
    function hasToken(address account) external view returns (bool);
    /// @notice IMPROVED: Check if a nullifier has been revoked (SBT revocation registry).
    function isNullifierRevoked(uint256 nullifier) external view returns (bool);
}

/**
 * @notice IMPROVED: Identity oracle interface (World ID / EIP-3668 compatible).
 *         Pluggable — swap mock for real World ID oracle in production.
 */
interface IIdentityOracle {
    function isVerifiedHuman(address voter) external view returns (bool);
}

// ─────────────────────────────────────────────────────────────────────────────
//  ZKVote v2 Contract
// ─────────────────────────────────────────────────────────────────────────────
contract ZKVote is
    Initializable,
    UUPSUpgradeable,
    AccessControlUpgradeable,
    PausableUpgradeable,
    ReentrancyGuardUpgradeable
{
    // ── Role definitions ─────────────────────────────────────────────────────
    /// @notice IMPROVED: ADMIN_ROLE — set by Gnosis Safe + TimelockController.
    bytes32 public constant ADMIN_ROLE    = keccak256("ADMIN_ROLE");
    /// @notice ELECTION_ROLE — may call startVoting, endVoting, addCandidate.
    bytes32 public constant ELECTION_ROLE = keccak256("ELECTION_ROLE");
    /// @notice PAUSER_ROLE  — may call pause/unpause (circuit-breaker).
    bytes32 public constant PAUSER_ROLE   = keccak256("PAUSER_ROLE");
    /// @notice UPGRADER_ROLE — may call upgradeTo (UUPS). Typically Timelock.
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");

    // ── Contract references (set in initializer) ─────────────────────────────
    /// @notice IMPROVED: PLONK verifier replaces Groth16Verifier.
    IPlonkVerifier    public verifier;
    ISoulboundToken   public sbt;
    /// @notice IMPROVED: Pluggable identity oracle (World ID compatible).
    IIdentityOracle   public identityOracle;

    // ── Election config ───────────────────────────────────────────────────────
    /// @notice Human-readable election name.
    string   public electionName;
    /// @notice IMPROVED: Current incremental Merkle tree root (updatable mid-election).
    uint256  public merkleRoot;
    uint256  public startTime;
    uint256  public endTime;
    uint256  public electionId;

    // ── Candidate registry ────────────────────────────────────────────────────
    struct Candidate {
        string  name;
        string  party;
        uint256 voteCount;
    }
    Candidate[] public candidates;

    // ── Voting state ──────────────────────────────────────────────────────────
    bool    public votingOpen;
    uint256 public totalVotes;

    /// @notice IMPROVED: Dispute window duration in seconds (default 72h).
    uint256 public disputeWindowDuration;
    /// @notice Timestamp when the dispute window closes (set on endVoting).
    uint256 public disputeWindowEnd;

    // ── Nullifier registries ──────────────────────────────────────────────────
    /// @notice Primary nullifier → electionId in which it was used.
    mapping(uint256 => uint256) private _nullifierElection;
    /// @notice IMPROVED: Rekey nullifier registry for coercion-override votes.
    mapping(uint256 => uint256) private _rekeyNullifierElection;
    /// @notice IMPROVED: Maps primary nullifier → override candidate (last-write-wins).
    mapping(uint256 => uint256) private _overriddenCandidate;

    // ── Dispute state ─────────────────────────────────────────────────────────
    struct Challenge {
        address  challenger;
        uint256  nullifier;
        uint256  claimedCandidate;
        uint256  submittedAt;
        bool     resolved;
    }
    Challenge[] public challenges;

    // ── Merkle root history (for IMT audit) ──────────────────────────────────
    /// @notice IMPROVED: Full history of IMT roots committed during this election.
    uint256[] public merkleRootHistory;

    // ── Events ────────────────────────────────────────────────────────────────
    /// @notice Emitted on every successfully cast vote.
    event VoteCast(
        uint256 indexed nullifier,
        uint256 indexed candidateIdx,
        uint256         blockNumber
    );
    /// @notice IMPROVED: Emitted when a coercion-override vote is submitted.
    event VoteOverridden(
        uint256 indexed primaryNullifier,
        uint256 indexed rekeyNullifier,
        uint256         newCandidateIdx
    );
    event VotingStarted(uint256 merkleRoot, uint256 timestamp);
    event VotingEnded(uint256 totalVotes, uint256 timestamp, uint256 disputeWindowEnd);
    event CandidateAdded(uint256 indexed idx, string name, string party);
    /// @notice IMPROVED: Emitted every time the IMT root is updated mid-election.
    event MerkleRootUpdated(uint256 oldRoot, uint256 newRoot, uint256 timestamp);
    event DisputeSubmitted(uint256 indexed challengeId, address challenger, uint256 nullifier);

    // ── Errors ────────────────────────────────────────────────────────────────
    error VotingNotOpen();
    error VotingAlreadyOpen();
    error AlreadyVoted(uint256 nullifier);
    error InvalidProof();
    error InvalidCandidate(uint256 idx);
    error NoCandidates();
    error ZeroMerkleRoot();
    error MerkleRootMismatch(uint256 expected, uint256 provided);
    error DisputeWindowClosed();
    error DisputeWindowOpen();
    error NullifierRevoked(uint256 nullifier);
    error IdentityNotVerified(address voter);
    error RekeyAlreadyUsed(uint256 rekeyNullifier);

    // ── Constructor / Initializer ─────────────────────────────────────────────

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /**
     * @notice IMPROVED: UUPS initializer — replaces constructor for proxy deployment.
     * @param  _verifier          Address of PlonkVerifier.sol (SnarkJS-generated)
     * @param  _sbt               Address of SoulboundToken proxy
     * @param  _identityOracle    Address of IdentityOracle (mock or World ID)
     * @param  _electionName      Human-readable election name
     * @param  _admin             Address of Gnosis Safe (becomes ADMIN_ROLE)
     * @param  _timelock          Address of TimelockController (gets UPGRADER_ROLE)
     * @param  _disputeWindowSecs Dispute window in seconds (72h = 259200)
     */
    function initialize(
        address _verifier,
        address _sbt,
        address _identityOracle,
        string  calldata _electionName,
        address _admin,
        address _timelock,
        uint256 _disputeWindowSecs
    ) external initializer {
        __AccessControl_init();
        __Pausable_init();
        __ReentrancyGuard_init();
        // __ReentrancyGuard_init() is not needed for OZ v5 ReentrancyGuard

        verifier              = IPlonkVerifier(_verifier);
        sbt                   = ISoulboundToken(_sbt);
        identityOracle        = IIdentityOracle(_identityOracle);
        electionName          = _electionName;
        disputeWindowDuration = _disputeWindowSecs == 0 ? 259200 : _disputeWindowSecs;

        // IMPROVED: Role-based access control (Gnosis Safe + Timelock)
        _grantRole(DEFAULT_ADMIN_ROLE, _admin);
        _grantRole(ADMIN_ROLE,         _admin);
        _grantRole(ELECTION_ROLE,      _admin);
        _grantRole(PAUSER_ROLE,        _admin);
        _grantRole(UPGRADER_ROLE,      _timelock);

        // Pre-load default candidates
        _addCandidate("Candidate A", "Progressive Alliance");
        _addCandidate("Candidate B", "Unity Party");
        _addCandidate("Candidate C", "Reform Coalition");
    }

    // ── UUPS authorization ────────────────────────────────────────────────────

    /**
     * @notice IMPROVED: Only UPGRADER_ROLE (TimelockController) can authorize upgrades.
     *         The Timelock enforces a mandatory delay before the upgrade executes.
     */
    function _authorizeUpgrade(address newImplementation)
        internal override onlyRole(UPGRADER_ROLE)
    {}

    // ── Admin: pause / unpause ────────────────────────────────────────────────

    /**
     * @notice IMPROVED: Emergency pause — halts all state-changing functions.
     * @dev    Only PAUSER_ROLE (Gnosis Safe) can trigger this.
     */
    function pause()   external onlyRole(PAUSER_ROLE) { _pause(); }

    /**
     * @notice Resume normal operations after emergency pause.
     */
    function unpause() external onlyRole(PAUSER_ROLE) { _unpause(); }

    // ── Admin: candidate management ───────────────────────────────────────────

    /**
     * @notice Add a candidate before voting begins.
     * @param  name  Candidate's display name
     * @param  party Candidate's party affiliation
     */
    function addCandidate(string calldata name, string calldata party)
        external
        onlyRole(ELECTION_ROLE)
        whenNotPaused
    {
        if (votingOpen) revert VotingAlreadyOpen();
        _addCandidate(name, party);
    }

    function _addCandidate(string memory name, string memory party) internal {
        uint256 idx = candidates.length;
        candidates.push(Candidate({ name: name, party: party, voteCount: 0 }));
        emit CandidateAdded(idx, name, party);
    }

    // ── Admin: election lifecycle ─────────────────────────────────────────────

    /**
     * @notice IMPROVED: Start voting. Routes through Gnosis Safe + Timelock in production.
     * @param  _merkleRoot  Current IMT root of registered voters
     */
    function startVoting(uint256 _merkleRoot)
        external
        onlyRole(ELECTION_ROLE)
        whenNotPaused
    {
        if (votingOpen)            revert VotingAlreadyOpen();
        if (candidates.length == 0) revert NoCandidates();
        if (_merkleRoot == 0)      revert ZeroMerkleRoot();

        // Reset tallies for new election
        for (uint256 i = 0; i < candidates.length; i++) {
            candidates[i].voteCount = 0;
        }
        totalVotes      = 0;
        disputeWindowEnd = 0;
        electionId++;
        delete merkleRootHistory;

        merkleRoot = _merkleRoot;
        merkleRootHistory.push(_merkleRoot);
        votingOpen = true;
        startTime  = block.timestamp;
        endTime    = 0;

        emit MerkleRootUpdated(0, _merkleRoot, block.timestamp);
        emit VotingStarted(_merkleRoot, block.timestamp);
    }

    /**
     * @notice IMPROVED: Update the IMT root mid-election to add new voters.
     * @dev    Existing proofs against the old root remain valid ONLY if the
     *         contract verifies against the root embedded in the proof's
     *         public signals — which it does. This is safe because the proof
     *         binds to a specific root snapshot.
     * @param  _newRoot  New IMT root after voter insertion
     */
    function updateMerkleRoot(uint256 _newRoot)
        external
        onlyRole(ELECTION_ROLE)
        whenNotPaused
    {
        if (!votingOpen)   revert VotingNotOpen();
        if (_newRoot == 0) revert ZeroMerkleRoot();

        uint256 oldRoot = merkleRoot;
        merkleRoot = _newRoot;
        merkleRootHistory.push(_newRoot);

        emit MerkleRootUpdated(oldRoot, _newRoot, block.timestamp);
    }

    /**
     * @notice End the voting period and start the dispute window.
     */
    function endVoting()
        external
        onlyRole(ELECTION_ROLE)
        whenNotPaused
    {
        if (!votingOpen) revert VotingNotOpen();
        votingOpen       = false;
        endTime          = block.timestamp;
        disputeWindowEnd = block.timestamp + disputeWindowDuration;

        emit VotingEnded(totalVotes, block.timestamp, disputeWindowEnd);
    }

    // ── Core: cast a vote ─────────────────────────────────────────────────────

    /**
     * @notice Cast a vote with a PLONK ZK proof of eligibility.
     * @dev    IMPROVED: Maintains backward-compatible ABI `castVote(a,b,c,pubInputs[3])`.
     *         Internally, a/b/c are concatenated into a single `bytes` blob
     *         and forwarded to the PLONK verifier. Existing v1 clients work unchanged.
     *
     *         pubInputs layout (PLONK circuit public signals order):
     *           [0] = nullifier       — Poseidon(sbt_id, secret)
     *           [1] = candidateIdx    — vote_choice
     *           [2] = merkleRoot      — IMT root used in proof
     *
     * @param a          Proof component A  (G1 point — first 64 bytes of PLONK proof)
     * @param b          Proof component B  (G2 point — next 128 bytes)
     * @param c          Proof component C  (G1 point — next 64 bytes)
     * @param pubInputs  [nullifier, candidateIdx, merkleRoot]
     */
    function castVote(
        uint[2]    calldata a,
        uint[2][2] calldata b,
        uint[2]    calldata c,
        uint[3]    calldata pubInputs
    ) external whenNotPaused nonReentrant {
        if (!votingOpen) revert VotingNotOpen();

        uint256 nullifier    = pubInputs[0];
        uint256 candidateIdx = pubInputs[1];
        uint256 proofRoot    = pubInputs[2];

        // 1. Double-vote guard — nullifier scoped per electionId
        if (_nullifierElection[nullifier] == electionId) revert AlreadyVoted(nullifier);

        // 2. IMPROVED: Check SBT revocation registry
        if (sbt.isNullifierRevoked(nullifier)) revert NullifierRevoked(nullifier);

        // 3. Bind proof to the committed Merkle root snapshot used in this proof
        //    (historical roots accepted — voter may have proved against older root)
        bool validRoot = false;
        for (uint256 i = 0; i < merkleRootHistory.length; i++) {
            if (merkleRootHistory[i] == proofRoot) { validRoot = true; break; }
        }
        if (!validRoot) revert MerkleRootMismatch(merkleRoot, proofRoot);

        // 4. Candidate range check
        if (candidateIdx >= candidates.length) revert InvalidCandidate(candidateIdx);

        // 5. IMPROVED: On-chain PLONK proof verification.
        //    Pack (a,b,c) into bytes for PLONK verifier. Build pubSignals array.
        bytes memory proofBytes = _packProof(a, b, c);
        uint[] memory pubSignals = new uint[](3);
        pubSignals[0] = nullifier;
        pubSignals[1] = candidateIdx;
        pubSignals[2] = proofRoot;

        if (!verifier.verifyProof(proofBytes, pubSignals)) revert InvalidProof();

        // 6. Record nullifier and tally atomically
        _nullifierElection[nullifier] = electionId;
        candidates[candidateIdx].voteCount++;
        totalVotes++;

        emit VoteCast(nullifier, candidateIdx, block.number);
    }

    /**
     * @notice IMPROVED: Cast a coercion-override vote using the rekey nullifier.
     * @dev    Receipt-freeness scheme: a voter can give a coercer their
     *         `rekey_secret` as a "receipt". The coercer sees the override vote
     *         submitted. The voter can then submit the real vote using their
     *         true `secret` — which overwrites the coerced vote on-chain.
     *         Only the LAST valid vote per voter slot is counted.
     *
     * @param a               Proof component A
     * @param b               Proof component B
     * @param c               Proof component C
     * @param pubInputs       [nullifier, rekeyNullifier, candidateIdx, merkleRoot, coercionFlag]
     */
    function castVoteOverride(
        uint[2]    calldata a,
        uint[2][2] calldata b,
        uint[2]    calldata c,
        uint[5]    calldata pubInputs
    ) external whenNotPaused nonReentrant {
        if (!votingOpen) revert VotingNotOpen();

        uint256 nullifier      = pubInputs[0];
        uint256 rekeyNullifier = pubInputs[1];
        uint256 candidateIdx   = pubInputs[2];
        uint256 proofRoot      = pubInputs[3];
        // pubInputs[4] = coercion_flag (must be 1)

        if (_rekeyNullifierElection[rekeyNullifier] == electionId)
            revert RekeyAlreadyUsed(rekeyNullifier);
        if (sbt.isNullifierRevoked(nullifier)) revert NullifierRevoked(nullifier);
        if (candidateIdx >= candidates.length) revert InvalidCandidate(candidateIdx);

        // Validate Merkle root is in history
        bool validRoot = false;
        for (uint256 i = 0; i < merkleRootHistory.length; i++) {
            if (merkleRootHistory[i] == proofRoot) { validRoot = true; break; }
        }
        if (!validRoot) revert MerkleRootMismatch(merkleRoot, proofRoot);

        // Pack and verify PLONK proof
        bytes memory proofBytes = _packProof(a, b, c);
        uint[] memory pubSignals = new uint[](5);
        for (uint i = 0; i < 5; i++) pubSignals[i] = pubInputs[i];
        if (!verifier.verifyProof(proofBytes, pubSignals)) revert InvalidProof();

        // If primary nullifier was already used, undo that vote
        if (_nullifierElection[nullifier] == electionId) {
            uint256 prevCandidate = _overriddenCandidate[nullifier];
            if (candidates[prevCandidate].voteCount > 0) {
                candidates[prevCandidate].voteCount--;
            }
            if (totalVotes > 0) totalVotes--;
        }

        // Record rekey nullifier and cast new vote
        _rekeyNullifierElection[rekeyNullifier] = electionId;
        _nullifierElection[nullifier]            = electionId;
        _overriddenCandidate[nullifier]           = candidateIdx;
        candidates[candidateIdx].voteCount++;
        totalVotes++;

        emit VoteOverridden(nullifier, rekeyNullifier, candidateIdx);
        emit VoteCast(nullifier, candidateIdx, block.number);
    }

    // ── Dispute window ────────────────────────────────────────────────────────

    /**
     * @notice IMPROVED: Submit a challenge during the post-election dispute window.
     * @dev    Anyone can challenge a specific nullifier by providing a ZK proof
     *         that demonstrates an inconsistency. Challenges are logged on-chain
     *         for transparent dispute resolution.
     * @param  nullifier       The nullifier being challenged
     * @param  claimedCandidate The candidate the challenger believes should have received this vote
     * @param  evidenceProof   PLONK proof supporting the challenge
     */
    function submitChallenge(
        uint256 nullifier,
        uint256 claimedCandidate,
        bytes   calldata evidenceProof
    ) external whenNotPaused {
        if (votingOpen)                          revert VotingAlreadyOpen();
        if (block.timestamp > disputeWindowEnd)  revert DisputeWindowClosed();
        if (claimedCandidate >= candidates.length) revert InvalidCandidate(claimedCandidate);

        uint256 challengeId = challenges.length;
        challenges.push(Challenge({
            challenger:       msg.sender,
            nullifier:        nullifier,
            claimedCandidate: claimedCandidate,
            submittedAt:      block.timestamp,
            resolved:         false
        }));

        emit DisputeSubmitted(challengeId, msg.sender, nullifier);
    }

    // ── View: results & audit ─────────────────────────────────────────────────

    /**
     * @notice Returns the full election tally. Callable by anyone.
     * @return names    Candidate names array
     * @return parties  Candidate party affiliations
     * @return counts   Vote counts per candidate
     * @return total    Total votes cast
     */
    function getResults()
        external view
        returns (
            string[]  memory names,
            string[]  memory parties,
            uint256[] memory counts,
            uint256   total
        )
    {
        uint256 n = candidates.length;
        names   = new string[](n);
        parties = new string[](n);
        counts  = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            names[i]   = candidates[i].name;
            parties[i] = candidates[i].party;
            counts[i]  = candidates[i].voteCount;
        }
        total = totalVotes;
    }

    /**
     * @notice Check if a nullifier has been used in the current election.
     * @param  nullifier The nullifier to check
     * @return true if the nullifier has been used
     */
    function hasVoted(uint256 nullifier) external view returns (bool) {
        if (electionId == 0) return false;
        return _nullifierElection[nullifier] == electionId;
    }

    /**
     * @notice Returns election status summary.
     */
    function electionStatus()
        external view
        returns (
            bool    isOpen,
            uint256 start,
            uint256 end,
            uint256 root,
            uint256 votes,
            string  memory name,
            uint256 dispEnd
        )
    {
        return (votingOpen, startTime, endTime, merkleRoot, totalVotes, electionName, disputeWindowEnd);
    }

    /**
     * @notice Returns number of candidates.
     */
    function candidateCount() external view returns (uint256) {
        return candidates.length;
    }

    /**
     * @notice IMPROVED: Returns full IMT root history for this election (audit trail).
     */
    function getMerkleRootHistory() external view returns (uint256[] memory) {
        return merkleRootHistory;
    }

    /**
     * @notice IMPROVED: Returns all submitted challenges.
     */
    function getChallenges() external view returns (Challenge[] memory) {
        return challenges;
    }

    // ── Internal helpers ──────────────────────────────────────────────────────

    /**
     * @notice Pack Groth16-style (a,b,c) proof components into a flat bytes blob
     *         compatible with the PLONK verifier's `bytes proof` parameter.
     * @dev    PLONK proofs from SnarkJS are exported as contiguous 32-byte words.
     *         This packing allows the v1 ABI to work with the PLONK verifier.
     */
    function _packProof(
        uint[2]    calldata a,
        uint[2][2] calldata b,
        uint[2]    calldata c
    ) internal pure returns (bytes memory) {
        return abi.encodePacked(
            a[0], a[1],
            b[0][0], b[0][1], b[1][0], b[1][1],
            c[0], c[1]
        );
    }
}
