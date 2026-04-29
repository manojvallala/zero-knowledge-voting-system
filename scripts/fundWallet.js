const hre = require("hardhat");

async function main() {
  const [sender] = await hre.ethers.getSigners();
  const target = "0xfD1377c068b0cAb27b709497F3B7f8306028C7CA";

  console.log("Sender:", sender.address);
  console.log("Sending 5 ETH to:", target);

  const tx = await sender.sendTransaction({
    to: target,
    value: hre.ethers.parseEther("5.0"),
  });
  await tx.wait();

  const balance = await hre.ethers.provider.getBalance(target);
  console.log("✅ Sent! New balance:", hre.ethers.formatEther(balance), "ETH");
  console.log("Tx hash:", tx.hash);
}

main().catch(console.error);
