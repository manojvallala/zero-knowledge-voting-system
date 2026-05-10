const { spawn, execSync } = require("child_process");
const path = require("path");
const http = require("http");

/**
 * ZKVote All-in-One Launcher
 * This script starts the Hardhat node, deploys contracts, initializes voters,
 * and launches both the proof service and the frontend in a single terminal.
 */

async function isPortOpen(port) {
  return new Promise((resolve) => {
    const request = http.get(`http://localhost:${port}/`, (res) => {
      resolve(true);
    });
    request.on("error", () => resolve(false));
    request.end();
  });
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    console.log(`\n> Running: ${command} ${args.join(" ")}`);
    const proc = spawn(command, args, { 
      stdio: "inherit", 
      shell: true,
      ...options 
    });
    
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} failed with code ${code}`));
    });
  });
}

function startService(name, command, args, options = {}) {
  console.log(`\n🚀 Starting ${name}...`);
  const proc = spawn(command, args, { 
    stdio: "inherit", 
    shell: true,
    ...options 
  });
  
  proc.on("error", (err) => {
    console.error(`Failed to start ${name}:`, err);
  });
  
  return proc;
}

async function main() {
  try {
    console.log("==========================================");
    console.log("       ZKVOTE FULL SYSTEM LAUNCHER        ");
    console.log("==========================================\n");

    // 1. Start Hardhat Node in background
    const nodeProc = spawn("npx", ["hardhat", "node"], { stdio: "ignore", shell: true });
    console.log("⏳ Starting Hardhat Node...");
    
    // Wait for node to be ready (approx 5 seconds)
    await new Promise(r => setTimeout(r, 6000));
    console.log("✓ Local blockchain ready.");

    // 2. Run Setup Scripts
    console.log("\n📦 Setting up smart contracts and voters (v2 Upgradeable)...");
    await runCommand("npx", ["hardhat", "run", "scripts/deploy_v2.js", "--network", "localhost"]);
    await runCommand("npx", ["hardhat", "run", "scripts/issueVoters.js", "--network", "localhost"]);
    await runCommand("npx", ["hardhat", "run", "scripts/fundAllVoters.js", "--network", "localhost"]);
    
    console.log("\n✅ Blockchain setup complete.");

    // 3. Start Proof Service in background
    startService("Proof Service", "node", ["scripts/proofService.js"]);

    // 4. Start Frontend (this will be the primary process)
    console.log("\n🌐 Launching Frontend...");
    const frontendProc = spawn("npm", ["run", "dev"], { 
      cwd: path.join(__dirname, "../frontend"),
      stdio: "inherit", 
      shell: true 
    });

    // Handle termination
    const cleanup = () => {
      console.log("\n\n🛑 Shutting down ZKVote services...");
      nodeProc.kill();
      process.exit();
    };

    process.on("SIGINT", cleanup);
    process.on("SIGTERM", cleanup);

  } catch (err) {
    console.error("\n❌ Launch failed:", err.message);
    process.exit(1);
  }
}

main();
