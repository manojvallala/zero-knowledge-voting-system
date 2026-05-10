/**
 * useProofCache — React hook
 * IMPROVED: Proof caching in localStorage so a completed PLONK proof can
 *           be retried if the transaction fails, without regenerating (5–30s).
 *
 * Cache key:   `zkvote_proof_${nullifier}`
 * Cache TTL:   1 hour (proofs expire to prevent stale proof reuse)
 * Cache value: { proof, publicSignals, candidateIdx, merkleRoot, cachedAt }
 *
 * Usage:
 *   const cache = useProofCache();
 *
 *   // Store after generation:
 *   cache.store(nullifier, proof, publicSignals, candidateIdx, merkleRoot);
 *
 *   // Retrieve before proving:
 *   const cached = cache.get(nullifier);
 *   if (cached) { // skip proof generation, reuse cached.proof }
 *
 *   // Clear after successful vote:
 *   cache.clear(nullifier);
 */

import { useCallback } from 'react';

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const KEY_PREFIX   = 'zkvote_proof_v2_';

// ─────────────────────────────────────────────────────────────────────────────
//  Hook
// ─────────────────────────────────────────────────────────────────────────────
export function useProofCache() {

  // ── Store a proof in cache ──────────────────────────────────────────────────
  /**
   * IMPROVED: Persist generated proof to localStorage.
   * @param {string|bigint} nullifier   — Primary nullifier (cache key)
   * @param {object}        proof       — SnarkJS proof object
   * @param {string[]}      publicSignals — SnarkJS public signals array
   * @param {number}        candidateIdx  — Chosen candidate index
   * @param {string}        merkleRoot    — Merkle root used in the proof
   */
  const store = useCallback((nullifier, proof, publicSignals, candidateIdx, merkleRoot) => {
    try {
      const key   = KEY_PREFIX + nullifier.toString();
      const entry = {
        proof,
        publicSignals,
        candidateIdx,
        merkleRoot:  merkleRoot.toString(),
        cachedAt:    Date.now(),
      };
      localStorage.setItem(key, JSON.stringify(entry));
    } catch (e) {
      // localStorage may be full or unavailable — silently continue
      console.warn('[ProofCache] Failed to store proof:', e.message);
    }
  }, []);

  // ── Retrieve a proof from cache ────────────────────────────────────────────
  /**
   * IMPROVED: Retrieve a cached proof if it exists and is not expired.
   * @param   {string|bigint} nullifier — Primary nullifier (cache key)
   * @returns {{ proof, publicSignals, candidateIdx, merkleRoot, cachedAt } | null}
   */
  const get = useCallback((nullifier) => {
    try {
      const key  = KEY_PREFIX + nullifier.toString();
      const raw  = localStorage.getItem(key);
      if (!raw) return null;

      const entry = JSON.parse(raw);

      // Check TTL
      if (Date.now() - entry.cachedAt > CACHE_TTL_MS) {
        localStorage.removeItem(key);
        return null;
      }

      return entry;
    } catch (e) {
      console.warn('[ProofCache] Failed to read proof:', e.message);
      return null;
    }
  }, []);

  // ── Clear a specific proof ─────────────────────────────────────────────────
  /**
   * @param {string|bigint} nullifier — Nullifier of the proof to clear
   */
  const clear = useCallback((nullifier) => {
    try {
      localStorage.removeItem(KEY_PREFIX + nullifier.toString());
    } catch (e) {
      console.warn('[ProofCache] Failed to clear proof:', e.message);
    }
  }, []);

  // ── Clear all cached proofs ────────────────────────────────────────────────
  const clearAll = useCallback(() => {
    try {
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(KEY_PREFIX)) keysToRemove.push(k);
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch (e) {
      console.warn('[ProofCache] Failed to clear all proofs:', e.message);
    }
  }, []);

  // ── Check if a fresh cached proof exists ──────────────────────────────────
  /**
   * @param {string|bigint} nullifier — Nullifier to check
   * @returns {boolean} True if a non-expired proof is cached
   */
  const has = useCallback((nullifier) => {
    return get(nullifier) !== null;
  }, [get]);

  // ── Get cache age in seconds ───────────────────────────────────────────────
  /**
   * @param {string|bigint} nullifier — Nullifier to check
   * @returns {number|null} Seconds since proof was cached, or null
   */
  const ageSeconds = useCallback((nullifier) => {
    const entry = get(nullifier);
    if (!entry) return null;
    return Math.floor((Date.now() - entry.cachedAt) / 1000);
  }, [get]);

  return { store, get, clear, clearAll, has, ageSeconds, TTL_MS: CACHE_TTL_MS };
}
