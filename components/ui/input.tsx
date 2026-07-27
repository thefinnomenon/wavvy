import * as React from "react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "border-input bg-card text-card-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-primary/20 flex min-h-12 w-full rounded-2xl border px-4 py-3 text-base shadow-sm transition outline-none focus:ring-2",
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
