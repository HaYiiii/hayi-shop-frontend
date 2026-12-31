"use client";

import { Popover as PopoverPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "../cn.js";

export function PopoverRoot(props: ComponentProps<typeof PopoverPrimitive.Root>) {
  return <PopoverPrimitive.Root {...props} />;
}

/** The opening control; pass `asChild` with your own button (it gets `aria-expanded` and `aria-controls`). */
export function PopoverTrigger(props: ComponentProps<typeof PopoverPrimitive.Trigger>) {
  return <PopoverPrimitive.Trigger {...props} />;
}

/**
 * A panel of links and actions under its trigger: paper card, `line` border, overlay shadow. Esc and a click outside
 * close it; focus moves in on open and back to the trigger on close (Radix).
 */
export function PopoverContent({ className, sideOffset = 8, align = "end", ...props }: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        sideOffset={sideOffset}
        align={align}
        className={cn("z-50 flex w-[min(calc(100vw-32px),400px)] flex-col rounded-lg border border-line bg-paper text-ink shadow-overlay", className)}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

export function PopoverClose(props: ComponentProps<typeof PopoverPrimitive.Close>) {
  return <PopoverPrimitive.Close {...props} />;
}
