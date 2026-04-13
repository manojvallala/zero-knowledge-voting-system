export function Header({ walletAddr, chainId }) {
  const chains = { 80001: "Polygon Mumbai", 137: "Polygon", 1: "Ethereum", 31337: "Localhost" };

  return (
    <header className="header">
      <div className="header-left">
        <span className="logo">ZK</span>
        <div>
          <div className="header-title">ZKVote</div>
          <div className="header-sub">Zero-Knowledge Secure E-Voting</div>
        </div>
      </div>
      <div className="header-right">
        {chainId && <span className="badge badge-green">{chains[chainId] || `Chain ${chainId}`}</span>}
        {walletAddr
          ? <span className="badge badge-purple">{walletAddr.slice(0, 6)}...{walletAddr.slice(-4)}</span>
          : <span className="badge badge-gray">Not connected</span>}
      </div>
    </header>
  );
}

export function ConnectWallet({ onConnect }) {
  return (
    <div className="screen screen-center">
      <div className="connect-icon">[]</div>
      <h2>Connect your wallet to vote</h2>
      <p className="muted">
        Your wallet holds your Soulbound Token (SBT), a non-transferable proof that
        you are a registered voter. Your identity is <strong>never</strong> revealed
        to the blockchain. Only a zero-knowledge proof of eligibility is submitted.
      </p>
      <button className="btn btn-primary btn-lg" onClick={onConnect}>
        Connect MetaMask
      </button>
      <p className="hint">You must have a Soulbound Token issued by the electoral authority.</p>
    </div>
  );
}

export function Ballot({
  electionName,
  candidates,
  isRegisteredVoter,
  selected,
  onSelect,
  onSubmit,
  hasVoted,
  sbtId,
  nullifier,
  onViewResults,
}) {
  return (
    <div className="screen screen-split">
      <div className="panel panel-identity">
        <h3>Your voter identity</h3>
        <div className="identity-card">
          <div className="avatar">{isRegisteredVoter ? "VT" : "?"}</div>
          <div>
            <div className="voter-name">{isRegisteredVoter ? "Registered Voter" : "Connected Wallet"}</div>
            <div className="voter-sbt">
              {isRegisteredVoter ? `SBT #${sbtId?.toString().slice(0, 8) ?? "..."}` : "No SBT issued"}
            </div>
          </div>
        </div>
        <div className="sbt-ok">
          {isRegisteredVoter ? "SBT verified - eligible to vote" : "Wallet connected - not registered to vote"}
        </div>
        <div className="info-row">
          <span className="label">Nullifier (public)</span>
          <span className="mono small">
            {isRegisteredVoter
              ? (nullifier ? `0x${nullifier.toString(16).slice(0, 16)}...` : "computing...")
              : "available after voter registration"}
          </span>
        </div>
        <div className="privacy-note">
          {isRegisteredVoter
            ? "Your SBT ID and vote choice remain on your device. Only a mathematical ZK proof is sent to the blockchain."
            : "This wallet can browse the election, but it cannot cast a vote until an SBT is issued for it."}
        </div>
        {hasVoted && (
          <div className="already-voted">
            You have already cast your vote in this election.
            <button className="btn btn-sm" onClick={onViewResults}>View results</button>
          </div>
        )}
      </div>

      <div className="panel panel-ballot">
        <h3>{electionName}</h3>
        <p className="muted small">Select one candidate</p>
        <div className="ballot-list">
          {candidates.map((candidate, idx) => (
            <div
              key={idx}
              className={`vote-card ${selected === idx ? "selected" : ""} ${(!isRegisteredVoter || hasVoted) ? "disabled" : ""}`}
              onClick={() => isRegisteredVoter && !hasVoted && onSelect(idx)}
            >
              <div>
                <div className="candidate-name">{candidate.name}</div>
                <div className="candidate-party">{candidate.party}</div>
              </div>
              <div className={`radio ${selected === idx ? "radio-on" : ""}`} />
            </div>
          ))}
        </div>
        <button
          className="btn btn-primary btn-full"
          disabled={!isRegisteredVoter || selected === null || hasVoted}
          onClick={onSubmit}
        >
          {isRegisteredVoter ? "Generate ZK proof and submit vote" : "Registration required to vote"}
        </button>
        <button className="btn btn-ghost btn-full" onClick={onViewResults}>
          View live results
        </button>
      </div>
    </div>
  );
}

