/**
 * coordinatePtau.js — ZKVote v2 Powers of Tau Coordinator
 * IMPROVED: Uses a more reliable mirror URL for the universal ptau file
 *           and handles cross-platform download/verification.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

// Mirror URL (Hermez S3 sometimes returns 403 in certain regions/environments)
const PTAU_URL = "https://storage.googleapis.com/zkevm/ptau/powersOfTau28_hez_final_16.ptau";
const BUILD_DIR = path.join(__dirname, "../build");
const PTAU_FILE = path.join(BUILD_DIR, "pot16_final.ptau");
const VERIFIED_MARKER = path.join(BUILD_DIR, ".ptau_verified");

async function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https.get(url, (response) => {
      if (response.statusCode === 301 || response.statusCode === 302) {
        // Handle redirect
        downloadFile(response.headers.location, dest).then(resolve).catch(reject);
        return;
      }
      if (response.statusCode !== 200) {
        reject(new Error(`Failed to get '${url}' (${response.statusCode})`));
        return;
      }
      response.pipe(file);
      file.on('finish', () => {
        file.close();
        resolve();
      });
    }).on('error', (err) => {
      fs.unlink(dest, () => reject(err));
    });
  });
}

async function main() {
  if (!fs.existsSync(BUILD_DIR)) {
    fs.mkdirSync(BUILD_DIR, { recursive: true });
  }

  if (fs.existsSync(VERIFIED_MARKER) && fs.existsSync(PTAU_FILE)) {
    console.log("✓ ptau file already verified (found success marker).");
    return;
  }

  if (fs.existsSync(PTAU_FILE)) {
    console.log("Checking existing ptau file integrity with snarkjs (one-time check)...");
    try {
      const { execSync } = require('child_process');
      execSync(`npx snarkjs powersoftau verify ${PTAU_FILE}`, { stdio: 'ignore' });
      fs.writeFileSync(VERIFIED_MARKER, Date.now().toString());
      console.log("✓ ptau file verified.");
      return;
    } catch (e) {
      console.log("⚠ ptau file invalid or corrupted, re-downloading...");
      if (fs.existsSync(VERIFIED_MARKER)) fs.unlinkSync(VERIFIED_MARKER);
    }
  }

  console.log(`Downloading Powers of Tau (pot16) from mirror...`);
  console.log(`URL: ${PTAU_URL}`);
  
  try {
    await downloadFile(PTAU_URL, PTAU_FILE);
    console.log("Download complete. Verifying with snarkjs (this may take a moment)...");
    
    try {
      const { execSync } = require('child_process');
      execSync(`npx snarkjs powersoftau verify ${PTAU_FILE}`, { stdio: 'inherit' });
      fs.writeFileSync(VERIFIED_MARKER, Date.now().toString());
      console.log("✓ ptau file verified by snarkjs.");
    } catch (e) {
      console.log("❌ snarkjs verification failed! The file might be corrupted.");
      process.exit(1);
    }
  } catch (err) {
    console.error("Error during setup:", err.message);
    console.log("\nTIP: If the download keeps failing, you can manually download:");
    console.log(`${PTAU_URL}`);
    console.log(`And save it as: ${PTAU_FILE}`);
    process.exit(1);
  }
}

main();
