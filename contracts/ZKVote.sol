// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

/**
 * @title  ZKVote
 * @notice Privacy-preserving on-chain voting using zk-SNARKs (Groth16).
 *
 * How it works:
 *  1. Admin deploys this contract with the address of the auto-generated
 *     Groth16Verifier and the SoulboundToken contracts.
 *  2. Admin commits the Merkle root of all registered voters.
 *  3. Admin calls startVoting() to open the election.
 *  4. Each voter runs the ZK circuit locally in their browser (SnarkJS),
 *     producing a Groth16 proof and two public signals:
 *       - nullifier : Poseidon(sbt_id, secret) — unique per voter
 *       - candidate : the chosen candidate index
 *  5. The voter calls castVote() with the proof and public signals.
 *  6. This contract:
 *       a. Checks the nullifier has not been used (double-vote guard)
 *       b. Verifies the Groth16 proof on-chain
 *       c. Records the nullifier and increments the candidate's tally
 *  7. Admin calls endVoting() to close the election.
 *  8. Anyone can call getResults() to audit the tally trustlessly.
 *
 * Security properties:
 *  - Completeness  : every eligible voter can vote
 *  - Soundness     : no ineligible voter can forge a valid proof
 *  - Zero-knowledge: the contract learns nothing about voter identity
 *  - Unlinkability : nullifiers are computationally unlinkable to SBT IDs
 *  - Tamper-proof  : votes are immutable once recorded
 *
 * Gas estimate (Polygon Mumbai):
 *  - castVote()  : ~185,000 gas  (~$0.001 at 30 gwei, MATIC $0.8)
 *  - startVoting : ~30,000 gas
 *  - getResults  : free (view)
 */

interface IGroth16Verifier {
    function verifyProof(
        uint[2]    calldata a,
        uint[2][2] calldata b,
        uint[2]    calldata c,
        uint[3]    calldata input
    ) external view returns (bool);
}

interface ISoulboundToken {
    function hasToken(address account) external view returns (bool);
}

