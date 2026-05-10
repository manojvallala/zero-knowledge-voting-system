const fs = require('fs');
const path = require('path');

const contracts = [
  'SoulboundToken',
  'ZKVote'
];

contracts.forEach(name => {
  const artifactPath = path.join(__dirname, `../artifacts/contracts/${name}.sol/${name}.json`);
  const outputPath = path.join(__dirname, `../frontend/src/abis/${name}.json`);
  
  if (fs.existsSync(artifactPath)) {
    const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'));
    fs.writeFileSync(outputPath, JSON.stringify(artifact.abi, null, 2));
    console.log(`Updated ${name} ABI`);
  } else {
    console.error(`Artifact not found for ${name}`);
  }
});
