import type { F3EventRow } from "@/lib/backblast/getBackblastsPaginated";
import { summarizeBackblast } from "@/lib/backblast/summarizeBackblast";
import {
  buildBackblastSummaryLine,
  resolveStartTime,
  type ScheduleStartTimes,
} from "@/lib/backblast/backblastSummaryLine";

/** Display title plus the single summary line shown on every backblast card. */
export function getBackblastCardSummary(
  item: F3EventRow,
  schedule?: ScheduleStartTimes | null,
): { title: string; line: string } {
  const s = summarizeBackblast(item);
  return {
    title: s.title ?? "Backblast",
    line: buildBackblastSummaryLine({
      paxCount: s.paxCount,
      qName: s.qName,
      eventDate: item.event_date,
      time: resolveStartTime(item, schedule),
    }),
  };
}