contract ZKVote {

    // ── Immutables ─────────────────────────────────────────────────
    IGroth16Verifier public immutable verifier;
    ISoulboundToken  public immutable sbt;
    address          public immutable admin;

    // ── Election config (set at deployment) ────────────────────────
    string   public electionName;
    uint256  public merkleRoot;      // Poseidon Merkle root of voter set
    uint256  public startTime;
    uint256  public endTime;

    // ── Candidate registry ─────────────────────────────────────────
    struct Candidate {
        string  name;
        string  party;
        uint256 voteCount;
    }
    Candidate[] public candidates;

    // ── Voting state ───────────────────────────────────────────────
    bool    public votingOpen;
    uint256 public totalVotes;
    uint256 public electionId;

    // nullifier → election id in which it was used (prevents double voting per election)
    mapping(uint256 => uint256) private nullifierElection;

    // ── Events ─────────────────────────────────────────────────────
    event VoteCast       (uint256 indexed nullifier, uint256 indexed candidateIdx, uint256 blockNumber);
    event VotingStarted  (uint256 merkleRoot, uint256 timestamp);
    event VotingEnded    (uint256 totalVotes, uint256 timestamp);
    event CandidateAdded (uint256 indexed idx, string name, string party);
    event MerkleRootSet  (uint256 root);

    // ── Errors ─────────────────────────────────────────────────────
    error NotAdmin();
    error VotingNotOpen();
    error VotingAlreadyOpen();
    error AlreadyVoted(uint256 nullifier);
    error InvalidProof();
    error InvalidCandidate(uint256 idx);
    error NoCandidates();
    error ZeroMerkleRoot();
    error MerkleRootMismatch(uint256 expected, uint256 provided);
    // ── Modifiers ──────────────────────────────────────────────────
    modifier onlyAdmin()  { if (msg.sender != admin) revert NotAdmin();       _; }
    modifier whenOpen()   { if (!votingOpen)          revert VotingNotOpen(); _; }
    modifier whenClosed() { if (votingOpen)           revert VotingAlreadyOpen(); _; }

    // ── Constructor ────────────────────────────────────────────────
    /**
     * @param _verifier     Address of the auto-generated Groth16Verifier.sol
     * @param _sbt          Address of the SoulboundToken contract
     * @param _electionName Human-readable name for this election
     */
    constructor(
        address _verifier,
        address _sbt,
        string memory _electionName
    ) {
        verifier     = IGroth16Verifier(_verifier);
        sbt          = ISoulboundToken(_sbt);
        admin        = msg.sender;
        electionName = _electionName;

        // Pre-load candidates for the General Election 2024
        _addCandidate("Candidate A", "Progressive Alliance");
        _addCandidate("Candidate B", "Unity Party");
        _addCandidate("Candidate C", "Reform Coalition");
    }

    // ── Admin: candidate management ────────────────────────────────

    function addCandidate(string calldata name, string calldata party)
        external onlyAdmin whenClosed
    {
        _addCandidate(name, party);
    }

    function _addCandidate(string memory name, string memory party) internal {
        uint256 idx = candidates.length;
        candidates.push(Candidate({ name: name, party: party, voteCount: 0 }));
        emit CandidateAdded(idx, name, party);
    }

    // ── Admin: election lifecycle ──────────────────────────────────

    /**
     * @notice Commit the Merkle root of registered voters and open voting.
     * @param  _merkleRoot  Poseidon Merkle root computed off-chain from SBT IDs
     */
    function startVoting(uint256 _merkleRoot)
        external onlyAdmin whenClosed
    {
        if (candidates.length == 0) revert NoCandidates();
        if (_merkleRoot == 0)       revert ZeroMerkleRoot();

        // Reset tallies so the same contract can safely host a new election.
        for (uint256 i = 0; i < candidates.length; i++) {
            candidates[i].voteCount = 0;
        }
        totalVotes = 0;
        electionId++;

        merkleRoot = _merkleRoot;
        votingOpen = true;
        startTime  = block.timestamp;
        endTime    = 0;

        emit MerkleRootSet(_merkleRoot);
        emit VotingStarted(_merkleRoot, block.timestamp);
    }

    function endVoting() external onlyAdmin whenOpen {
        votingOpen = false;
        endTime    = block.timestamp;
        emit VotingEnded(totalVotes, block.timestamp);
    }

    // ── Core: cast a vote ──────────────────────────────────────────

    /**
     * @notice Cast a vote with a Groth16 ZK proof of eligibility.
     *
     * @param a           Proof point A  (G1)
     * @param b           Proof point B  (G2)
     * @param c           Proof point C  (G1)
     * @param pubInputs   [nullifier, candidateIdx, merkleRoot]
     *
     * Public inputs match the circuit's output signals:
     *   pubInputs[0] = nullifier  (Poseidon(sbt_id, secret))
     *   pubInputs[1] = candidate  (vote_choice)
     *   pubInputs[2] = merkleRoot (registered voter set committed on-chain)
     *
     * Note: the Groth16Verifier also implicitly checks that
     *       pubInputs match the merkle_root used in the circuit,
     *       because merkle_root is a public input in the circuit.
     */
    function castVote(
        uint[2]    calldata a,
        uint[2][2] calldata b,
        uint[2]    calldata c,
        uint[3]    calldata pubInputs
    ) external whenOpen {
        uint256 nullifier    = pubInputs[0];
        uint256 candidateIdx = pubInputs[1];
        uint256 proofRoot    = pubInputs[2];

        // 1. Double-vote guard
        if (nullifierElection[nullifier] == electionId) revert AlreadyVoted(nullifier);

        // 2. Bind the proof to the election's committed Merkle root
        if (proofRoot != merkleRoot) revert MerkleRootMismatch(merkleRoot, proofRoot);

        // 3. Candidate range check
        if (candidateIdx >= candidates.length) revert InvalidCandidate(candidateIdx);

        // 4. On-chain ZK proof verification (Groth16 pairing check)
        //    This call costs ~160k gas but guarantees soundness.
        if (!verifier.verifyProof(a, b, c, pubInputs)) revert InvalidProof();

        // 5. Record nullifier and increment tally atomically
        nullifierElection[nullifier] = electionId;
        candidates[candidateIdx].voteCount++;
        totalVotes++;

        emit VoteCast(nullifier, candidateIdx, block.number);
    }

    // ── View: results ──────────────────────────────────────────────

    /**
     * @notice Returns the full election tally. Callable by anyone at any time.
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

    function candidateCount() external view returns (uint256) {
        return candidates.length;
    }

    /**
     * @notice Check if a nullifier has been used (i.e. if a voter has voted).
     * @dev    Anyone can verify this without learning the voter's identity.
     */
    function hasVoted(uint256 nullifier) external view returns (bool) {
        if (electionId == 0) return false;
        return nullifierElection[nullifier] == electionId;
    }

    /**
     * @notice Returns election status summary.
     */
    function electionStatus()
        external view
        returns (
            bool   isOpen,
            uint256 start,
            uint256 end,
            uint256 root,
            uint256 votes,
            string memory name
        )
    {
        return (votingOpen, startTime, endTime, merkleRoot, totalVotes, electionName);
    }
}
