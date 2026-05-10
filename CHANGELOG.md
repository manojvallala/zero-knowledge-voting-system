# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.0] - 2026-05-10

### Added
- **ZK Circuit Upgrade**: Replaced Groth16 with **PLONK** to eliminate per-circuit trusted setup.
- **Incremental Merkle Tree**: Supports adding voters mid-election without resetting the tree.
- **Coercion Resistance**: Dual-key scheme with `rekey_nullifier` and `coercion_flag` for re-voting/override support.
- **UUPS Upgradeable Proxies**: ZKVote and SoulboundToken contracts are now upgradeable via OpenZeppelin's UUPS pattern.
- **Multi-sig & Timelock**: Added Gnosis Safe + TimelockController for all admin functions.
- **Emergency Pause**: Integrated OpenZeppelin's `Pausable` for circuit-breaker functionality.
- **Stealth Addresses**: Implemented **EIP-5564** support to delink voter wallets from SBTs on-chain.
- **Identity Oracle**: Integrated interface for **World ID** / EIP-3668 compatible registration.
- **Account Abstraction**: Added **ERC-4337** Paymaster for zero-gas voting.
- **Frontend Enhancements**:
  - Web Worker proof generation (non-blocking UI).
  - Proof caching in `localStorage`.
  - Remote prover toggle.
  - Dispute Panel and Public Tally Verifier UI.
- **Infrastructure**: Added Polygon Amoy and zkSync Era support.
- **CI/CD**: Added GitHub Actions for automated testing and deployment.
- **Monitoring**: Added Tenderly webhook configuration for anomaly alerting.

### Changed
- Migrated from Polygon Mumbai (deprecated) to Polygon Amoy.
- Preserved `castVote` ABI compatibility while switching internal proof system.
- Updated all contracts with NatSpec documentation.

## [1.0.0] - 2026-04-20

### Added
- Initial release of ZKVote.
- Groth16 zk-SNARK circuits for voter eligibility.
- Soulbound Token (EIP-4973) voter identity binding.
- Basic React/Vite frontend.
- Hardhat deployment scripts for Mumbai.
