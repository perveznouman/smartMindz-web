"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { SCHOOLS } from "@/lib/data/schools";

const OTHER = "Other";

/** Ignores capitals and punctuation, so "st johns" finds "St. Johns". */
const searchKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9 ]/g, "");

/**
 * School list with its own search box, so a chosen school can't be edited.
 * Only "Other" reveals a field to type any other school.
 */
export function SchoolPicker({
  value,
  other,
  onChange,
}: {
  value: string;
  other: boolean;
  onChange: (value: string, other: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const otherInput = useRef<HTMLInputElement>(null);

  const words = searchKey(query).split(" ").filter(Boolean);
  const matches = SCHOOLS.filter((school) => words.every((w) => searchKey(school).includes(w)));
  const options = [...matches, OTHER];

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function show() {
    setQuery("");
    setActive(0);
    setOpen(true);
  }

  function choose(option: string) {
    setOpen(false);
    if (option !== OTHER) {
      onChange(option, false);
      trigger.current?.focus();
      return;
    }
    // The field starts empty; a name already typed there is kept.
    onChange(other ? value : "", true);
    requestAnimationFrame(() => otherInput.current?.focus());
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((active + step + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
      trigger.current?.focus();
    }
  }

  const selected = other ? OTHER : value;

  return (
    <>
      <div
        className="relative"
        // Closes when focus leaves both the button and the list.
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
      >
        <button
          ref={trigger}
          id="institution"
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          className="input-field flex items-center justify-between gap-2 text-left"
          onMouseDown={(e) => open && e.preventDefault()}
          onClick={() => (open ? setOpen(false) : show())}
        >
          <span className={selected ? "" : "text-content-muted"}>
            {selected || "Select school…"}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-content-muted" />
        </button>
        {open && (
          <div className="absolute z-20 mt-1 w-full rounded-xl border-2 border-border/40 bg-white text-sm shadow-lg dark:bg-zinc-800">
            <input
              type="text"
              role="combobox"
              aria-label="Search schools"
              aria-expanded
              aria-controls="school-options"
              aria-autocomplete="list"
              aria-activedescendant={`school-option-${active}`}
              autoComplete="off"
              autoFocus
              className="w-full border-b border-border/40 bg-transparent px-4 py-2.5 text-content focus:outline-none"
              placeholder="Type to search…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
            />
            <ul ref={list} id="school-options" role="listbox" className="max-h-52 overflow-y-auto py-1">
              {options.map((option, i) => (
                <li
                  key={option}
                  id={`school-option-${i}`}
                  role="option"
                  aria-selected={i === active}
                  // Keeps the search box focused, so blur doesn't close the list first.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(option)}
                  onMouseEnter={() => setActive(i)}
                  className={`cursor-pointer px-4 py-2 text-content ${i === active ? "bg-brand/15" : ""} ${option === OTHER ? "border-t border-border/40 font-semibold" : ""}`}
                >
                  {option}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {other && (
        <input
          ref={otherInput}
          type="text"
          aria-label="School name"
          className="input-field mt-2"
          placeholder="Enter your school name"
          value={value}
          onChange={(e) => onChange(e.target.value, true)}
        />
      )}
    </>
  );
}
