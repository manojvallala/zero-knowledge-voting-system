import { useState, useEffect, useCallback } from "react";
import { ethers } from "ethers";
import ZKVOTE_ABI from "../abis/ZKVote.json";
import DEPLOYMENTS from "../deployments.json";

/**
 * DisputePanel — IMPROVED: Post-election dispute window UI.
 * Shows the countdown, existing challenges, and a form to submit a new challenge.
 */
export default function DisputePanel({ provider, signer, walletAddr }) {
  const [status, setStatus]         = useState(null);
  const [challenges, setChallenges] = useState([]);
  const [loading, setLoading]       = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [nullifierIn, setNullifierIn]     = useState("");
  const [candidateIn, setCandidateIn]     = useState("0");
  const [submitResult, setSubmitResult]   = useState(null);
  const [timeLeft, setTimeLeft]           = useState(null);

  const network = DEPLOYMENTS.contracts;

  const load = useCallback(async () => {
    if (!provider) return;
    setLoading(true);
    try {
      const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, provider);
      const s = await zkvote.electionStatus();
      const ch = await zkvote.getChallenges();
      setStatus(s);
      setChallenges(ch);
      if (s.dispEnd > 0n) {
        const remaining = Number(s.dispEnd) - Math.floor(Date.now() / 1000);
        setTimeLeft(Math.max(0, remaining));
      }
    } catch (e) {
      console.error("DisputePanel load error:", e);
    }
    setLoading(false);
  }, [provider, network]);

  useEffect(() => { load(); }, [load]);

  // Countdown timer
  useEffect(() => {
    if (timeLeft === null || timeLeft <= 0) return;
    const id = setInterval(() => setTimeLeft(t => Math.max(0, t - 1)), 1000);
    return () => clearInterval(id);
  }, [timeLeft]);

  const fmtTime = (secs) => {
    if (secs <= 0) return "Closed";
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return `${h}h ${m}m ${s}s`;
  };

  const submitChallenge = async () => {
    if (!signer || !nullifierIn) return;
    setSubmitting(true);
    setSubmitResult(null);
    try {
      const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, signer);
      const tx = await zkvote.submitChallenge(
        BigInt(nullifierIn),
        Number(candidateIn),
        "0x" // evidence proof placeholder — real challenges attach ZK proof bytes
      );
      await tx.wait();
      setSubmitResult({ ok: true, hash: tx.hash });
      await load();
    } catch (e) {
      setSubmitResult({ ok: false, error: e.message });
    }
    setSubmitting(false);
  };

  const isOpen       = status && !status.isOpen;
  const windowActive = timeLeft !== null && timeLeft > 0;
  const windowClosed = timeLeft !== null && timeLeft === 0;

  return (
    <div className="screen" style={{ animation: "fadeUp 0.4s ease" }}>
      <h2 style={{
        background: "linear-gradient(135deg,#fff,#f59e0b)",
        WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent",
        fontSize: 22, fontWeight: 800, marginBottom: 4,
      }}>⚖️ Dispute Window</h2>

      {loading && <p style={{ color: "#64748b", fontSize: 13 }}>Loading election status…</p>}

      {!loading && status && (
        <>
          {/* Status Banner */}
          <div style={{
            background: windowActive
              ? "rgba(245,158,11,0.1)" : windowClosed
              ? "rgba(100,116,139,0.1)" : "rgba(16,185,129,0.08)",
            border: `1px solid ${windowActive ? "rgba(245,158,11,0.4)" : "rgba(100,116,139,0.3)"}`,
            borderRadius: 14, padding: "18px 20px", marginBottom: 20,
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontWeight: 700, color: windowActive ? "#f59e0b" : "#64748b", fontSize: 15 }}>
                  {windowActive ? "🟡 Dispute Window Open" : windowClosed ? "🔴 Dispute Window Closed" : "⏳ Election In Progress"}
                </div>
                {windowActive && (
                  <div style={{ color: "#94a3b8", fontSize: 12, marginTop: 4 }}>
                    Anyone can submit a challenge until the window closes.
                  </div>
                )}
                {windowClosed && (
                  <div style={{ color: "#64748b", fontSize: 12, marginTop: 4 }}>
                    The dispute window has closed. Results are final.
                  </div>
                )}
              </div>
              {timeLeft !== null && (
                <div style={{
                  fontFamily: "JetBrains Mono, monospace", fontSize: 24, fontWeight: 800,
                  color: windowActive ? "#f59e0b" : "#475569",
                }}>
                  {fmtTime(timeLeft)}
                </div>
              )}
            </div>
          </div>

          {/* Submit Challenge */}
          {windowActive && signer && (
            <div style={{
              background: "rgba(124,58,237,0.08)", border: "1px solid rgba(124,58,237,0.25)",
              borderRadius: 14, padding: 20, marginBottom: 20,
            }}>
              <div style={{ fontWeight: 700, color: "#a78bfa", marginBottom: 12 }}>Submit a Challenge</div>
              <p style={{ fontSize: 12, color: "#94a3b8", marginBottom: 14 }}>
                If you believe a vote was cast fraudulently, submit the nullifier and your claimed correct candidate. Include a ZK proof in production.
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <input
                  placeholder="Nullifier (decimal or 0x hex)"
                  value={nullifierIn}
                  onChange={e => setNullifierIn(e.target.value)}
                  style={{
                    flex: 2, background: "rgba(0,0,0,0.4)", border: "1px solid rgba(124,58,237,0.3)",
                    borderRadius: 8, padding: "9px 12px", color: "#f1f5f9",
                    fontFamily: "JetBrains Mono,monospace", fontSize: 12, outline: "none",
                  }}
                />
                <input
                  placeholder="Correct candidate idx"
                  value={candidateIn}
                  onChange={e => setCandidateIn(e.target.value)}
                  type="number" min="0"
                  style={{
                    flex: 1, background: "rgba(0,0,0,0.4)", border: "1px solid rgba(124,58,237,0.3)",
                    borderRadius: 8, padding: "9px 12px", color: "#f1f5f9", fontSize: 12, outline: "none",
                  }}
                />
                <button
                  className="btn btn-primary"
                  onClick={submitChallenge}
                  disabled={submitting || !nullifierIn}
                >
                  {submitting ? "Submitting…" : "Submit"}
                </button>
              </div>
              {submitResult && (
                <div style={{
                  marginTop: 12, padding: "10px 14px", borderRadius: 8, fontSize: 12, fontWeight: 600,
                  background: submitResult.ok ? "rgba(16,185,129,0.1)" : "rgba(239,68,68,0.1)",
                  border: `1px solid ${submitResult.ok ? "rgba(16,185,129,0.3)" : "rgba(239,68,68,0.3)"}`,
                  color: submitResult.ok ? "#10b981" : "#ef4444",
                }}>
                  {submitResult.ok ? `✓ Challenge submitted: ${submitResult.hash?.slice(0, 18)}…` : `✕ ${submitResult.error}`}
                </div>
              )}
            </div>
          )}

          {/* Existing Challenges */}
          <div style={{ fontWeight: 700, color: "#94a3b8", fontSize: 11, textTransform: "uppercase", letterSpacing: 1, marginBottom: 10 }}>
            {challenges.length} Challenge{challenges.length !== 1 ? "s" : ""} Submitted
          </div>
          {challenges.length === 0 && (
            <div style={{ color: "#475569", fontSize: 13, textAlign: "center", padding: 20 }}>
              No challenges submitted yet.
            </div>
          )}
          {challenges.map((ch, i) => (
            <div key={i} style={{
              background: "rgba(0,0,0,0.25)", border: "1px solid rgba(255,255,255,0.07)",
              borderRadius: 12, padding: "14px 16px", marginBottom: 8,
              display: "grid", gridTemplateColumns: "1fr 1fr 120px", gap: 12, fontSize: 12, alignItems: "center",
            }}>
              <div>
                <div style={{ color: "#64748b", marginBottom: 2 }}>Nullifier</div>
                <div style={{ fontFamily: "JetBrains Mono,monospace", color: "#a78bfa" }}>
                  {ch.nullifier?.toString().slice(0, 20)}…
                </div>
              </div>
              <div>
                <div style={{ color: "#64748b", marginBottom: 2 }}>Challenger</div>
                <div style={{ fontFamily: "JetBrains Mono,monospace", color: "#f1f5f9" }}>
                  {ch.challenger?.slice(0, 10)}…
                </div>
              </div>
              <div style={{
                background: ch.resolved ? "rgba(16,185,129,0.1)" : "rgba(245,158,11,0.1)",
                color: ch.resolved ? "#10b981" : "#f59e0b",
                borderRadius: 8, padding: "4px 10px", textAlign: "center", fontWeight: 600,
              }}>
                {ch.resolved ? "Resolved" : "Pending"}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
