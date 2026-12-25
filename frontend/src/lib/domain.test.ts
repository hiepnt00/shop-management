import { expect, it } from "vitest";
import {
  canRestore,
  columns,
  columnTarget,
  isReturnCorrection,
  localDay,
  money,
  moveBefore,
  nextStates,
  previewCod,
  recentOrderDays,
} from "./domain";
it("preserves every digit in signed dashboard currency totals", () => {
  expect(money("-12000000000000001")).toContain("-12.000.000.000.000.001");
});
it("previews COD from the line totals, payment method and shipping payer", () => {
  const items = [{ skuId: "sku", quantity: 2, unitSalePrice: 100 }];
  const cod = { items, paymentMethod: "COD" as const };
  const prepaid = { items, paymentMethod: "PREPAID" as const };
  expect(previewCod(cod, 25, "SHOP")).toBe("200");
  expect(previewCod(cod, 25, "CUSTOMER")).toBe("225");
  expect(previewCod(prepaid, 25, "SHOP")).toBe("0");
  expect(previewCod(prepaid, 25, "CUSTOMER")).toBe("25");
  expect(
    previewCod(
      {
        items: [
          { skuId: "sku", quantity: 1_000_000_000, unitSalePrice: 100_000_000 },
        ],
        paymentMethod: "COD",
      },
      21,
      "CUSTOMER",
    ),
  ).toBe("100000000000000021");
});
it("includes the exact restoration deadline", () => {
  const stamp = "2026-01-01T03:00:00Z";
  expect(canRestore(stamp, Date.parse(stamp) + 86400000)).toBe(true);
  expect(canRestore(stamp, Date.parse(stamp) + 86400001)).toBe(false);
});
it("moves only known New IDs and preserves every ID", () => {
  expect(moveBefore(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
  expect(moveBefore(["a", "b"], "x", "a")).toEqual(["a", "b"]);
});
it("moves down or appends in the complete priority list even with hidden orders", () => {
  const ids = ["a", "hidden", "b", "c"];
  expect(moveBefore(ids, "a", "c")).toEqual(["hidden", "b", "a", "c"]);
  expect(moveBefore(ids, "a", null)).toEqual(["hidden", "b", "c", "a"]);
  expect(moveBefore(ids, "c", null)).toBe(ids);
  expect(moveBefore(ids, "a", "hidden")).toBe(ids);
});
it("uses the default state when dropping into a permitted column", () => {
  const [fresh, shipping, delivered, returned] = columns;
  expect(columns.map((column) => column.key)).toEqual([
    "NEW",
    "SHIPPING",
    "DELIVERED",
    "RETURN",
  ]);
  expect(columnTarget("CONFIRMED", shipping)).toBe("WAITING");
  expect(columnTarget("WAITING", fresh)).toBe("NEW");
  expect(columnTarget("IN_TRANSIT", fresh)).toBe("NEW");
  expect(columnTarget("WAITING", shipping)).toBeUndefined();
  expect(columnTarget("WAITING", delivered)).toBeUndefined();
  expect(columnTarget("NEW", returned)).toBeUndefined();
  expect(columnTarget("DELIVERED", fresh)).toBeUndefined();
  expect(columnTarget("DELIVERED", shipping)).toBe("WAITING");
  expect(columnTarget("IN_TRANSIT", delivered)).toBe("DELIVERED");
  expect(columnTarget("IN_TRANSIT", returned)).toBe("RETURNING");
  expect(columnTarget("DELIVERED", returned)).toBe("RETURNING");
});
it("drops both return states into New, Shipping and Delivered", () => {
  const [fresh, shipping, delivered, returned] = columns;
  for (const status of ["RETURNING", "RETURN_COMPLETED"] as const) {
    expect(columnTarget(status, fresh)).toBe("NEW");
    expect(columnTarget(status, returned)).toBeUndefined();
    expect(columnTarget(status, delivered)).toBe("DELIVERED");
    expect(columnTarget(status, shipping)).toBe("WAITING");
    expect(nextStates[status]).toContain("IN_TRANSIT");
  }
});
it("uses return correction confirmation only for exits from the return column", () => {
  for (const status of ["RETURNING", "RETURN_COMPLETED"] as const) {
    for (const target of [
      "NEW",
      "WAITING",
      "IN_TRANSIT",
      "DELIVERED",
    ] as const) {
      expect(isReturnCorrection(status, target)).toBe(true);
    }
    expect(isReturnCorrection(status, "RETURN_COMPLETED")).toBe(false);
  }
  expect(isReturnCorrection("IN_TRANSIT", "NEW")).toBe(false);
});
it("uses the business day at a UTC date boundary", () =>
  expect(localDay("2026-01-01T18:00:00Z")).toBe("2026-01-02"));
it("defaults order filters to 14 inclusive Vietnamese calendar days", () => {
  expect(recentOrderDays(Date.parse("2027-01-01T17:00:00Z"))).toEqual({
    from: "2026-12-20",
    to: "2027-01-02",
  });
});
it("offers delivery from transit and as a return correction", () =>
  expect(
    Object.keys(nextStates).filter((s) =>
      nextStates[s as keyof typeof nextStates].includes("DELIVERED"),
    ),
  ).toEqual(["IN_TRANSIT", "RETURNING", "RETURN_COMPLETED"]));
