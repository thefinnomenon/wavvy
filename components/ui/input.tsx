import * as React from "react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex min-h-12 w-full rounded-2xl border border-[#e2dbd0] bg-white px-4 py-3 text-base text-[#1e1c19] shadow-sm transition outline-none focus:border-[#ec4b36] focus:ring-2 focus:ring-[#ec4b36]/20",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
