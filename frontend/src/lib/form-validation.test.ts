import { expect, it } from "vitest";
import {
  calendarDate,
  optionalCalendarDate,
  optionalWholeNumber,
  requiredText,
  wholeNumber,
} from "./form-validation";

it("distinguishes a blank draft from a real zero and optional defaults", () => {
  expect(wholeNumber("Số tiền").safeParse("").success).toBe(false);
  expect(wholeNumber("Số tiền").parse("0")).toBe(0);
  expect(optionalWholeNumber("Giá bán").parse(" ")).toBeUndefined();
  expect(wholeNumber("Số tin", { blank: 0 }).parse("")).toBe(0);
});

it("accepts only bounded integers for quantities and VND", () => {
  const quantity = wholeNumber("Số lượng", { min: 1 });
  for (const value of ["0", "-1", "1.25", "2147483648", "NaN"]) {
    expect(quantity.safeParse(value).success).toBe(false);
  }
  expect(quantity.parse("2147483647")).toBe(2147483647);
});

it("validates real calendar days and trims required text", () => {
  expect(calendarDate("Ngày").safeParse("2025-02-29").success).toBe(false);
  expect(optionalCalendarDate("Ngày đặt").parse("")).toBeUndefined();
  expect(requiredText("Tên sản phẩm", 200).safeParse("  ").success).toBe(false);
  expect(requiredText("Tên sản phẩm", 200).parse("  Áo thun  ")).toBe(
    "Áo thun",
  );
});
