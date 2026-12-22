"use client";

import Image, { type ImageProps } from "next/image";
import { useCallback, useState } from "react";
import { GENERIC_BACKBLAST_FALLBACK } from "@/lib/backblast/getBackblastImage";

/**
 * A backblast photo that swaps to the generic image when its file is gone
 * (Slackblast deletes some of its uploads). The ref covers a photo that
 * failed before React hydrated, when onError has already been missed.
 */
export function PhotoWithFallback({ src, alt, ...rest }: ImageProps & { src: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;
  const check = useCallback(
    (img: HTMLImageElement | null) => {
      if (img?.complete && img.naturalWidth === 0 && img.currentSrc) setFailedSrc(src);
    },
    [src],
  );
  return (
    <Image
      {...rest}
      ref={check}
      src={failed ? GENERIC_BACKBLAST_FALLBACK : src}
      alt={alt}
      onError={() => setFailedSrc(src)}
    />
  );
}
