const { expect } = require("chai");
const { ethers, upgrades } = require("hardhat");
const { buildVoterTree, buildCircuitInput } = require("../scripts/merkleTree");
const snarkjs = require("snarkjs");
const path = require("path");
const fs = require("fs");

async function deployAll() {
  const [owner, voter1, voter2, voter3, nonVoter] = await ethers.getSigners();

  // 1. Deploy Mock Verifier (Non-upgradeable)
  const Verifier = await ethers.getContractFactory("MockPlonkVerifier");
  const verifier = await Verifier.deploy();

  // 2. Deploy SoulboundToken (Upgradeable)
  const SBT = await ethers.getContractFactory("SoulboundToken");
  const sbt = await upgrades.deployProxy(SBT, [
    owner.address,
    owner.address, // Use owner as timelock for tests
    "ipfs://test/"
  ]);

  // 3. Deploy ZKVote (Upgradeable)
  const ZKVote = await ethers.getContractFactory("ZKVote");
  const zkvote = await upgrades.deployProxy(ZKVote, [
    await verifier.getAddress(),
    await sbt.getAddress(),
    await owner.getAddress(), // Use owner as mock identity oracle for tests
    "Test Election",
    owner.address,
    owner.address, // Use owner as timelock for tests
    259200
  ]);

  return { owner, voter1, voter2, voter3, nonVoter, verifier, sbt, zkvote };
}

function mockProof() {
  return {
    a: [0n, 0n],
    b: [[0n, 0n], [0n, 0n]],
    c: [0n, 0n],
  };
}

describe("SoulboundToken", function () {
  it("issues one SBT per address", async function () {
    const { sbt, voter1 } = await deployAll();

    await sbt.issue(voter1.address);
    expect(await sbt.hasToken(voter1.address)).to.equal(true);
    expect(await sbt.balanceOf(voter1.address)).to.equal(1n);
  });

  it("rejects double issuance to the same address", async function () {
    const { sbt, voter1 } = await deployAll();

    await sbt.issue(voter1.address);
    await expect(sbt.issue(voter1.address))
      .to.be.revertedWithCustomError(sbt, "AlreadyHasToken");
  });

  it("prevents transfer", async function () {
    const { sbt, voter1, voter2 } = await deployAll();

    await sbt.issue(voter1.address);
    const tokenId = await sbt.tokenOf(voter1.address);

    await expect(
      sbt.connect(voter1).transferFrom(voter1.address, voter2.address, tokenId)
    ).to.be.revertedWithCustomError(sbt, "NonTransferable");
  });

  it("batch issues SBTs to multiple voters", async function () {
    const { sbt, voter1, voter2, voter3 } = await deployAll();

    await sbt.batchIssue([voter1.address, voter2.address, voter3.address]);
    expect(await sbt.totalIssued()).to.equal(3n);
  });

  it("allows admin to revoke an SBT", async function () {
    const { sbt, voter1 } = await deployAll();

    await sbt.issue(voter1.address);
    await sbt.revoke(voter1.address);

    expect(await sbt.hasToken(voter1.address)).to.equal(false);
    expect(await sbt.balanceOf(voter1.address)).to.equal(0n);
  });
});

describe("ZKVote lifecycle", function () {
  it("starts and ends voting correctly", async function () {
    const { zkvote } = await deployAll();
    const mockRoot = 1234567890n;

    await zkvote.startVoting(mockRoot);
    const status = await zkvote.electionStatus();
    expect(status.isOpen).to.equal(true);
    expect(status.root).to.equal(mockRoot);
    expect(await zkvote.electionId()).to.equal(1n);

    await zkvote.endVoting();
    expect((await zkvote.electionStatus()).isOpen).to.equal(false);
  });

  it("only admin can start voting", async function () {
    const { zkvote, voter1 } = await deployAll();

    await expect(zkvote.connect(voter1).startVoting(1n))
      .to.be.reverted;
  });

  it("rejects zero Merkle root", async function () {
    const { zkvote } = await deployAll();

    await expect(zkvote.startVoting(0n))
      .to.be.revertedWithCustomError(zkvote, "ZeroMerkleRoot");
  });
});

describe("ZKVote voting", function () {
  it("accepts a valid mock proof when inputs are aligned", async function () {
    const { zkvote } = await deployAll();
    const proof = mockProof();
    const merkleRoot = 999n;

    await zkvote.startVoting(merkleRoot);
    await zkvote.castVote(proof.a, proof.b, proof.c, [123n, 1n, merkleRoot]);

    const [, , counts, total] = await zkvote.getResults();
    expect(counts[1]).to.equal(1n);
    expect(total).to.equal(1n);
  });

  it("rejects duplicate votes via nullifier reuse", async function () {
    const { zkvote } = await deployAll();
    const proof = mockProof();
    const merkleRoot = 555n;

    await zkvote.startVoting(merkleRoot);
    await zkvote.castVote(proof.a, proof.b, proof.c, [42n, 0n, merkleRoot]);

    await expect(
      zkvote.castVote(proof.a, proof.b, proof.c, [42n, 0n, merkleRoot])
    ).to.be.revertedWithCustomError(zkvote, "AlreadyVoted");
  });

  it("rejects candidate indexes outside the configured range", async function () {
    const { zkvote } = await deployAll();
    const proof = mockProof();
    const merkleRoot = 777n;

    await zkvote.startVoting(merkleRoot);

    await expect(
      zkvote.castVote(proof.a, proof.b, proof.c, [100n, 99n, merkleRoot])
    ).to.be.revertedWithCustomError(zkvote, "InvalidCandidate");
  });

  it("rejects proofs bound to the wrong Merkle root", async function () {
    const { zkvote } = await deployAll();
    const proof = mockProof();

    await zkvote.startVoting(111n);

    await expect(
      zkvote.castVote(proof.a, proof.b, proof.c, [100n, 0n, 222n])
    ).to.be.revertedWithCustomError(zkvote, "MerkleRootMismatch");
  });

  it("rejects invalid proofs from the verifier", async function () {
    const { verifier, zkvote } = await deployAll();
    const proof = mockProof();
    const merkleRoot = 222n;

    await zkvote.startVoting(merkleRoot);
    await verifier.setShouldVerify(false);

    await expect(
      zkvote.castVote(proof.a, proof.b, proof.c, [8n, 0n, merkleRoot])
    ).to.be.revertedWithCustomError(zkvote, "InvalidProof");
  });
});
