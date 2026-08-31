const { expect } = require("chai");

const {
  sanitizeChildOutput
} = require("../../scripts/run-robinhood-mainnet-fork-e2e");
const {
  computeForkHarnessHash
} = require("../../scripts/lib/robinhood-mainnet-fork-e2e");

describe("Robinhood mainnet fork launcher", function () {
  it("redacts RPC credentials, URLs, private keys, and raw signed transaction data", function () {
    const rpc = "https://example.quiknode.pro/private-endpoint/";
    const privateKey = `0x${"11".repeat(32)}`;
    const rawTransaction = `0x${"22".repeat(300)}`;
    const output = sanitizeChildOutput(
      `rpc=${rpc} key=${privateKey} raw=${rawTransaction}`,
      [rpc, privateKey]
    );

    expect(output).to.include("[redacted]");
    expect(output).to.include("[redacted-transaction-data]");
    expect(output).not.to.include("private-endpoint");
    expect(output).not.to.include(privateKey);
    expect(output).not.to.include(rawTransaction);
  });

  it("binds fork reports to the current three-file test harness", function () {
    const first = computeForkHarnessHash();
    expect(first).to.match(/^0x[0-9a-f]{64}$/);
    expect(computeForkHarnessHash()).to.equal(first);
  });
});
