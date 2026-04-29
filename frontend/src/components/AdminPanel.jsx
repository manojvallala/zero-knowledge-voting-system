import { useState, useEffect } from "react";
import { ethers } from "ethers";
import ZKVOTE_ABI from "../abis/ZKVote.json";
import SBT_ABI from "../abis/SoulboundToken.json";
import DEPLOYMENTS from "../deployments.json";

export default function AdminPanel({ provider, signer, walletAddr }) {
  const [status, setStatus] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [totalIssued, setTotalIssued] = useState(0);
  const [issueAddr, setIssueAddr] = useState("");
  const [merkleRootInput, setMerkleRootInput] = useState("");
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  const log = (msg, type="info") => setLogs(p=>[{msg,type,ts:Date.now()},...p].slice(0,20));

  useEffect(()=>{ if(provider) loadState(); },[provider]);

  async function loadState() {
    setLoading(true);
    try {
      const zkvote = new ethers.Contract(DEPLOYMENTS.contracts.ZKVote, ZKVOTE_ABI, provider);
      const sbt = new ethers.Contract(DEPLOYMENTS.contracts.SoulboundToken, SBT_ABI, provider);
      const st = await zkvote.electionStatus();
      setStatus(st);
      const cnt = Number(await zkvote.candidateCount());
      const cands = await Promise.all(Array.from({length:cnt},(_,i)=>zkvote.candidates(i)));
      setCandidates(cands);
      const ti = await sbt.totalIssued();
      setTotalIssued(Number(ti));
    } catch(e){ log("Load error: "+e.message,"error"); }
    setLoading(false);
  }

  async function startVoting() {
    if (!signer || !merkleRootInput) return;
    try {
      log("Starting election...");
      const zkvote = new ethers.Contract(DEPLOYMENTS.contracts.ZKVote, ZKVOTE_ABI, signer);
      const root = merkleRootInput.startsWith("0x") ? merkleRootInput : "0x"+merkleRootInput;
      const tx = await zkvote.startVoting(root);
      log("Tx sent: "+tx.hash.slice(0,18)+"...");
      await tx.wait();
      log("✓ Election started!", "ok");
      await loadState();
    } catch(e){ log("Error: "+e.message,"error"); }
  }

  async function endVoting() {
    if (!signer) return;
    try {
      log("Ending election...");
      const zkvote = new ethers.Contract(DEPLOYMENTS.contracts.ZKVote, ZKVOTE_ABI, signer);
      const tx = await zkvote.endVoting();
      await tx.wait();
      log("✓ Election ended!", "ok");
      await loadState();
    } catch(e){ log("Error: "+e.message,"error"); }
  }

  async function issueSBT() {
    if (!signer || !issueAddr) return;
    try {
      log("Issuing SBT to "+issueAddr.slice(0,10)+"...");
      const sbt = new ethers.Contract(DEPLOYMENTS.contracts.SoulboundToken, SBT_ABI, signer);
      const tx = await sbt.issue(issueAddr);
      await tx.wait();
      log("✓ SBT issued!", "ok");
      setIssueAddr("");
      await loadState();
    } catch(e){ log("Error: "+e.message,"error"); }
  }

  const isAdmin = walletAddr?.toLowerCase() === DEPLOYMENTS.deployer?.toLowerCase();
  const col = ["#7c3aed","#10b981","#3b82f6"];

  return (
    <div className="screen" style={{animation:"fadeUp 0.4s ease"}}>
      <h2 style={{background:"linear-gradient(135deg,#fff,#f59e0b)",WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",fontSize:24,fontWeight:800,marginBottom:4}}>
        ⚙️ Admin Dashboard
      </h2>

      {!isAdmin && (
        <div style={{background:"rgba(239,68,68,0.1)",border:"1px solid rgba(239,68,68,0.3)",borderRadius:12,padding:16,color:"#ef4444",marginBottom:24,fontSize:13}}>
          ⚠️ Connected wallet is not the election admin. Admin address: <span style={{fontFamily:"monospace"}}>{DEPLOYMENTS.deployer?.slice(0,10)}...</span>
        </div>
      )}

      {/* Election Status */}
      {status && (
        <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:12,marginBottom:24}}>
          {[
            { label:"Status", value:status.isOpen?"🟢 OPEN":"🔴 CLOSED", color:status.isOpen?"#10b981":"#ef4444" },
            { label:"Total Votes", value:Number(status.votes).toLocaleString(), color:"#7c3aed" },
            { label:"Registered Voters", value:totalIssued, color:"#3b82f6" },
            { label:"Election ID", value:`#${status.isOpen||status.votes>0?1:0}`, color:"#f59e0b" },
          ].map((k,i)=>(
            <div key={i} style={{background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:14,padding:18,textAlign:"center"}}>
              <div style={{fontSize:11,color:"#64748b",textTransform:"uppercase",letterSpacing:0.5,marginBottom:8,fontWeight:600}}>{k.label}</div>
              <div style={{fontSize:22,fontWeight:800,color:k.color}}>{k.value}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:20}}>
        {/* Election Lifecycle */}
        <div style={{background:"rgba(0,0,0,0.3)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:16,padding:20}}>
          <div style={{fontWeight:700,marginBottom:16,color:"#f59e0b"}}>⚡ Election Lifecycle</div>
          <div style={{marginBottom:12}}>
            <label style={{fontSize:11,color:"#64748b",textTransform:"uppercase",letterSpacing:0.5,fontWeight:600,display:"block",marginBottom:6}}>Merkle Root (hex)</label>
            <input value={merkleRootInput} onChange={e=>setMerkleRootInput(e.target.value)}
              placeholder="0x16cdd367..."
              style={{width:"100%",background:"rgba(0,0,0,0.4)",border:"1px solid rgba(245,158,11,0.3)",borderRadius:10,padding:"10px 14px",color:"#f1f5f9",fontFamily:"JetBrains Mono,monospace",fontSize:11,outline:"none",marginBottom:10}}
            />
            <button className="btn btn-green btn-full" onClick={startVoting} disabled={!isAdmin||!merkleRootInput||status?.isOpen} style={{marginTop:0}}>
              ▶ Start Election
            </button>
          </div>
          <button className="btn btn-full" onClick={endVoting} disabled={!isAdmin||!status?.isOpen}
            style={{background:"rgba(239,68,68,0.15)",border:"1px solid rgba(239,68,68,0.3)",color:"#ef4444"}}>
            ⏹ End Election
          </button>
        </div>

        {/* Voter Registration */}
        <div style={{background:"rgba(0,0,0,0.3)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:16,padding:20}}>
          <div style={{fontWeight:700,marginBottom:16,color:"#7c3aed"}}>🪙 Voter Registration (SBT)</div>
          <div style={{background:"rgba(255,255,255,0.04)",borderRadius:10,padding:14,marginBottom:14,textAlign:"center"}}>
            <div style={{fontSize:28,fontWeight:800,color:"#7c3aed"}}>{totalIssued}</div>
            <div style={{fontSize:11,color:"#64748b",marginTop:4}}>Total SBTs Issued</div>
          </div>
          <label style={{fontSize:11,color:"#64748b",textTransform:"uppercase",letterSpacing:0.5,fontWeight:600,display:"block",marginBottom:6}}>Voter Address</label>
          <input value={issueAddr} onChange={e=>setIssueAddr(e.target.value)}
            placeholder="0xfD1377..."
            style={{width:"100%",background:"rgba(0,0,0,0.4)",border:"1px solid rgba(124,58,237,0.3)",borderRadius:10,padding:"10px 14px",color:"#f1f5f9",fontFamily:"JetBrains Mono,monospace",fontSize:11,outline:"none",marginBottom:10}}
          />
          <button className="btn btn-primary btn-full" onClick={issueSBT} disabled={!isAdmin||!issueAddr} style={{marginTop:0}}>
            Issue SBT
          </button>
        </div>
      </div>

      {/* Candidates */}
      {candidates.length>0 && (
        <div style={{marginTop:20,background:"rgba(0,0,0,0.3)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:16,padding:20}}>
          <div style={{fontWeight:700,marginBottom:16,color:"#3b82f6"}}>🗳 Registered Candidates</div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:12}}>
            {candidates.map((c,i)=>(
              <div key={i} style={{background:"rgba(255,255,255,0.04)",border:`1px solid ${col[i%col.length]}33`,borderRadius:12,padding:16,borderLeft:`3px solid ${col[i%col.length]}`}}>
                <div style={{fontWeight:700,color:col[i%col.length],fontSize:13,marginBottom:4}}>Candidate {i+1}</div>
                <div style={{fontWeight:600,marginBottom:2}}>{c.name||c[0]}</div>
                <div style={{fontSize:12,color:"#64748b"}}>{c.party||c[1]}</div>
                <div style={{fontSize:20,fontWeight:800,color:col[i%col.length],marginTop:8}}>{Number(c.voteCount||c[2]).toLocaleString()} <span style={{fontSize:12,color:"#64748b",fontWeight:400}}>votes</span></div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Admin Log */}
      {logs.length>0 && (
        <div style={{marginTop:20,background:"rgba(0,0,0,0.5)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:12,padding:16}}>
          <div style={{fontWeight:600,fontSize:11,color:"#64748b",textTransform:"uppercase",letterSpacing:0.5,marginBottom:10}}>Admin Log</div>
          {logs.map((l,i)=>(
            <div key={i} style={{fontSize:12,fontFamily:"JetBrains Mono,monospace",padding:"3px 0",color:l.type==="ok"?"#10b981":l.type==="error"?"#ef4444":"#94a3b8"}}>
              [{new Date(l.ts).toLocaleTimeString()}] {l.msg}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
