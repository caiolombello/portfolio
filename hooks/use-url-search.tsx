"use client";

import { Suspense, useLayoutEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";

function SearchObserver({ onChange }: { onChange: (search: string) => void }) {
  const search = useSearchParams().toString();
  useLayoutEffect(() => onChange(search), [onChange, search]);
  return null;
}

/**
 * Query string of the current URL for static pages. It is empty in the
 * prerendered HTML, so the full list is there, and is set after hydration.
 * Render `observer` once: it isolates `useSearchParams`, which would otherwise
 * leave the whole list out of the prerendered HTML.
 */
export function useUrlSearch(): { search: string; observer: ReactNode } {
  const [search, setSearch] = useState("");
  return {
    search,
    observer: (
      <Suspense fallback={null}>
        <SearchObserver onChange={setSearch} />
      </Suspense>
    ),
  };
}
