const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const ABI_EXPORTS = Object.freeze([
  ["platform/SeedXPlatform.sol", "SeedXPlatform"],
  ["project/SeedXProject.sol", "SeedXProject"],
  ["libraries/SeedXProjectRules.sol", "SeedXProjectRules"],
  ["platform/PlatformMultisig.sol", "PlatformMultisig"],
  ["curve/ChunkedCurveTable.sol", "ChunkedCurveTable"],
  ["curve/CurveTableRegistry.sol", "CurveTableRegistry"],
  ["adapters/UniswapV4GraduationAdapter.sol", "UniswapV4GraduationAdapter"],
  ["adapters/SeedXUniswapV4Hook.sol", "SeedXUniswapV4Hook"],
  ["mocks/MockSixDecimalToken.sol", "MockSixDecimalToken"]
]);

function exportSepoliaAbis(outputDirectory = path.join(ROOT, "abi")) {
  fs.mkdirSync(outputDirectory, { recursive: true });
  const written = [];
  for (const [contractPath, name] of ABI_EXPORTS) {
    const artifactPath = path.join(
      ROOT,
      "artifacts",
      "contracts",
      contractPath,
      `${name}.json`
    );
    if (!fs.existsSync(artifactPath)) {
      throw new Error(`Missing compiled artifact for ${name}: ${artifactPath}`);
    }
    const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
    if (!Array.isArray(artifact.abi)) {
      throw new Error(`Artifact ABI is invalid for ${name}: ${artifactPath}`);
    }
    const target = path.join(outputDirectory, `${name}.json`);
    fs.writeFileSync(target, `${JSON.stringify(artifact.abi, null, 2)}\n`);
    written.push(target);
  }
  return written;
}

module.exports = { ABI_EXPORTS, exportSepoliaAbis };

if (require.main === module) {
  for (const file of exportSepoliaAbis()) {
    console.log(path.relative(ROOT, file));
  }
}
