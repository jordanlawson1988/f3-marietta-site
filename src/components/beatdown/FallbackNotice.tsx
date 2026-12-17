import { FALLBACK_NOTICE } from '@/types/beatdown';

/**
 * Shown next to any draft that came back with a fallback reason. Deliberately
 * says nothing about why the model is down: the public gets the effect, not
 * the account details.
 */
export default function FallbackNotice() {
  return (
    <div
      role="status"
      className="border-[1.5px] border-brass bg-bone-2 px-5 py-4 text-ink md:px-8"
      data-testid="fallback-notice"
    >
      <p className="font-mono text-[10px] uppercase tracking-[.18em] text-rust">Template draft</p>
      <p className="mt-2 text-[15px] leading-relaxed">{FALLBACK_NOTICE}</p>
    </div>
  );
}
