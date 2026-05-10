const { buildVoterTree, rootToHex } = require("./merkleTree");

async function main() {
  const voters7 = [1n, 2n, 3n, 4n, 5n, 6n, 7n];
  const tree7 = await buildVoterTree(voters7);
  console.log("Root for 7 voters:", rootToHex(tree7.root));

  const voters8 = [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n];
  const tree8 = await buildVoterTree(voters8);
  console.log("Root for 8 voters:", rootToHex(tree8.root));
}

main();
