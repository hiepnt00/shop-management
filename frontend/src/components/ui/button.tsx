import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";
const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-45 disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--accent)] text-[color:var(--accent-text)] hover:bg-[var(--accent-hover)]",
        outline:
          "border border-[color:var(--control-border)] bg-[var(--surface)] hover:bg-[var(--hover)]",
        ghost: "hover:bg-[var(--hover)]",
        danger: "bg-[var(--danger-bg)] text-[color:var(--danger-text)]",
        success:
          "border border-[color:var(--success-border)] bg-[var(--surface)] text-[color:var(--success-text)] hover:bg-[var(--success-bg)]",
        secondary:
          "border border-[color:var(--accent-soft-border)] bg-[var(--accent-soft)] text-[color:var(--accent)] hover:bg-[var(--hover)]",
        warning:
          "border border-[color:var(--control-border)] bg-[var(--warning-bg)] text-[color:var(--warning-text)] hover:border-current",
      },
    },
    defaultVariants: { variant: "default" },
  },
);
interface Props
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof variants> {
  asChild?: boolean;
}
export const Button = React.forwardRef<HTMLButtonElement, Props>(
  ({ className, variant, asChild, type = "button", ...props }, ref) => {
    const Component = asChild ? Slot : "button";
    return (
      <Component
        type={type}
        ref={ref}
        className={cn(variants({ variant }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
