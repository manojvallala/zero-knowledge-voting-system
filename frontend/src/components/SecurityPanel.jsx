import { useState } from "react";
import { ethers } from "ethers";
import ZKVOTE_ABI from "../abis/ZKVote.json";
import DEPLOYMENTS from "../deployments.json";

export default function SecurityPanel({ provider }) {
  const [nullifierInput, setNullifierInput] = useState("");
  const [nullifierResult, setNullifierResult] = useState(null);
  const [checking, setChecking] = useState(false);

  const properties = [
    { name:"Completeness", color:"#10b981", icon:"✅",
      desc:"Every eligible voter who holds a valid SBT can always generate a valid proof and cast a vote. No registered voter is excluded.",
      mechanism:"Circuit: leaf ∈ MerkleTree(root) is satisfiable for all registered voters." },
    { name:"Soundness", color:"#7c3aed", icon:"🔒",
      desc:"An ineligible voter cannot forge a valid Groth16 proof. The pairing check on BN128 makes forgery computationally infeasible.",
      mechanism:"Groth16Verifier.sol: e(A,B) = e(α,β)·e(vk_γ,γ)·e(vk_δ,δ) — broken only if DLP is solved." },
    { name:"Zero-Knowledge", color:"#3b82f6", icon:"🕵️",
      desc:"The contract learns nothing about the voter's SBT ID or vote before commitment. Only the nullifier and candidate are public.",
      mechanism:"Private circuit inputs: sbt_id, secret, vote_choice, path_elements — never leave the browser." },
    { name:"Unlinkability", color:"#f59e0b", icon:"🔗",
      desc:"The nullifier Poseidon(sbt_id, secret) is computationally unlinkable to the voter's identity without knowing the secret.",
      mechanism:"Poseidon hash with secret salt: brute-forcing the 254-bit field is infeasible." },
    { name:"Double-Vote Prevention", color:"#ef4444", icon:"🚫",
      desc:"Each nullifier can only be used once per election. A second castVote() with the same nullifier reverts with AlreadyVoted.",
      mechanism:"mapping(uint256 => uint256) nullifierElection — scoped per electionId for multi-election support." },
    { name:"Tamper Resistance", color:"#06b6d4", icon:"⛓️",
      desc:"Once a VoteCast event is emitted, the vote record is immutable. No admin — including the deployer — can alter tallies.",
      mechanism:"Ethereum consensus + no admin setter for voteCount. getResults() reads only." },
  ];

  const attacks = [
    { title:"Fake Proof Attack", outcome:"❌ Reverts: InvalidProof",
      detail:"If an attacker submits a fabricated proof, the Groth16 pairing check in Groth16Verifier.sol fails and the transaction reverts." },
    { title:"Double Vote Attack", outcome:"❌ Reverts: AlreadyVoted",
      detail:"The same nullifier is stored after first use. A second castVote() with the same nullifier hits the mapping check and reverts." },
    { title:"Wrong Merkle Root", outcome:"❌ Reverts: MerkleRootMismatch",
      detail:"The proof binds to a specific merkle_root public input. If it doesn't match the committed on-chain root, the tx reverts." },
    { title:"Invalid Candidate", outcome:"❌ Reverts: InvalidCandidate",
      detail:"vote_choice must be < maxCandidates (enforced in circuit + contract). Out-of-range values revert." },
    { title:"Transfer SBT", outcome:"❌ Reverts: NonTransferable",
      detail:"SoulboundToken.sol overrides transferFrom() and safeTransferFrom() to always revert, making the token permanently soul-bound." },
    { title:"Replay Attack (new election)", outcome:"✅ Allowed (by design)",
      detail:"Nullifiers are scoped per electionId. A voter can vote in a new election with the same nullifier — this is intentional." },
  ];

  async function checkNullifier() {
    if (!provider || !nullifierInput) return;
    setChecking(true);
    setNullifierResult(null);
    try {
      const zkvote = new ethers.Contract(DEPLOYMENTS.contracts.ZKVote, ZKVOTE_ABI, provider);
      const n = nullifierInput.startsWith("0x") ? BigInt(nullifierInput) : BigInt("0x" + nullifierInput);
      const used = await zkvote.hasVoted(n);
      setNullifierResult({ used, nullifier: nullifierInput });
    } catch(e) {
      setNullifierResult({ error: e.message });
    }
    setChecking(false);
  }

  return (
    <div className="screen" style={{animation:"fadeUp 0.4s ease"}}>
      <h2 style={{background:"linear-gradient(135deg,#fff,#ef4444)",WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",fontSize:24,fontWeight:800,marginBottom:4}}>
        🔐 Security Properties
      </h2>

      {/* Security Properties Grid */}
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",gap:14,marginBottom:32}}>
        {properties.map((p,i)=>(
          <div key={i} style={{background:"rgba(0,0,0,0.3)",border:`1px solid ${p.color}33`,borderRadius:16,padding:20,borderLeft:`3px solid ${p.color}`}}>
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:10}}>
              <span style={{fontSize:20}}>{p.icon}</span>
              <span style={{fontWeight:700,color:p.color}}>{p.name}</span>
              <span style={{marginLeft:"auto",background:`${p.color}22`,color:p.color,fontSize:10,padding:"2px 8px",borderRadius:99,fontWeight:600}}>ACTIVE</span>
            </div>
            <p style={{fontSize:12,color:"#94a3b8",lineHeight:1.7,marginBottom:10}}>{p.desc}</p>
            <div style={{background:"rgba(0,0,0,0.4)",borderRadius:8,padding:"8px 10px",fontFamily:"JetBrains Mono,monospace",fontSize:10,color:"#64748b",wordBreak:"break-all"}}>{p.mechanism}</div>
          </div>
        ))}
      </div>

      {/* Attack Simulations */}
      <div style={{marginBottom:32}}>
        <div style={{fontWeight:700,marginBottom:16,color:"#94a3b8",fontSize:12,textTransform:"uppercase",letterSpacing:1}}>Attack Scenario Analysis</div>
        <div style={{display:"flex",flexDirection:"column",gap:10}}>
          {attacks.map((a,i)=>(
            <div key={i} style={{display:"grid",gridTemplateColumns:"220px 160px 1fr",gap:12,background:"rgba(0,0,0,0.3)",border:"1px solid rgba(255,255,255,0.07)",borderRadius:12,padding:"14px 16px",alignItems:"center",fontSize:13}}>
              <span style={{fontWeight:600,color:"#f1f5f9"}}>{a.title}</span>
              <span style={{color:a.outcome.includes("❌")?"#ef4444":"#10b981",fontWeight:700,fontFamily:"monospace",fontSize:11}}>{a.outcome}</span>
              <span style={{color:"#94a3b8",fontSize:12}}>{a.detail}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Nullifier Checker */}
      <div style={{background:"rgba(124,58,237,0.08)",border:"1px solid rgba(124,58,237,0.3)",borderRadius:16,padding:24}}>
        <div style={{fontWeight:700,marginBottom:6,color:"#a78bfa"}}>🔍 Live Nullifier Checker</div>
        <p style={{fontSize:13,color:"#94a3b8",marginBottom:16}}>Enter a nullifier (hex) to check if it has been used in the current election — without revealing voter identity.</p>
        <div style={{display:"flex",gap:10}}>
          <input
            value={nullifierInput}
            onChange={e=>setNullifierInput(e.target.value)}
            placeholder="0x37aa1153dc67966e..."
            style={{flex:1,background:"rgba(0,0,0,0.4)",border:"1px solid rgba(124,58,237,0.4)",borderRadius:10,padding:"10px 14px",color:"#f1f5f9",fontFamily:"JetBrains Mono,monospace",fontSize:12,outline:"none"}}
          />
          <button className="btn btn-primary" onClick={checkNullifier} disabled={checking||!nullifierInput}>
            {checking?"Checking...":"Check"}
          </button>
        </div>
        {nullifierResult && !nullifierResult.error && (
          <div style={{marginTop:14,padding:"12px 16px",background:nullifierResult.used?"rgba(239,68,68,0.1)":"rgba(16,185,129,0.1)",border:`1px solid ${nullifierResult.used?"rgba(239,68,68,0.3)":"rgba(16,185,129,0.3)"}`,borderRadius:10,fontSize:13,color:nullifierResult.used?"#ef4444":"#10b981",fontWeight:600}}>
            {nullifierResult.used?"❌ This nullifier HAS been used — vote already cast in this election.":"✅ This nullifier has NOT been used — no vote cast yet."}
          </div>
        )}
        {nullifierResult?.error && (
          <div style={{marginTop:14,padding:"12px 16px",background:"rgba(239,68,68,0.1)",border:"1px solid rgba(239,68,68,0.3)",borderRadius:10,fontSize:12,color:"#ef4444"}}>
            Error: {nullifierResult.error}
          </div>
        )}
      </div>
    </div>
  );
}
