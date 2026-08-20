// Produces backend/services/testdata/quote_differential.json: real contract inputs and outputs
// for the three formulas the Go quote service re-implements. The Go differential test replays
// the same inputs through its own arithmetic and must match wei for wei.
//
// Run with: npx hardhat run scripts/gen-quote-differential-fixture.js
const { ethers, network } = require("hardhat");
const fs = require("fs");
const path = require("path");
const { deploySeedXProject } = require("../test/helpers/deploySeedXProject");
const { standardProductionCurve, standardProductionParamsHash } = require("./lib/curve");

const DAY = 86400;
const WAD = 10n ** 18n;
const U = (v) => ethers.parseUnits(String(v), 18);

async function build() {
  const [issuer, platform, buyer, whale, zeroCostHolder] = await ethers.getSigners();
  const USDT = await ethers.getContractFactory("MockUSDT");
  const usdt = await USDT.deploy();
  const pc = standardProductionCurve(WAD, WAD);
  const Chunked = await ethers.getContractFactory("ChunkedCurveTable");
  const curve = await Chunked.deploy(standardProductionParamsHash(ethers, pc.params), issuer.address);
  for (let s = 0; s < pc.supplies.length; s += 64) {
    const e = Math.min(s + 64, pc.supplies.length);
    await curve.appendPoints(pc.supplies.slice(s, e), pc.prices.slice(s, e));
  }
  await curve.finalize();
  const Adapter = await ethers.getContractFactory("MockGraduationAdapter");
  const adapter = await Adapter.deploy();
  const { project } = await deploySeedXProject();
  await project.initialize({
    issuer: issuer.address, platformPayout: platform.address,
    stableToken: await usdt.getAddress(), curveTable: await curve.getAddress(),
    graduationAdapter: await adapter.getAddress(), altToken: ethers.ZeroAddress,
    tokenName: "Diff", tokenSymbol: "DIFF", nodeCount: 150, nodePrice: U(200),
    fOpen: pc.prices[0], nodeSaleDuration: 7 * DAY, maxNodesPerAddress: 3,
    nodeVestingCliffDuration: 30 * DAY, nodeVestingTotalDuration: 365 * DAY,
    governanceVotingPeriod: 7 * DAY, governanceTimelock: DAY,
    graduationMinTradingDuration: 180 * DAY, graduationNotice: 7 * DAY,
    graduationVolumeWindow: 30 * DAY, altTokenPerNode: 0,
    buyFeeRate: 30000, sellFeeRate: 30000, profitTaxRate: 200000, minSingleBuy: U(1),
    feeFloorBps: 5000, feeNodeBps: 3000, feeIssuerBps: 1000, feePlatformBps: 1000,
    taxFloorBps: 5000, taxNodeBps: 3000, taxIssuerBps: 1000, taxPlatformBps: 1000,
    curveParamsHash: standardProductionParamsHash(ethers, pc.params)
  });
  for (let i = 0; i < 50; i++) {
    const w = ethers.Wallet.createRandom().connect(ethers.provider);
    await network.provider.send("hardhat_setBalance", [w.address, "0x1000000000000000000"]);
    await usdt.mint(w.address, U(1000));
    await usdt.connect(w).approve(await project.getAddress(), ethers.MaxUint256);
    await project.connect(w).subscribeNode(3);
  }
  for (const a of [buyer, whale, zeroCostHolder]) {
    await usdt.mint(a.address, U(50000000));
    await usdt.connect(a).approve(await project.getAddress(), ethers.MaxUint256);
  }
  return { project, usdt, curve, buyer, whale, zeroCostHolder };
}

const s = (v) => v.toString();

async function snapshot(project) {
  const [supply, floor, pool, debt, reserve, pledged, allocBps, thresholdBps, buyFee, sellFee, tax,
    feeFloorBps, feeNodeBps, feeIssuerBps, supplyNode] = await Promise.all([
    project.totalSupply(), project.floorPrice(), project.floorPool(), project.totalPledgeDebt(),
    project.reserveCash(), project.supplyPledged(), project.floorAllocationBps(),
    project.ratchetThresholdBps(), project.buyFeeRate(), project.sellFeeRate(),
    project.profitTaxRate(), project.feeFloorBps(), project.feeNodeBps(), project.feeIssuerBps(),
    project.supplyNode()
  ]);
  return {
    totalSupply: s(supply), floorPrice: s(floor), floorPool: s(pool), totalPledgeDebt: s(debt),
    reserveCash: s(reserve), supplyPledged: s(pledged), floorAllocationBps: s(allocBps),
    ratchetThresholdBps: s(thresholdBps), buyFeeRate: s(buyFee), sellFeeRate: s(sellFee),
    profitTaxRate: s(tax), feeFloorBps: s(feeFloorBps), feeNodeBps: s(feeNodeBps),
    feeIssuerBps: s(feeIssuerBps), supplyNode: s(supplyNode)
  };
}

