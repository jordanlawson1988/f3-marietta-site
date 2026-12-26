"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import {
  TIME_RANGE_SLUGS,
  TIME_RANGE_LABELS,
  type TimeRangeSlug,
} from "@/lib/stats/timeRange";
import { ClipFrame } from "@/components/ui/brand/ClipFrame";
import { MonoTag } from "@/components/ui/brand/MonoTag";
import { getAoColor } from "@/lib/stats/aoColors";

const DEFAULTS: Record<string, string> = {
  range: "current-month",
  topN: "20",
  compare: "off",
};

type Props = {
  aoOptions?: Array<{ aoSlug: string; aoName: string; rank: number }>;
  showAoFilter?: boolean;
  showTopN?: boolean;
  /** show the compare-period toggle (default: true on overview, false on drill pages) */
  showCompare?: boolean;
  /**
   * Start shut, behind one "Filters" button that names the range in use.
   * The public stats pages do: the first number sat 1.4 phone screens down,
   * under 18 filter buttons. The admin pages keep the filters open.
   */
  collapsed?: boolean;
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

function parseAoCsv(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function FilterBar({
  aoOptions = [],
  showAoFilter = true,
  showTopN = true,
  showCompare = true,
  collapsed = false,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentRange = (searchParams.get("range") ?? "current-month") as TimeRangeSlug;
  const currentTopN = searchParams.get("topN") ?? "20";
  const currentCompare = searchParams.get("compare") ?? "off";
  const currentFrom = searchParams.get("from") ?? "";
  const currentTo = searchParams.get("to") ?? "";
  const selectedSlugs = useMemo(
    () => parseAoCsv(searchParams.get("ao")),
    [searchParams],
  );

  const isCustomActive =
    currentRange === "custom" && !!currentFrom && !!currentTo;

  const [showCustom, setShowCustom] = useState<boolean>(isCustomActive);
  const [fromInput, setFromInput] = useState<string>(
    currentFrom || daysAgoIso(30),
  );
  const [toInput, setToInput] = useState<string>(currentTo || todayIso());
  const [customError, setCustomError] = useState<string>("");
  const [aoSearch, setAoSearch] = useState<string>("");
  const [open, setOpen] = useState<boolean>(!collapsed);

  useEffect(() => {
    if (isCustomActive) {
      setShowCustom(true);
      setFromInput(currentFrom);
      setToInput(currentTo);
    }
  }, [isCustomActive, currentFrom, currentTo]);

  function setParam(key: string, value: string) {
    const p = new URLSearchParams(searchParams);
    if (key === "range" && value !== "custom") {
      p.delete("from");
      p.delete("to");
    }
    if (value === "" || value === DEFAULTS[key]) {
      p.delete(key);
    } else {
      p.set(key, value);
    }
    router.push(`${pathname}?${p.toString()}`);
  }

  function resetAll() {
    router.push(pathname);
  }

  function setAoSlugs(slugs: string[]) {
    setParam("ao", slugs.length === 0 ? "" : slugs.join(","));
  }

  function toggleAo(slug: string) {
    const next = selectedSlugs.includes(slug)
      ? selectedSlugs.filter((s) => s !== slug)
      : [...selectedSlugs, slug];
    setAoSlugs(next);
  }

  function handleRangeClick(slug: TimeRangeSlug) {
    if (slug === "custom") {
      setShowCustom((open) => !open);
      setCustomError("");
      return;
    }
    setShowCustom(false);
    setParam("range", slug);
  }

  function applyCustomRange() {
    if (!fromInput || !toInput) {
      setCustomError("Both dates required");
      return;
    }
    if (fromInput > toInput) {
      setCustomError("'From' must be on or before 'To'");
      return;
    }
    if (toInput > todayIso()) {
      setCustomError("'To' cannot be in the future");
      return;
    }
    setCustomError("");
    const p = new URLSearchParams(searchParams);
    p.set("range", "custom");
    p.set("from", fromInput);
    p.set("to", toInput);
    router.push(`${pathname}?${p.toString()}`);
  }

  const chipBase =
    "inline-flex items-center px-3 py-1.5 border font-mono text-[11px] tracking-[.12em] uppercase transition-all";
  const chipOn = "bg-ink text-bone border-ink";
  const chipOff =
    "bg-transparent border-black/20 hover:border-ink hover:bg-black/5";
  const someAoSelected = selectedSlugs.length > 0;
  const chipDim = "opacity-40 hover:opacity-100";

  const hasActiveFilter =
    currentRange !== "current-month" ||
    selectedSlugs.length > 0 ||
    currentTopN !== "20" ||
    currentCompare !== "off" ||
    isCustomActive;

  const filteredAos = aoSearch
    ? aoOptions.filter((a) =>
        a.aoName.toLowerCase().includes(aoSearch.toLowerCase()),
      )
    : aoOptions;

  if (!open) {
    const rangeLabel = isCustomActive ? `${currentFrom} to ${currentTo}` : TIME_RANGE_LABELS[currentRange] ?? TIME_RANGE_LABELS["current-month"];
    return (
      <div className="mb-6">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          data-testid="stats-filters-toggle"
          className="min-h-[44px] px-4 border border-line-soft font-mono text-[11px] tracking-[.12em] uppercase text-ink hover:border-ink transition-colors"
        >
          Filters: {rangeLabel}
          {selectedSlugs.length > 0 ? `, ${selectedSlugs.length} selected` : ""}
        </button>
      </div>
    );
  }

  return (
    <ClipFrame padding="p-5" className="mb-6">
      <div className="flex items-center justify-between gap-3 mb-3">
        <MonoTag>Filters</MonoTag>
        <div className="flex items-center gap-4">
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetAll}
              className="font-mono text-[10px] tracking-[.15em] uppercase text-muted hover:text-ink underline underline-offset-4"
            >
              reset all
            </button>
          )}
          {collapsed && (
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-expanded
              className="font-mono text-[10px] tracking-[.15em] uppercase text-muted hover:text-ink underline underline-offset-4"
            >
              hide
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 font-mono text-xs">
        <div className="md:col-span-10 flex flex-wrap gap-2 items-center">
          <span className="text-muted">range:</span>
          {TIME_RANGE_SLUGS.map((slug) => {
            const isActive =
              slug === "custom" ? isCustomActive : currentRange === slug;
            return (
              <button
                key={slug}
                type="button"
                onClick={() => handleRangeClick(slug)}
                aria-pressed={isActive}
                aria-expanded={slug === "custom" ? showCustom : undefined}
                className={`${chipBase} ${isActive ? chipOn : chipOff}`}
              >
                {TIME_RANGE_LABELS[slug]}
              </button>
            );
          })}
        </div>

        {showTopN && (
          <div className="md:col-span-2 flex items-center gap-2">
            <label htmlFor="topn-filter" className="text-muted">
              top:
            </label>
            <select
              id="topn-filter"
              value={currentTopN}
              onChange={(e) => setParam("topN", e.target.value)}
              className="flex-1 border border-black/20 px-2 py-1.5"
            >
              <option value="10">10</option>
              <option value="20">20</option>
              <option value="50">50</option>
              <option value="all">all</option>
            </select>
          </div>
        )}
      </div>

      {showCompare && (
        <div className="mt-4 pt-4 border-t border-black/10 flex flex-wrap items-center gap-2 font-mono text-xs">
          <span className="text-muted">compare:</span>
          {[
            { v: "off", label: "Off" },
            { v: "prior", label: "Prior period" },
            { v: "yoy", label: "Year over year" },
          ].map((opt) => {
            const on = currentCompare === opt.v;
            return (
              <button
                key={opt.v}
                type="button"
                onClick={() => setParam("compare", opt.v)}
                aria-pressed={on}
                className={`${chipBase} ${on ? chipOn : chipOff}`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      {showAoFilter && aoOptions.length > 0 && (
        <div className="mt-4 pt-4 border-t border-black/10">
          <div className="flex items-center gap-3 mb-2 flex-wrap">
            <span className="font-mono text-[11px] tracking-[.15em] uppercase text-muted">
              Location
              {selectedSlugs.length > 0
                ? ` · ${selectedSlugs.length} selected`
                : ""}
            </span>
            {aoOptions.length > 8 && (
              <input
                type="search"
                value={aoSearch}
                onChange={(e) => setAoSearch(e.target.value)}
                placeholder="search AOs…"
                className="ml-auto border border-black/20 px-2 py-1 font-mono text-[11px] w-44"
                aria-label="Search AOs"
              />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setAoSlugs([])}
              aria-pressed={selectedSlugs.length === 0}
              className={`${chipBase} ${selectedSlugs.length === 0 ? chipOn : chipOff}`}
            >
              All AOs
            </button>
            {filteredAos.map((a) => {
              const on = selectedSlugs.includes(a.aoSlug);
              const dim = someAoSelected && !on;
              return (
                <button
                  key={a.aoSlug}
                  type="button"
                  onClick={() => toggleAo(a.aoSlug)}
                  aria-pressed={on}
                  className={`${chipBase} ${on ? chipOn : chipOff} ${dim ? chipDim : ""}`}
                >
                  <span
                    className="inline-block w-2 h-2 rounded-full mr-2 border border-black/40"
                    style={{ background: getAoColor(a.rank) }}
                    aria-hidden="true"
                  />
                  {a.aoName}
                </button>
              );
            })}
            {filteredAos.length === 0 && (
              <span className="font-mono text-[11px] text-muted px-2 py-1.5">
                // no AOs match
              </span>
            )}
          </div>
        </div>
      )}

      {showCustom && (
        <div className="mt-4 pt-4 border-t border-black/10 flex flex-wrap items-end gap-3 font-mono text-xs">
          <div className="flex flex-col gap-1">
            <label htmlFor="custom-from" className="text-muted">
              from:
            </label>
            <input
              id="custom-from"
              type="date"
              value={fromInput}
              max={toInput || todayIso()}
              onChange={(e) => setFromInput(e.target.value)}
              className="border border-black/20 px-2 py-1.5"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="custom-to" className="text-muted">
              to:
            </label>
            <input
              id="custom-to"
              type="date"
              value={toInput}
              min={fromInput}
              max={todayIso()}
              onChange={(e) => setToInput(e.target.value)}
              className="border border-black/20 px-2 py-1.5"
            />
          </div>
          <button
            type="button"
            onClick={applyCustomRange}
            className="bg-ink text-bone px-3 py-1.5 hover:opacity-90"
          >
            Apply
          </button>
          {isCustomActive && (
            <button
              type="button"
              onClick={() => {
                setShowCustom(false);
                setParam("range", "current-month");
              }}
              className="border border-black/20 px-3 py-1.5 hover:bg-black/5"
            >
              Clear
            </button>
          )}
          {customError && (
            <span role="alert" className="text-red-600">
              {customError}
            </span>
          )}
          <span className="text-muted ml-auto">Up to 2 years.</span>
        </div>
      )}
    </ClipFrame>
  );
}