export function ProofGenerator({ logs, error }) {
  const typeClass = { info: "log-info", ok: "log-ok", error: "log-error" };

  return (
    <div className="screen">
      <h2>Generating your ZK proof</h2>
      <p className="muted">
        Your private inputs are being processed locally. Nothing leaves your browser
        until the proof is complete.
      </p>
      <div className="proof-log">
        {logs.map((log, idx) => (
          <div key={idx} className={`log-line ${typeClass[log.type] || ""}`}>
            {">"} {log.msg}
          </div>
        ))}
        {!error && logs.length > 0 && logs[logs.length - 1]?.type !== "ok" && (
          <div className="log-cursor">|</div>
        )}
      </div>
      {error && <div className="error-box">Error: {error}</div>}
    </div>
  );
}

export function TxConfirmed({ electionName, chainId, txHash, candidateIdx, candidates, onViewResults }) {
  const explorerBaseByChain = {
    137: "https://polygonscan.com/tx/",
    80001: "https://mumbai.polygonscan.com/tx/",
  };
  const explorerBase = explorerBaseByChain[chainId] || null;

  return (
    <div className="screen screen-center">
      <div className="success-icon">OK</div>
      <h2>Vote cast successfully</h2>
      <p className="muted">
        Your ZK proof was verified on-chain. Your vote is recorded immutably.
        Your identity was never revealed to the blockchain.
      </p>
      <div className="tx-card">
        <div className="tx-row">
          <span className="label">Election</span>
          <span>{electionName}</span>
        </div>
        <div className="tx-row">
          <span className="label">Candidate</span>
          <span>{candidates[candidateIdx]?.name}</span>
        </div>
        <div className="tx-row">
          <span className="label">Tx hash</span>
          {explorerBase ? (
            <a href={explorerBase + txHash} target="_blank" rel="noreferrer" className="mono small">
              {txHash?.slice(0, 18)}...
            </a>
          ) : (
            <span className="mono small">{txHash?.slice(0, 18)}...</span>
          )}
        </div>
        <div className="tx-row">
          <span className="label">Proof</span>
          <span className="badge badge-green">Groth16 verified</span>
        </div>
        <div className="tx-row">
          <span className="label">Nullifier</span>
          <span className="badge badge-purple">Stored (no re-vote)</span>
        </div>
      </div>
      <button className="btn btn-primary" onClick={onViewResults}>
        View live results
      </button>
    </div>
  );
}

export function Results({ electionName, results, onBack }) {
  if (!results) {
    return <div className="screen"><p>Loading results...</p></div>;
  }

  const totalVotes = Number(results.total);
  const colors = ["#1D9E75", "#534AB7", "#D85A30"];

  return (
    <div className="screen">
      <div className="results-stats">
        <div className="stat-card">
          <div className="stat-label">Total votes</div>
          <div className="stat-value">{totalVotes.toLocaleString()}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Proofs verified</div>
          <div className="stat-value green">{totalVotes.toLocaleString()}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Auditability</div>
          <div className="stat-value">On-chain</div>
        </div>
      </div>

      <div className="results-card">
        <h3>{electionName} - Live results</h3>
        {results.names.map((name, idx) => {
          const count = Number(results.counts[idx]);
          const pct = totalVotes === 0 ? 0 : Math.round((count / totalVotes) * 100);
          return (
            <div key={idx} className="result-row">
              <div className="result-header">
                <span className="candidate-name">{name}</span>
                <span>{count.toLocaleString()} votes ({pct}%)</span>
              </div>
              <div className="progress-bar">
                <div
                  className="progress-fill"
                  style={{ width: `${pct}%`, background: colors[idx] }}
                />
              </div>
            </div>
          );
        })}
        <div className="audit-note">
          All results are sourced from on-chain vote data and can be independently audited.
        </div>
      </div>

      <button className="btn btn-ghost" onClick={onBack}>Back to ballot</button>
    </div>
  );
}
