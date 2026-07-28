const { ethers } = require("ethers");

const HOOK_FLAGS = 0x2200n;
const ALL_HOOK_MASK = 0x3fffn;

function mineHookSalt(adapterAddress, hookInitCode) {
  const initCodeHash = ethers.keccak256(hookInitCode);
  for (let value = 0n; ; value++) {
    const salt = ethers.zeroPadValue(ethers.toBeHex(value), 32);
    const hookAddress = ethers.getCreate2Address(adapterAddress, salt, initCodeHash);
    if ((BigInt(hookAddress) & ALL_HOOK_MASK) === HOOK_FLAGS) {
      return { salt, hookAddress };
    }
  }
}

module.exports = { mineHookSalt, HOOK_FLAGS, ALL_HOOK_MASK };
