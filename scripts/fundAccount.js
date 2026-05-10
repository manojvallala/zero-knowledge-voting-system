const hre = require("hardhat");

async function main() {
  const account = "0xfD1377c068b0cAb27b709497F3B7f8306028C7CA";
  const amount = "0x3635c9adc5dea00000"; // 1000 ETH in wei hex
  
  console.log(`Funding account ${account} with 1000 ETH...`);
  
  await hre.network.provider.send("hardhat_setBalance", [
    account,
    amount,
  ]);
  
  console.log("✅ Account funded!");
}

main().catch(err => { console.error(err); process.exit(1); });
