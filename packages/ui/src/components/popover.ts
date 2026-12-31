import { PopoverClose, PopoverContent, PopoverRoot, PopoverTrigger } from "./popover.client.js";

/**
 * Non-modal panel under a header control (Backoffice notification bell, D3m screen 48).
 * `<Popover.Root><Popover.Trigger asChild><button/></Popover.Trigger><Popover.Content>…</Popover.Content></Popover.Root>`.
 * For a list of commands use `Menu`; for a blocking task use `Dialog`.
 */
export const Popover = {
  Root: PopoverRoot,
  Trigger: PopoverTrigger,
  Content: PopoverContent,
  Close: PopoverClose,
};
