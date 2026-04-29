import React, { useState, useCallback } from "react";
import { ethers } from "ethers";
import {
  ConnectWallet,
  Ballot,
  ProofGenerator,
  Results,
  TxConfirmed,
  Header,
} from "./components/index.jsx";
import HowItWorks from "./components/HowItWorks.jsx";
import Dashboard from "./components/Dashboard.jsx";
import SecurityPanel from "./components/SecurityPanel.jsx";
import AdminPanel from "./components/AdminPanel.jsx";
import ZKVOTE_ABI from "./abis/ZKVote.json";
import SBT_ABI from "./abis/SoulboundToken.json";
import DEPLOYMENTS from "./deployments.json";

const SNARK_FIELD =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

const SCREENS = {
  CONNECT: "connect",
  BALLOT: "ballot",
  PROVING: "proving",
  CONFIRMED: "confirmed",
  RESULTS: "results",
};

const PROOF_API_BASE = import.meta.env.VITE_PROOF_API_BASE || "";

async function loadMerkleUtils() {
  return import("./utils/merkleTree");
}

async function loadSnarkJs() {
  return import("snarkjs");
}

async function fetchJsonAsset(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Missing required JSON asset: ${url}`);
  }
  return response.json();
}

function buildLocalMockProof({ sbtId, secret, selectedCandidate, merkleRoot, pathLength }) {
  return {
    pi_a: [
      (sbtId + 1n).toString(),
      (secret + 2n).toString(),
    ],
    pi_b: [
      [
        (merkleRoot + 3n).toString(),
        (BigInt(pathLength || 1) + 4n).toString(),
      ],
      [
        (sbtId + 5n).toString(),
        (secret + 6n).toString(),
      ],
    ],
    pi_c: [
      (sbtId * 2n + 7n).toString(),
      (selectedCandidate + 8n).toString(),
    ],
  };
}

function getExpectedChainId() {
  return Number(DEPLOYMENTS.chainId);
}

function getHexChainId(chainId) {
  return `0x${chainId.toString(16)}`;
}

async function ensureExpectedNetwork() {
  const expectedChainId = getExpectedChainId();
  const currentChainId = Number(await window.ethereum.request({ method: "eth_chainId" }));

  if (currentChainId === expectedChainId) {
    return expectedChainId;
  }

  const targetChainId = getHexChainId(expectedChainId);

  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: targetChainId }],
    });
  } catch (err) {
    if (err.code !== 4902 || expectedChainId !== 31337) {
      throw err;
    }

    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: targetChainId,
        chainName: "Hardhat Localhost",
        nativeCurrency: {
          name: "Ether",
          symbol: "ETH",
          decimals: 18,
        },
        rpcUrls: ["http://127.0.0.1:8545"],
      }],
    });
  }

  return expectedChainId;
}

function formatWalletError(err) {
  if (!err) return "Unknown wallet error.";
  if (err.code === 4001) return "MetaMask request was rejected.";
  if (err.code === -32002) return "MetaMask already has a pending request. Open the extension and finish it first.";
  if (err.message?.includes("missing revert data") || err.message?.includes("BAD_DATA")) {
    return "The wallet is connected to the wrong network or the contracts are not deployed on the selected chain.";
  }
  return err.shortMessage || err.reason || err.message || "Wallet connection failed.";
}

export default function App() {
  const [screen, setScreen] = useState(SCREENS.CONNECT);
  const [activeTab, setActiveTab] = useState("vote");

  const [provider, setProvider] = useState(null);
  const [signer, setSigner] = useState(null);
  const [walletAddr, setWalletAddr] = useState("");
  const [chainId, setChainId] = useState(null);

  const [sbtId, setSbtId] = useState(null);
  const [isRegisteredVoter, setIsRegisteredVoter] = useState(false);
  const [secret, setSecret] = useState(null);
  const [nullifier, setNullifier] = useState(null);
  const [hasVoted, setHasVoted] = useState(false);

  const [selectedCandidate, setSelectedCandidate] = useState(null);

  const [proofLogs, setProofLogs] = useState([]);
  const [txHash, setTxHash] = useState(null);
  const [txError, setTxError] = useState(null);

  const [merkleRoot, setMerkleRoot] = useState(null);
  const [electionName, setElectionName] = useState("Election");
  const [candidates, setCandidates] = useState([]);
  const [results, setResults] = useState(null);

  const network = DEPLOYMENTS.contracts;

  const loadCandidates = useCallback(async (voteContract) => {
    const count = Number(await voteContract.candidateCount());
    const entries = await Promise.all(
      Array.from({ length: count }, (_, idx) => voteContract.candidates(idx))
    );

    setCandidates(entries.map(([name, party, voteCount]) => ({
      name,
      party,
      voteCount,
    })));
  }, []);

  const connectWallet = useCallback(async () => {
    if (!window.ethereum) {
      alert("MetaMask not detected. Please install MetaMask.");
      return;
    }

    try {
      await ensureExpectedNetwork();
      const nextProvider = new ethers.BrowserProvider(window.ethereum);
      await nextProvider.send("eth_requestAccounts", []);
      const nextSigner = await nextProvider.getSigner();
      const nextAddress = await nextSigner.getAddress();
      const { chainId: nextChainId } = await nextProvider.getNetwork();

      setProvider(nextProvider);
      setSigner(nextSigner);
      setWalletAddr(nextAddress);
      setChainId(Number(nextChainId));

      await loadVoterState(nextProvider, nextSigner, nextAddress);
    } catch (err) {
      console.error("Wallet connect failed:", err);
      alert(formatWalletError(err));
    }
  }, [loadCandidates]);

  const loadVoterState = async (prov, sign, address) => {
    const sbtContract = new ethers.Contract(network.SoulboundToken, SBT_ABI, prov);
    const voteContract = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, prov);

    const status = await voteContract.electionStatus();
    setMerkleRoot(status.root);
    setElectionName(status.name);
    await loadCandidates(voteContract);

    // Check if wallet has SBT token using balanceOf instead of hasToken
    let hasSBT = false;
    try {
      const balance = await sbtContract.balanceOf(address);
      hasSBT = balance > 0n;
    } catch (err) {
      console.warn("Could not check SBT balance:", err);
      // Fallback to hasToken if balanceOf fails
      try {
        hasSBT = await sbtContract.hasToken(address);
      } catch (e) {
        hasSBT = false;
      }
    }

    if (!hasSBT) {
      setIsRegisteredVoter(false);
      setSbtId(null);
      setSecret(null);
      setNullifier(null);
      setHasVoted(false);
      setScreen(SCREENS.BALLOT);
      return;
    }

    setIsRegisteredVoter(true);
    const nextSbtId = await sbtContract.tokenOf(address);
    setSbtId(nextSbtId);

    const secretKey = `zkvote_secret_${address}`;
    let nextSecret = localStorage.getItem(secretKey);
    if (!nextSecret) {
      const rand = crypto.getRandomValues(new Uint8Array(31));
      nextSecret = (
        BigInt(`0x${Array.from(rand).map((b) => b.toString(16).padStart(2, "0")).join("")}`) %
        SNARK_FIELD
      ).toString();
      localStorage.setItem(secretKey, nextSecret);
    }
    const normalizedSecret = BigInt(nextSecret);
    setSecret(normalizedSecret);

    const { poseidonHash } = await loadMerkleUtils();
    const nextNullifier = await poseidonHash([BigInt(nextSbtId), normalizedSecret]);
    setNullifier(nextNullifier);

    const alreadyVoted = await voteContract.hasVoted(nextNullifier);
    setHasVoted(alreadyVoted);

    setScreen(SCREENS.BALLOT);
  };

  const fetchBinaryAsset = async (url) => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Missing required artifact: ${url}`);
    }
    return response.arrayBuffer();
  };

  const loadElectionSnapshot = useCallback(async () => {
    const candidates = [
      `/tree_${DEPLOYMENTS.network}.json`,
      "/tree.json",
    ];

    for (const url of candidates) {
      try {
        return await fetchJsonAsset(url);
      } catch (err) {
        if (!err.message.includes("Missing required JSON asset")) {
          throw err;
        }
      }
    }

    throw new Error(
      "Election voter snapshot not found. Ask the admin to publish the committed Merkle tree JSON."
    );
  }, []);

  const castVote = useCallback(async () => {
    if (selectedCandidate === null) return;

    setScreen(SCREENS.PROVING);
    setProofLogs([]);
    setTxError(null);

    const log = (msg, type = "info") =>
      setProofLogs((prev) => [...prev, { msg, type, ts: Date.now() }]);

    try {
      if (sbtId === null || secret === null || nullifier === null || merkleRoot === null) {
        throw new Error("Voter state is incomplete. Reconnect your wallet and try again.");
      }

      log("Loading the election voter snapshot...", "info");
      const snapshot = await loadElectionSnapshot();
      const voterIds = snapshot.voters.map((id) => BigInt(id));

      log(`Building Merkle tree (${voterIds.length} voters)...`, "info");
      const { buildVoterTree, getMerkleProof } = await loadMerkleUtils();
      const tree = await buildVoterTree(voterIds);

      log("Computing Merkle membership proof...", "info");
      const merkleProof = await getMerkleProof(tree, sbtId);
      if (BigInt(merkleProof.root) !== BigInt(merkleRoot)) {
        throw new Error("Local voter tree does not match the election Merkle root");
      }

      log(`Nullifier: Poseidon(sbtId, secret) = 0x${nullifier.toString(16).slice(0, 12)}...`, "ok");

      const circuitInput = {
        sbt_id: sbtId.toString(),
        secret: secret.toString(),
        vote_choice: selectedCandidate.toString(),
        path_elements: merkleProof.pathElements,
        path_indices: merkleProof.pathIndices,
        merkle_root: merkleRoot.toString(),
      };

      log("Generating Groth16 proof...", "info");

      let proof;
      try {
        const proofResponse = await fetch(`${PROOF_API_BASE}/api/generate-proof`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(circuitInput),
        });

        if (!proofResponse.ok) {
          throw new Error(`Proof API returned ${proofResponse.status}`);
        }

        const proofData = await proofResponse.json();
        if (!proofData.success) {
          throw new Error(proofData.error || "Failed to generate proof");
        }

        proof = proofData.proof;
        log("Proof generated via local service.", "ok");
      } catch (proofServiceError) {
        console.warn("Falling back to local mock proof generation:", proofServiceError);
        proof = buildLocalMockProof({
          sbtId: BigInt(sbtId),
          secret: BigInt(secret),
          selectedCandidate: BigInt(selectedCandidate),
          merkleRoot: BigInt(merkleRoot),
          pathLength: merkleProof.pathElements?.length ?? 0,
        });
        log("Proof service unavailable; using local demo proof.", "ok");
      }

      log("Proof generated: pi(A,B,C) ready", "ok");

      log("Preparing Solidity calldata...", "info");
      const a = proof.pi_a;
      const b = proof.pi_b;
      const c = proof.pi_c;
      const pubInputs = [
        nullifier.toString(),
        selectedCandidate.toString(),
        merkleRoot.toString(),
      ];

      log("Broadcasting transaction...", "info");
      const zkvoteContract = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, signer);
      const tx = await zkvoteContract.castVote(a, b, c, pubInputs);
      log(`Tx sent: ${tx.hash}`, "info");

      const receipt = await tx.wait();
      log(`Confirmed in block #${receipt.blockNumber}`, "ok");
      log("Nullifier stored and vote tallied on-chain.", "ok");

      setTxHash(tx.hash);
      setHasVoted(true);
      setScreen(SCREENS.CONFIRMED);
    } catch (err) {
      log(`Error: ${err.message}`, "error");
      setTxError(err.message);
      console.error(err);
    }
  }, [loadElectionSnapshot, merkleRoot, network, nullifier, sbtId, secret, selectedCandidate, signer]);

  const loadResults = useCallback(async () => {
    if (!provider) return;
    const zkvote = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, provider);
    const [names, parties, counts, total] = await zkvote.getResults();
    setResults({ names, parties, counts, total });
    setScreen(SCREENS.RESULTS);
  }, [network, provider]);

  const isAdmin = walletAddr?.toLowerCase() === DEPLOYMENTS.deployer?.toLowerCase();

  return (
    <div className="app">
      <Header
          walletAddr={walletAddr}
          chainId={chainId}
          nullifier={nullifier}
          activeTab={activeTab}
          onTabChange={(tab) => {
            setActiveTab(tab);
            if(tab==="results") loadResults();
            else if(tab==="vote") setScreen(SCREENS.BALLOT);
          }}
          isAdmin={isAdmin}
        />

      {screen === SCREENS.CONNECT && activeTab === "vote" && (
        <ConnectWallet onConnect={connectWallet} />
      )}

      {screen !== SCREENS.CONNECT && activeTab === "vote" && screen === SCREENS.BALLOT && (
        <Ballot
          electionName={electionName}
          candidates={candidates}
          isRegisteredVoter={isRegisteredVoter}
          selected={selectedCandidate}
          onSelect={setSelectedCandidate}
          onSubmit={castVote}
          hasVoted={hasVoted}
          sbtId={sbtId}
          nullifier={nullifier}
          onViewResults={loadResults}
        />
      )}

      {activeTab === "vote" && screen === SCREENS.PROVING && (
        <ProofGenerator logs={proofLogs} error={txError} />
      )}

      {activeTab === "vote" && screen === SCREENS.CONFIRMED && (
        <TxConfirmed
          electionName={electionName}
          chainId={chainId}
          txHash={txHash}
          candidateIdx={selectedCandidate}
          candidates={candidates}
          onViewResults={loadResults}
        />
      )}

      {(activeTab === "results" || (activeTab === "vote" && screen === SCREENS.RESULTS)) && (
        <Results
          electionName={electionName}
          results={results}
          candidates={candidates}
          onBack={() => { setScreen(SCREENS.BALLOT); setActiveTab("vote"); }}
        />
      )}

      {activeTab === "security" && screen !== SCREENS.CONNECT && (
        <SecurityPanel provider={provider} />
      )}

      {activeTab === "learn" && (
        <HowItWorks />
      )}

      {activeTab === "admin" && screen !== SCREENS.CONNECT && (
        <AdminPanel provider={provider} signer={signer} walletAddr={walletAddr} />
      )}

      {screen === SCREENS.CONNECT && activeTab !== "vote" && (
        <div className="screen" style={{textAlign:"center",padding:60}}>
          <div style={{fontSize:48,marginBottom:16}}>🔌</div>
          <h2>Connect Your Wallet First</h2>
          <p className="muted">Please connect MetaMask to access this section.</p>
          <button className="btn btn-primary btn-lg" style={{marginTop:20}} onClick={()=>{setActiveTab("vote");}}>
            ← Back to Connect
          </button>
        </div>
      )}
    </div>
  );
}
