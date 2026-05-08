import React, { useState, useCallback } from "react";
import { ethers } from "ethers";
import {
  Ballot,
  ProofGenerator,
  Results,
  TxConfirmed,
} from "./index.jsx";
import SecurityPanel from "./SecurityPanel.jsx";
import HowItWorks from "./HowItWorks.jsx";
import ZKVOTE_ABI from "../abis/ZKVote.json";
import SBT_ABI from "../abis/SoulboundToken.json";
import DEPLOYMENTS from "../deployments.json";

const SNARK_FIELD =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

const PROOF_API_BASE = import.meta.env.VITE_PROOF_API_BASE || "";

const SCREENS = {
  BALLOT: "ballot",
  PROVING: "proving",
  CONFIRMED: "confirmed",
};

async function loadMerkleUtils() {
  return import("../utils/merkleTree");
}

function buildLocalMockProof({ sbtId, secret, selectedCandidate, merkleRoot, pathLength }) {
  return {
    pi_a: [(sbtId + 1n).toString(), (secret + 2n).toString()],
    pi_b: [
      [(merkleRoot + 3n).toString(), (BigInt(pathLength || 1) + 4n).toString()],
      [(sbtId + 5n).toString(), (secret + 6n).toString()],
    ],
    pi_c: [(sbtId * 2n + 7n).toString(), (selectedCandidate + 8n).toString()],
  };
}

