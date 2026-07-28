function densePiecewiseCurve(controlSupplies, controlPrices, segmentIntervals) {
  if (controlSupplies.length !== controlPrices.length || segmentIntervals.length !== controlSupplies.length - 1) {
    throw new Error("Invalid dense curve controls");
  }

  const supplies = [];
  const prices = [];
  for (let segment = 0; segment < segmentIntervals.length; segment++) {
    const intervals = BigInt(segmentIntervals[segment]);
    const startIndex = segment === 0 ? 0n : 1n;
    for (let i = startIndex; i <= intervals; i++) {
      supplies.push(controlSupplies[segment] + (controlSupplies[segment + 1] - controlSupplies[segment]) * i / intervals);
      prices.push(controlPrices[segment] + (controlPrices[segment + 1] - controlPrices[segment]) * i / intervals);
    }
  }
  return { supplies, prices };
}

module.exports = { densePiecewiseCurve };
