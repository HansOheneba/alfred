"use client";

import { useEffect, useId, useRef, useState } from "react";

import { deviceCount, PEOPLE_MAX, type Person } from "@/lib/backoffice/audience";

/** Choose people: a search box over every account, opening a list where each email ticks on and off. Picked ones sit in the box as chips. */
export function PeoplePicker({ people, picked, onChange }: { people: Person[]; picked: string[]; onChange: (emails: string[]) => void }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useId();
  const close = () => { setOpen(false); setSearch(""); };

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) { setOpen(false); setSearch(""); } };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const typed = search.trim().toLowerCase();
  const matches = typed ? people.filter((person) => person.email.includes(typed)) : people;
  const toggle = (email: string) => {
    onChange(picked.includes(email) ? picked.filter((item) => item !== email) : picked.length < PEOPLE_MAX ? [...picked, email] : picked);
    setSearch("");
    input.current?.focus();
  };

  return (
    <div className="team-people" ref={box}>
      <div className="team-field team-peopleField" onClick={() => { input.current?.focus(); setOpen(true); }}>
        {picked.map((email) => (
          <span key={email} className="team-peopleChip">
            {email}
            <button type="button" aria-label={`Remove ${email}`} onClick={(event) => { event.stopPropagation(); toggle(email); }}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm2.5 8.1-.9.9L8 8.9l-1.6 1.6-.9-.9L7.1 8 5.5 6.4l.9-.9L8 7.1l1.6-1.6.9.9L8.9 8l1.6 1.6Z" fill="currentColor" /></svg>
            </button>
          </span>
        ))}
        <input
          ref={input} role="combobox" aria-label="People" aria-expanded={open} aria-controls={list} aria-autocomplete="list"
          aria-activedescendant={open && matches[active] ? `${list}-${active}` : undefined}
          type="text" autoComplete="off" placeholder={picked.length ? "" : "Search by email"} value={search}
          onFocus={() => setOpen(true)}
          onChange={(event) => { setSearch(event.target.value); setActive(0); setOpen(true); }}
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
            else if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); setActive((index) => Math.min(index + 1, matches.length - 1)); }
            else if (event.key === "ArrowUp") { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)); }
            else if (event.key === "Enter") { event.preventDefault(); if (open && matches[active]) toggle(matches[active].email); }
            else if (event.key === "Backspace" && !search && picked.length) onChange(picked.slice(0, -1));
          }}
        />
      </div>
      {open && matches.length ? (
        <ul id={list} className="team-peopleList" role="listbox" aria-multiselectable="true" aria-label="People">
          {matches.map((person, index) => {
            const on = picked.includes(person.email);
            return (
              <li
                key={person.email} id={`${list}-${index}`} role="option" aria-selected={on} data-active={index === active ? "true" : undefined}
                onPointerDown={(event) => event.preventDefault()} onClick={() => toggle(person.email)} onPointerEnter={() => setActive(index)}
              >
                <svg className="team-peopleCheck" viewBox="0 0 20 20" aria-hidden="true">
                  {on
                    ? <path d="M10 1.7a8.3 8.3 0 1 0 0 16.6 8.3 8.3 0 0 0 0-16.6Zm-1.2 12-3.4-3.4 1.2-1.2 2.2 2.2 4.6-4.6 1.2 1.2-5.8 5.8Z" fill="currentColor" />
                    : <path d="M10 1.7a8.3 8.3 0 1 0 0 16.6 8.3 8.3 0 0 0 0-16.6Zm0 1.6a6.7 6.7 0 1 1 0 13.4 6.7 6.7 0 0 1 0-13.4Z" fill="currentColor" />}
                </svg>
                <span>{person.email}</span>
                <span className="team-peopleDevices">{deviceCount(person.devices)}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
