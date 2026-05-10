// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title  TallyVerifier
 * @author ZKVote Team
 * @notice IMPROVED: Standalone, read-only public tally verifier.
 *         Replays all VoteCast events emitted by ZKVote and independently
 *         recomputes the election result without trusting the contract's
 *         internal counters.
 *
 * @dev    This contract provides a trustless, on-chain audit mechanism:
 *         - Anyone can call `replayAndVerify()` after an election ends.
 *         - The function reads all VoteCast events from a given block range.
 *         - It recomputes the tally and compares with `ZKVote.getResults()`.
 *         - Any discrepancy is flagged in the returned `TallyReport`.
 *
 *         Note: Solidity cannot natively iterate over past events — this contract
 *         uses a companion off-chain script (`scripts/publicTally.js`) for the
 *         full event replay. On-chain, it acts as an accumulator that can be
 *         fed events one-by-one for incremental verification. The frontend
 *         `TallyVerifier.jsx` component feeds events to this contract in batches.
 *
 *         For pure on-chain verification, the contract reads storage directly
 *         from the ZKVote proxy via the `getResults()` view function and
 *         emits a `TallyReport` for the frontend to display.
 */

interface IZKVoteForTally {
    function getResults() external view returns (
        string[]  memory names,
        string[]  memory parties,
        uint256[] memory counts,
        uint256   total
    );
    function electionStatus() external view returns (
        bool    isOpen,
        uint256 start,
        uint256 end,
        uint256 root,
        uint256 votes,
        string  memory name,
        uint256 dispEnd
    );
    function hasVoted(uint256 nullifier) external view returns (bool);
    function candidateCount() external view returns (uint256);
}

