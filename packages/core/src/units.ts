// Phoenix units. Prices are ticks; one tick is tickSize * 10^baseLotsDecimals
// micro-USD. Sizes are base lots; one lot is 10^-baseLotsDecimals units.
// Collateral and margin are quote lots, i.e. micro-USD.

export interface MarketUnits {
  tickSize: number;
  baseLotsDecimals: number;
}

export function priceFromTicks(ticks: bigint, m: MarketUnits): number {
  return (Number(ticks) * m.tickSize * 10 ** m.baseLotsDecimals) / 1e6;
}

export function unitsFromLots(lots: bigint, m: MarketUnits): number {
  return Number(lots) / 10 ** m.baseLotsDecimals;
}

/** Decimal text to base lots, rounding down. Refuses signs and anything not a plain decimal. */
export function lotsFromUnits(text: string, m: MarketUnits): bigint {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text.trim());
  if (!match) throw new Error(`not a size: ${text}`);
  const whole = match[1]!;
  const fraction = (match[2] ?? "").slice(0, m.baseLotsDecimals).padEnd(m.baseLotsDecimals, "0");
  return BigInt(whole + fraction);
}

export function quoteLotsToUsd(quoteLots: bigint): number {
  return Number(quoteLots) / 1e6;
}
