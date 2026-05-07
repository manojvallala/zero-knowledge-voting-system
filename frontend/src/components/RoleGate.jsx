import React from "react";
import DEPLOYMENTS from "../deployments.json";

export default function RoleGate({ walletAddr, isRegisteredVoter, sbtId, isAdmin, onEnterVoter, onEnterAdmin }) {

  return (
    <div className="role-gate">
      {/* Ambient glow orbs */}
      <div className="rg-orb rg-orb-1" />
      <div className="rg-orb rg-orb-2" />

      <div className="rg-header">
        <div className="rg-logo">ZK</div>
        <h1 className="rg-title">ZKVote</h1>
        <p className="rg-sub">Zero-Knowledge Secure E-Voting Platform</p>
        <div className="rg-wallet">
          <span className="rg-wallet-dot" />
          {walletAddr.slice(0, 8)}...{walletAddr.slice(-6)}
          {isAdmin && <span className="rg-role-chip admin">Admin</span>}
          {!isAdmin && isRegisteredVoter && <span className="rg-role-chip voter">Registered Voter</span>}
          {!isAdmin && !isRegisteredVoter && <span className="rg-role-chip unregistered">No SBT</span>}
        </div>
      </div>

      <div className="rg-cards">
        {/* Voter Card */}
        <div
          className={`rg-card voter-card${isAdmin ? " dimmed" : " glow-v"}`}
          onClick={onEnterVoter}
          id="enter-voter-portal-btn"
        >
          <div className="rg-card-icon voter-icon">🗳️</div>
          <div className="rg-card-title">Voter Portal</div>
          <div className="rg-card-desc">
            Cast your anonymous ZK vote, verify your eligibility, and view live election results.
          </div>

          <ul className="rg-features">
            <li><span className="feat-dot green" />Cast anonymous vote</li>
            <li><span className="feat-dot green" />View live results</li>
            <li><span className="feat-dot green" />Security audit panel</li>
            <li><span className="feat-dot green" />Learn ZK voting</li>
          </ul>

          {!isAdmin && (
            <div className="rg-status-pill voter-pill">
              {isRegisteredVoter
                ? `✓ SBT #${sbtId?.toString() ?? "?"} — Eligible to vote`
                : "⚠ No SBT — Browse only"}
            </div>
          )}

          <button className={`rg-enter-btn voter-btn${isAdmin ? " subtle" : ""}`}>
            {isAdmin ? "View as Voter →" : "Enter Voter Portal →"}
          </button>
        </div>

        {/* Divider */}
        <div className="rg-divider">
          <div className="rg-divider-line" />
          <span className="rg-divider-label">or</span>
          <div className="rg-divider-line" />
        </div>

        {/* Admin Card */}
        <div
          className={`rg-card admin-card${isAdmin ? " glow-a" : " dimmed"}`}
          onClick={isAdmin ? onEnterAdmin : undefined}
          id="enter-admin-dashboard-btn"
          style={{ cursor: isAdmin ? "pointer" : "not-allowed" }}
        >
          <div className="rg-card-icon admin-icon">⚙️</div>
          <div className="rg-card-title admin-title">Admin Dashboard</div>
          <div className="rg-card-desc">
            Manage elections, register voters, issue SBTs, and monitor the system in real time.
          </div>

          <ul className="rg-features">
            <li><span className="feat-dot amber" />Start & end elections</li>
            <li><span className="feat-dot amber" />Issue / revoke SBTs</li>
            <li><span className="feat-dot amber" />Manage candidates</li>
            <li><span className="feat-dot amber" />Full audit log</li>
          </ul>

          {!isAdmin && (
            <div className="rg-status-pill locked-pill">
              🔒 Admin access required
            </div>
          )}
          {isAdmin && (
            <div className="rg-status-pill admin-pill">
              ✓ You are the Election Admin
            </div>
          )}

          <button
            className={`rg-enter-btn admin-btn${!isAdmin ? " subtle" : ""}`}
            disabled={!isAdmin}
          >
            {isAdmin ? "Enter Admin Dashboard →" : "Access Restricted"}
          </button>
        </div>
      </div>

      <p className="rg-footer">
        Role detected from wallet address · Powered by Groth16 zk-SNARKs on Ethereum
      </p>
    </div>
  );
}