async function main() {
  const { project, usdt, curve, buyer, whale, zeroCostHolder } = await build();
  const cases = { floorAllocation: [], sell: [], ratchet: [] };

  const recordRatchet = async (label) => {
    const st = await snapshot(project);
    cases.ratchet.push({ label, state: st, floorPriceAfter: s(await project.floorPrice()) });
  };

  // 1) 买入路径：地板分配（平坦段取保护项、抬价后取 θ）与棘轮候选
  for (const [label, cash] of [["flat-guard", U(10000)], ["mid", U(200000)], ["theta", U(800000)]]) {
    const before = await snapshot(project);
    const poolBefore = await project.floorPool();
    const supplyBefore = await project.totalSupply();
    const receipt = await (await project.connect(buyer).buy(cash, 0)).wait();
    const tokenOut = (await project.totalSupply()) - supplyBefore;
    const fee = (BigInt(before.buyFeeRate) * cash + 999999n) / 1000000n;
    cases.floorAllocation.push({
      label, state: before, cashIn: s(cash), net: s(cash - fee), tokenOut: s(tokenOut),
      floorPoolDelta: s((await project.floorPool()) - poolBefore),
      feeStable: s(fee), pledgeRelease: "0"
    });
    await recordRatchet(`after-buy-${label}`);
    void receipt;
  }

  // 2) 质押买入：θ 基数为 curveCost，并产生质押债权
  {
    const before = await snapshot(project);
    const c = (await project.balanceOf(buyer.address)) / 4n;
    const poolBefore = await project.floorPool();
    const curveCost = await curve.buyCost(await project.totalSupply(), c * 2n, await project.floorPrice());
    await project.connect(buyer).pledgeBuy(c, c * 2n, ethers.MaxUint256);
    cases.floorAllocation.push({
      label: "pledge-buy", state: before, cashIn: s(curveCost), net: s(curveCost),
      tokenOut: s(c * 2n), floorPoolDelta: s((await project.floorPool()) - poolBefore),
      feeStable: s((BigInt(before.buyFeeRate) * curveCost + 999999n) / 1000000n),
      // pledgeBuy releases F * pledgeToken from the pool and records an equal receivable, so the
      // observed delta is (alloc + fee shares) minus this release.
      pledgeRelease: s(c * BigInt(before.floorPrice) / WAD)
    });
    await recordRatchet("after-pledge-buy");
  }

  // 3) 卖出：纯付费成本 / 混合成本 / 纯零成本 / 全额退出
  await project.connect(whale).buy(U(300000), 0);
  const transferAmount = (await project.balanceOf(whale.address)) / 3n;
  await project.connect(whale).transfer(zeroCostHolder.address, transferAmount);

  const sellCases = [
    ["paid-partial", whale, () => project.balanceOf(whale.address).then((b) => b / 4n)],
    ["zero-cost-only", zeroCostHolder, () => project.zeroCostBalance(zeroCostHolder.address).then((z) => z / 2n)]
  ];
  for (const [label, signer, amountFn] of sellCases) {
    const st = await snapshot(project);
    const [balance, costBasis, zeroCost] = await Promise.all([
      project.balanceOf(signer.address), project.costBasis(signer.address),
      project.zeroCostBalance(signer.address)
    ]);
    const tokenIn = await amountFn();
    if (tokenIn === 0n) continue;
    const gross = await curve.sellReturn(await project.totalSupply(), tokenIn, await project.floorPrice());
    const receipt = await (await project.connect(signer).sell(tokenIn, 0)).wait();
    let out = null;
    for (const log of receipt.logs) {
      try {
        const parsed = project.interface.parseLog(log);
        if (parsed?.name === "Sell") out = parsed;
      } catch { /* not a project event */ }
    }
    cases.sell.push({
      label, state: st, tokenIn: s(tokenIn), gross: s(gross),
      userBalance: s(balance), userCostBasis: s(costBasis), userZeroCost: s(zeroCost),
      fee: s(out.args.fee), tax: s(out.args.profitTax), cashOut: s(out.args.cashOut)
    });
  }

  // 混合成本：先买入建立付费成本，再接收零成本，然后全额卖出
  {
    await project.connect(zeroCostHolder).buy(U(50000), 0);
    const st = await snapshot(project);
    const [balance, costBasis, zeroCost] = await Promise.all([
      project.balanceOf(zeroCostHolder.address), project.costBasis(zeroCostHolder.address),
      project.zeroCostBalance(zeroCostHolder.address)
    ]);
    const tokenIn = balance;
    const gross = await curve.sellReturn(await project.totalSupply(), tokenIn, await project.floorPrice());
    const receipt = await (await project.connect(zeroCostHolder).sell(tokenIn, 0)).wait();
    let out = null;
    for (const log of receipt.logs) {
      try {
        const parsed = project.interface.parseLog(log);
        if (parsed?.name === "Sell") out = parsed;
      } catch { /* not a project event */ }
    }
    cases.sell.push({
      label: "mixed-full-exit", state: st, tokenIn: s(tokenIn), gross: s(gross),
      userBalance: s(balance), userCostBasis: s(costBasis), userZeroCost: s(zeroCost),
      fee: s(out.args.fee), tax: s(out.args.profitTax), cashOut: s(out.args.cashOut)
    });
  }

  const outPath = path.join(__dirname, "..", "backend", "services", "testdata", "quote_differential.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(cases, null, 2) + "\n");
  console.log(`wrote ${outPath}`);
  console.log(`  floorAllocation ${cases.floorAllocation.length}  sell ${cases.sell.length}  ratchet ${cases.ratchet.length}`);
}

main().catch((error) => { console.error(error); process.exit(1); });
