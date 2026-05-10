# Security Policy

## Reporting a Vulnerability

The ZKVote team takes the security of our decentralized voting system seriously. If you believe you have found a security vulnerability, please report it to us as soon as possible.

**Please do not report security vulnerabilities via public GitHub issues.**

Instead, please send an email to `security@zkvote.io` (placeholder) with a detailed description of the issue.

### Scope

The following components are in scope for security reports:
- ZK Circuits (`circuits/*.circom`)
- Smart Contracts (`contracts/*.sol`)
- Proof Generation Logic (`frontend/src/workers/proofWorker.js`)
- Nullifier & Merkle Tree logic

### Responsible Disclosure

We ask that you:
- Provide us with a reasonable amount of time to fix the issue before publishing any information about it.
- Make a good faith effort to avoid privacy violations, destruction of data, and interruption or degradation of our service.
- Do not exploit a security issue you discover for any reason.

### Bug Bounty

We are currently working on formalizing a bug bounty program. In the meantime, critical reports may be eligible for recognition and rewards at the discretion of the team.

### Security Properties

ZKVote is designed with the following core security properties:
1. **Completeness**: Every eligible voter can cast a vote.
2. **Soundness**: No ineligible voter can forge a valid proof.
3. **Privacy**: No one (including admins) can link a vote to a specific voter wallet.
4. **Coercion Resistance**: Voters can override coerced votes via a rekeying scheme.
5. **Double-Vote Prevention**: Each SBT can only be used once per election.
