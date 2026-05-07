# ZKVote — Secure E-Voting System using Zero-Knowledge Proofs

> A decentralised voting dApp combining **zk-SNARKs (Groth16)** + **Soulbound Tokens (EIP-4973)** + **Ethereum/Polygon** to deliver anonymous, tamper-proof, verifiable elections.

---

## 🌟 Key Features

- **True Voter Privacy:** Zero-Knowledge proofs (zk-SNARKs) ensure no one, not even the election admin, knows who you voted for.
- **Identity Binding:** Soulbound Tokens (EIP-4973) represent non-transferable voting rights.
- **Double-Vote Prevention:** Cryptographic nullifiers guarantee each SBT can only cast one vote per election.
- **Trustless Verification:** Anyone can audit the election results directly from the blockchain by verifying the proofs.
- **Role-Based Architecture:** Dedicated, role-gated interfaces for **Voters** and **Admins** with automated role-detection via wallet address.
- **Modern UI/UX:** A premium dark glassmorphism interface with smooth animations, real-time analytics, and a comprehensive control panel.

---

## 🛑 Problem Statement

Traditional voting systems make a forced trade-off:

| System | Privacy | Efficiency | Verifiability |
|---|---|---|---|
| Paper ballot | ✓ | ✗ | ✗ |
| Central e-voting | ✗ | ✓ | ✗ |
| **ZKVote** | **✓** | **✓** | **✓** |

ZKVote eliminates this trade-off by using **Zero-Knowledge Proofs** to verify voter eligibility *without* revealing the voter's identity to the blockchain.

---

## 🎭 Dual-Interface System

The application now features a role-gated architecture that dynamically routes users based on their wallet's authority:

### 1. 🗳️ Voter Portal (Violet Theme)
A self-contained interface for citizens to:
- **Cast Anonymous Votes**: Securely generate ZK proofs locally in the browser.
- **Real-Time Results**: View live election analytics and candidate tallies.
- **Security Audit**: Access the technical details of the ZK proof and on-chain verification.
- **Learn Mode**: Interactive guide on how ZK voting protects privacy.

### 2. ⚙️ Admin Dashboard (Amber Theme)
A comprehensive control panel for the Election Commission (Deployer only):
- **Election Lifecycle**: One-click controls to start, end, and restart elections.
- **Voter Management**: Single and batch issuance of Soulbound Tokens (SBTs).
- **Candidate Oversight**: Register and manage election candidates.
- **Activity Audit Log**: Transparent, real-time log of all administrative actions.

---

## 🏗️ Architecture

```
┌────────────────────────── RoleGate (Landing) ───────────────────────────┐
│              Auto-detects Admin (Deployer) vs. Voter Wallet             │
└───────────────┬───────────────────────────────────────────┬─────────────┘
                ▼                                           ▼
┌────── Voter Portal (Violet) ──────┐       ┌───── Admin Dashboard (Amber) ────┐
│ Ballot → Proof → Results → Audit  │       │ Voter Mgmt → Election → Audit Log│
└────────────────┬──────────────────┘       └───────────────┬──────────────────┘
                 │                                          │
┌────────────────┴─────────── Blockchain Layer ─────────────┴────────────────┐
│  ZKVote.sol  ←→  SoulboundToken.sol  ←→  Groth16Verifier.sol               │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 📂 Project Structure

```
zkvote/
├── circuits/
│   └── voter_eligibility.circom   # ZK constraint system (Poseidon + Merkle)
├── contracts/
│   ├── ZKVote.sol                 # Main voting contract
│   ├── SoulboundToken.sol         # Voter identity (EIP-4973)
│   └── Groth16Verifier.sol        # SnarkJS-generated verifier
├── scripts/
│   ├── deploy.js                  # Deployment & setup
│   ├── issueVoters.js             # [NEW] Batch SBT issuance & Merkle update
│   ├── fundVoters.js              # [NEW] Batch gas funding for voters
│   └── merkleTree.js              # Off-chain Merkle tree logic
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── RoleGate.jsx       # Role selection & detection
│   │   │   ├── VoterPortal.jsx    # Complete Voter UI
│   │   │   └── AdminDashboard.jsx # Complete Admin UI
│   │   ├── App.jsx                # Router & State management
│   │   └── index.css              # Portal-specific styling
└── ...
```

---

## 🚀 Quick Start (Local Development)

### 1. Setup Blockchain & Deploy
```bash
# Terminal 1: Start node
npx hardhat node

# Terminal 2: Deploy contracts
npx hardhat run scripts/deploy.js --network localhost
```

### 2. Automate Voter Onboarding
Use the new utility scripts to quickly set up a test environment:
```bash
# Register voters (Issues SBTs & Updates Merkle Root)
npx hardhat run scripts/issueVoters.js --network localhost

# Fund voters with gas (ETH)
npx hardhat run scripts/fundVoters.js --network localhost
```

### 3. Launch the Application
```bash
cd frontend
npm run dev
# Open http://localhost:3000
```

---

## 🔒 Security Properties

| Property | Mechanism |
|---|---|
| **Completeness** | Every eligible voter can generate a valid proof |
| **Soundness** | Groth16 pairing check — fake proofs rejected |
| **Zero-knowledge** | Circuit reveals nothing about identity or secret |
| **Double-vote prevention** | Nullifiers stored on-chain; reuse reverts tx |
| **Tamper resistance** | Immutable blockchain events; no admin alterations |

---

## 📜 License

MIT


---

## Novelty vs Prior Work

| System | Mix-net | Homomorphic Enc. | ZKP | SBT identity |
|---|---|---|---|---|
| Helios | ✓ | ✓ | ✗ | ✗ |
| Civitas | ✓ | ✓ | ✗ | ✗ |
| Semaphore | ✗ | ✗ | ✓ | ✗ |
| **ZKVote** | ✗ | ✗ | **✓ (Groth16)** | **✓ (EIP-4973)** |

ZKVote uniquely combines Groth16 circuit-based eligibility proofs with non-transferable Soulbound Token identity binding, eliminating trusted committees from the vote-casting path and enabling trustless on-chain verification.

---

## License

MIT
