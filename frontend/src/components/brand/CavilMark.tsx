import React from "react";

interface CavilMarkProps {
  showWordmark?: boolean;
  className?: string;
}

export function CavilMark({
  showWordmark = true,
  className = "",
}: CavilMarkProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Outer architectural frame */}
        <rect
          x="1.5"
          y="1.5"
          width="21"
          height="21"
          rx="2"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        {/* Opposing geometric planes representing claim & counter-claim */}
        <path
          d="M6.5 7.5H13.5L9.5 16.5H6.5V7.5Z"
          fill="currentColor"
        />
        <path
          d="M17.5 16.5H12.2L15.5 9.2H17.5V16.5Z"
          stroke="currentColor"
          strokeWidth="1.35"
        />
      </svg>
      {showWordmark && (
        <span className="font-sans text-sm font-semibold tracking-[0.2em] uppercase text-current">
          CAVIL
        </span>
      )}
    </span>
  );
}
