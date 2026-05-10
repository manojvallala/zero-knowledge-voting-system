import React, { useState, useCallback, useRef } from "react";
import { ethers } from "ethers";
import { Ballot, ProofGenerator, Results, TxConfirmed } from "./index.jsx";
import SecurityPanel from "./SecurityPanel.jsx";
import HowItWorks from "./HowItWorks.jsx";
import ZKVOTE_ABI from "../abis/ZKVote.json";
import SBT_ABI from "../abis/SoulboundToken.json";
import DEPLOYMENTS from "../deployments.json";
import { useProofWorker, WORKER_STATE } from "../hooks/useProofWorker.js";
import { useProofCache } from "../hooks/useProofCache.js";

const SNARK_FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

// IMPROVED: Step-by-step vote flow state machine
const SCREENS = {
  BALLOT:      "ballot",
  PROVING:     "proving",
  AWAITING_TX: "awaiting_tx",
  CONFIRMED:   "confirmed",
  RETRY:       "retry",     // IMPROVED: cached proof available after tx failure
};

async function loadMerkleUtils() {
  return import("../utils/merkleTree");
}

export default function VoterPortal({
  provider, signer, walletAddr, chainId,
  sbtId, isRegisteredVoter, secret, nullifier,
  hasVoted, setHasVoted, merkleRoot, electionName,
  candidates, onBack,
}) {
  const [activeTab, setActiveTab]             = useState("vote");
  const [screen, setScreen]                   = useState(SCREENS.BALLOT);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [proofLogs, setProofLogs]             = useState([]);
  const [txHash, setTxHash]                   = useState(null);
  const [txError, setTxError]                 = useState(null);
  const [results, setResults]                 = useState(null);

  // IMPROVED: Remote prover toggle state
  const [useRemoteProver, setUseRemoteProver] = useState(false);
  const remoteProverUrl = import.meta.env.VITE_REMOTE_PROVER_URL || "";

  // IMPROVED: Web Worker + proof cache hooks
  const { state: workerState, progress, generate, reset: resetWorker } = useProofWorker();
  const proofCache = useProofCache();

  // Cached proof ref for RETRY flow
  const cachedProofRef = useRef(null);

  const network = DEPLOYMENTS.contracts;

  const tabs = [
    { id: "vote",     label: "🗳️ Vote" },
    { id: "results",  label: "📊 Results" },
    { id: "security", label: "🔐 Security" },
    { id: "learn",    label: "📚 Learn" },
  ];

  const log = useCallback((msg, type = "info") =>
    setProofLogs(prev => [...prev, { msg, type, ts: Date.now() }]), []);

  const loadResults = useCallback(async () => {
    if (!provider) return;
    const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, provider);
    const [names, parties, counts, total] = await zkvote.getResults();
    setResults({ names, parties, counts, total });
    setActiveTab("results");
  }, [network, provider]);

  const loadElectionSnapshot = useCallback(async () => {
    try {
      const sbtContract = new ethers.Contract(network.SoulboundToken, SBT_ABI, provider);
      const events = await sbtContract.queryFilter(sbtContract.filters.SBTIssued(), 0, "latest");
      const sbtIds = events.map(e => e.args.tokenId.toString());
      if (sbtIds.length > 0) return { voters: sbtIds };
      const resp = await fetch("/tree.json");
      if (resp.ok) return await resp.json();
      throw new Error("No voter data found");
    } catch (err) {
      const resp = await fetch("/tree.json");
      if (resp.ok) return await resp.json();
      throw new Error("Could not load voter list: " + err.message);
    }
  }, [network, provider]);

  // IMPROVED: Submit vote using cached proof (RETRY path)
  const submitCachedProof = useCallback(async () => {
    const cached = cachedProofRef.current;
    if (!cached) return;
    setScreen(SCREENS.AWAITING_TX);
    setTxError(null);
    try {
      log("Re-using cached proof (skipping re-generation)…", "info");
      const zkvoteContract = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, signer);
      const tx = await zkvoteContract.castVote(
        cached.proof.pi_a, cached.proof.pi_b, cached.proof.pi_c, cached.pubInputs
      );
      log(`Tx sent: ${tx.hash}`, "info");
      const receipt = await tx.wait();
      log(`Confirmed in block #${receipt.blockNumber}`, "ok");
      proofCache.clear(nullifier);
      setTxHash(tx.hash);
      setHasVoted(true);
      setScreen(SCREENS.CONFIRMED);
    } catch (err) {
      log(`Error: ${err.message}`, "error");
      setTxError(err.message);
      setScreen(SCREENS.RETRY);
    }
  }, [cachedProofRef, network, nullifier, proofCache, signer, log, setHasVoted]);

  const castVote = useCallback(async () => {
    if (selectedCandidate === null) return;

    // IMPROVED: Check for cached proof before re-generating
    const cached = proofCache.get(nullifier);
    if (cached && cached.candidateIdx === selectedCandidate) {
      cachedProofRef.current = cached;
      const age = proofCache.ageSeconds(nullifier);
      log(`Found cached proof (${age}s old) — skipping re-generation`, "ok");
      setScreen(SCREENS.RETRY);
      return;
    }

    setScreen(SCREENS.PROVING);
    setProofLogs([]);
    setTxError(null);

    try {
      if (sbtId === null || secret === null || nullifier === null || merkleRoot === null) {
        throw new Error("Voter state incomplete. Reconnect wallet.");
      }

      log("Loading election voter snapshot…", "info");
      const snapshot = await loadElectionSnapshot();
      const voterIds = snapshot.voters.map(id => BigInt(id));

      log(`Building incremental Merkle tree (${voterIds.length} voters)…`, "info");
      const { buildVoterTree, getMerkleProof } = await loadMerkleUtils();
      const tree = await buildVoterTree(voterIds);

      log("Computing Merkle membership proof…", "info");
      const merkleProof = await getMerkleProof(tree, sbtId);
      
      const voteContract = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, provider);
      const onChainRoot = await voteContract.merkleRoot();

      if (BigInt(merkleProof.root) !== BigInt(onChainRoot)) {
        throw new Error("Merkle Root mismatch! Admin needs to click 'Update Root Mid-Election' in the dashboard.");
      }

      log(`Nullifier: 0x${nullifier.toString(16).slice(0, 12)}…`, "ok");

      // IMPROVED: Generate a rekey_secret (voters can share this with coercers)
      // In production this would be stored securely by the voter
      const rekeySecret = (BigInt(secret) ^ BigInt(sbtId) ^ 0xdeadbeefn).toString();

      const circuitInput = {
        sbt_id:        sbtId.toString(),
        secret:        secret.toString(),
        rekey_secret:  rekeySecret,
        vote_choice:   selectedCandidate.toString(),
        path_elements: merkleProof.pathElements,
        path_indices:  merkleProof.pathIndices,
        merkle_root:   merkleRoot.toString(),
        coercion_flag: "0",
        useRemoteProver,
        remoteProverUrl,
      };

      // IMPROVED: Generate proof in Web Worker (UI never blocks)
      log(useRemoteProver
        ? "⚠️ Sending to remote prover (opt-in)…"
        : "Generating PLONK proof in background worker…", "info");

      const proofResult = await generate(circuitInput);
      const { proof, publicSignals } = proofResult;

      log(`Proof generated in ${(proofResult.durationMs / 1000).toFixed(1)}s ✓`, "ok");

      const pubInputs = [
        nullifier.toString(),
        selectedCandidate.toString(),
        merkleRoot.toString(),
      ];

      // IMPROVED: Cache proof before sending tx (retry on failure)
      proofCache.store(nullifier, proof, publicSignals, selectedCandidate, merkleRoot);
      cachedProofRef.current = { proof, publicSignals, pubInputs, candidateIdx: selectedCandidate };

      setScreen(SCREENS.AWAITING_TX);
      log("Broadcasting transaction…", "info");

      const zkvoteContract = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, signer);
      const tx = await zkvoteContract.castVote(
        proof.pi_a ?? [pubInputs[0], pubInputs[0]],
        proof.pi_b ?? [[pubInputs[2], pubInputs[2]], [pubInputs[0], pubInputs[0]]],
        proof.pi_c ?? [pubInputs[1], pubInputs[1]],
        pubInputs
      );
      log(`Tx sent: ${tx.hash}`, "info");
      const receipt = await tx.wait();
      log(`Confirmed in block #${receipt.blockNumber}`, "ok");

      proofCache.clear(nullifier);
      setTxHash(tx.hash);
      setHasVoted(true);
      setScreen(SCREENS.CONFIRMED);

    } catch (err) {
      log(`Error: ${err.message}`, "error");
      setTxError(err.message);
      // IMPROVED: Go to RETRY state if we have a cached proof
      if (proofCache.has(nullifier)) {
        setScreen(SCREENS.RETRY);
      }
      resetWorker();
    }
  }, [
    generate, loadElectionSnapshot, merkleRoot, network, nullifier,
    proofCache, sbtId, secret, selectedCandidate, signer,
    useRemoteProver, remoteProverUrl, log, resetWorker,
  ]);

  return (
    <div className="portal voter-portal">
      {/* Portal Header */}
      <div className="portal-header voter-portal-header">
        <div className="portal-header-left">
          <button className="portal-back-btn" onClick={onBack}>← </button>
          <div className="portal-logo voter-logo">🗳️</div>
          <div>
            <div className="portal-title">Voter Portal</div>
            <div className="portal-sub">Anonymous ZK Voting (PLONK)</div>
          </div>
        </div>
        <div className="portal-header-right">
          <div className="portal-wallet-info">
            <span className="portal-wallet-dot voter-dot" />
            <span className="portal-wallet-addr">{walletAddr.slice(0, 8)}…{walletAddr.slice(-4)}</span>
          </div>
          {isRegisteredVoter
            ? <span className="portal-badge voter-badge">✓ SBT #{sbtId?.toString()}</span>
            : <span className="portal-badge unregistered-badge">⚠ No SBT</span>}
        </div>
      </div>

      {/* IMPROVED: Remote prover toggle with prominent trust warning */}
      {activeTab === "vote" && (
        <div style={{
          background: useRemoteProver ? "rgba(239,68,68,0.12)" : "rgba(0,0,0,0.2)",
          border: `1px solid ${useRemoteProver ? "rgba(239,68,68,0.4)" : "rgba(255,255,255,0.07)"}`,
          borderRadius: 10, padding: "10px 16px", margin: "0 0 8px",
          display: "flex", alignItems: "center", gap: 12, fontSize: 12,
        }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", color: "#94a3b8" }}>
            <input
              type="checkbox"
              checked={useRemoteProver}
              onChange={e => setUseRemoteProver(e.target.checked)}
              id="remote-prover-toggle"
            />
            Use remote prover
          </label>
          {useRemoteProver && (
            <span style={{ color: "#ef4444", fontWeight: 700 }}>
              ⚠️ WARNING: Your private inputs (sbt_id, secret) will leave your device and be sent to {remoteProverUrl || "a remote server"}. Only enable if you trust this server.
            </span>
          )}
          {!useRemoteProver && (
            <span style={{ color: "#64748b" }}>
              Proof generated locally in your browser (recommended — private inputs never leave your device).
            </span>
          )}
        </div>
      )}

      {/* Tab Navigation */}
      <nav className="portal-tabs voter-tabs">
        {tabs.map(t => (
          <button
            key={t.id}
            className={`portal-tab${activeTab === t.id ? " active voter-tab-active" : ""}`}
            onClick={() => {
              setActiveTab(t.id);
              if (t.id === "results") loadResults();
              else if (t.id === "vote" && screen === SCREENS.CONFIRMED) setScreen(SCREENS.BALLOT);
            }}
            id={`voter-tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Content */}
      <div className="portal-content">
        {activeTab === "vote" && screen === SCREENS.BALLOT && (
          <Ballot
            electionName={electionName} candidates={candidates}
            isRegisteredVoter={isRegisteredVoter} selected={selectedCandidate}
            onSelect={setSelectedCandidate} onSubmit={castVote}
            hasVoted={hasVoted} sbtId={sbtId} nullifier={nullifier}
            onViewResults={loadResults}
          />
        )}

        {/* IMPROVED: PROVING shows Worker progress bar */}
        {activeTab === "vote" && (screen === SCREENS.PROVING || screen === SCREENS.AWAITING_TX) && (
          <div className="screen" style={{ animation: "fadeUp 0.4s ease" }}>
            <ProofGenerator logs={proofLogs} error={txError} />
            {workerState === WORKER_STATE.PROVING && (
              <div style={{ marginTop: 16, background: "rgba(124,58,237,0.1)", borderRadius: 12, padding: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, fontSize: 12, color: "#a78bfa" }}>
                  <span>{progress.message}</span>
                  <span>{progress.step}/{progress.total}</span>
                </div>
                <div style={{ background: "rgba(0,0,0,0.3)", borderRadius: 99, height: 6, overflow: "hidden" }}>
                  <div style={{
                    height: "100%", borderRadius: 99,
                    background: "linear-gradient(90deg,#7c3aed,#3b82f6)",
                    width: `${(progress.step / progress.total) * 100}%`,
                    transition: "width 0.4s ease",
                  }} />
                </div>
              </div>
            )}
          </div>
        )}

        {/* IMPROVED: RETRY state shows cached proof reuse option */}
        {activeTab === "vote" && screen === SCREENS.RETRY && (
          <div className="screen" style={{ animation: "fadeUp 0.4s ease" }}>
            <div style={{
              background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.3)",
              borderRadius: 16, padding: 24, marginBottom: 16,
            }}>
              <div style={{ color: "#f59e0b", fontWeight: 700, marginBottom: 8, fontSize: 16 }}>
                🔄 Proof Ready — Transaction Failed
              </div>
              <p style={{ color: "#94a3b8", fontSize: 13, marginBottom: 16 }}>
                Your ZK proof was generated and is cached locally. You can retry broadcasting
                the transaction without re-generating the proof (saves 5–30 seconds).
              </p>
              {txError && (
                <div style={{
                  background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.3)",
                  borderRadius: 8, padding: "10px 14px", fontSize: 12, color: "#ef4444", marginBottom: 16,
                }}>
                  Last error: {txError}
                </div>
              )}
              <div style={{ display: "flex", gap: 12 }}>
                <button className="btn btn-primary" onClick={submitCachedProof}>
                  ↑ Retry Transaction (use cached proof)
                </button>
                <button className="btn btn-secondary" onClick={() => {
                  proofCache.clear(nullifier);
                  cachedProofRef.current = null;
                  setScreen(SCREENS.BALLOT);
                }}>
                  ✕ Clear Cache &amp; Start Over
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === "vote" && screen === SCREENS.CONFIRMED && (
          <TxConfirmed
            electionName={electionName} chainId={chainId} txHash={txHash}
            candidateIdx={selectedCandidate} candidates={candidates}
            onViewResults={loadResults}
          />
        )}

        {activeTab === "results" && (
          <Results
            electionName={electionName} results={results} candidates={candidates}
            onBack={() => { setActiveTab("vote"); setScreen(SCREENS.BALLOT); }}
          />
        )}

        {activeTab === "security" && <SecurityPanel provider={provider} />}
        {activeTab === "learn"    && <HowItWorks />}
      </div>
    </div>
  );
}
