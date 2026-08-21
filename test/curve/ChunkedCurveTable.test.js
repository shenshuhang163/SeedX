const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const {
  standardProductionCurve,
  standardProductionParamsHash
} = require("../../scripts/lib/curve");

const WAD = 10n ** 18n;
const POINT_COUNT = 513;
const CHUNK_SIZE = 64;
const EIP_7825_TRANSACTION_GAS_CAP = 16_777_216n;

function divideRoundUp(numerator, denominator) {
  return numerator === 0n ? 0n : (numerator - 1n) / denominator + 1n;
}

// Cost of buying `tokenAmount` beyond x3, along the main segment extrapolated from the
// curve's own last two points. Derived rather than hardcoded so it follows the design chain.
function productionTailCost(tokenAmount, curve) {
  const supplies = curve.supplies;
  const prices = curve.prices;
  const last = supplies.length - 1;
  const sRef = supplies[last];
  const startPrice = prices[last];
  const width = sRef - supplies[last - 1];
  const rise = prices[last] - prices[last - 1];
  const endPrice = startPrice + rise * tokenAmount / width;
  return divideRoundUp((startPrice + endPrice) * tokenAmount, 2n * WAD);
}

function tokens(value) {
  return ethers.parseUnits(value, 18);
}

function price(value) {
  return ethers.parseUnits(value, 18);
}

async function appendInChunks(table, supplies, prices, signer) {
  const connected = signer ? table.connect(signer) : table;
  for (let start = 0; start < supplies.length; start += CHUNK_SIZE) {
    await connected.appendPoints(
      supplies.slice(start, start + CHUNK_SIZE),
      prices.slice(start, start + CHUNK_SIZE)
    );
  }
}

async function deployChunkedTable(supplies, prices, options = {}) {
  const [defaultOwner] = await ethers.getSigners();
  const owner = options.owner ?? defaultOwner;
  const paramsHash = options.paramsHash ?? ethers.id("chunked-curve-test");
  const Chunked = await ethers.getContractFactory("ChunkedCurveTable");
  const table = await Chunked.deploy(paramsHash, owner.address);
  await appendInChunks(table, supplies, prices, owner);
  if (options.finalize !== false) await table.connect(owner).finalize();
  return { table, owner, paramsHash };
}

function parityCurve() {
  const supplies = [0n, 256n * WAD, 512n * WAD];
  const prices = [WAD, WAD, 257n * WAD];
  for (let i = 3; i < POINT_COUNT; i++) {
    const supply = BigInt(i - 1) * 512n * WAD;
    supplies.push(supply);
    prices.push((supply / WAD - 255n) * WAD);
  }
  return { supplies, prices };
}

function flatBoundaryCurve() {
  return {
    supplies: Array.from({ length: POINT_COUNT }, (_, index) => BigInt(index)),
    prices: Array.from({ length: POINT_COUNT }, () => WAD)
  };
}

function lowPriceTailCurve() {
  return {
    supplies: Array.from({ length: POINT_COUNT }, (_, index) => BigInt(index) * WAD),
    prices: Array.from({ length: POINT_COUNT }, () => 1n)
  };
}

function productionCurve() {
  return standardProductionCurve(WAD, WAD);
}

async function deployParityFixture() {
  const curve = parityCurve();
  const { table } = await deployChunkedTable(curve.supplies, curve.prices, {
    paramsHash: ethers.id("chunked-parity")
  });
  const CurveTable = await ethers.getContractFactory("CurveTable");
  const reference = await CurveTable.deploy(
    ethers.id("curve-table-parity"),
    curve.supplies.slice(0, 3),
    curve.prices.slice(0, 3),
    false
  );
  return { table, reference, curve };
}

async function deployFlatBoundaryFixture() {
  const curve = flatBoundaryCurve();
  const { table } = await deployChunkedTable(curve.supplies, curve.prices, {
    paramsHash: ethers.id("chunked-flat-boundary")
  });
  return { table };
}

async function deployLowPriceTailFixture() {
  const curve = lowPriceTailCurve();
  const { table } = await deployChunkedTable(curve.supplies, curve.prices, {
    paramsHash: ethers.id("chunked-low-price-tail")
  });
  return { table, curve };
}

