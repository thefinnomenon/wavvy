"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

function Toaster({ ...props }: ToasterProps) {
  return (
    <Sonner
      theme="system"
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:rounded-[8px] group-[.toaster]:border group-[.toaster]:border-[#e2dbd0] group-[.toaster]:bg-[rgb(var(--card))] group-[.toaster]:text-[rgb(var(--foreground))] group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-[#635c54]",
          actionButton: "group-[.toast]:bg-[#ec4b36] group-[.toast]:text-white",
          cancelButton:
            "group-[.toast]:bg-[#f7f3ec] group-[.toast]:text-[#2f2c28]",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
