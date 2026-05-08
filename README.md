# ZKVote — Secure E-Voting System using Zero-Knowledge Proofs

> A production-grade, decentralized voting application that combines **zk-SNARKs (Groth16)**, **Soulbound Tokens (EIP-4973)**, and **Ethereum Smart Contracts** to deliver anonymous, tamper-proof, and trustlessly verifiable elections.

---

## 🌟 Vision & Key Features

ZKVote solves the fundamental paradox of digital voting: **how to verify voter eligibility without compromising voter privacy.** By utilizing zero-knowledge proofs, we enable a system where the blockchain can confirm a voter is registered and hasn't voted yet, without ever knowing *who* that voter is.

- **🛡️ Absolute Voter Privacy:** zk-SNARKs ensure no one—including the election administrator—can link a vote to a specific identity.
- **🆔 Sybil Resistance:** Soulbound Tokens (SBTs) serve as non-transferable digital identities, ensuring one-person-one-vote.
- **🚫 Double-Vote Prevention:** Cryptographic nullifiers guarantee that each eligible voter can cast exactly one vote per election.
- **📊 Real-time Auditable Analytics:** Live on-chain tallies and election logs provide immediate transparency.
- **🎭 Role-Gated Experience:** Intelligent interface routing for **Voters** and **Admins** based on wallet signatures.
- **⚡ One-Click Automation:** Fully orchestrated deployment and setup scripts for rapid local development.

---

## 🏗️ Technical Architecture

### System Flow
```mermaid
sequenceDiagram
    participant Admin as Election Admin
    participant Voter as Voter Device (Client)
    participant BC as Blockchain (Solidity)
    participant ZK as Groth16 Verifier
    
    Admin->>BC: Deploy Contracts & SBTs
    Admin->>BC: Update Merkle Root (Registered Voters)
    Voter->>Voter: Generate ZK Proof (SBT + Secret + Merkle Path)
    Voter->>BC: castVote(Proof, Nullifier, Candidate)
    BC->>ZK: verifyProof(Proof, Root, Nullifier)
    ZK-->>BC: isValid: true
    BC->>BC: Store Nullifier & Update Tally
    BC-->>Voter: Vote Confirmed!
```

### The Security Model
| Property | Mechanism | Technical Implementation |
|:--- |:--- |:--- |
| **Completeness** | Merkle Inclusion | Circuit: `leaf ∈ MerkleTree(root)` is satisfiable for all registered voters. |
| **Soundness** | Groth16 Pairing | Pairing checks on BN128 curve make proof forgery computationally infeasible. |
| **Zero-Knowledge** | Private Inputs | `sbt_id`, `secret`, and `path_elements` never leave the browser. |
| **Unlinkability** | Poseidon Hashing | `nullifier = Poseidon(sbt_id, secret)` is unlinkable to the identity. |
| **Tamper Resistance** | On-chain State | No "admin" setters for tallies; only valid ZK proofs can update state. |

---

## 📂 Project Structure

```bash
zkvote/
├── circuits/                  # Circom ZK-SNARK circuits
│   └── voter_eligibility.circom # Main logic: Merkle proof + Nullifier generation
├── contracts/                 # Solidity Smart Contracts
│   ├── ZKVote.sol             # Voting logic & state management
│   ├── SoulboundToken.sol     # EIP-4973 Identity tokens
│   └── Groth16Verifier.sol    # On-chain ZK proof verification (Auto-generated)
├── scripts/                   # Hardhat & Automation Scripts
│   ├── start-all.js           # 🚀 The "Magic" script: Launches everything
│   ├── proofService.js        # Express backend for off-chain proof assistance
│   ├── issueVoters.js         # Batch SBT issuance utility
│   └── fundAllVoters.js       # Gas funding automation for test accounts
├── frontend/                  # React + Vite Application
│   ├── src/components/        # Role-based UI components
│   │   ├── VoterPortal.jsx    # Complete voting interface
│   │   ├── AdminDashboard.jsx # Admin control panel
│   │   └── SecurityPanel.jsx  # Technical audit & security visualizer
│   └── src/App.jsx            # Dynamic routing & wallet integration
└── build/                     # Compiled circuit artifacts (zkey, wasm)
```

