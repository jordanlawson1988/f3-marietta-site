"use client";

import { useEffect, useMemo, useState } from "react";
import { AOCard } from "@/components/ui/AOCard";
import { groupWorkoutsByAo, type AoGroup } from "@/lib/workouts/scheduleDisplay";
import { useScrollToId } from "@/lib/useScrollToId";
import type { WorkoutWithRegion } from "@/types/workout";

type Props = { workouts: WorkoutWithRegion[] };

const DAYS: Array<{ key: number | "all"; label: string }> = [
  { key: "all", label: "All" },
  { key: 1, label: "Mon" },
  { key: 2, label: "Tue" },
  { key: 3, label: "Wed" },
  { key: 4, label: "Thu" },
  { key: 5, label: "Fri" },
  { key: 6, label: "Sat" },
];

type Group = AoGroup<WorkoutWithRegion>;

/**
 * The /workouts list: F3 Marietta's own workouts, then the nearby regions'
 * behind one button. Nearby is most of the list and not what most visitors
 * came for, so it stays shut until someone asks: by the button, by a search,
 * by picking a day Marietta does not meet, or by a link to one of its cards.
 */
export function WorkoutsFilter({ workouts }: Props) {
  const [activeDay, setActiveDay] = useState<number | "all">("all");
  const [search, setSearch] = useState("");
  const [nearbyOpen, setNearbyOpen] = useState(false);

  // Card ids are fixed here, before any filter, so a link to a card works
  // whatever is filtered. Marietta goes first and keeps the plain id.
  const { home, nearby } = useMemo(() => {
    const home = groupWorkoutsByAo(workouts.filter((w) => w.region_slug === "marietta"));
    const nearby = groupWorkoutsByAo(
      workouts.filter((w) => w.region_slug !== "marietta"),
      home.map((g) => g.id),
    );
    return { home, nearby };
  }, [workouts]);

  // A link straight to a nearby card (from search) opens the nearby list.
  const scrollToId = useScrollToId();
  useEffect(() => {
    const openForHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id || !nearby.some((g) => g.id === id)) return;
      setNearbyOpen(true);
      scrollToId(id);
    };
    openForHash();
    window.addEventListener("hashchange", openForHash);
    return () => window.removeEventListener("hashchange", openForHash);
  }, [nearby, scrollToId]);

  const needle = search.trim().toLowerCase();
  const matches = (g: Group) =>
    (activeDay === "all" || g.sessions.some((s) => s.day_of_week === activeDay)) &&
    (!needle ||
      [g.first.ao_name, g.first.location_name ?? "", g.first.address, g.first.region_name].some((field) =>
        field.toLowerCase().includes(needle),
      ));

  const homeShown = home.filter(matches);
  const nearbyMatching = nearby.filter(matches);
  // Open when asked for, when searching, or when Marietta has nothing that
  // day. Never open on nothing: that would be a heading with no cards.
  const showNearby = nearbyMatching.length > 0 && (nearbyOpen || needle !== "" || homeShown.length === 0);

  return (
    <div>
      <div className="flex flex-wrap gap-2 items-center mb-8">
        {DAYS.map((d) => {
          const isOn = d.key === activeDay;
          return (
            <button
              key={String(d.key)}
              type="button"
              onClick={() => setActiveDay(d.key)}
              aria-pressed={isOn}
              className={`px-4 py-2 border font-mono text-[11px] tracking-[.12em] uppercase transition-colors ${
                isOn ? "bg-ink text-bone border-ink" : "bg-transparent text-ink border-line-soft hover:border-ink"
              }`}
            >
              {d.label}
            </button>
          );
        })}
        <div className="relative w-full sm:w-auto sm:ml-auto sm:min-w-[280px]">
          <svg viewBox="0 0 20 20" className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted" fill="currentColor" aria-hidden="true">
            <path d="M13.5 12a5 5 0 1 0-1.5 1.5l3 3a1 1 0 0 0 1.5-1.5l-3-3zM9 13a4 4 0 1 1 0-8 4 4 0 0 1 0 8z" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or address"
            aria-label="Search workouts by name or address"
            className="w-full pl-9 pr-4 py-2 border border-line-soft bg-transparent font-mono text-[12px] tracking-[.08em] uppercase focus:outline-none focus:border-ink"
          />
        </div>
      </div>

      {homeShown.length + nearbyMatching.length === 0 ? (
        <div className="py-16 text-center text-muted font-mono text-[12px] tracking-[.15em] uppercase">
          No workouts match. Try another day.
        </div>
      ) : (
        <>
          {homeShown.length > 0 ? (
            <RegionGroup heading="F3 Marietta" tone="primary" groups={homeShown} />
          ) : (
            <p className="mb-10 text-[15px] text-muted" data-testid="no-home-workouts">
              F3 Marietta has no workout that day. These nearby regions do.
            </p>
          )}

          {/* Kept in the page while shut, so a link to a nearby card still
              has a card to point at. */}
          <div hidden={!showNearby} className={homeShown.length > 0 ? "mt-16" : ""} data-testid="nearby-regions">
            <RegionGroup heading="Nearby regions" tone="secondary" groups={nearbyMatching} />
          </div>

          {nearbyMatching.length > 0 && !needle && homeShown.length > 0 && (
            <div className="mt-10 flex justify-center">
              <button
                type="button"
                onClick={() => setNearbyOpen((open) => !open)}
                aria-expanded={showNearby}
                className="min-h-[44px] px-5 border border-line-soft font-mono text-[11px] tracking-[.15em] uppercase text-ink hover:border-ink transition-colors"
              >
                {showNearby ? "Hide nearby regions" : `Show ${nearbyMatching.length} nearby locations`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

type RegionGroupProps = {
  heading: string;
  tone: "primary" | "secondary";
  groups: Group[];
};

function RegionGroup({ heading, tone, groups }: RegionGroupProps) {
  const headingId = `region-${heading.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <section aria-labelledby={headingId}>
      <header className="flex items-center gap-3 mb-6 pb-4 border-b border-line-soft">
        <span className={`inline-block h-[10px] w-[10px] ${tone === "primary" ? "bg-steel" : "bg-ink/20"}`} aria-hidden="true" />
        <h2 id={headingId} className="font-display font-bold uppercase text-[22px] md:text-[26px] tracking-[-.01em]">
          {heading}
        </h2>
      </header>

      {/* minmax min must stay BELOW the smallest realistic grid container
          width — section padding + region group rules eat into the viewport.
          On a 320px-class phone (iPhone SE) the available grid is ~260px;
          using a 260px floor keeps cards from overflowing horizontally
          (body has overflow-x:hidden, so overflow == invisible content). */}
      <div className="grid gap-5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
        {groups.map((g) => (
          <AOCard key={g.id} ao={g} regionLabel={tone === "secondary" ? g.first.region_name.toUpperCase() : undefined} />
        ))}
      </div>
    </section>
  );
}