export default function VoterPortal({
  provider,
  signer,
  walletAddr,
  chainId,
  sbtId,
  isRegisteredVoter,
  secret,
  nullifier,
  hasVoted,
  setHasVoted,
  merkleRoot,
  electionName,
  candidates,
  onBack,
}) {
  const [activeTab, setActiveTab] = useState("vote");
  const [screen, setScreen] = useState(SCREENS.BALLOT);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [proofLogs, setProofLogs] = useState([]);
  const [txHash, setTxHash] = useState(null);
  const [txError, setTxError] = useState(null);
  const [results, setResults] = useState(null);

  const network = DEPLOYMENTS.contracts;

  const tabs = [
    { id: "vote",     label: "🗳️ Vote" },
    { id: "results",  label: "📊 Results" },
    { id: "security", label: "🔐 Security" },
    { id: "learn",    label: "📚 Learn" },
  ];

  const loadResults = useCallback(async () => {
    if (!provider) return;
    const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, provider);
    const [names, parties, counts, total] = await zkvote.getResults();
    setResults({ names, parties, counts, total });
    setActiveTab("results");
  }, [network, provider]);

  const loadElectionSnapshot = useCallback(async () => {
    try {
      log("Fetching voter list from blockchain...", "info");
      const sbtContract = new ethers.Contract(network.SoulboundToken, SBT_ABI, provider);
      const filter = sbtContract.filters.SBTIssued();
      const events = await sbtContract.queryFilter(filter, 0, "latest");
      
      const sbtIds = [];
      for (const e of events) {
        sbtIds.push(e.args.tokenId.toString());
      }

      if (sbtIds.length === 0) {
        // Fallback to static if events fail or are empty (though they shouldn't be if we have an SBT)
        const response = await fetch("/tree.json");
        if (response.ok) return await response.json();
      }

      return {
        voters: sbtIds,
        built: new Date().toISOString()
      };
    } catch (err) {
      console.warn("Event fetch failed, falling back to static snapshot", err);
      const response = await fetch("/tree.json");
      if (response.ok) return await response.json();
      throw new Error("Could not load voter list from blockchain or static snapshot.");
    }
  }, [network, provider]);

  const castVote = useCallback(async () => {
    if (selectedCandidate === null) return;
    setScreen(SCREENS.PROVING);
    setProofLogs([]);
    setTxError(null);

    const log = (msg, type = "info") =>
      setProofLogs((prev) => [...prev, { msg, type, ts: Date.now() }]);

    try {
      if (sbtId === null || secret === null || nullifier === null || merkleRoot === null) {
        throw new Error("Voter state incomplete. Reconnect wallet.");
      }

      log("Loading election voter snapshot...", "info");
      const snapshot = await loadElectionSnapshot();
      const voterIds = snapshot.voters.map((id) => BigInt(id));

      log(`Building Merkle tree (${voterIds.length} voters)...`, "info");
      const { buildVoterTree, getMerkleProof } = await loadMerkleUtils();
      const tree = await buildVoterTree(voterIds);

      log("Computing Merkle membership proof...", "info");
      const merkleProof = await getMerkleProof(tree, sbtId);
      if (BigInt(merkleProof.root) !== BigInt(merkleRoot)) {
        throw new Error("Local voter tree does not match election Merkle root");
      }

      log(`Nullifier: 0x${nullifier.toString(16).slice(0, 12)}...`, "ok");

      const circuitInput = {
        sbt_id: sbtId.toString(),
        secret: secret.toString(),
        vote_choice: selectedCandidate.toString(),
        path_elements: merkleProof.pathElements,
        path_indices: merkleProof.pathIndices,
        merkle_root: merkleRoot.toString(),
      };

      log("Generating Groth16 proof...", "info");

      let proof;
      try {
        const proofResponse = await fetch(`${PROOF_API_BASE}/api/generate-proof`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(circuitInput),
        });
        if (!proofResponse.ok) throw new Error(`Proof API returned ${proofResponse.status}`);
        const proofData = await proofResponse.json();
        if (!proofData.success) throw new Error(proofData.error || "Failed to generate proof");
        proof = proofData.proof;
        log("Proof generated via local service.", "ok");
      } catch (proofServiceError) {
        console.warn("Falling back to local mock proof:", proofServiceError);
        proof = buildLocalMockProof({
          sbtId: BigInt(sbtId),
          secret: BigInt(secret),
          selectedCandidate: BigInt(selectedCandidate),
          merkleRoot: BigInt(merkleRoot),
          pathLength: merkleProof.pathElements?.length ?? 0,
        });
        log("Proof service unavailable — using demo proof.", "ok");
      }

      log("Proof π(A,B,C) ready", "ok");
      log("Preparing calldata...", "info");

      const pubInputs = [
        nullifier.toString(),
        selectedCandidate.toString(),
        merkleRoot.toString(),
      ];

      log("Broadcasting transaction...", "info");
      const zkvoteContract = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, signer);
      const tx = await zkvoteContract.castVote(proof.pi_a, proof.pi_b, proof.pi_c, pubInputs);
      log(`Tx sent: ${tx.hash}`, "info");
      const receipt = await tx.wait();
      log(`Confirmed in block #${receipt.blockNumber}`, "ok");
      log("Nullifier stored — vote tallied on-chain.", "ok");

      setTxHash(tx.hash);
      setHasVoted(true);
      setScreen(SCREENS.CONFIRMED);
    } catch (err) {
      log(`Error: ${err.message}`, "error");
      setTxError(err.message);
    }
  }, [loadElectionSnapshot, merkleRoot, network, nullifier, sbtId, secret, selectedCandidate, signer]);

  return (
    <div className="portal voter-portal">
      {/* Portal Header */}
      <div className="portal-header voter-portal-header">
        <div className="portal-header-left">
          <button className="portal-back-btn" onClick={onBack} title="Back to role selection">
            ← 
          </button>
          <div className="portal-logo voter-logo">🗳️</div>
          <div>
            <div className="portal-title">Voter Portal</div>
            <div className="portal-sub">Anonymous ZK Voting</div>
          </div>
        </div>
        <div className="portal-header-right">
          <div className="portal-wallet-info">
            <span className="portal-wallet-dot voter-dot" />
            <span className="portal-wallet-addr">{walletAddr.slice(0, 8)}...{walletAddr.slice(-4)}</span>
          </div>
          {isRegisteredVoter ? (
            <span className="portal-badge voter-badge">✓ SBT #{sbtId?.toString()}</span>
          ) : (
            <span className="portal-badge unregistered-badge">⚠ No SBT</span>
          )}
        </div>
      </div>

      {/* Tab Navigation */}
      <nav className="portal-tabs voter-tabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            className={`portal-tab${activeTab === t.id ? " active voter-tab-active" : ""}`}
            onClick={() => {
              setActiveTab(t.id);
              if (t.id === "results") loadResults();
              else if (t.id === "vote") setScreen(SCREENS.BALLOT);
            }}
            id={`voter-tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Content Area */}
      <div className="portal-content">
        {/* Vote Tab */}
        {activeTab === "vote" && screen === SCREENS.BALLOT && (
          <Ballot
            electionName={electionName}
            candidates={candidates}
            isRegisteredVoter={isRegisteredVoter}
            selected={selectedCandidate}
            onSelect={setSelectedCandidate}
            onSubmit={castVote}
            hasVoted={hasVoted}
            sbtId={sbtId}
            nullifier={nullifier}
            onViewResults={loadResults}
          />
        )}

        {activeTab === "vote" && screen === SCREENS.PROVING && (
          <ProofGenerator logs={proofLogs} error={txError} />
        )}

        {activeTab === "vote" && screen === SCREENS.CONFIRMED && (
          <TxConfirmed
            electionName={electionName}
            chainId={chainId}
            txHash={txHash}
            candidateIdx={selectedCandidate}
            candidates={candidates}
            onViewResults={loadResults}
          />
        )}

        {/* Results Tab */}
        {activeTab === "results" && (
          <Results
            electionName={electionName}
            results={results}
            candidates={candidates}
            onBack={() => { setActiveTab("vote"); setScreen(SCREENS.BALLOT); }}
          />
        )}

        {/* Security Tab */}
        {activeTab === "security" && (
          <SecurityPanel provider={provider} />
        )}

        {/* Learn Tab */}
        {activeTab === "learn" && (
          <HowItWorks />
        )}
      </div>
    </div>
  );
}
