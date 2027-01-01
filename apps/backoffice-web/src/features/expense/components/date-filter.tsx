import { Field } from "@hayi/ui";
import { useEffect, useRef, useState } from "react";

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

/** Some browsers show `type="month"` as a plain text field. */
function lacksMonthPicker() {
  const probe = document.createElement("input");
  probe.setAttribute("type", "month");
  return probe.type !== "month";
}

/**
 * A date or month filter kept in the URL. Uncontrolled: the URL updates a render later, and writing the old value
 * back would wipe the segments being typed. The field is only rewritten when the filter in the URL changes.
 */
export function DateFilter({ type = "date", label, value, onChange, ...limits }: DateFilterProps) {
  const input = useRef<HTMLInputElement>(null);
  const [typed] = useState(() => type === "month" && lacksMonthPicker());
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
        placeholder={typed ? "yyyy-MM" : undefined}
        defaultValue={value ?? ""}
        onChange={(e) => {
          const next = e.target.value;
          // While the year is typed the field reads 0002, 0020, 0202: not something to filter by yet.
          // A typed month is emptied on the way to another one; going back to the current month then would fight that.
          if (next === "" && typed) return;
          if (next === "" || complete[type].test(next)) onChange(next || undefined);
        }}
      />
      {typed ? <Field.Hint>Nhập dạng năm-tháng, ví dụ 2027-01.</Field.Hint> : null}
    </Field.Root>
  );
}
