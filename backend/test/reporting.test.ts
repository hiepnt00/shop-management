import "reflect-metadata";
import assert from "node:assert/strict";
import test from "node:test";
import {
  adMetrics,
  dateInput,
  dayKey,
  dayStart,
  rangeFilter,
} from "../src/reporting/finance";
import { emptyTotals, summarize } from "../src/reporting/dashboard";
import {
  cashOnDelivery,
  jsonInteger,
  orderSubtotal,
  shippingAmounts,
} from "../src/domain/shipping";

test("serializes signed totals outside the safe range as exact decimal strings", () => {
  const summary = summarize({
    ...emptyTotals(),
    cogs: 12000000000000001n,
    revenue: 1n,
    shopShipping: 1n,
  });
  assert.equal(summary.profit, "-12000000000000001");
  assert.equal(summary.revenue, 1);
});

test("confirmed purchase is cash outflow while sold COGS alone affects profit", () => {
  const values = summarize({
    ...emptyTotals(),
    revenue: 2000000n,
    cogs: 1220000n,
    shopShipping: 30000n,
    customerShipping: 10000n,
    purchaseSpend: 3200000n,
    generalExpenses: 40000n,
    adSpend: 20000n,
  });
  assert.equal(values.profit, 700000);
  assert.equal(values.totalExpenses, 3290000);
});

test("COD adds the fee only for customers and preserves exact VND amounts", () => {
  const subtotal = orderSubtotal([{ quantity: 2, unitSalePrice: 100 }]);
  for (const [payment, payer, expected] of [
    ["COD", "SHOP", 200n],
    ["COD", "CUSTOMER", 220n],
    ["PREPAID", "SHOP", 0n],
    ["PREPAID", "CUSTOMER", 20n],
    ["COD", null, 200n],
  ] as const) {
    const { shippingPayer, customerShipping, shopShipping } = shippingAmounts({
      shippingPayer: payer,
      shippingFee: 20,
    });
    assert.equal(shippingPayer, payer ?? "SHOP");
    assert.equal(cashOnDelivery(payment, subtotal, customerShipping), expected);
    assert.equal(shopShipping, payer === "CUSTOMER" ? 0n : 20n);
  }

  const large = orderSubtotal([
    { quantity: 4_503_599, unitSalePrice: 2_000_000_000 },
    { quantity: 1, unitSalePrice: 1 },
  ]);
  assert.equal(
    jsonInteger(cashOnDelivery("COD", large, 2_000_000_000n)),
    "9007200000000001",
  );
});
test("business dates use Vietnamese midnight and include the final date", () => {
  assert.equal(
    dayStart("2026-12-01").toISOString(),
    "2026-11-30T17:00:00.000Z",
  );
  assert.equal(dayKey(new Date("2026-12-01T17:00:00Z")), "2026-12-02");
  assert.equal(
    rangeFilter("2026-12-01", "2026-12-01").lt?.toISOString(),
    "2026-12-01T17:00:00.000Z",
  );
  assert.throws(() => rangeFilter("2026-12-02", "2026-12-01"));
  assert.equal(dateInput.safeParse("2026-02-30").success, false);
});
test("manual advertising follows BC ADS including zero denominator", () => {
  const result = adMetrics({
    amount: 500,
    adName: "",
    campaignName: "",
    messageCount: 0,
    potentialMessages: 0,
    closedOrders: 2,
    unitsSold: 3,
    revenue: 3000,
    unitCost: 500,
    packagingPerOrder: 100,
    otherCost: 50,
  });
  assert.equal(result.netAfterAds, 750);
  assert.equal(result.costPerMessage, 0);
  assert.equal(result.costPerOrder, 250);
  assert.equal(result.roas, 6);
});
