export function Header({ walletAddr, chainId, activeTab, onTabChange, isAdmin }) {
  const chains = { 80001:"Polygon Mumbai",137:"Polygon",1:"Ethereum",31337:"Localhost" };
  const tabs = [
    { id:"vote", label:"🗳 Vote" },
    { id:"results", label:"📊 Results" },
    { id:"security", label:"🔐 Security" },
    { id:"learn", label:"📚 Learn" },
    ...(isAdmin ? [{ id:"admin", label:"⚙️ Admin" }] : []),
  ];
  return (
    <div>
      <header className="header">
        <div className="header-left">
          <div className="logo">ZK</div>
          <div>
            <div className="header-title">ZKVote</div>
            <div className="header-sub">Zero-Knowledge Secure E-Voting</div>
          </div>
        </div>
        <div className="header-right">
          {chainId && <span className="badge badge-green">{chains[chainId]||`Chain ${chainId}`}</span>}
          {walletAddr
            ? <span className="badge badge-purple">🦊 {walletAddr.slice(0,6)}...{walletAddr.slice(-4)}</span>
            : <span className="badge badge-gray">Not connected</span>}
        </div>
      </header>
      {walletAddr && (
        <nav className="nav-tabs">
          {tabs.map(t => (
            <button key={t.id} className={`nav-tab${activeTab===t.id?" active":""}`} onClick={()=>onTabChange(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

export function ConnectWallet({ onConnect }) {
  return (
    <div className="connect-hero">
      <div className="connect-icon">🗳️</div>
      <h2>Zero-Knowledge Secure Voting</h2>
      <p>Your identity is <strong style={{color:"#a78bfa"}}>never</strong> revealed to the blockchain. A Groth16 ZK proof proves your eligibility without exposing who you are.</p>
      <div className="connect-features">
        <div className="feature-chip"><span>🔒</span><span>zk-SNARK Groth16</span></div>
        <div className="feature-chip"><span>🪙</span><span>Soulbound Token Identity</span></div>
        <div className="feature-chip"><span>⛓️</span><span>On-chain Verification</span></div>
        <div className="feature-chip"><span>🌳</span><span>Poseidon Merkle Tree</span></div>
      </div>
      <button className="btn btn-primary btn-lg" onClick={onConnect} id="connect-metamask-btn">
        🦊 Connect MetaMask
      </button>
      <p className="hint">You need a Soulbound Token (SBT) issued by the electoral authority to vote.</p>
    </div>
  );
}

export function Ballot({ electionName,candidates,isRegisteredVoter,selected,onSelect,onSubmit,hasVoted,sbtId,nullifier,onViewResults }) {
  return (
    <div className="screen-split">
      <div className="panel panel-identity">
        <h3>Your Voter Identity</h3>
        <div className="identity-card">
          <div className="avatar">{isRegisteredVoter?"VT":"?"}</div>
          <div>
            <div className="voter-name">{isRegisteredVoter?"Registered Voter":"Connected Wallet"}</div>
            <div className="voter-sbt">{isRegisteredVoter?`SBT #${sbtId?.toString()??"..."}` :"No SBT issued"}</div>
          </div>
        </div>
        {isRegisteredVoter
          ? <div className="sbt-ok">SBT verified — eligible to vote</div>
          : <div className="sbt-fail">⚠ Not registered — no SBT found</div>}
        <div className="info-row">
          <span className="label">Nullifier (public on-chain)</span>
          <span className="mono small" style={{color:"#a78bfa",marginTop:4,display:"block",wordBreak:"break-all"}}>
            {isRegisteredVoter?(nullifier?`0x${nullifier.toString(16).slice(0,20)}...`:"computing..."):"available after registration"}
          </span>
        </div>
        <div className="privacy-note">
          {isRegisteredVoter
            ? "Your SBT ID and vote choice stay on your device. Only a Groth16 ZK proof is sent to the blockchain."
            : "This wallet can browse the election but cannot cast a vote until an SBT is issued."}
        </div>
        {hasVoted && (
          <div className="already-voted">
            <span>✅ You have already cast your vote in this election.</span>
            <button className="btn btn-sm btn-ghost" onClick={onViewResults}>View results →</button>
          </div>
        )}
      </div>
      <div className="panel">
        <div className="ballot-title">{electionName}</div>
        <div className="ballot-sub">
          <span className="live-dot" style={{display:"inline-block"}}></span>
          <span>Select one candidate · Election open</span>
        </div>
        <div className="ballot-list">
          {candidates.map((c,idx)=>(
            <div key={idx}
              className={`vote-card${selected===idx?" selected":""}${(!isRegisteredVoter||hasVoted)?" disabled":""}`}
              onClick={()=>isRegisteredVoter&&!hasVoted&&onSelect(idx)}
              id={`candidate-${idx}`}>
              <div className="candidate-idx">{idx+1}</div>
              <div className="candidate-info">
                <div className="candidate-name">{c.name}</div>
                <div className="candidate-party">{c.party}</div>
              </div>
              <div className={`radio${selected===idx?" radio-on":""}`}/>
            </div>
          ))}
        </div>
        <button className="btn btn-primary btn-full" disabled={!isRegisteredVoter||selected===null||hasVoted} onClick={onSubmit} id="submit-vote-btn">
          {isRegisteredVoter?"⚡ Generate ZK Proof & Submit Vote":"🔒 Registration Required to Vote"}
        </button>
        <button className="btn btn-ghost btn-full" onClick={onViewResults} id="view-results-btn">📊 View Live Results</button>
      </div>
    </div>
  );
}

export function ProofGenerator({ logs, error }) {
  const tc = { info:"log-info", ok:"log-ok", error:"log-error" };
  const done = logs.length>0&&logs[logs.length-1]?.type==="ok";
  return (
    <div className="screen proof-screen">
      <h2>Generating Your ZK Proof</h2>
      <p className="muted" style={{marginBottom:0}}>Private inputs processed locally in your browser. Nothing leaves your device until the proof is ready.</p>
      {!done&&!error&&<div className="proof-spinner"/>}
      {done&&<div style={{fontSize:48,margin:"20px 0"}}>✅</div>}
      <div className="proof-log">
        {logs.map((l,i)=>(
          <div key={i} className={`log-line ${tc[l.type]||""}`}>
            <span style={{color:"#4b5563",marginRight:8}}>[{new Date(l.ts).toLocaleTimeString()}]</span>
            {l.type==="ok"?"✓ ":l.type==="error"?"✗ ":"> "}{l.msg}
          </div>
        ))}
        {!error&&logs.length>0&&!done&&<div className="log-cursor">█</div>}
      </div>
      {error&&<div className="error-box">❌ {error}</div>}
    </div>
  );
}

export function TxConfirmed({ electionName,chainId,txHash,candidateIdx,candidates,onViewResults }) {
  const explorers = { 137:"https://polygonscan.com/tx/", 80001:"https://mumbai.polygonscan.com/tx/" };
  const base = explorers[chainId]||null;
  return (
    <div className="screen success-screen">
      <div className="success-icon">✓</div>
      <h2>Vote Cast Successfully!</h2>
      <p className="muted">Your ZK proof was verified on-chain. Your vote is recorded immutably. Your identity was never revealed.</p>
      <div className="tx-card">
        {[
          ["Election", electionName],
          ["Candidate", candidates[candidateIdx]?.name],
          ["Tx Hash", base?<a href={base+txHash} target="_blank" rel="noreferrer" className="mono small">{txHash?.slice(0,20)}...</a>:<span className="mono small">{txHash?.slice(0,20)}...</span>],
          ["ZK Proof", <span className="badge badge-green">Groth16 Verified ✓</span>],
          ["Nullifier", <span className="badge badge-purple">Stored On-chain</span>],
          ["Double Vote", <span style={{color:"#f59e0b",fontSize:12}}>Blocked by nullifier</span>],
        ].map(([l,v],i)=>(
          <div className="tx-row" key={i}>
            <span className="label">{l}</span>
            <span>{v}</span>
          </div>
        ))}
      </div>
      <button className="btn btn-primary btn-lg" onClick={onViewResults} id="view-results-confirmed-btn">
        📊 View Live Results
      </button>
    </div>
  );
}

export function Results({ electionName, results, onBack }) {
  if(!results) return <div className="screen" style={{textAlign:"center",padding:60}}><div className="proof-spinner"/><p className="muted">Loading results...</p></div>;
  const total = Number(results.total);
  const colors = [
    "linear-gradient(90deg,#7c3aed,#a78bfa)",
    "linear-gradient(90deg,#10b981,#34d399)",
    "linear-gradient(90deg,#3b82f6,#93c5fd)",
  ];
  return (
    <div className="screen">
      <div className="results-stats">
        {[
          ["Total Votes",total.toLocaleString(),"green"],
          ["Proofs Verified",total.toLocaleString(),"green"],
          ["Auditability","On-chain",""],
        ].map(([l,v,c],i)=>(
          <div className="stat-card" key={i}>
            <div className="stat-label">{l}</div>
            <div className={`stat-value${c?" "+c:""}`}>{v}</div>
          </div>
        ))}
      </div>
      <div className="results-card">
        <div className="results-title">
          <div className="live-dot"/>
          {electionName} — Live Results
        </div>
        {results.names.map((name,idx)=>{
          const count=Number(results.counts[idx]);
          const pct=total===0?0:Math.round((count/total)*100);
          return (
            <div className="result-row" key={idx}>
              <div className="result-header">
                <div>
                  <span style={{fontWeight:600}}>{name}</span>
                  <span style={{color:"#64748b",fontSize:12,marginLeft:8}}>{results.parties[idx]}</span>
                </div>
                <div style={{display:"flex",alignItems:"center",gap:12}}>
                  <span style={{color:"#94a3b8",fontSize:13}}>{count.toLocaleString()} votes</span>
                  <span className="result-pct">{pct}%</span>
                </div>
              </div>
              <div className="progress-bar">
                <div className="progress-fill" style={{width:`${pct}%`,background:colors[idx%colors.length]}}/>
              </div>
            </div>
          );
        })}
        <div className="audit-note">🔍 All results sourced from on-chain VoteCast events — independently auditable by anyone.</div>
      </div>
      <button className="btn btn-ghost" onClick={onBack} id="back-to-ballot-btn">← Back to Ballot</button>
    </div>
  );
}
