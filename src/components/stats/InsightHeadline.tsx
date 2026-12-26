type Props = { sentence: string };

/** The page in one sentence. */
export function InsightHeadline({ sentence }: Props) {
  return (
    <div className="mb-6 p-5 border border-line-soft bg-bone-2/60">
      <p className="font-display font-medium text-[20px] leading-tight tracking-[-.01em] text-ink">
        {sentence}
      </p>
    </div>
  );
}
