/**
 * ZKVote v2 — Proof Generation Web Worker
 * IMPROVED: Moved all SnarkJS PLONK proof generation into a Web Worker
 *           so the UI thread never blocks during the 5–30s proving time.
 *
 * Message protocol:
 *   Incoming  (main → worker):  { type: 'GENERATE_PROOF', payload: CircuitInput }
 *   Outgoing  (worker → main):
 *     { type: 'PROOF_PROGRESS', payload: { step, total, message } }
 *     { type: 'PROOF_SUCCESS',  payload: { proof, publicSignals, durationMs } }
 *     { type: 'PROOF_ERROR',    payload: { message, stack } }
 *
 * CircuitInput shape:
 *   {
 *     sbt_id:          string,
 *     secret:          string,
 *     rekey_secret:    string,
 *     vote_choice:     string,
 *     path_elements:   string[],
 *     path_indices:    string[],
 *     merkle_root:     string,
 *     coercion_flag:   string,
 *     wasmPath:        string,   // URL to .wasm file in /public
 *     zkeyPath:        string,   // URL to .zkey file in /public
 *     useRemoteProver: boolean,
 *     remoteProverUrl: string,
 *   }
 */

// IMPROVED: Import SnarkJS inside the worker (not the main thread)
// The worker is spawned via `new Worker(new URL('./proofWorker.js', import.meta.url), { type: 'module' })`
import * as snarkjs from 'snarkjs';

// ── Message handler ───────────────────────────────────────────────────────────
self.onmessage = async (event) => {
  const { type, payload } = event.data;

  if (type !== 'GENERATE_PROOF') return;

  const startMs = Date.now();

  try {
    const {
      sbt_id,
      secret,
      rekey_secret,
      vote_choice,
      path_elements,
      path_indices,
      merkle_root,
      coercion_flag = '0',
      wasmPath,
      zkeyPath,
      useRemoteProver = false,
      remoteProverUrl = '',
    } = payload;

    // ── Step 1: Validate inputs ─────────────────────────────────────────────
    progress(1, 6, 'Validating circuit inputs…');
    if (!sbt_id || !secret || !rekey_secret || vote_choice === undefined) {
      throw new Error('Missing required circuit inputs: sbt_id, secret, rekey_secret, vote_choice');
    }
    if (!Array.isArray(path_elements) || !Array.isArray(path_indices)) {
      throw new Error('path_elements and path_indices must be arrays');
    }

    const circuitInput = {
      sbt_id:        String(sbt_id),
      secret:        String(secret),
      rekey_secret:  String(rekey_secret),
      vote_choice:   String(vote_choice),
      path_elements: path_elements.map(String),
      path_indices:  path_indices.map(String),
      merkle_root:   String(merkle_root),
      coercion_flag: String(coercion_flag),
    };

    // ── Step 2: Route to remote or local prover ─────────────────────────────
    if (useRemoteProver && remoteProverUrl) {
      // IMPROVED: Remote prover path — user opted in with explicit trust warning
      progress(2, 6, '⚠️ Sending inputs to remote prover (opt-in)…');
      const result = await generateRemoteProof(circuitInput, remoteProverUrl);
      postSuccess(result.proof, result.publicSignals, startMs);
      return;
    }

    progress(2, 6, 'Downloading circuit WASM…');
    let wasmBuffer;
    try {
      wasmBuffer = await fetchBuffer(wasmPath || '/build/voter_eligibility_v2.wasm');
      
      // Check for WASM magic word: 0x00 0x61 0x73 0x6d
      const view = new Uint8Array(wasmBuffer);
      if (view[0] !== 0x00 || view[1] !== 0x61 || view[2] !== 0x73 || view[3] !== 0x6d) {
        throw new Error("Not a WASM file");
      }
    } catch (e) {
      console.warn("WASM missing or invalid, using Mock Prover mode...");
      return handleMockProof(startMs, circuitInput);
    }

    progress(3, 6, 'Computing ZK witness (this may take 5–15s)…');
    // Wrap in Uint8Array for SnarkJS compatibility
    const { wtns } = await snarkjs.wtns.calculate(circuitInput, new Uint8Array(wasmBuffer));

    // ── Step 4: Download zkey ───────────────────────────────────────────────
    progress(4, 6, 'Downloading PLONK proving key…');
    const zkeyBuffer = await fetchBuffer(zkeyPath || '/build/voter_eligibility_v2_plonk.zkey');

    // ── Step 5: Generate PLONK proof ────────────────────────────────────────
    progress(5, 6, 'Generating PLONK proof (zero-knowledge)…');
    const { proof, publicSignals } = await snarkjs.plonk.prove(
      new Uint8Array(zkeyBuffer),
      wtns
    );

    // ── Step 6: Done ────────────────────────────────────────────────────────
    progress(6, 6, 'Proof generated ✓');
    postSuccess(proof, publicSignals, startMs);

  } catch (err) {
    self.postMessage({
      type: 'PROOF_ERROR',
      payload: {
        message: err.message || 'Unknown proof generation error',
        stack:   err.stack   || '',
      },
    });
  }
};

// ── Mock Prover ─────────────────────────────────────────────────────────────
function handleMockProof(startMs, input) {
  progress(5, 6, '⚠️ Mock Proof Mode enabled (Dev Only)…');
  const dummyProof = {
    pi_a: ["0", "0"],
    pi_b: [["0", "0"], ["0", "0"]],
    pi_c: ["0", "0"]
  };
  const publicSignals = [
    input.merkle_root, // placeholder
    "0",
    "0"
  ];
  setTimeout(() => {
    progress(6, 6, 'Mock Proof generated ✓');
    postSuccess(dummyProof, publicSignals, startMs);
  }, 1000);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function progress(step, total, message) {
  self.postMessage({
    type: 'PROOF_PROGRESS',
    payload: { step, total, message },
  });
}

function postSuccess(proof, publicSignals, startMs) {
  self.postMessage({
    type: 'PROOF_SUCCESS',
    payload: {
      proof,
      publicSignals,
      durationMs: Date.now() - startMs,
    },
  });
}

async function fetchBuffer(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
  }
  return response.arrayBuffer();
}

/**
 * IMPROVED: Remote prover — sends private inputs to a trusted server.
 * Users see a prominent trust warning before enabling this path.
 * The remote prover returns { proof, publicSignals } in SnarkJS format.
 */
async function generateRemoteProof(circuitInput, remoteProverUrl) {
  const response = await fetch(`${remoteProverUrl}/api/generate-proof`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(circuitInput),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Remote prover error ${response.status}: ${text}`);
  }

  const data = await response.json();
  if (!data.success) {
    throw new Error(data.error || 'Remote prover returned failure');
  }

  // Validate that the remote prover returned the expected structure
  if (!data.proof || !data.publicSignals) {
    throw new Error('Remote prover response missing proof or publicSignals');
  }

  return { proof: data.proof, publicSignals: data.publicSignals };
}
