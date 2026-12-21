import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";
const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-45 disabled:cursor-not-allowed",
  {
    variants: {
      variant: {
        default: "bg-emerald-900 text-white hover:bg-emerald-800",
        outline: "bg-white border border-slate-300 hover:bg-slate-50",
        ghost: "hover:bg-slate-100",
        danger: "bg-rose-50 text-rose-800",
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
