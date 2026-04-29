export default function HowItWorks() {
  const steps = [
    { icon:"🪙", title:"Soulbound Token (SBT)", color:"#7c3aed",
      desc:"Each registered voter receives a non-transferable ERC-721 token (EIP-4973). It is permanently bound to your wallet — it cannot be sold, sent, or traded. The token ID is your private voter identity." },
    { icon:"🌳", title:"Poseidon Merkle Tree", color:"#10b981",
      desc:"All voter SBT IDs are hashed using the Poseidon ZK-friendly hash function and arranged in a binary Merkle tree of depth 20 — supporting up to 1,048,576 voters. The root is committed on-chain." },
    { icon:"🔐", title:"zk-SNARK (Groth16)", color:"#3b82f6",
      desc:"A Groth16 proof is generated in your browser using SnarkJS (WebAssembly). It mathematically proves you hold a valid SBT in the Merkle tree — without revealing which SBT or who you are." },
    { icon:"🔢", title:"Nullifier = Poseidon(sbt_id, secret)", color:"#f59e0b",
      desc:"A unique nullifier is computed from your SBT ID and a random secret stored in your browser. This prevents double-voting: if the same nullifier appears twice, the second transaction reverts." },
    { icon:"⛓️", title:"On-chain Verification", color:"#ef4444",
      desc:"The Groth16Verifier.sol contract performs an elliptic curve pairing check (BN128) to verify the proof. This costs ~185,000 gas on Polygon. If valid, the vote tally increments atomically." },
    { icon:"🔍", title:"Trustless Audit", color:"#06b6d4",
      desc:"Anyone can call getResults() or replay all VoteCast events from the blockchain. The tally is fully public and independently verifiable — no trusted intermediary is needed." },
  ];

  const concepts = [
    { term:"Blockchain", def:"A distributed ledger replicated across thousands of nodes. Transactions are immutable once confirmed — no single party can alter the record." },
    { term:"DLT", def:"Distributed Ledger Technology — consensus-based record keeping without a central authority. Ethereum uses Proof-of-Stake; Polygon uses a Tendermint BFT variant." },
    { term:"Cryptocurrency", def:"Digital assets secured by cryptography on a blockchain. In ZKVote, ETH/MATIC pays gas fees for on-chain verification of ZK proofs." },
    { term:"Smart Contract", def:"Self-executing code deployed on the blockchain. ZKVote.sol and SoulboundToken.sol are smart contracts — they run exactly as coded, with no admin override." },
    { term:"zk-SNARK", def:"Zero-Knowledge Succinct Non-interactive ARgument of Knowledge. Proves a statement is true without revealing the underlying information. ZKVote uses Groth16 on BN128." },
    { term:"Merkle Tree", def:"A binary hash tree where each leaf is a hash of data and each node is a hash of its children. Membership proofs are O(log n) — efficient for large voter sets." },
  ];

  return (
    <div className="screen" style={{animation:"fadeUp 0.4s ease"}}>
      <h2 style={{background:"linear-gradient(135deg,#fff,#a78bfa)",WebkitBackgroundClip:"text",WebkitTextFillColor:"transparent",fontSize:24,fontWeight:800,marginBottom:4}}>
        📚 How ZKVote Works
      </h2>

      <h3 style={{color:"#94a3b8",fontSize:12,textTransform:"uppercase",letterSpacing:1,marginBottom:16}}>End-to-End Voting Flow</h3>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",gap:16,marginBottom:40}}>
        {steps.map((s,i)=>(
          <div key={i} style={{background:"rgba(255,255,255,0.04)",border:`1px solid ${s.color}33`,borderRadius:16,padding:20,borderLeft:`3px solid ${s.color}`,transition:"transform 0.2s"}}
            onMouseEnter={e=>e.currentTarget.style.transform="translateY(-4px)"}
            onMouseLeave={e=>e.currentTarget.style.transform="none"}>
            <div style={{fontSize:28,marginBottom:10}}>{s.icon}</div>
            <div style={{fontWeight:700,marginBottom:8,color:s.color,fontSize:14}}>{`Step ${i+1}: ${s.title}`}</div>
            <div style={{fontSize:13,color:"#94a3b8",lineHeight:1.7}}>{s.desc}</div>
          </div>
        ))}
      </div>

      <h3 style={{color:"#94a3b8",fontSize:12,textTransform:"uppercase",letterSpacing:1,marginBottom:16}}>Key Concepts Glossary</h3>
      <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",gap:12,marginBottom:32}}>
        {concepts.map((c,i)=>(
          <div key={i} style={{background:"rgba(0,0,0,0.3)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:12,padding:16}}>
            <div style={{fontWeight:700,color:"#a78bfa",fontSize:13,marginBottom:6}}>{c.term}</div>
            <div style={{fontSize:12,color:"#94a3b8",lineHeight:1.7}}>{c.def}</div>
          </div>
        ))}
      </div>

      <div style={{background:"rgba(124,58,237,0.1)",border:"1px solid rgba(124,58,237,0.3)",borderRadius:16,padding:24}}>
        <div style={{fontWeight:700,marginBottom:12,color:"#a78bfa"}}>🔑 ZK Proof Privacy Guarantee</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16,fontSize:13}}>
          <div>
            <div style={{color:"#ef4444",fontWeight:600,marginBottom:8}}>❌ Hidden from Blockchain</div>
            {["Your SBT token ID","Your vote choice (before proof)","Your secret random salt","Your wallet link to nullifier"].map((x,i)=>(
              <div key={i} style={{color:"#94a3b8",padding:"4px 0",borderBottom:"1px solid rgba(255,255,255,0.05)"}}>{x}</div>
            ))}
          </div>
          <div>
            <div style={{color:"#10b981",fontWeight:600,marginBottom:8}}>✅ Public on Blockchain</div>
            {["Nullifier hash (unlinkable)","Candidate index voted for","Merkle root (voter set)","ZK proof π(A,B,C)"].map((x,i)=>(
              <div key={i} style={{color:"#94a3b8",padding:"4px 0",borderBottom:"1px solid rgba(255,255,255,0.05)"}}>{x}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
