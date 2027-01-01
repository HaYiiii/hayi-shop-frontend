import { Field } from "@hayi/ui";
import { useEffect, useRef } from "react";

interface DateFilterProps {
  type?: "date" | "month";
  label: string;
  name: string;
  value: string | undefined;
  min?: string | undefined;
  max?: string | undefined;
  onChange: (value: string | undefined) => void;
}

const complete = { date: /^[1-9]\d{3}-\d{2}-\d{2}$/, month: /^[1-9]\d{3}-\d{2}$/ };

/**
 * A date or month filter kept in the URL. Uncontrolled: the URL updates a render later, and writing the old value
 * back would wipe the segments being typed. The field is only rewritten when the filter in the URL changes.
 */
export function DateFilter({ type = "date", label, value, onChange, ...limits }: DateFilterProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current && input.current.value !== (value ?? "")) input.current.value = value ?? "";
  }, [value]);

  return (
    <Field.Root>
      <Field.Label>{label}</Field.Label>
      <Field.Input
        {...limits}
        ref={input}
        type={type}
        defaultValue={value ?? ""}
        onChange={(e) => {
          const next = e.target.value;
          // While the year is typed the field reads 0002, 0020, 0202: not something to filter by yet.
          if (next === "" || complete[type].test(next)) onChange(next || undefined);
        }}
      />
    </Field.Root>
  );
}
