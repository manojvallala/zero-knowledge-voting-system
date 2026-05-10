/**
 * useProofWorker — React hook
 * IMPROVED: Wraps the Web Worker lifecycle with a clean state machine.
 *           Proof generation runs off the main thread with step-by-step
 *           progress reporting and structured error handling.
 *
 * State machine:
 *   IDLE → PROVING → SUCCESS
 *             ↓
 *           ERROR (can reset to IDLE for retry)
 *
 * Usage:
 *   const { state, progress, result, error, generate, reset } = useProofWorker();
 *
 *   await generate(circuitInput);
 *   // state === 'SUCCESS' → result.proof, result.publicSignals, result.durationMs
 */

import { useState, useRef, useCallback, useEffect } from 'react';

// ── State constants ───────────────────────────────────────────────────────────
export const WORKER_STATE = {
  IDLE:    'IDLE',
  PROVING: 'PROVING',
  SUCCESS: 'SUCCESS',
  ERROR:   'ERROR',
};

// ─────────────────────────────────────────────────────────────────────────────
//  Hook
// ─────────────────────────────────────────────────────────────────────────────
export function useProofWorker() {
  const [state,    setState]    = useState(WORKER_STATE.IDLE);
  const [progress, setProgress] = useState({ step: 0, total: 6, message: '' });
  const [result,   setResult]   = useState(null);   // { proof, publicSignals, durationMs }
  const [error,    setError]    = useState(null);    // { message, stack }

  const workerRef = useRef(null);

  // ── Cleanup worker on unmount ──────────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  // ── Core: generate proof ───────────────────────────────────────────────────
  /**
   * IMPROVED: Spawns a fresh Web Worker for each proof generation.
   * Returns a Promise that resolves with { proof, publicSignals, durationMs }
   * or rejects with an error.
   *
   * @param {object} circuitInput — See proofWorker.js for shape definition
   */
  const generate = useCallback((circuitInput) => {
    // Terminate any in-flight worker
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }

    setState(WORKER_STATE.PROVING);
    setProgress({ step: 0, total: 6, message: 'Starting proof worker…' });
    setResult(null);
    setError(null);

    return new Promise((resolve, reject) => {
      // IMPROVED: Vite-compatible module worker URL
      const worker = new Worker(
        new URL('../workers/proofWorker.js', import.meta.url),
        { type: 'module' }
      );
      workerRef.current = worker;

      worker.onmessage = (event) => {
        const { type, payload } = event.data;

        if (type === 'PROOF_PROGRESS') {
          setProgress({
            step:    payload.step,
            total:   payload.total,
            message: payload.message,
          });

        } else if (type === 'PROOF_SUCCESS') {
          setState(WORKER_STATE.SUCCESS);
          setResult(payload);
          worker.terminate();
          workerRef.current = null;
          resolve(payload);

        } else if (type === 'PROOF_ERROR') {
          const err = { message: payload.message, stack: payload.stack };
          setState(WORKER_STATE.ERROR);
          setError(err);
          worker.terminate();
          workerRef.current = null;
          reject(new Error(payload.message));
        }
      };

      worker.onerror = (event) => {
        const err = { message: event.message || 'Worker crashed', stack: '' };
        setState(WORKER_STATE.ERROR);
        setError(err);
        worker.terminate();
        workerRef.current = null;
        reject(new Error(err.message));
      };

      // Send the proof request to the worker
      worker.postMessage({ type: 'GENERATE_PROOF', payload: circuitInput });
    });
  }, []);

  // ── Reset to IDLE ──────────────────────────────────────────────────────────
  const reset = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setState(WORKER_STATE.IDLE);
    setProgress({ step: 0, total: 6, message: '' });
    setResult(null);
    setError(null);
  }, []);

  // ── Cancel in-flight proof ─────────────────────────────────────────────────
  const cancel = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setState(WORKER_STATE.IDLE);
    setProgress({ step: 0, total: 6, message: '' });
  }, []);

  return {
    state,        // WORKER_STATE enum value
    progress,     // { step, total, message }
    result,       // { proof, publicSignals, durationMs } | null
    error,        // { message, stack } | null
    generate,     // (circuitInput) => Promise<result>
    reset,        // () => void — back to IDLE
    cancel,       // () => void — abort in-flight proof
    isProving: state === WORKER_STATE.PROVING,
    isSuccess: state === WORKER_STATE.SUCCESS,
    isError:   state === WORKER_STATE.ERROR,
  };
}
