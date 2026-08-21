// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {SeedXProject} from "../project/SeedXProject.sol";
import {SeedXProjectRules} from "../libraries/SeedXProjectRules.sol";

/// @notice Test-only harness exposing the ratchet path with directly settable accounting state.
/// @dev Lets tests construct the exact `floorPool` / `reserveCash` / supply combinations that
/// decide whether a floor raise is affordable, which normal trading cannot reach on demand.
contract SeedXProjectRatchetHarness is SeedXProject {
    /// @dev ERC20 must be initialised before `_mint` is allowed.
    function harnessInit(string memory name_, string memory symbol_, address curve) external {
        __SeedXERC20_init(name_, symbol_);
        curveTable = curve;
    }

    function harnessSetCurveTable(address curve) external {
        curveTable = curve;
    }

    function harnessSetState(
        uint256 newFloorPrice,
        uint256 newCurrentPrice,
        uint256 newFloorPool,
        uint256 newReserveCash,
        uint256 newSupplyPledged,
        uint16 newRatchetThresholdBps,
        uint256 newTotalPledgeDebt
    ) external {
        totalPledgeDebt = newTotalPledgeDebt;
        ratchetThresholdBps = newRatchetThresholdBps;
        floorPrice = newFloorPrice;
        currentPrice = newCurrentPrice;
        floorPool = newFloorPool;
        reserveCash = newReserveCash;
        supplyPledged = newSupplyPledged;
    }

    function harnessMint(address to, uint256 amount) external {
        _mint(to, amount);
        supplyUserTotal += amount;
    }

    function harnessRatchet() external {
        _ratchet();
    }

    function harnessReconcileFloorPool(uint256 price) external {
        _reconcileFloorPool(price);
    }

    function harnessIsFloorAffordable(uint256 supply, uint256 candidateFloor)
        external
        view
        returns (bool)
    {
        return SeedXProjectRules.isFloorAffordable(
            curveTable, supply, totalPledgeDebt, reserveCash, candidateFloor
        );
    }
}
