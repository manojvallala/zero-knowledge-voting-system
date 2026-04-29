import { useState, useEffect } from "react";
import { ethers } from "ethers";
import ZKVOTE_ABI from "../abis/ZKVote.json";
import DEPLOYMENTS from "../deployments.json";

export default function Dashboard({ provider }) {
  const [results, setResults] = useState(null);
  const [status, setStatus] = useState(null);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!provider) return;
    (async () => {
      try {
        const zkvote = new ethers.Contract(DEPLOYMENTS.contracts.ZKVote, ZKVOTE_ABI, provider);
        const [names, parties, counts, total] = await zkvote.getResults();
        const st = await zkvote.electionStatus();
        setResults({ names, parties, counts, total });
        setStatus(st);
        const filter = zkvote.filters.VoteCast();
        const logs = await zkvote.queryFilter(filter, 0, "latest");
        setEvents(logs.slice(-5).reverse().map(e => ({
          nullifier: `0x${e.args.nullifier.toString(16).slice(0,12)}...`,
          candidate: Number(e.args.candidateIdx),
          block: Number(e.args.blockNumber),
        })));
      } catch(err) { console.error(err); }
      setLoading(false);
    })();
  }, [provider]);

  const total = results ? Number(results.total) : 0;
  const colors = ["#7c3aed","#10b981","#3b82f6"];
  const candNames = results ? results.names : [];

  const comparison = [
    { system:"Paper Ballot", privacy:"✅","efficiency":"❌","verifiability":"❌","cost":"High" },
    { system:"Central e-Vote", privacy:"❌","efficiency":"✅","verifiability":"❌","cost":"Medium" },
    { system:"Helios / Mix-net", privacy:"✅","efficiency":"✅","verifiability":"Partial","cost":"High" },
    { system:"ZKVote ⭐", privacy:"✅","efficiency":"✅","verifiability":"✅","cost":"~$0.001" },
  ];

  const gasCosts = [
    { op:"castVote() + Groth16 verify", l1:"~220,000 (~$8)", poly:"~185,000 (~$0.001)", save:"99.99%" },
    { op:"issue() SBT", l1:"~85,000", poly:"~85,000", save:"—" },
    { op:"startVoting()", l1:"~30,000", poly:"~30,000", save:"—" },
    { op:"getResults()", l1:"Free (view)", poly:"Free (view)", save:"—" },
  ];

  if (loading) return (
    <div className="screen" style={{textAlign:"center",padding:60}}>
      <div className="proof-spinner"/>
      <p className="muted">Loading analytics...</p>
    </div>
  );

  return (
    <div className="screen" style={{animation:"fadeUp 0.4s ease"}}>
      <h2 style={{background:"linear-gradient(135deg,#fff,#34d399)",WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",fontSize:24,fontWeight:800,marginBottom:4}}>
        📊 Analytics Dashboard
      </h2>

      {/* KPI Cards */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:12,marginBottom:28}}>
        {[
          { label:"Total Votes Cast", value:total, color:"#10b981" },
          { label:"Proofs Verified", value:total, color:"#7c3aed" },
          { label:"Election Status", value:status?.isOpen?"🟢 OPEN":"🔴 CLOSED", color:"#f59e0b" },
          { label:"Auditability", value:"On-chain", color:"#3b82f6" },
        ].map((k,i)=>(
          <div key={i} style={{background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:16,padding:20,textAlign:"center"}}>
            <div style={{fontSize:11,color:"#64748b",textTransform:"uppercase",letterSpacing:0.5,marginBottom:8,fontWeight:600}}>{k.label}</div>
            <div style={{fontSize:26,fontWeight:800,color:k.color}}>{typeof k.value==="number"?k.value.toLocaleString():k.value}</div>
          </div>
        ))}
      </div>

      {/* Vote Distribution */}
      {results && total > 0 && (
        <div style={{background:"rgba(0,0,0,0.3)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:16,padding:24,marginBottom:24}}>
          <div style={{fontWeight:700,marginBottom:20,display:"flex",alignItems:"center",gap:8}}>
            <div style={{width:8,height:8,background:"#10b981",borderRadius:"50%",animation:"pulse 2s infinite"}}/>
            Live Vote Distribution
          </div>
          {candNames.map((name,idx)=>{
            const cnt=Number(results.counts[idx]);
            const pct=total===0?0:Math.round((cnt/total)*100);
            return (
              <div key={idx} style={{marginBottom:20}}>
                <div style={{display:"flex",justifyContent:"space-between",marginBottom:8,fontSize:14}}>
                  <span style={{fontWeight:600}}>{name} <span style={{color:"#64748b",fontWeight:400,fontSize:12}}>{results.parties[idx]}</span></span>
                  <span style={{color:colors[idx],fontWeight:800,fontSize:18}}>{pct}% <span style={{color:"#64748b",fontWeight:400,fontSize:12}}>({cnt} votes)</span></span>
                </div>
                <div style={{height:14,borderRadius:99,background:"rgba(255,255,255,0.06)",overflow:"hidden",border:"1px solid rgba(255,255,255,0.08)"}}>
                  <div style={{height:"100%",width:`${pct}%`,background:`linear-gradient(90deg,${colors[idx]},${colors[idx]}88)`,borderRadius:99,transition:"width 1.2s ease"}}/>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* System Comparison */}
      <div style={{marginBottom:24}}>
        <div style={{fontWeight:700,marginBottom:16,color:"#94a3b8",fontSize:12,textTransform:"uppercase",letterSpacing:1}}>Voting System Comparison</div>
        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead>
              <tr style={{background:"rgba(255,255,255,0.05)"}}>
                {["System","Privacy","Efficiency","Verifiability","Cost per Vote"].map(h=>(
                  <th key={h} style={{padding:"10px 14px",textAlign:"left",color:"#64748b",fontWeight:600,borderBottom:"1px solid rgba(255,255,255,0.08)",fontSize:11,textTransform:"uppercase"}}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {comparison.map((r,i)=>(
                <tr key={i} style={{borderBottom:"1px solid rgba(255,255,255,0.05)",background:i===3?"rgba(124,58,237,0.08)":"transparent"}}>
                  <td style={{padding:"12px 14px",fontWeight:i===3?700:400,color:i===3?"#a78bfa":"#f1f5f9"}}>{r.system}</td>
                  <td style={{padding:"12px 14px"}}>{r.privacy}</td>
                  <td style={{padding:"12px 14px"}}>{r.efficiency}</td>
                  <td style={{padding:"12px 14px"}}>{r.verifiability}</td>
                  <td style={{padding:"12px 14px",color:i===3?"#10b981":"#94a3b8",fontWeight:i===3?700:400}}>{r.cost}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Gas Costs */}
      <div style={{marginBottom:24}}>
        <div style={{fontWeight:700,marginBottom:16,color:"#94a3b8",fontSize:12,textTransform:"uppercase",letterSpacing:1}}>Gas Cost Analysis — Ethereum L1 vs Polygon PoS</div>
        <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
            <thead>
              <tr style={{background:"rgba(255,255,255,0.05)"}}>
                {["Operation","Ethereum L1","Polygon PoS","Savings"].map(h=>(
                  <th key={h} style={{padding:"10px 14px",textAlign:"left",color:"#64748b",fontWeight:600,borderBottom:"1px solid rgba(255,255,255,0.08)",fontSize:11,textTransform:"uppercase"}}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {gasCosts.map((r,i)=>(
                <tr key={i} style={{borderBottom:"1px solid rgba(255,255,255,0.05)"}}>
                  <td style={{padding:"10px 14px",color:"#f1f5f9",fontFamily:"JetBrains Mono,monospace",fontSize:12}}>{r.op}</td>
                  <td style={{padding:"10px 14px",color:"#ef4444"}}>{r.l1}</td>
                  <td style={{padding:"10px 14px",color:"#10b981"}}>{r.poly}</td>
                  <td style={{padding:"10px 14px",color:"#f59e0b",fontWeight:700}}>{r.save}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Events */}
      {events.length > 0 && (
        <div>
          <div style={{fontWeight:700,marginBottom:12,color:"#94a3b8",fontSize:12,textTransform:"uppercase",letterSpacing:1}}>Recent VoteCast Events (On-chain)</div>
          {events.map((e,i)=>(
            <div key={i} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"10px 14px",background:"rgba(0,0,0,0.3)",borderRadius:10,marginBottom:6,fontSize:12,border:"1px solid rgba(255,255,255,0.06)"}}>
              <span style={{color:"#7c3aed",fontFamily:"monospace"}}>{e.nullifier}</span>
              <span style={{color:"#10b981"}}>→ {candNames[e.candidate]||`Candidate ${e.candidate}`}</span>
              <span style={{color:"#64748b"}}>Block #{e.block}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
