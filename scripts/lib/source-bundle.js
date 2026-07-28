const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const ROOT_FILES = [".npmrc", ".nvmrc", "hardhat.config.js", "package.json", "package-lock.json"];

function filesUnder(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(full) : [full];
  });
}

function sourceBundleFiles(root) {
  return [
    ...filesUnder(path.join(root, "contracts")),
    ...ROOT_FILES.map((file) => path.join(root, file))
  ].sort((a, b) => path.relative(root, a).localeCompare(path.relative(root, b), "en"));
}

function computeSourceBundleHash(root) {
  const hash = crypto.createHash("sha256");
  for (const file of sourceBundleFiles(root)) {
    const relative = path.relative(root, file).replaceAll(path.sep, "/");
    const content = fs.readFileSync(file);
    hash.update(`${relative.length}:${relative}:${content.length}:`);
    hash.update(content);
  }
  return `0x${hash.digest("hex")}`;
}

module.exports = { computeSourceBundleHash, sourceBundleFiles };
