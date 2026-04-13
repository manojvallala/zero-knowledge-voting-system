import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const proofServicePort = process.env.PROOF_PORT || "3001";

export default defineConfig({
  plugins: [react()],

  resolve: {
    alias: {
      assert: "assert",
      buffer: "buffer",
      events: "events",
      path: "path-browserify",
      process: "process/browser",
      stream: "stream-browserify",
    },
  },

  optimizeDeps: {
    include: ["assert", "buffer", "circomlibjs", "ethers", "events", "process", "snarkjs"],
    esbuildOptions: {
      target: "esnext",
      define: {
        Buffer: "globalThis.Buffer",
        global: "globalThis",
        process: "globalThis.process",
      },
    },
  },

  build: {
    target: "esnext",
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks: {
          ethers: ["ethers"],
          react: ["react", "react-dom"],
          snark: ["circomlibjs", "snarkjs"],
        },
      },
    },
  },

  server: {
    port: 3000,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${proofServicePort}`,
        changeOrigin: true,
      },
      "/health": {
        target: `http://127.0.0.1:${proofServicePort}`,
        changeOrigin: true,
      },
    },
    headers: {
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Opener-Policy": "same-origin",
    },
  },
});
