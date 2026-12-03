"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

type Option = { value: string; label: string; href: string };

/** Everyone, then each person by name. Picking one opens Usage for just them. */
export function PersonPicker({ chosen, options }: { chosen: string; options: Option[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <label className="team-picker" data-picked={chosen ? "true" : undefined} aria-busy={busy}>
      <svg className="team-pickerIcon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.5-8 5.5 0 .8.7 1.5 1.5 1.5h13c.8 0 1.5-.7 1.5-1.5 0-3-3.6-5.5-8-5.5Z" fill="currentColor" />
      </svg>
      <select aria-label="Person" value={chosen} onChange={(event) => {
        const next = options.find((option) => option.value === event.target.value);
        if (next) start(() => router.push(next.href));
      }}>
        {options.map((option) => <option key={option.value || "everyone"} value={option.value}>{option.label}</option>)}
      </select>
      <svg className="team-pickerChevron" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M3.5 6 8 10.5 12.5 6Z" fill="currentColor" />
      </svg>
    </label>
  );
}