---

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) (v18+)
- [Hardhat](https://hardhat.org/)
- [Circom 2.0](https://docs.circom.io/) (for circuit modification)

### The "All-in-One" Launch (Recommended)
We provide a powerful orchestration script that starts the blockchain, deploys contracts, initializes voters, and launches the frontend in a single step.

```bash
# 1. Install dependencies
npm install

# 2. Launch the entire system
npm start
```
*This will:*
1. Start a local **Hardhat Node**.
2. Deploy **ZKVote**, **SBT**, and **Verifier** contracts.
3. Issue Soulbound Tokens to test accounts.
4. Update the **Merkle Root** with registered voters.
5. Launch the **Proof Generation Service**.
6. Open the **Frontend** at `http://localhost:5173`.

### Manual Development Steps
If you prefer granular control:
```bash
# Terminal 1: Node
npx hardhat node

# Terminal 2: Setup
npx hardhat run scripts/deploy.js --network localhost
npx hardhat run scripts/issueVoters.js --network localhost
node scripts/proofService.js

# Terminal 3: Frontend
cd frontend && npm run dev
```

---

## 🕵️ How It Works (Deep Dive)

### 1. Identity & Registration
Voters are issued **Soulbound Tokens (SBTs)**. These are non-transferable NFTs that represent the right to vote. The `sbt_id` is hashed and placed into a **Merkle Tree**. The root of this tree is committed to the `ZKVote` contract by the admin.

### 2. Private Vote Casting
When a voter casts a ballot:
1. They provide their `sbt_id` and a unique `secret`.
2. The system fetches the **Merkle Path** for their identity.
3. A **Groth16 Proof** is generated locally in the browser/client.
4. The proof asserts: *"I know a secret and an SBT ID that exists in the Merkle Tree, and here is my unique nullifier and my candidate choice."*

### 3. On-chain Verification
The smart contract receives the proof, the nullifier, and the candidate index. It calls `Verifier.verifyProof()`. If valid:
- It checks that the `nullifier` hasn't been used before (preventing double voting).
- It increments the tally for the selected `candidate`.
- It marks the `nullifier` as spent.

---

## 🛠️ Advanced Tools & Scripts

| Script | Purpose |
|:--- |:--- |
| `npm run circuit` | Recompiles the Circom circuit and generates new `zkey` files. |
| `scripts/admin.js` | CLI tool for election lifecycle (start/end/reset). |
| `scripts/fundAllVoters.js`| Automatically sends 10 ETH to all test voter accounts. |
| `scripts/merkleTree.js` | Logic for off-chain Merkle tree management and proof generation. |

---

## 🛡️ Security Analysis (Novelty vs Prior Work)

| System | Mix-net | Homomorphic Enc. | ZKP | SBT identity |
|:--- |:---:|:---:|:---:|:---:|
| Helios | ✓ | ✓ | ✗ | ✗ |
| Civitas | ✓ | ✓ | ✗ | ✗ |
| Semaphore | ✗ | ✗ | ✓ | ✗ |
| **ZKVote** | ✗ | ✗ | **✓ (Groth16)** | **✓ (EIP-4973)** |

ZKVote uniquely combines Groth16 circuit-based eligibility proofs with non-transferable Soulbound Token identity binding, eliminating trusted committees from the vote-casting path and enabling trustless on-chain verification.

---

## 📜 License

Distributed under the **MIT License**. See `LICENSE` for more information.

- Built with ❤️ by the ZKVote Team.
- Powered by [SnarkJS](https://github.com/iden3/snarkjs), [Circom](https://github.com/iden3/circom), and [Hardhat](https://hardhat.org/).
