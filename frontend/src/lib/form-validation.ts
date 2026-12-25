import { useState } from "react";
import { z } from "zod";

export type FormErrors = Record<string, string>;
const maxInt = 2_147_483_647;

export function requiredText(label: string, max: number) {
  return optionalText(label, max).min(1, `Nhập ${label.toLowerCase()}.`);
}

export function optionalText(label: string, max: number) {
  return z.string().trim().max(max, `${label} tối đa ${max} ký tự.`);
}

function numericDraft(value: unknown, blank?: number) {
  if (typeof value !== "string") return value;
  return value.trim() === "" ? blank : Number(value);
}

function integer(label: string, min: number) {
  return z
    .number({
      required_error: `Nhập ${label.toLowerCase()}.`,
      invalid_type_error: `${label} phải là số.`,
    })
    .int(`${label} phải là số nguyên.`)
    .min(min, `${label} phải từ ${min} trở lên.`)
    .max(maxInt, `${label} tối đa 2.147.483.647.`);
}

export function wholeNumber(
  label: string,
  { min = 0, blank }: { min?: number; blank?: number } = {},
) {
  return z.preprocess(
    (value) => numericDraft(value, blank),
    integer(label, min),
  );
}

export function optionalWholeNumber(label: string) {
  return z.preprocess(
    (value) => numericDraft(value),
    integer(label, 0).optional(),
  );
}

export function calendarDate(label: string) {
  return z.string().date(`${label} không hợp lệ.`);
}

export function optionalCalendarDate(label: string) {
  return z.preprocess(
    (value) => (value === "" ? undefined : value),
    calendarDate(label).optional(),
  );
}

export function useFormValidation() {
  const [errors, setErrors] = useState<FormErrors>({});

  function validate<S extends z.ZodTypeAny>(
    schema: S,
    payload: unknown,
    form: HTMLFormElement,
  ): z.output<S> | undefined {
    const result = schema.safeParse(payload);
    if (result.success) {
      setErrors({});
      return result.data;
    }

    const next: FormErrors = {};
    for (const issue of result.error.issues) {
      const path = issue.path.join(".");
      next[path] ??= issue.message;
    }
    setErrors(next);
    requestAnimationFrame(() => {
      form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });
  }

  return { errors, validate };
}
