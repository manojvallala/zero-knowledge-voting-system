import { useState, useEffect } from "react";
import { ethers } from "ethers";
import ZKVOTE_ABI from "../abis/ZKVote.json";
import SBT_ABI from "../abis/SoulboundToken.json";
import DEPLOYMENTS from "../deployments.json";
import { Results } from "./index.jsx";

export default function AdminDashboard({ provider, signer, walletAddr, onBack }) {
  const [activeTab, setActiveTab] = useState("overview");
  const [status, setStatus] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [totalIssued, setTotalIssued] = useState(0);
  const [issueAddr, setIssueAddr] = useState("");
  const [revokeAddr, setRevokeAddr] = useState("");
  const [batchAddrs, setBatchAddrs] = useState("");
  const [merkleRootInput, setMerkleRootInput] = useState("");
  const [newCandName, setNewCandName] = useState("");
  const [newCandParty, setNewCandParty] = useState("");
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [results, setResults] = useState(null);
  const [isOutOfSync, setIsOutOfSync] = useState(false);

  const network = DEPLOYMENTS.contracts;
  const isAdmin = (walletAddr?.toLowerCase() === DEPLOYMENTS.admin?.toLowerCase()) || (walletAddr?.toLowerCase() === DEPLOYMENTS.deployer?.toLowerCase());
  const col = ["#7c3aed", "#10b981", "#3b82f6", "#f59e0b", "#ef4444"];

  const log = (msg, type = "info") =>
    setLogs((p) => [{ msg, type, ts: Date.now() }, ...p].slice(0, 30));

  const tabs = [
    { id: "overview",  label: "📊 Overview" },
    { id: "voters",    label: "🪙 Voter Mgmt" },
    { id: "election",  label: "⚡ Election" },
    { id: "candidates",label: "🗳️ Candidates" },
    { id: "results",   label: "📈 Results" },
    { id: "auditlog",  label: "📜 Audit Log" },
  ];

  useEffect(() => { if (provider) loadState(); }, [provider]);

  async function loadState() {
    setLoading(true);
    try {
      const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, provider);
      const sbt = new ethers.Contract(network.SoulboundToken, SBT_ABI, provider);
      const st = await zkvote.electionStatus();
      setStatus(st);
      const cnt = Number(await zkvote.candidateCount());
      const cands = await Promise.all(Array.from({ length: cnt }, (_, i) => zkvote.candidates(i)));
      setCandidates(cands);
      const ti = await sbt.totalIssued();
      setTotalIssued(Number(ti));
      const [names, parties, counts, total] = await zkvote.getResults();
      setResults({ names, parties, counts, total });

      // Check sync status
      const filter = sbt.filters.SBTIssued();
      const events = await sbt.queryFilter(filter, 0, "latest");
      const ids = events.map(e => BigInt(e.args.tokenId));
      if (ids.length > 0) {
        const { buildVoterTree } = await import("../utils/merkleTree");
        const tree = await buildVoterTree(ids);
        const onChainRoot = BigInt(st.root);
        setIsOutOfSync(tree.root !== onChainRoot);
      }
    } catch (e) { log("Load error: " + e.message, "error"); }
    setLoading(false);
  }

  async function startVoting() {
    if (!signer || !merkleRootInput) return;
    try {
      log("Starting election...");
      const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, signer);
      const root = merkleRootInput.startsWith("0x") ? merkleRootInput : "0x" + merkleRootInput;
      const tx = await zkvote.startVoting(root);
      log("Tx sent: " + tx.hash.slice(0, 18) + "...");
      await tx.wait();
      log("✓ Election started!", "ok");
      await loadState();
    } catch (e) { log("Error: " + e.message, "error"); }
  }

  async function endVoting() {
    if (!signer) return;
    try {
      log("Ending election...");
      const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, signer);
      const tx = await zkvote.endVoting();
      await tx.wait();
      log("✓ Election ended!", "ok");
      await loadState();
    } catch (e) { log("Error: " + e.message, "error"); }
  }

  async function updateRoot() {
    if (!signer || !merkleRootInput) return;
    try {
      log("Updating Merkle root mid-election...");
      const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, signer);
      const root = merkleRootInput.startsWith("0x") ? merkleRootInput : "0x" + merkleRootInput;
      const tx = await zkvote.updateMerkleRoot(root);
      log("Tx sent: " + tx.hash.slice(0, 18) + "...");
      await tx.wait();
      log("✓ Merkle root updated!", "ok");
      await loadState();
    } catch (e) { log("Error: " + e.message, "error"); }
  }

  async function issueSBT() {
    if (!signer || !issueAddr) return;
    try {
      log("Issuing SBT to " + issueAddr.slice(0, 10) + "...");
      const sbt = new ethers.Contract(network.SoulboundToken, SBT_ABI, signer);
      const tx = await sbt.issue(issueAddr);
      await tx.wait();
      log("✓ SBT issued to " + issueAddr.slice(0, 10) + "!", "ok");
      setIssueAddr("");
      await loadState();
    } catch (e) { log("Error: " + e.message, "error"); }
  }

  async function revokeSBT() {
    if (!signer || !revokeAddr) return;
    try {
      log("Revoking SBT from " + revokeAddr.slice(0, 10) + "...");
      const sbt = new ethers.Contract(network.SoulboundToken, SBT_ABI, signer);
      const tx = await sbt.revoke(revokeAddr);
      await tx.wait();
      log("✓ SBT revoked!", "ok");
      setRevokeAddr("");
      await loadState();
    } catch (e) { log("Error: " + e.message, "error"); }
  }

  async function batchIssueSBT() {
    if (!signer || !batchAddrs.trim()) return;
    try {
      const addrs = batchAddrs.split("\n").map(a => a.trim()).filter(Boolean);
      log(`Batch issuing SBTs to ${addrs.length} voters...`);
      const sbt = new ethers.Contract(network.SoulboundToken, SBT_ABI, signer);
      const tx = await sbt.batchIssue(addrs);
      await tx.wait();
      log(`✓ SBTs issued to ${addrs.length} addresses!`, "ok");
      setBatchAddrs("");
      await loadState();
    } catch (e) { log("Error: " + e.message, "error"); }
  }

  async function addCandidate() {
    if (!signer || !newCandName || !newCandParty) return;
    try {
      log(`Adding candidate: ${newCandName}...`);
      const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, signer);
      const tx = await zkvote.addCandidate(newCandName, newCandParty);
      await tx.wait();
      log(`✓ Candidate "${newCandName}" added!`, "ok");
      setNewCandName(""); setNewCandParty("");
      await loadState();
    } catch (e) { log("Error: " + e.message, "error"); }
  }

  async function syncMerkleRoot() {
    if (!provider) return;
    try {
      log("Fetching voters to calculate root...");
      const sbt = new ethers.Contract(network.SoulboundToken, SBT_ABI, provider);
      const filter = sbt.filters.SBTIssued();
      const events = await sbt.queryFilter(filter, 0, "latest");
      const ids = events.map(e => BigInt(e.args.tokenId));
      
      log(`Building tree with ${ids.length} voters...`);
      const { buildVoterTree } = await import("../utils/merkleTree");
      const tree = await buildVoterTree(ids);
      const rootHex = "0x" + tree.root.toString(16);
      
      setMerkleRootInput(rootHex);
      log(`✓ Merkle root calculated: ${rootHex.slice(0, 14)}...`, "ok");
      log("Now go to 'Election' tab to start/restart with this root.", "info");
      setActiveTab("election");
    } catch (e) { log("Sync error: " + e.message, "error"); }
  }

  const card = (label, value, color) => (
    <div className="admin-stat-card">
      <div className="admin-stat-label">{label}</div>
      <div className="admin-stat-value" style={{ color }}>{value}</div>
    </div>
  );

  const inp = (val, set, ph, color = "#f59e0b") => (
    <input
      value={val} onChange={e => set(e.target.value)} placeholder={ph}
      className="admin-input" style={{ borderColor: `${color}44` }}
    />
  );

  return (
    <div className="portal admin-portal">
      {/* Portal Header */}
      <div className="portal-header admin-portal-header">
        <div className="portal-header-left">
          <button className="portal-back-btn admin-back" onClick={onBack}>←</button>
          <div className="portal-logo admin-logo">⚙️</div>
          <div>
            <div className="portal-title admin-portal-title">Admin Dashboard</div>
            <div className="portal-sub">Election Commission Control Panel</div>
          </div>
        </div>
        <div className="portal-header-right">
          <div className="portal-wallet-info">
            <span className="portal-wallet-dot admin-dot" />
            <span className="portal-wallet-addr">{walletAddr.slice(0, 8)}...{walletAddr.slice(-4)}</span>
          </div>
          <span className="portal-badge admin-badge">⚙️ Admin</span>
        </div>
      </div>

      {!isAdmin && (
        <div className="admin-warning">
          ⚠️ Connected wallet is not the election admin. Admin: <span style={{ fontFamily: "monospace" }}>{DEPLOYMENTS.deployer?.slice(0, 12)}...</span>
        </div>
      )}

      {/* Tab Navigation */}
      <nav className="portal-tabs admin-tabs">
        {tabs.map((t) => (
          <button
            key={t.id}
            className={`portal-tab${activeTab === t.id ? " active admin-tab-active" : ""}`}
            onClick={() => setActiveTab(t.id)}
            id={`admin-tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div className="portal-content">
        {loading && (
          <div className="screen" style={{ textAlign: "center", padding: 60 }}>
            <div className="proof-spinner" /><p className="muted">Loading dashboard...</p>
          </div>
        )}

        {!loading && (
          <>
            {/* OVERVIEW TAB */}
            {activeTab === "overview" && (
              <div className="screen" style={{ animation: "fadeUp 0.4s ease" }}>
                <h2 className="admin-section-title">📊 Election Overview</h2>
                <div className="admin-stats-grid">
                  {card("Status", status?.isOpen ? "🟢 OPEN" : "🔴 CLOSED", status?.isOpen ? "#10b981" : "#ef4444")}
                  {card("Total Votes", Number(status?.votes ?? 0).toLocaleString(), "#7c3aed")}
                  {card("Total Issued", totalIssued, "#3b82f6")}
                  {card("Candidates", candidates.length, "#f59e0b")}
                </div>

                {isOutOfSync && (
                  <div className="admin-warning" style={{ background: "rgba(245,158,11,0.15)", borderColor: "#f59e0b", color: "#f59e0b", marginTop: 20 }}>
                    ⚠️ **Merkle Root Out of Sync!** New voters have been registered but not yet committed to the voting contract. 
                    Go to **Voter Mgmt** and click **Sync & Calculate New Root**.
                  </div>
                )}

                <div className="admin-info-grid">
                  <div className="admin-info-block">
                    <div className="admin-block-label">Election Name</div>
                    <div className="admin-block-value">{status?.name || "—"}</div>
                  </div>
                  <div className="admin-info-block">
                    <div className="admin-block-label">Merkle Root</div>
                    <div className="admin-block-value mono small">
                      {status?.root ? `0x${BigInt(status.root).toString(16).slice(0, 20)}...` : "Not set"}
                    </div>
                  </div>
                  <div className="admin-info-block">
                    <div className="admin-block-label">Contract (ZKVote)</div>
                    <div className="admin-block-value mono small">{network.ZKVote?.slice(0, 20)}...</div>
                  </div>
                  <div className="admin-info-block">
                    <div className="admin-block-label">Contract (SBT)</div>
                    <div className="admin-block-value mono small">{network.SoulboundToken?.slice(0, 20)}...</div>
                  </div>
                </div>

                {candidates.length > 0 && (
                  <div className="admin-panel-box" style={{ marginTop: 20 }}>
                    <div className="admin-panel-title" style={{ color: "#3b82f6" }}>🗳️ Live Tally</div>
                    {candidates.map((c, i) => {
                      const count = Number(c.voteCount ?? c[2]);
                      const total = Number(status?.votes ?? 0);
                      const pct = total === 0 ? 0 : Math.round((count / total) * 100);
                      return (
                        <div key={i} style={{ marginBottom: 14 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
                            <span style={{ fontWeight: 600, color: col[i % col.length] }}>{c.name ?? c[0]}</span>
                            <span style={{ color: "#94a3b8" }}>{count} votes · {pct}%</span>
                          </div>
                          <div style={{ height: 10, borderRadius: 99, background: "rgba(255,255,255,0.06)", overflow: "hidden" }}>
                            <div style={{ height: "100%", width: `${pct}%`, background: `linear-gradient(90deg,${col[i % col.length]},${col[i % col.length]}88)`, borderRadius: 99, transition: "width 1s ease" }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* VOTER MGMT TAB */}
            {activeTab === "voters" && (
              <div className="screen" style={{ animation: "fadeUp 0.4s ease" }}>
                <h2 className="admin-section-title">🪙 Voter Registration (SBT)</h2>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                  {/* Issue Single */}
                  <div className="admin-panel-box">
                    <div className="admin-panel-title" style={{ color: "#10b981" }}>Issue Single SBT</div>
                    <label className="admin-label">Voter Wallet Address</label>
                    {inp(issueAddr, setIssueAddr, "0xfD1377...", "#10b981")}
                    <button className="btn btn-green btn-full" onClick={issueSBT} disabled={!isAdmin || !issueAddr} style={{ marginTop: 10 }}>
                      ✓ Issue SBT
                    </button>
                  </div>

                  {/* Revoke */}
                  <div className="admin-panel-box">
                    <div className="admin-panel-title" style={{ color: "#ef4444" }}>Revoke SBT</div>
                    <label className="admin-label">Voter Wallet Address</label>
                    {inp(revokeAddr, setRevokeAddr, "0xfD1377...", "#ef4444")}
                    <button
                      className="btn btn-full" onClick={revokeSBT} disabled={!isAdmin || !revokeAddr}
                      style={{ background: "rgba(239,68,68,0.15)", border: "1px solid rgba(239,68,68,0.3)", color: "#ef4444", marginTop: 10 }}>
                      ✕ Revoke SBT
                    </button>
                  </div>
                </div>

                {/* Batch Issue */}
                <div className="admin-panel-box" style={{ marginTop: 20 }}>
                  <div className="admin-panel-title" style={{ color: "#7c3aed" }}>Batch Issue SBTs</div>
                  <label className="admin-label">One address per line</label>
                  <textarea
                    value={batchAddrs} onChange={e => setBatchAddrs(e.target.value)}
                    placeholder={"0xAddr1\n0xAddr2\n0xAddr3"}
                    rows={5} className="admin-input"
                    style={{ resize: "vertical", fontFamily: "JetBrains Mono, monospace", fontSize: 11 }}
                  />
                  <button className="btn btn-primary btn-full" onClick={batchIssueSBT}
                    disabled={!isAdmin || !batchAddrs.trim()} style={{ marginTop: 10 }}>
                    ⚡ Batch Issue SBTs
                  </button>
                </div>

                <div className="admin-panel-box" style={{ marginTop: 20, border: "1px solid #7c3aed44", background: "rgba(124,58,237,0.05)" }}>
                  <div className="admin-panel-title" style={{ color: "#a78bfa" }}>🔄 Sync Election List</div>
                  <p style={{ fontSize: 12, color: "#94a3b8", marginBottom: 12 }}>
                    After issuing new SBTs, you must recalculate the Merkle root and update the voting contract to make them eligible.
                  </p>
                  <button className="btn btn-full" onClick={syncMerkleRoot} disabled={!isAdmin}
                    style={{ background: "rgba(124,58,237,0.2)", border: "1px solid rgba(124,58,237,0.4)", color: "#a78bfa" }}>
                    🔄 Sync & Calculate New Root
                  </button>
                </div>

                <div className="admin-stats-grid" style={{ marginTop: 20 }}>
                  {card("Total SBTs Issued", totalIssued, "#7c3aed")}
                  {card("Eligible Voters", totalIssued, "#10b981")}
                </div>
              </div>
            )}

            {/* ELECTION TAB */}
            {activeTab === "election" && (
              <div className="screen" style={{ animation: "fadeUp 0.4s ease" }}>
                <h2 className="admin-section-title">⚡ Election Lifecycle</h2>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                  <div className="admin-panel-box">
                    <div className="admin-panel-title" style={{ color: "#10b981" }}>▶ Start / Update Election</div>
                    <p style={{ fontSize: 12, color: "#64748b", marginBottom: 14 }}>
                      Commit the Poseidon Merkle root of all registered SBT IDs. If the election is open and you add voters, you must Update Root.
                    </p>
                    <label className="admin-label">Merkle Root (hex)</label>
                    {inp(merkleRootInput, setMerkleRootInput, "0x16cdd367...", "#10b981")}
                    
                    {!status?.isOpen ? (
                      <button className="btn btn-green btn-full" onClick={startVoting}
                        disabled={!isAdmin || !merkleRootInput} style={{ marginTop: 10 }}>
                        ▶ Start Voting
                      </button>
                    ) : (
                      <button className="btn btn-green btn-full" onClick={updateRoot}
                        disabled={!isAdmin || !merkleRootInput} style={{ marginTop: 10, background: "#3b82f6", borderColor: "#2563eb" }}>
                        🔄 Update Root Mid-Election
                      </button>
                    )}
                  </div>

                  <div className="admin-panel-box">
                    <div className="admin-panel-title" style={{ color: "#ef4444" }}>⏹ End Election</div>
                    <p style={{ fontSize: 12, color: "#64748b", marginBottom: 14 }}>
                      Close the election. Results become final. Anyone can audit on-chain.
                    </p>
                    <div style={{ background: "rgba(255,255,255,0.04)", borderRadius: 10, padding: 16, textAlign: "center", marginBottom: 14 }}>
                      <div style={{ fontSize: 28, fontWeight: 800, color: status?.isOpen ? "#10b981" : "#ef4444" }}>
                        {status?.isOpen ? "🟢 OPEN" : "🔴 CLOSED"}
                      </div>
                      <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>Current Status</div>
                    </div>
                    <button className="btn btn-full" onClick={endVoting}
                      disabled={!isAdmin || !status?.isOpen}
                      style={{ background: "rgba(239,68,68,0.15)", border: "1px solid rgba(239,68,68,0.3)", color: "#ef4444" }}>
                      ⏹ End Voting
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* CANDIDATES TAB */}
            {activeTab === "candidates" && (
              <div className="screen" style={{ animation: "fadeUp 0.4s ease" }}>
                <h2 className="admin-section-title">🗳️ Candidate Management</h2>
                {!status?.isOpen && (
                  <div className="admin-panel-box" style={{ marginBottom: 20 }}>
                    <div className="admin-panel-title" style={{ color: "#f59e0b" }}>➕ Add Candidate</div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                      <div>
                        <label className="admin-label">Name</label>
                        {inp(newCandName, setNewCandName, "Candidate Name", "#f59e0b")}
                      </div>
                      <div>
                        <label className="admin-label">Party</label>
                        {inp(newCandParty, setNewCandParty, "Party Name", "#f59e0b")}
                      </div>
                    </div>
                    <button className="btn btn-full" onClick={addCandidate}
                      disabled={!isAdmin || !newCandName || !newCandParty}
                      style={{ background: "rgba(245,158,11,0.15)", border: "1px solid rgba(245,158,11,0.3)", color: "#f59e0b", marginTop: 10 }}>
                      ➕ Register Candidate
                    </button>
                  </div>
                )}
                {status?.isOpen && (
                  <div style={{ background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.2)", borderRadius: 10, padding: 12, marginBottom: 16, fontSize: 12, color: "#f59e0b" }}>
                    ⚠ Cannot add candidates while election is open.
                  </div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 14 }}>
                  {candidates.map((c, i) => (
                    <div key={i} className="admin-panel-box" style={{ borderLeft: `3px solid ${col[i % col.length]}` }}>
                      <div style={{ fontSize: 11, color: col[i % col.length], fontWeight: 700, textTransform: "uppercase", marginBottom: 6 }}>
                        Candidate {i + 1}
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 2 }}>{c.name ?? c[0]}</div>
                      <div style={{ fontSize: 12, color: "#64748b", marginBottom: 12 }}>{c.party ?? c[1]}</div>
                      <div style={{ fontSize: 24, fontWeight: 800, color: col[i % col.length] }}>
                        {Number(c.voteCount ?? c[2]).toLocaleString()}
                        <span style={{ fontSize: 12, color: "#64748b", fontWeight: 400, marginLeft: 4 }}>votes</span>
                      </div>
                    </div>
                  ))}
                  {candidates.length === 0 && (
                    <div style={{ color: "#64748b", fontSize: 13 }}>No candidates registered yet.</div>
                  )}
                </div>
              </div>
            )}

            {/* RESULTS TAB */}
            {activeTab === "results" && (
              <Results
                electionName={status?.name || "Election"}
                results={results}
                candidates={candidates}
                onBack={() => setActiveTab("overview")}
              />
            )}

            {/* AUDIT LOG TAB */}
            {activeTab === "auditlog" && (
              <div className="screen" style={{ animation: "fadeUp 0.4s ease" }}>
                <h2 className="admin-section-title">📜 Admin Audit Log</h2>
                {logs.length === 0 ? (
                  <div style={{ color: "#64748b", fontSize: 13, textAlign: "center", padding: 40 }}>
                    No actions yet. Perform admin operations to see the log.
                  </div>
                ) : (
                  <div className="admin-log">
                    {logs.map((l, i) => (
                      <div key={i} className="admin-log-line" style={{
                        color: l.type === "ok" ? "#10b981" : l.type === "error" ? "#ef4444" : "#94a3b8"
                      }}>
                        <span className="admin-log-ts">[{new Date(l.ts).toLocaleTimeString()}]</span>
                        <span>{l.type === "ok" ? "✓ " : l.type === "error" ? "✗ " : "> "}{l.msg}</span>
                      </div>
                    ))}
                  </div>
                )}
                {logs.length > 0 && (
                  <button className="btn btn-ghost" onClick={() => setLogs([])} style={{ marginTop: 16 }}>
                    Clear Log
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
