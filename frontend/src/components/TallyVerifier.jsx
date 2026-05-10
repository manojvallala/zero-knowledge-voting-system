import { useState, useCallback } from "react";
import { ethers } from "ethers";
import ZKVOTE_ABI from "../abis/ZKVote.json";
import TALLY_ABI  from "../abis/TallyVerifier.json";
import DEPLOYMENTS from "../deployments.json";

/**
 * TallyVerifier UI — IMPROVED: Public audit component.
 * Replays all VoteCast events independently and compares with ZKVote.getResults().
 */
export default function TallyVerifierPanel({ provider }) {
  const [loading, setLoading]       = useState(false);
  const [report, setReport]         = useState(null);
  const [contractTally, setContractTally] = useState(null);
  const [replayedTally, setReplayedTally] = useState(null);
  const [logs, setLogs]             = useState([]);
  const [consistent, setConsistent] = useState(null);

  const network = DEPLOYMENTS.contracts;
  const addLog = (msg, type = "info") =>
    setLogs(prev => [...prev, { msg, type, ts: Date.now() }]);

  const runVerification = useCallback(async () => {
    if (!provider) return;
    setLoading(true);
    setLogs([]);
    setReport(null);
    setConsistent(null);

    try {
      const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, provider);

      // Step 1: Get official tally from contract
      addLog("Reading official tally from ZKVote contract…", "info");
      const [names, parties, counts, total] = await zkvote.getResults();
      const officialCounts = counts.map(c => Number(c));
      setContractTally({ names, parties, counts: officialCounts, total: Number(total) });
      addLog(`Contract tally: ${total.toString()} total votes`, "ok");

      // Step 2: Replay all VoteCast events
      addLog("Replaying all VoteCast events from block 0…", "info");
      const filter = zkvote.filters.VoteCast();
      const events = await zkvote.queryFilter(filter, 0, "latest");
      addLog(`Found ${events.length} VoteCast event(s)`, "ok");

      // Step 3: Recompute tally from events
      const replayedCounts = new Array(names.length).fill(0);
      const seenNullifiers = new Set();
      let   replayedTotal  = 0;
      let   duplicates     = 0;

      for (const ev of events) {
        const nullifier    = ev.args.nullifier.toString();
        const candidateIdx = Number(ev.args.candidateIdx);

        if (seenNullifiers.has(nullifier)) {
          addLog(`⚠ Duplicate nullifier detected: ${nullifier.slice(0, 20)}…`, "error");
          duplicates++;
          continue;
        }
        if (candidateIdx >= names.length) {
          addLog(`⚠ Invalid candidate index ${candidateIdx} in event`, "error");
          continue;
        }

        seenNullifiers.add(nullifier);
        replayedCounts[candidateIdx]++;
        replayedTotal++;
      }

      setReplayedTally({ counts: replayedCounts, total: replayedTotal });
      addLog(`Replayed tally: ${replayedTotal} votes`, "ok");

      // Step 4: Compare
      const match = (replayedTotal === Number(total)) &&
        replayedCounts.every((c, i) => c === officialCounts[i]);
      setConsistent(match);
      addLog(match
        ? "✅ Tallies match — election results are consistent"
        : "❌ MISMATCH DETECTED — replayed tally differs from contract storage",
        match ? "ok" : "error");

      if (duplicates > 0) addLog(`${duplicates} duplicate nullifier(s) skipped in replay`, "error");

      setReport({
        consistent: match,
        contractTotal: Number(total),
        replayedTotal,
        eventCount: events.length,
        duplicates,
        verifiedAt: new Date().toLocaleString(),
      });

    } catch (err) {
      addLog(`Error: ${err.message}`, "error");
    }
    setLoading(false);
  }, [provider, network]);

  const colMap = { info: "#94a3b8", ok: "#10b981", error: "#ef4444" };

  return (
    <div className="screen" style={{ animation: "fadeUp 0.4s ease" }}>
      <h2 style={{
        background: "linear-gradient(135deg,#fff,#10b981)",
        WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
        fontSize: 22, fontWeight: 800, marginBottom: 4,
      }}>🔍 Public Tally Verifier</h2>
      <p style={{ fontSize: 13, color: "#94a3b8", marginBottom: 20 }}>
        Replays all on-chain VoteCast events and independently recomputes the election result.
        A mismatch between the replay and contract storage indicates a critical inconsistency.
      </p>

      <button
        className="btn btn-primary"
        onClick={runVerification}
        disabled={loading || !provider}
        style={{ marginBottom: 20 }}
      >
        {loading ? "Verifying…" : "▶ Run Independent Verification"}
      </button>

      {/* Consistency Banner */}
      {consistent !== null && (
        <div style={{
          background: consistent ? "rgba(16,185,129,0.1)" : "rgba(239,68,68,0.12)",
          border: `2px solid ${consistent ? "rgba(16,185,129,0.4)" : "rgba(239,68,68,0.5)"}`,
          borderRadius: 14, padding: "18px 20px", marginBottom: 20, textAlign: "center",
        }}>
          <div style={{ fontSize: 28, marginBottom: 8 }}>{consistent ? "✅" : "🚨"}</div>
          <div style={{
            fontSize: 16, fontWeight: 800,
            color: consistent ? "#10b981" : "#ef4444",
          }}>
            {consistent
              ? "Results Verified — Tallies Are Consistent"
              : "INCONSISTENCY DETECTED — Results May Be Compromised"}
          </div>
          {report && (
            <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 8 }}>
              Verified at {report.verifiedAt} · {report.eventCount} events replayed
              {report.duplicates > 0 && ` · ${report.duplicates} duplicates found`}
            </div>
          )}
        </div>
      )}

      {/* Side-by-side tally comparison */}
      {contractTally && replayedTally && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 20 }}>
          {/* Contract tally */}
          <div style={{ background: "rgba(0,0,0,0.25)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 12, padding: 16 }}>
            <div style={{ fontWeight: 700, color: "#7c3aed", marginBottom: 12, fontSize: 13 }}>Contract Storage</div>
            {contractTally.names.map((name, i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, fontSize: 13 }}>
                <span style={{ color: "#f1f5f9" }}>{name}</span>
                <span style={{ fontFamily: "JetBrains Mono,monospace", color: "#7c3aed", fontWeight: 700 }}>
                  {contractTally.counts[i]}
                </span>
              </div>
            ))}
            <div style={{ borderTop: "1px solid rgba(255,255,255,0.07)", paddingTop: 8, marginTop: 4, display: "flex", justifyContent: "space-between", fontSize: 12, color: "#64748b" }}>
              <span>Total</span><span>{contractTally.total}</span>
            </div>
          </div>

          {/* Replayed tally */}
          <div style={{ background: "rgba(0,0,0,0.25)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 12, padding: 16 }}>
            <div style={{ fontWeight: 700, color: "#10b981", marginBottom: 12, fontSize: 13 }}>Event Replay</div>
            {contractTally.names.map((name, i) => {
              const match = replayedTally.counts[i] === contractTally.counts[i];
              return (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", marginBottom: 8, fontSize: 13 }}>
                  <span style={{ color: "#f1f5f9" }}>{name}</span>
                  <span style={{
                    fontFamily: "JetBrains Mono,monospace",
                    color: match ? "#10b981" : "#ef4444", fontWeight: 700,
                  }}>
                    {replayedTally.counts[i]} {!match && "⚠"}
                  </span>
                </div>
              );
            })}
            <div style={{ borderTop: "1px solid rgba(255,255,255,0.07)", paddingTop: 8, marginTop: 4, display: "flex", justifyContent: "space-between", fontSize: 12, color: "#64748b" }}>
              <span>Total</span><span>{replayedTally.total}</span>
            </div>
          </div>
        </div>
      )}

      {/* Verification log */}
      {logs.length > 0 && (
        <div style={{
          background: "rgba(0,0,0,0.35)", border: "1px solid rgba(255,255,255,0.07)",
          borderRadius: 12, padding: 16, maxHeight: 220, overflowY: "auto",
        }}>
          {logs.map((l, i) => (
            <div key={i} style={{ fontSize: 11, color: colMap[l.type] || "#94a3b8", fontFamily: "JetBrains Mono,monospace", marginBottom: 4 }}>
              [{new Date(l.ts).toLocaleTimeString()}] {l.msg}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
