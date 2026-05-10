import React, { useState, useCallback, useEffect } from "react";
import { ethers } from "ethers";
import { ConnectWallet } from "./components/index.jsx";
import RoleGate from "./components/RoleGate.jsx";
import VoterPortal from "./components/VoterPortal.jsx";
import AdminDashboard from "./components/AdminDashboard.jsx";
import ZKVOTE_ABI from "./abis/ZKVote.json";
import SBT_ABI from "./abis/SoulboundToken.json";
import DEPLOYMENTS from "./deployments.json";

const SNARK_FIELD =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

// App-level views
const VIEW = {
  CONNECT: "connect",
  ROLE_GATE: "role_gate",
  VOTER: "voter",
  ADMIN: "admin",
};

async function loadMerkleUtils() {
  return import("./utils/merkleTree");
}

function formatWalletError(err) {
  if (!err) return "Unknown wallet error.";
  if (err.code === 4001) return "MetaMask request was rejected.";
  if (err.code === -32002)
    return "MetaMask already has a pending request. Open the extension and finish it first.";
  if (err.message?.includes("missing revert data") || err.message?.includes("BAD_DATA"))
    return "Wrong network or contracts not deployed on selected chain.";
  return err.shortMessage || err.reason || err.message || "Wallet connection failed.";
}

async function ensureExpectedNetwork() {
  const expectedChainId = Number(DEPLOYMENTS.chainId);
  const currentChainId = Number(
    await window.ethereum.request({ method: "eth_chainId" })
  );
  if (currentChainId === expectedChainId) return expectedChainId;

  const targetHex = `0x${expectedChainId.toString(16)}`;
  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: targetHex }],
    });
  } catch (err) {
    if (err.code !== 4902 || expectedChainId !== 31337) throw err;
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: targetHex,
        chainName: "Hardhat Localhost",
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: ["http://127.0.0.1:8545"],
      }],
    });
  }
  return expectedChainId;
}

export default function App() {
  const [view, setView] = useState(VIEW.CONNECT);

  const [provider, setProvider] = useState(null);
  const [signer, setSigner] = useState(null);
  const [walletAddr, setWalletAddr] = useState("");
  const [chainId, setChainId] = useState(null);

  // Voter state
  const [sbtId, setSbtId] = useState(null);
  const [isRegisteredVoter, setIsRegisteredVoter] = useState(false);
  const [secret, setSecret] = useState(null);
  const [nullifier, setNullifier] = useState(null);
  const [hasVoted, setHasVoted] = useState(false);

  // Election state
  const [merkleRoot, setMerkleRoot] = useState(null);
  const [electionName, setElectionName] = useState("Election");
  const [candidates, setCandidates] = useState([]);

  const network = DEPLOYMENTS.contracts;
  const isAdmin =
    walletAddr?.toLowerCase() === DEPLOYMENTS.admin?.toLowerCase() ||
    walletAddr?.toLowerCase() === DEPLOYMENTS.deployer?.toLowerCase();

  const loadCandidates = useCallback(async (voteContract) => {
    const count = Number(await voteContract.candidateCount());
    const entries = await Promise.all(
      Array.from({ length: count }, (_, idx) => voteContract.candidates(idx))
    );
    setCandidates(
      entries.map(([name, party, voteCount]) => ({ name, party, voteCount }))
    );
  }, []);

  const loadVoterState = useCallback(async (prov, sign, address) => {
    const sbtContract = new ethers.Contract(network.SoulboundToken, SBT_ABI, prov);
    const voteContract = new ethers.Contract(network.ZKVote, ZKVOTE_ABI, prov);

    const st = await voteContract.electionStatus();
    setMerkleRoot(st.root);
    setElectionName(st.name);
    await loadCandidates(voteContract);

    let hasSBT = false;
    try {
      const balance = await sbtContract.balanceOf(address);
      hasSBT = balance > 0n;
    } catch {
      try { hasSBT = await sbtContract.hasToken(address); } catch { hasSBT = false; }
    }

    if (!hasSBT) {
      setIsRegisteredVoter(false);
      setSbtId(null); setSecret(null); setNullifier(null); setHasVoted(false);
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
        BigInt(`0x${Array.from(rand).map(b => b.toString(16).padStart(2, "0")).join("")}`) %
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
  }, [loadCandidates, network]);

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
      setView(VIEW.ROLE_GATE);
    } catch (err) {
      console.error("Wallet connect failed:", err);
      alert(formatWalletError(err));
    }
  }, [loadVoterState]);

  const handleDisconnect = () => {
    setView(VIEW.ROLE_GATE);
  };

  // Auto-detect account changes
  useEffect(() => {
    if (window.ethereum) {
      const handleAccounts = (accounts) => {
        if (accounts.length > 0) {
          connectWallet();
        } else {
          setWalletAddr("");
          setView(VIEW.CONNECT);
        }
      };
      const handleChain = () => window.location.reload();

      window.ethereum.on("accountsChanged", handleAccounts);
      window.ethereum.on("chainChanged", handleChain);

      return () => {
        window.ethereum.removeListener("accountsChanged", handleAccounts);
        window.ethereum.removeListener("chainChanged", handleChain);
      };
    }
  }, [connectWallet]);

  return (
    <div className="app">
      {view === VIEW.CONNECT && (
        <div className="connect-wrapper">
          <div className="connect-brand">
            <div className="logo">ZK</div>
            <div>
              <div className="header-title">ZKVote</div>
              <div className="header-sub">Zero-Knowledge Secure E-Voting</div>
            </div>
          </div>
          <ConnectWallet onConnect={connectWallet} />
        </div>
      )}

      {view === VIEW.ROLE_GATE && (
        <RoleGate
          walletAddr={walletAddr}
          isRegisteredVoter={isRegisteredVoter}
          sbtId={sbtId}
          isAdmin={isAdmin}
          onEnterVoter={() => setView(VIEW.VOTER)}
          onEnterAdmin={() => setView(VIEW.ADMIN)}
        />
      )}

      {view === VIEW.VOTER && (
        <VoterPortal
          provider={provider}
          signer={signer}
          walletAddr={walletAddr}
          chainId={chainId}
          sbtId={sbtId}
          isRegisteredVoter={isRegisteredVoter}
          secret={secret}
          nullifier={nullifier}
          hasVoted={hasVoted}
          setHasVoted={setHasVoted}
          merkleRoot={merkleRoot}
          electionName={electionName}
          candidates={candidates}
          onBack={handleDisconnect}
        />
      )}

      {view === VIEW.ADMIN && (
        <AdminDashboard
          provider={provider}
          signer={signer}
          walletAddr={walletAddr}
          onBack={handleDisconnect}
        />
      )}
    </div>
  );
}
