# ZKVote v2 — Secure ZK-SNARK Voting System

ZKVote is a production-grade, decentralized e-voting system built on **Polygon Amoy** and **zkSync Era**. It leverages **PLONK zk-SNARKs**, **Incremental Merkle Trees**, and **Account Abstraction** to provide a private, coercion-resistant, and gas-free voting experience.

---

## 🚀 Key v2 Improvements

- **PLONK Proof System**: Replaced Groth16 with PLONK to eliminate per-circuit trusted setups and enable universal verification.
- **Incremental Merkle Trees**: Dynamic voter registration support — add voters mid-election without resetting the system.
- **Coercion Resistance**: Dual-key re-voting scheme allows voters to override coerced votes securely.
- **UUPS Upgradeable**: All contracts use the UUPS proxy pattern for seamless logic upgrades while preserving state.
- **Role-Based Access Control**: Admin functions are gated via Gnosis Safe logic (Account #0 is the local Admin).
- **ERC-4337 Account Abstraction**: Zero-gas voting enabled via a custom Paymaster (Pimlico/zkSync).
- **Stealth Addresses (EIP-5564)**: Delinks voter wallets from their Soulbound Tokens (SBTs) on-chain.
- **Web Worker Proofs**: Proof generation runs in a background thread, keeping the UI responsive.

---

## 🏗 Architecture

```mermaid
graph TD
    V[Voter] -->|SBT + Secret| PW[Web Worker]
    PW -->|PLONK Proof| ZKV[ZKVote Proxy]
    ZKV -->|Verify| PV[PlonkVerifier]
    ZKV -->|Check Nullifier| SBT[SoulboundToken Proxy]
    SBT -->|Revocation Check| SBT
    Admin[Admin Wallet] -->|Grant Roles| ZKV
    AA[Paymaster] -->|Gas Sponsorship| ZKV
```

---

## 🛠 Tech Stack

- **ZK Logic**: Circom 2.1, SnarkJS (PLONK)
- **Smart Contracts**: Solidity 0.8.28, OpenZeppelin (UUPS, AccessControl, Pausable)
- **Frontend**: React, Vite, Ethers.js v6, Web Workers
- **Infrastructure**: Hardhat, Polygon Amoy, zkSync Era
- **Governance**: TimelockController, AccessControl

---

## 🚀 Getting Started (Local Development)

### 1. Prerequisites
- **Node.js**: v18+
- **Circom Compiler**: Required for circuit builds.
  - **Windows Users**: Download `circom.exe` from [Circom Releases](https://github.com/iden3/circom/releases), rename to `circom.exe`, and add to your System **PATH**.

### 2. Launch the System
This command starts the Hardhat node, deploys all contracts, issues initial voters, and launches the React frontend.
```bash
npm start
```

### 3. Administrator Workflow (Adding Voters)
To add a new voter mid-election:
1.  **Issue SBT**: In the **Admin Dashboard**, enter the voter's address and click **Issue SBT**.
2.  **Sync Root**: Go to **Voter Mgmt** and click **🔄 Sync & Calculate New Root**.
3.  **Update Contract**: Go to **Election** and click **🔄 Update Root Mid-Election**.
*This ensures the on-chain Merkle tree matches the off-chain voter list.*

---

## 📜 Utility Scripts

We provide several convenience scripts for development:

| Script | Command | Description |
|:--- |:--- |:--- |
| **Fund Account** | `npx hardhat run scripts/fundAccount.js --network localhost` | Adds 1000 ETH to a specific address on local node. |
| **Sync Root** | `npx hardhat run scripts/syncRoot.js --network localhost` | Automatically syncs all issued SBTs to the ZKVote contract. |
| **Check Root** | `npx hardhat run scripts/checkRoot.js --network localhost` | Diagnostic tool to verify if on-chain root matches voters. |
| **Circuit Build**| `npm run circuit` | Recompiles circuits and generates a fresh `PlonkVerifier.sol`. |

---

## 🌐 Production Deployment

To deploy to the **Polygon Amoy** testnet:
1. Configure your `.env` with `PRIVATE_KEY` and `AMOY_RPC_URL`.
2. Compile circuits: `npm run circuit`
3. Deploy: `npx hardhat run scripts/deploy_v2.js --network amoy`

---

## 🧪 Testing & CI

We use **Hardhat** and **Mocha/Chai** for unit testing. The system includes a comprehensive test suite that validates:
- Upgradeability safety (UUPS).
- Role-based access control permissions.
- Merkle proof and nullifier verification.
- Election lifecycle transitions.

To run tests locally:
```bash
npx hardhat test
```

The project is integrated with **GitHub Actions** for Continuous Integration (CI). Every push to `main` triggers an automated build and test run to ensure stability.

---

## 📜 License

Distributed under the **MIT License**. See `LICENSE` for more information.

- Built with ❤️ by the ZKVote Team.
- Powered by [SnarkJS](https://github.com/iden3/snarkjs), [Circom](https://github.com/iden3/circom), and [Hardhat](https://hardhat.org/).
