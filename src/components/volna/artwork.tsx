"use client";

import { useState } from "react";
import { Music2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface ArtworkProps {
  src: string | null;
  alt: string;
  className?: string;
  rounded?: string;
  /** decorative covers are hidden from screen readers */
  decorative?: boolean;
}

export function Artwork({ src, alt, className, rounded = "rounded-xl", decorative = false }: ArtworkProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        aria-hidden={decorative}
        className={cn(
          "flex items-center justify-center bg-gradient-to-br from-violet-600/40 to-blue-600/40",
          rounded,
          className
        )}
      >
        <Music2 className="h-[38%] w-[38%] text-white/50" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={decorative ? "" : alt}
      aria-hidden={decorative || undefined}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      className={cn("object-cover select-none", rounded, className)}
    />
  );
}
