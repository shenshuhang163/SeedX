const { expect } = require("chai");
const { ethers } = require("hardhat");
const {
  CURVE_MODEL,
  DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE,
  DISTRIBUTION_POLICY,
  ECONOMIC_POLICY,
  FLOOR_ALLOCATION_BPS,
  PROGRESS_VERSION,
  RATCHET_LOCAL_TEST_EVIDENCE,
  RATCHET_THRESHOLD_BPS,
  SCALE_TIER_NAME,
  canonicalCurve,
  protocolVersionFor,
  validateDistributionPolicy,
  validateFlexibleSplit
} = require("../../scripts/lib/sepolia-v2");
const {
  buildIntegrationConfig
} = require("../../scripts/generate-sepolia-integration-config");
const { standardProductionCurve } = require("../../scripts/lib/curve");

describe("Sepolia V2 release scripts", function () {
  it("pins the exact canonical V2 curve commitments and anchors", function () {
    const curve = canonicalCurve(ethers);

    expect(CURVE_MODEL).to.equal("seedx-derived-endpoint-normalized-tanh-v2");
    expect(curve.supplies).to.have.length(513);
    expect(curve.paramsHash).to.equal(
      "0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a"
    );
    expect(curve.pointsHash).to.equal(
      "0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62"
    );
    expect(curve.anchors).to.deep.equal({
      x1: ethers.parseUnits("30000000", 18),
      priceAtX1: 1_000n,
      x2: 45_470_513_165_870_116_091_000_250n,
      priceAtX2: 1_389n,
      sRef: ethers.parseUnits("300000000", 18),
      priceAtSRef: 5_000n
    });
  });

  it("pins the new protocol/checkpoint namespace and fee invariants", function () {
    const sourceHash = `0x${"ab".repeat(32)}`;
    expect(protocolVersionFor(sourceHash)).to.equal("seedx_sepolia_20260822_abababab");
    expect(PROGRESS_VERSION).to.equal(8);
    expect(SCALE_TIER_NAME).to.equal("sepolia-uniswap-v4-production-v2");
    expect(FLOOR_ALLOCATION_BPS).to.equal(3_482);
    expect(RATCHET_THRESHOLD_BPS).to.equal(200);
    expect(ECONOMIC_POLICY).to.deep.include({
      buyFeeRate: 30_000,
      sellFeeRate: 50_000,
      profitTaxRate: 200_000,
      floorBps: 6_000,
      platformBps: 1_000,
      flexibleBps: 3_000
    });
    expect(validateFlexibleSplit(2_000, 1_000)).to.deep.equal({
      nodeBps: 2_000,
      issuerBps: 1_000
    });
    expect(() => validateFlexibleSplit(2_000, 999)).to.throw(
      "node + issuer must equal 3000 bps"
    );
    expect(validateDistributionPolicy(DISTRIBUTION_POLICY)).to.deep.equal({
      floorBps: 6_000,
      nodeBps: 2_000,
      issuerBps: 1_000,
      platformBps: 1_000
    });
    expect(() =>
      validateDistributionPolicy({
        floorBps: 6_000,
        nodeBps: 2_000,
        issuerBps: 1_000,
        platformBps: 999
      })
    ).to.throw("sum to 10000 bps");
    expect(() =>
      validateDistributionPolicy({
        floorBps: 0,
        nodeBps: 9_500,
        issuerBps: 500,
        platformBps: 0
      })
    ).to.throw("LP creator+platform share of at least 1000 bps");
  });

  it("finds a bounded live buy that exercises the theta allocation branch", async function () {
    const [owner] = await ethers.getSigners();
    const canonical = canonicalCurve(ethers);
    const factory = await ethers.getContractFactory("ChunkedCurveTable");
    const table = await factory.deploy(canonical.paramsHash, owner.address);
    for (let start = 0; start < canonical.supplies.length; start += 64) {
      await table.appendPoints(
        canonical.supplies.slice(start, start + 64),
        canonical.prices.slice(start, start + 64)
      );
    }
    await table.finalize();

    const ceilBuyFee = (cashIn) =>
      (cashIn * BigInt(ECONOMIC_POLICY.buyFeeRate) + 999_999n) / 1_000_000n;
    const floorPrice = canonical.params.fOpen;
    const nodeSupply = ethers.parseUnits("30000000", 18);
    const initialCash = ethers.parseUnits("1000", 6);
    const initialNet = initialCash - ceilBuyFee(initialCash);
    const initialTokenOut = await table.tokensForCash(
      nodeSupply,
      initialNet,
      floorPrice
    );
    const supply = nodeSupply + initialTokenOut;

    let accepted = null;
    for (const value of ["25000", "50000", "100000", "250000", "500000", "750000"]) {
      const cashIn = ethers.parseUnits(value, 6);
      const net = cashIn - ceilBuyFee(cashIn);
      const tokenOut = await table.tokensForCash(supply, net, floorPrice);
      const thetaAllocation = net * BigInt(FLOOR_ALLOCATION_BPS) / 10_000n;
      const floorCommitment = tokenOut * floorPrice / 10n ** 18n;
      if (thetaAllocation > floorCommitment) {
        accepted = { cashIn, tokenOut, thetaAllocation, floorCommitment };
        break;
      }
    }

    expect(accepted).to.not.equal(null);
    expect(accepted.thetaAllocation).to.be.greaterThan(accepted.floorCommitment);
  });

  it("ABI-encodes the final V2 Tier policy and cross-network create tuple", async function () {
    const artifact = await ethers.getContractFactory("SeedXPlatform");
    const platformInterface = artifact.interface;
    const createComponents = platformInterface.getFunction("createProject").inputs[0].components;
    expect(createComponents.map((component) => component.name)).to.deep.equal([
      "tokenName",
      "tokenSymbol",
      "scaleTier",
      "nodeCount",
      "nodePrice",
      "maxNodesPerAddress",
      "altToken",
      "altTokenPerNode",
      "minSingleBuy",
      "feeNodeBps",
      "feeIssuerBps",
      "taxNodeBps",
      "taxIssuerBps",
      "maxCreationFee",
      "expectedTierVersion",
      "deadline"
    ]);

    const tier = ethers.id("cross-network-v2-encode");
    expect(() => platformInterface.encodeFunctionData("setTierEconomicPolicy", [
      tier,
      ECONOMIC_POLICY.buyFeeRate,
      ECONOMIC_POLICY.sellFeeRate,
      ECONOMIC_POLICY.profitTaxRate
    ])).to.not.throw();
    expect(
      platformInterface.getFunction(
        "setTierDistributionPolicy(bytes32,uint16,uint16,uint16,uint16)"
      ).selector
    ).to.equal("0x3d5ad431");
    expect(
      platformInterface.getFunction("tierDistributionPolicy(bytes32)").selector
    ).to.equal("0x27239b13");
    expect(platformInterface.getFunction("createProject").selector).to.equal(
      "0xb64640a7"
    );
    expect(() => platformInterface.encodeFunctionData("setTierDistributionPolicy", [
      tier,
      DISTRIBUTION_POLICY.floorBps,
      DISTRIBUTION_POLICY.nodeBps,
      DISTRIBUTION_POLICY.issuerBps,
      DISTRIBUTION_POLICY.platformBps
    ])).to.not.throw();

    for (const [stableDecimals, symbol] of [[18, "BSCV2"], [6, "RHCV2"]]) {
      const stableUnit = 10n ** BigInt(stableDecimals);
      expect(standardProductionCurve(10n ** 18n, stableUnit).supplies).to.have.length(513);
      const params = {
        tokenName: `${symbol} ABI Mock`,
        tokenSymbol: symbol,
        scaleTier: tier,
        nodeCount: 0,
        nodePrice: 0,
        maxNodesPerAddress: 150,
        altToken: ethers.ZeroAddress,
        altTokenPerNode: 0,
        minSingleBuy: stableUnit,
        feeNodeBps: DISTRIBUTION_POLICY.nodeBps,
        feeIssuerBps: DISTRIBUTION_POLICY.issuerBps,
        taxNodeBps: DISTRIBUTION_POLICY.nodeBps,
        taxIssuerBps: DISTRIBUTION_POLICY.issuerBps,
        maxCreationFee: 100n * stableUnit,
        expectedTierVersion: 3,
        deadline: 2_000_000_000
      };
      const calldata = platformInterface.encodeFunctionData("createProject", [params]);
      const decoded = platformInterface.decodeFunctionData("createProject", calldata)[0];
      expect(decoded.expectedTierVersion).to.equal(3n);
      expect(decoded.feeNodeBps + decoded.feeIssuerBps).to.equal(3_000n);
      expect(decoded.taxNodeBps + decoded.taxIssuerBps).to.equal(3_000n);
    }
  });

  it("exports the V2 economic policy and acceptance fields to integration config", function () {
    const address = (suffix) => `0x${suffix.toString(16).padStart(40, "0")}`;
    const projectPolicy = {
      buyFeeRate: 30_000,
      sellFeeRate: 50_000,
      profitTaxRate: 200_000,
      floorAllocationBps: 3_482,
      ratchetThresholdBps: 200,
      fee: { floorBps: 6_000, nodeBps: 2_000, issuerBps: 1_000, platformBps: 1_000 },
      tax: { floorBps: 6_000, nodeBps: 2_000, issuerBps: 1_000, platformBps: 1_000 }
    };
    const deployment = {
      protocolVersion: "seedx_sepolia_20260822_deadbeef",
      build: { sourceBundleHash: `0x${"de".repeat(32)}` },
      deploymentStartBlock: 1,
      network: {
        chainId: 11155111,
        name: "Ethereum Sepolia",
        rpc: "https://rpc.example",
        explorer: "https://explorer.example",
        faucet: "https://faucet.example"
      },
      roles: { platformAdmin: address(90) },
      accounts: { owner: { address: address(91) } },
      contracts: {
        usdGTest: address(1),
        seedXPlatform: address(2),
        platformMultisig: address(3),
        curveTableRegistry: address(4),
        curveTable: address(5),
        seedXProjectImplementation: address(6),
        seedXProjectRules: address(7),
        uniswapV4GraduationAdapter: address(8),
        seedXUniswapV4Hook: address(9),
        demoNodeSaleProjectSXSN: address(10),
        demoGraduationProjectSXSG: address(11),
        demoTradingRevenueProjectSXSR: address(12)
      },
      officialUniswapV4: {
        poolManager: address(20),
        positionManager: address(21),
        permit2: address(22),
        universalRouter: address(23),
        stateView: address(24),
        quoter: address(25)
      },
      params: {
        stableDecimals: 6,
        scaleTierName: SCALE_TIER_NAME,
        scaleTier: ethers.id(SCALE_TIER_NAME),
        nodeRaiseTarget: "30000000000",
        nodeCount: 150,
        nodePrice: "200000000",
        maxNodesPerAddress: 150,
        tierVersion: 3,
        tierVersions: {
          scaleTier: 1,
          economicPolicy: 2,
          distributionPolicy: 3
        },
        economicPolicy: ECONOMIC_POLICY,
        distributionPolicy: DISTRIBUTION_POLICY,
        timeConfig: {
          nodeSaleDuration: 1,
          nodeVestingCliffDuration: 2,
          nodeVestingTotalDuration: 3
        },
        curveModel: CURVE_MODEL,
        curveProductionTable: true,
        curvePointCount: 513,
        curveShoulderIntervals: 510,
        curveTokenUnit: (10n ** 18n).toString(),
        curveStableUnit: (10n ** 6n).toString(),
        curveParamsHash: `0x${"11".repeat(32)}`,
        curvePointsHash: `0x${"22".repeat(32)}`,
        curveParameters: {},
        curveAnchors: {},
        floorAllocationBps: 3_482,
        ratchetThresholdBps: 200,
        nodeSubscriber: address(92),
        revenueNodeSubscriber: address(93),
        projectConfigs: {
          SXSN: { nodeCount: 100, nodePrice: "300000000", maxNodesPerAddress: 100 },
          SXSG: { nodeCount: 150, nodePrice: "200000000", maxNodesPerAddress: 150 },
          SXSR: { nodeCount: 200, nodePrice: "150000000", maxNodesPerAddress: 200 }
        }
      },
      verification: {
        localTestEvidence: {
          ratchet: RATCHET_LOCAL_TEST_EVIDENCE,
          distributionGovernance:
            DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE
        },
        liveAcceptance: {
          projectPolicies: { SXSN: projectPolicy, SXSG: projectPolicy, SXSR: projectPolicy },
          sxsrTrade: { cashIn: "1000000000" },
          platformRevenueBatch: {
            claims: [{ project: address(11) }],
            submit: { txHash: `0x${"31".repeat(32)}` },
            approve: { txHash: `0x${"32".repeat(32)}` },
            actualStableDelta: "1"
          },
          thetaBuy: {
            project: address(12),
            transaction: { txHash: `0x${"35".repeat(32)}` },
            floorAllocationBps: "3482"
          },
          pledgeNeutrality: {
            project: address(12),
            transaction: { txHash: `0x${"36".repeat(32)}` },
            fullUnpledge: { transaction: { txHash: `0x${"37".repeat(32)}` } }
          },
          nonAdminEconomicPolicyProof: { transactionSent: false },
          nonAdminDistributionPolicyProof: { transactionSent: false },
          issuerDistributionOverrideProof: { transactionSent: false }
        }
      },
      graduationVerification: { poolId: `0x${"41".repeat(32)}`, tokenId: "1" }
    };

    const config = buildIntegrationConfig(deployment);
    expect(config.scaleTier.version).to.equal(3);
    expect(config.scaleTier.versions.distributionPolicy).to.equal(3);
    expect(config.scaleTier.economicPolicy.buyFeeRate).to.equal(30_000);
    expect(config.scaleTier.distributionPolicy).to.deep.equal(DISTRIBUTION_POLICY);
    expect(config.scaleTier.distributionPolicySetter).to.equal(
      "setTierDistributionPolicy(bytes32,uint16,uint16,uint16,uint16)"
    );
    expect(config.curve.productionTable).to.equal(true);
    expect(config.curve.floorAllocationBps).to.equal(3_482);
    expect(config.contracts).not.to.have.property("ratchetAcceptanceHarness");
    expect(config.projectReadApi.taxPolicy).to.equal(
      "taxPolicy():(uint16,uint16,uint16,uint16)"
    );
    expect(config.curveV2Acceptance.ratchetLocalTests).to.deep.equal(
      RATCHET_LOCAL_TEST_EVIDENCE
    );
    expect(config.curveV2Acceptance.distributionGovernanceLocalTests).to.deep.equal(
      DISTRIBUTION_GOVERNANCE_LOCAL_TEST_EVIDENCE
    );
    expect(config.projectGovernance.paramIds[4]).to.equal("fee.floorBps");
    expect(config.projectGovernance.paramIds[9]).to.equal("tax.platformBps");
    expect(config.projects.revenueAcceptance.economicPolicy.fee.floorBps).to.equal(6_000);
  });
});
