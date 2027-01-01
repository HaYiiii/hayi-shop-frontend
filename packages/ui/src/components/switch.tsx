import type { ComponentProps } from "react";
import { cn } from "../cn.js";

export type SwitchProps = Omit<ComponentProps<"input">, "type" | "role">;

/**
 * On/off switch (D3m screen 10d): a native checkbox with `role="switch"`, so it keeps keyboard, form and label
 * behaviour. Give it a `<label htmlFor>`; put a locked switch's reason in `aria-describedby`.
 */
export function Switch({ className, ...props }: SwitchProps) {
  return (
    <input
      type="checkbox"
      role="switch"
      className={cn(
        "relative m-0 h-7 w-12 flex-none cursor-pointer appearance-none rounded-pill bg-line-strong transition-colors duration-150",
        "after:absolute after:top-[3px] after:left-[3px] after:size-[22px] after:rounded-pill after:bg-paper after:shadow-sm after:transition-[left] after:duration-150 after:content-['']",
        "checked:bg-matcha-700 checked:after:left-[23px]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        "disabled:cursor-not-allowed disabled:opacity-55",
        "motion-reduce:transition-none motion-reduce:after:transition-none",
        className,
      )}
      {...props}
    />
  );
}