async function deployProductionFixture() {
  const curve = productionCurve();
  const { table } = await deployChunkedTable(curve.supplies, curve.prices, {
    paramsHash: standardProductionParamsHash(ethers, curve.params)
  });
  return { table, curve };
}

async function deploySixDecimalProductionFixture() {
  const curve = standardProductionCurve(WAD, 10n ** 6n);
  const { table } = await deployChunkedTable(curve.supplies, curve.prices, {
    paramsHash: standardProductionParamsHash(ethers, curve.params)
  });
  return { table, curve };
}

async function expectMaximalInverse(table, currentSupply, cashAmount, floorPrice) {
  const tokenOut = await table.tokensForCash(currentSupply, cashAmount, floorPrice);
  if (tokenOut > 0n) {
    expect(await table.buyCost(currentSupply, tokenOut, floorPrice)).to.be.lte(cashAmount);
  }
  if (tokenOut < ethers.MaxUint256 - currentSupply) {
    expect(await table.buyCost(currentSupply, tokenOut + 1n, floorPrice)).to.be.gt(cashAmount);
  }
  return tokenOut;
}

describe("ChunkedCurveTable", function () {
  const stressIt = process.env.SOLIDITY_COVERAGE ? it.skip : it;
  it("rejects zero parameter hashes and zero owners", async function () {
    const [owner] = await ethers.getSigners();
    const Chunked = await ethers.getContractFactory("ChunkedCurveTable");

    await expect(Chunked.deploy(ethers.ZeroHash, owner.address))
      .to.be.revertedWithCustomError(Chunked, "InvalidAmount");
    await expect(Chunked.deploy(ethers.id("valid"), ethers.ZeroAddress))
      .to.be.revertedWithCustomError(Chunked, "InvalidAmount");
  });

  it("enforces append ownership, chunk shape, and monotonicity across chunks", async function () {
    const [owner, outsider] = await ethers.getSigners();
    const Chunked = await ethers.getContractFactory("ChunkedCurveTable");
    const table = await Chunked.deploy(ethers.id("append-validation"), owner.address);

    await expect(table.connect(outsider).appendPoints([0], [WAD]))
      .to.be.revertedWithCustomError(table, "Unauthorized");
    await expect(table.appendPoints([], []))
      .to.be.revertedWithCustomError(table, "InvalidPointCount");
    await expect(table.appendPoints([0], []))
      .to.be.revertedWithCustomError(table, "InvalidPointCount");
    await expect(table.appendPoints([1, 2], [WAD, WAD]))
      .to.be.revertedWithCustomError(table, "NonIncreasingSupply");
    await expect(table.appendPoints([0, 2, 1], [WAD, WAD, WAD]))
      .to.be.revertedWithCustomError(table, "NonIncreasingSupply");
    await expect(table.appendPoints([0, 1, 2], [WAD, 2n * WAD, WAD]))
      .to.be.revertedWithCustomError(table, "DecreasingPrice");

    await table.appendPoints([0, 10], [WAD, 2n * WAD]);
    await expect(table.appendPoints([10, 20], [2n * WAD, 3n * WAD]))
      .to.be.revertedWithCustomError(table, "NonIncreasingSupply");
    await expect(table.appendPoints([20], [WAD]))
      .to.be.revertedWithCustomError(table, "DecreasingPrice");
    await expect(table.connect(outsider).finalize())
      .to.be.revertedWithCustomError(table, "Unauthorized");
  });

  it("rejects price and trading reads before finalization and short finalization", async function () {
    const Chunked = await ethers.getContractFactory("ChunkedCurveTable");
    const [owner] = await ethers.getSigners();
    const table = await Chunked.deploy(ethers.id("not-finalized"), owner.address);
    await table.appendPoints([0, WAD], [WAD, WAD]);

    expect(await table.pointCount()).to.equal(2n);
    expect(await table.pointAt(1)).to.deep.equal([WAD, WAD]);
    await expect(table.rawPriceAtSupply(0)).to.be.revertedWithCustomError(table, "NotFinalized");
    await expect(table.effectivePriceAtSupply(0, WAD)).to.be.revertedWithCustomError(table, "NotFinalized");
    await expect(table.effectiveAreaBetween(0, 1, WAD)).to.be.revertedWithCustomError(table, "NotFinalized");
    await expect(table.buyCost(0, 1, WAD)).to.be.revertedWithCustomError(table, "NotFinalized");
    await expect(table.sellReturn(1, 1, WAD)).to.be.revertedWithCustomError(table, "NotFinalized");
    await expect(table.tokensForCash(0, 1, WAD)).to.be.revertedWithCustomError(table, "NotFinalized");
    await expect(table.finalize()).to.be.revertedWithCustomError(table, "InvalidPointCount");
  });

  it("commits all 513 points and becomes permanently immutable", async function () {
    const { table, curve } = await loadFixture(deployParityFixture);
    const expectedHash = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256[]", "uint256[]"],
      [curve.supplies, curve.prices]
    ));

    expect(await table.pointCount()).to.equal(513n);
    expect(await table.pointsHash()).to.equal(expectedHash);
    expect(await table.pointAt(0)).to.deep.equal([curve.supplies[0], curve.prices[0]]);
    expect(await table.pointAt(256)).to.deep.equal([curve.supplies[256], curve.prices[256]]);
    expect(await table.pointAt(512)).to.deep.equal([curve.supplies[512], curve.prices[512]]);
    await expect(table.appendPoints([513n * WAD], [258n * WAD]))
      .to.be.revertedWithCustomError(table, "Finalized");
    await expect(table.finalize()).to.be.revertedWithCustomError(table, "Finalized");
  });

  it("derives exact round-half-up floor allocation 3482 bps at 6 and 18 decimals", async function () {
    const Rules = await ethers.getContractFactory("SeedXProjectRules");
    const rules = await Rules.deploy();
    const eighteenDecimal = await loadFixture(deployProductionFixture);
    const sixDecimal = await loadFixture(deploySixDecimalProductionFixture);

    expect(await rules.deriveFloorAllocationBps(await eighteenDecimal.table.getAddress())).to.equal(3_482n);
    expect(await rules.deriveFloorAllocationBps(await sixDecimal.table.getAddress())).to.equal(3_482n);
  });

  it("matches CurveTable prices and floor-protected areas at boundaries and extrapolation", async function () {
    const { table, reference } = await loadFixture(deployParityFixture);
    const supplies = [0n, 255n * WAD, 256n * WAD, 257n * WAD, 511n * WAD, 512n * WAD, 600n * WAD];
    for (const supply of supplies) {
      expect(await table.rawPriceAtSupply(supply)).to.equal(await reference.rawPriceAtSupply(supply));
    }

    const effectivePriceCases = [
      [250n * WAD, 10n * WAD],
      [270n * WAD, 10n * WAD],
      [600n * WAD, 400n * WAD]
    ];
    for (const [supply, floor] of effectivePriceCases) {
      expect(await table.effectivePriceAtSupply(supply, floor))
        .to.equal(await reference.effectivePriceAtSupply(supply, floor));
    }

    const areaCases = [
      [10n * WAD, 20n * WAD, 2n * WAD],
      [250n * WAD, 270n * WAD, 10n * WAD],
      [500n * WAD, 600n * WAD, 0n]
    ];
    for (const [fromSupply, toSupply, floor] of areaCases) {
      expect(await table.effectiveAreaBetween(fromSupply, toSupply, floor))
        .to.equal(await reference.effectiveAreaBetween(fromSupply, toSupply, floor));
    }
  });

  it("matches CurveTable buy, sell, and inverse outputs across and beyond segments", async function () {
    const { table, reference } = await loadFixture(deployParityFixture);
    const cases = [
      [10n * WAD, 5n * WAD, 2n * WAD],
      [250n * WAD, 20n * WAD, 10n * WAD],
      [500n * WAD, 100n * WAD, 0n]
    ];

    for (const [currentSupply, amount, floor] of cases) {
      const chunkedCost = await table.buyCost(currentSupply, amount, floor);
      const referenceCost = await reference.buyCost(currentSupply, amount, floor);
      expect(chunkedCost).to.equal(referenceCost);
      expect(await table.sellReturn(currentSupply + amount, amount, floor))
        .to.equal(await reference.sellReturn(currentSupply + amount, amount, floor));
      expect(await table.tokensForCash(currentSupply, chunkedCost, floor))
        .to.equal(await reference.tokensForCash(currentSupply, referenceCost, floor));
    }
  });

  it("handles one wei at the largest non-overflowing flat-curve boundary", async function () {
    const { table } = await loadFixture(deployFlatBoundaryFixture);
    const max = ethers.MaxUint256;

    expect(await table.rawPriceAtSupply(max)).to.equal(WAD);
    expect(await table.effectiveAreaBetween(max - 1n, max, WAD)).to.equal(1n);
    expect(await table.buyCost(0, 1, WAD)).to.equal(1n);
    expect(await table.buyCost(max - 1n, 1, WAD)).to.equal(1n);
    expect(await table.sellReturn(max, 1, WAD)).to.equal(1n);
    expect(await table.tokensForCash(max - 1n, 1, WAD)).to.equal(1n);
  });

  it("saturates the tail bound without overflowing full-precision mulDiv", async function () {
    const { table, curve } = await loadFixture(deployLowPriceTailFixture);
    const currentSupply = curve.supplies[curve.supplies.length - 1];
    const expected = ethers.MaxUint256 - currentSupply;

    expect(await table.tokensForCash(currentSupply, ethers.MaxUint256, 0)).to.equal(expected);
    expect(await table.tokensForCash(0n, ethers.MaxUint256, 0)).to.equal(ethers.MaxUint256);
    expect(await table.tokensForCash(ethers.MaxUint256, ethers.MaxUint256, 0)).to.equal(0n);
    expect(await table.tokensForCash.estimateGas(currentSupply, ethers.MaxUint256, 0))
      .to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    expect(await table.tokensForCash.estimateGas(0n, ethers.MaxUint256, 0))
      .to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
  });

  it("returns the exact maximal production-tail output for MaxUint cash at 6 and 18 decimals", async function () {
    const cases = [
      [
        10n ** 6n,
        127_764_367_572_386_550_196_897_818_120_572_356_987_471_517_725_923_562_363_813n
      ],
      [
        10n ** 18n,
        127_758_965_317_933_160_785_970_728_144_943_206_863_207_923_104_122_967n
      ]
    ];

    for (const [stableUnit, expectedOut] of cases) {
      const curve = standardProductionCurve(WAD, stableUnit);
      const { table } = await deployChunkedTable(curve.supplies, curve.prices, {
        paramsHash: standardProductionParamsHash(ethers, curve.params)
      });
      const { sRef, fOpen } = curve.params;

      expect(await table.tokensForCash(sRef, ethers.MaxUint256, fOpen)).to.equal(expectedOut);
      expect(await table.buyCost(sRef, expectedOut, fOpen))
        .to.equal(productionTailCost(expectedOut, curve));
      expect(productionTailCost(expectedOut, curve)).to.be.lte(ethers.MaxUint256);
      expect(productionTailCost(expectedOut + 1n, curve)).to.be.gt(ethers.MaxUint256);
      expect(await table.tokensForCash.estimateGas(sRef, ethers.MaxUint256, fOpen))
        .to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    }
  });

  stressIt("preserves inverse maximality and prevents round-trip profit for deterministic samples", async function () {
    const { table } = await loadFixture(deployParityFixture);
    let seed = 0x5eedc0den;

    for (let i = 0; i < 24; i++) {
      seed = (seed * 1_103_515_245n + 12_345n) % (1n << 31n);
      const supply = (seed % 701n) * WAD;
      seed = (seed * 1_103_515_245n + 12_345n) % (1n << 31n);
      const amount = ((seed % 25n) + 1n) * WAD;
      const floor = i % 2 === 0 ? WAD : 10n * WAD;
      const cost = await table.buyCost(supply, amount, floor);
      const inverse = await table.tokensForCash(supply, cost, floor);

      expect(inverse).to.be.gte(amount);
      expect(await table.buyCost(supply, inverse, floor)).to.be.lte(cost);
      expect(await table.buyCost(supply, inverse + 1n, floor)).to.be.gt(cost);
      expect(await table.sellReturn(supply + amount, amount, floor)).to.be.lte(cost);
    }
  });

  stressIt("keeps successful production-curve buy, sell, and inverse calls below gas ceilings", async function () {
    const { table, curve } = await loadFixture(deployProductionFixture);
    expect(curve.supplies).to.have.length(POINT_COUNT);

    const currentSupply = tokens("39900000");
    const amount = tokens("300000");
    const floor = price("0.001");
    const cost = await table.buyCost(currentSupply, amount, floor);
    const inverse = await table.tokensForCash(currentSupply, cost, floor);

    expect(inverse).to.be.gte(amount);
    expect(await table.sellReturn(currentSupply + amount, amount, floor)).to.be.lte(cost);

    const buyGas = await table.buyCost.estimateGas(currentSupply, amount, floor);
    const sellGas = await table.sellReturn.estimateGas(currentSupply + amount, amount, floor);
    const inverseGas = await table.tokensForCash.estimateGas(currentSupply, cost, floor);
    expect(buyGas).to.be.lt(1_500_000n);
    expect(sellGas).to.be.lt(1_500_000n);
    expect(inverseGas).to.be.lt(8_000_000n);
  });

  stressIt("prices the post-1000-stable fork pledge span and reverse sell below the transaction gas cap", async function () {
    const { table } = await loadFixture(deploySixDecimalProductionFixture);
    const currentSupply = 30_977_137_168_401_356_566_483_452n;
    const tokenAmount = 46_465_705_752_602_034_849_725_178n;
    const floor = 1_000n;

    const cost = await table.buyCost(currentSupply, tokenAmount, floor);
    const sellReturn = await table.sellReturn(currentSupply + tokenAmount, tokenAmount, floor);
    expect(cost).to.equal(69_151_352_165n);
    expect(sellReturn).to.equal(69_151_351_686n);
    expect(sellReturn).to.be.lte(cost);
    expect(await table.buyCost.estimateGas(currentSupply, tokenAmount, floor))
      .to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
    expect(await table.sellReturn.estimateGas(currentSupply + tokenAmount, tokenAmount, floor))
      .to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
  });

  stressIt("reproduces the Sepolia 1000-stable inverse below the transaction gas cap", async function () {
    const { table } = await loadFixture(deploySixDecimalProductionFixture);
    const currentSupply = 30_489_374_838_484_546_360_917_247n;
    const netCash = 980_000_000n;
    const floor = 1_000n;

    const tokenOut = await expectMaximalInverse(table, currentSupply, netCash, floor);
    expect(tokenOut).to.equal(974_823_350_460_869_334_139_640n);

    const inverseGas = await table.tokensForCash.estimateGas(currentSupply, netCash, floor);
    expect(inverseGas).to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
  });

  stressIt("bounds inverse gas across all 510 shoulder intervals and into the linear tail", async function () {
    const { table, curve } = await loadFixture(deploySixDecimalProductionFixture);
    const { x1, x2, sRef, fOpen } = curve.params;

    const shoulderCash = await table.buyCost(x1, x2 - x1, fOpen);
    const shoulderOut = await expectMaximalInverse(table, x1, shoulderCash, fOpen);
    expect(shoulderOut).to.be.gte(x2 - x1);
    expect(await table.tokensForCash.estimateGas(x1, shoulderCash, fOpen))
      .to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);

    const maxConfiguredCash = 100_000n * 10n ** 6n;
    const fullRangeOut = await expectMaximalInverse(table, 0n, maxConfiguredCash, fOpen);
    expect(fullRangeOut).to.be.gt(x2);
    expect(await table.tokensForCash.estimateGas(0n, maxConfiguredCash, fOpen))
      .to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);

    const tailOut = await expectMaximalInverse(table, sRef, maxConfiguredCash, fOpen);
    expect(tailOut).to.be.gt(0n);
    expect(await table.tokensForCash.estimateGas(sRef, maxConfiguredCash, fOpen))
      .to.be.lt(EIP_7825_TRANSACTION_GAS_CAP);
  });
});
