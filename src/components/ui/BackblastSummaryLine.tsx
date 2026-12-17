/** Summary segments joined by a middle dot; each segment never wraps internally. */
export function BackblastSummaryLine({ parts }: { parts: string[] }) {
  if (parts.length === 0) return null;
  return (
    <>
      {parts.map((part, i) => (
        <span key={i}>
          {i > 0 && <span aria-hidden="true">{" \u00B7 "}</span>}
          <span className="whitespace-nowrap">{part}</span>
        </span>
      ))}
    </>
  );
}
