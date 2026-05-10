const { buildVoterTree, rootToHex } = require("./merkleTree");

async function main() {
  const voters7 = [0n, 1n, 2n, 3n, 4n, 5n, 6n];
  const tree7 = await buildVoterTree(voters7);
  console.log("Root for 0-6 (7 voters):", rootToHex(tree7.root));
}

main();
