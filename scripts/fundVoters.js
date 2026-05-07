const hre = require("hardhat");

const TARGETS = [
  "0x0b7bA5570Bd94a540e140814ea3992042c0f1897",
  "0x912bC1e1DDD5835dED171eb2D3459B2e8f3d43C3",
  "0xfD1377c068b0cAb27b709497F3B7f8306028C7CA"
];

async function main() {
  const [sender] = await hre.ethers.getSigners();
  console.log("=== Funding Voters with Gas ===");
  console.log("Sender (Admin):", sender.address);
  console.log("Balance:", hre.ethers.formatEther(await hre.ethers.provider.getBalance(sender.address)), "ETH\n");

  for (const target of TARGETS) {
    process.stdout.write(`Sending 10 ETH to ${target}... `);
    const tx = await sender.sendTransaction({
      to: target,
      value: hre.ethers.parseEther("10.0"),
    });
    await tx.wait();
    console.log("✓ Done");
  }

  console.log("\n✅ All voters have been funded with gas.");
}

main().catch(console.error);