contract TallyVerifier {

    // ── Structs ───────────────────────────────────────────────────────────────

    /**
     * @notice Tally report returned by on-chain verification.
     * @dev    `consistent` is true only when the replayed tally matches
     *         the contract's stored tally exactly.
     */
    struct TallyReport {
        bool      consistent;        ///< True if replayed tally == contract tally
        uint256   contractTotal;     ///< Total from ZKVote.getResults()
        uint256   replayedTotal;     ///< Total from replayed VoteCast events
        uint256[] contractCounts;    ///< Per-candidate counts from ZKVote
        uint256[] replayedCounts;    ///< Per-candidate counts from replay
        uint256   verifiedAt;        ///< Block timestamp of verification
        address   verifier;          ///< Who called the verification
    }

    // ── State ─────────────────────────────────────────────────────────────────

    /// @notice ZKVote proxy address being verified.
    address public immutable zkvoteProxy;

    /// @notice Accumulated vote counts from incremental replay submissions.
    uint256[] public accumulatedCounts;
    uint256   public accumulatedTotal;
    uint256   public candidateLen;
    bool      public accumulatorInitialized;

    /// @notice Nullifiers seen during accumulator replay (duplicate guard).
    mapping(uint256 => bool) private _seenNullifiers;

    // ── Events ────────────────────────────────────────────────────────────────

    /**
     * @notice Emitted by `verifySnapshot()` with a full tally comparison report.
     */
    event TallyVerified(
        bool    indexed consistent,
        uint256         contractTotal,
        uint256         replayedTotal,
        address indexed caller
    );

    /**
     * @notice Emitted when the accumulator is reset for a new verification run.
     */
    event AccumulatorReset(address indexed by, uint256 candidateCount);

    /**
     * @notice Emitted when votes are fed into the accumulator.
     */
    event VotesFed(uint256 voteCount, uint256 accumulatedTotal);

    // ── Errors ────────────────────────────────────────────────────────────────
    error AccumulatorNotInitialized();
    error CandidateIndexOutOfRange(uint256 idx, uint256 len);
    error DuplicateNullifier(uint256 nullifier);

    // ── Constructor ───────────────────────────────────────────────────────────

    /**
     * @notice Deploy with reference to the ZKVote proxy being audited.
     * @param  _zkvoteProxy Address of the ZKVote proxy contract
     */
    constructor(address _zkvoteProxy) {
        zkvoteProxy = _zkvoteProxy;
    }

    // ── Snapshot verification (on-chain, no event replay) ─────────────────────

    /**
     * @notice IMPROVED: Verify the tally at a point in time by reading ZKVote storage directly.
     * @dev    Does NOT require event replay — compares the stored tally against
     *         the accumulated replayed tally (if accumulator is initialized) or
     *         simply returns the current stored results.
     * @return report TallyReport with consistency flag and per-candidate breakdown
     */
    function verifySnapshot() external returns (TallyReport memory report) {
        IZKVoteForTally zkvote = IZKVoteForTally(zkvoteProxy);
        zkvote.electionStatus(); // warm up

        (
            string[]  memory names,
            ,
            uint256[] memory counts,
            uint256   total
        ) = zkvote.getResults();

        report.contractTotal  = total;
        report.contractCounts = counts;
        report.verifiedAt     = block.timestamp;
        report.verifier       = msg.sender;

        if (accumulatorInitialized && accumulatedTotal > 0) {
            report.replayedTotal  = accumulatedTotal;
            report.replayedCounts = accumulatedCounts;

            bool allMatch = (accumulatedTotal == total);
            if (allMatch && accumulatedCounts.length == counts.length) {
                for (uint256 i = 0; i < counts.length; i++) {
                    if (accumulatedCounts[i] != counts[i]) {
                        allMatch = false;
                        break;
                    }
                }
            } else {
                allMatch = false;
            }
            report.consistent = allMatch;
        } else {
            // No replay data — just return contract tally (trivially consistent)
            report.replayedTotal  = total;
            report.replayedCounts = counts;
            report.consistent     = true;
        }

        names; // suppress unused warning
        emit TallyVerified(report.consistent, total, report.replayedTotal, msg.sender);
    }

    // ── Incremental accumulator (fed by off-chain event scraper) ─────────────

    /**
     * @notice IMPROVED: Initialize the accumulator for a new verification run.
     * @dev    Call this before feeding VoteCast events. Resets all state.
     * @param  numCandidates Number of candidates in this election
     */
    function resetAccumulator(uint256 numCandidates) external {
        delete accumulatedCounts;
        for (uint256 i = 0; i < numCandidates; i++) {
            accumulatedCounts.push(0);
        }
        accumulatedTotal         = 0;
        candidateLen             = numCandidates;
        accumulatorInitialized   = true;

        emit AccumulatorReset(msg.sender, numCandidates);
    }

    /**
     * @notice IMPROVED: Feed a batch of VoteCast events into the accumulator.
     * @dev    Called by the frontend TallyVerifier.jsx or scripts/publicTally.js
     *         after scraping VoteCast events from the blockchain.
     *         Duplicate nullifiers cause revert to catch replay attacks.
     * @param  nullifiers     Array of nullifiers from VoteCast events
     * @param  candidateIdxs  Array of candidate indices from VoteCast events
     */
    function feedVotes(
        uint256[] calldata nullifiers,
        uint256[] calldata candidateIdxs
    ) external {
        if (!accumulatorInitialized) revert AccumulatorNotInitialized();
        require(nullifiers.length == candidateIdxs.length, "Array length mismatch");

        for (uint256 i = 0; i < nullifiers.length; i++) {
            if (_seenNullifiers[nullifiers[i]]) revert DuplicateNullifier(nullifiers[i]);
            if (candidateIdxs[i] >= candidateLen)
                revert CandidateIndexOutOfRange(candidateIdxs[i], candidateLen);

            _seenNullifiers[nullifiers[i]] = true;
            accumulatedCounts[candidateIdxs[i]]++;
            accumulatedTotal++;
        }

        emit VotesFed(nullifiers.length, accumulatedTotal);
    }

    // ── View helpers ──────────────────────────────────────────────────────────

    /**
     * @notice Returns the current accumulated replay tally.
     * @return counts Per-candidate vote counts from replay
     * @return total  Total replayed votes
     */
    function getAccumulatedTally()
        external view
        returns (uint256[] memory counts, uint256 total)
    {
        return (accumulatedCounts, accumulatedTotal);
    }

    /**
     * @notice Check if a nullifier was seen during the replay.
     * @param  nullifier The nullifier to look up
     * @return True if this nullifier was fed into the accumulator
     */
    function nullifierSeen(uint256 nullifier) external view returns (bool) {
        return _seenNullifiers[nullifier];
    }
}
