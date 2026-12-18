"use client";

import React, { useEffect, useRef } from "react";

interface AmbientOrbProps {
  className?: string;
  size?: "sm" | "md" | "lg";
  parallax?: boolean;
}

const SIZE_MAP: Record<NonNullable<AmbientOrbProps["size"]>, string> = {
  sm: "h-44 w-44",
  md: "h-72 w-72",
  lg: "h-[26rem] w-[26rem]",
};

export function AmbientOrb({
  className = "",
  size = "lg",
  parallax = true,
}: AmbientOrbProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!parallax || typeof window === "undefined") return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motionQuery.matches) return;

    let frameId: number | null = null;
    let targetX = 0;
    let targetY = 0;

    const handlePointerMove = (event: PointerEvent) => {
      const nx = event.clientX / window.innerWidth - 0.5;
      const ny = event.clientY / window.innerHeight - 0.5;
      targetX = nx * 16;
      targetY = ny * 16;

      if (frameId === null) {
        frameId = window.requestAnimationFrame(() => {
          if (containerRef.current) {
            containerRef.current.style.transform = `translate3d(${targetX.toFixed(2)}px, ${targetY.toFixed(2)}px, 0)`;
          }
          frameId = null;
        });
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
      }
    };
  }, [parallax]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none select-none transition-transform duration-500 ease-out ${SIZE_MAP[size]} ${className}`}
    >
      <div className="ws-orb-float relative h-full w-full">
        {/* Soft atmospheric halo */}
        <div
          className="absolute inset-4 rounded-full blur-2xl"
          style={{
            background:
              "radial-gradient(circle at 35% 30%, rgba(162, 186, 224, 0.34), rgba(59, 91, 140, 0.08) 58%, rgba(244, 246, 250, 0) 76%)",
          }}
        />

        {/* 3D Translucent Glass Sphere */}
        <div
          className="absolute inset-8 rounded-full border border-white/80"
          style={{
            background:
              "radial-gradient(circle at 30% 26%, rgba(255, 255, 255, 0.92) 0%, rgba(235, 241, 250, 0.56) 36%, rgba(188, 206, 232, 0.28) 72%, rgba(59, 91, 140, 0.14) 100%)",
            boxShadow:
              "inset -18px -22px 42px rgba(59, 91, 140, 0.14), inset 14px 16px 32px rgba(255, 255, 255, 0.92), 0 24px 60px -22px rgba(59, 91, 140, 0.22)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
          }}
        >
          {/* Specular highlight */}
          <div
            className="absolute left-[18%] top-[14%] h-[24%] w-[34%] -rotate-12 rounded-full"
            style={{
              background:
                "linear-gradient(180deg, rgba(255, 255, 255, 0.85) 0%, rgba(255, 255, 255, 0) 100%)",
              filter: "blur(4px)",
            }}
          />
        </div>

        {/* Orbital SVG Rings */}
        <svg
          viewBox="0 0 320 320"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient
              id="ws-orbit-grad-a"
              x1="28"
              y1="80"
              x2="292"
              y2="240"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#3B5B8C" stopOpacity="0.34" />
              <stop offset="48%" stopColor="#FFFFFF" stopOpacity="0.82" />
              <stop offset="100%" stopColor="#3B5B8C" stopOpacity="0.16" />
            </linearGradient>
            <linearGradient
              id="ws-orbit-grad-b"
              x1="60"
              y1="260"
              x2="260"
              y2="60"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#5C6475" stopOpacity="0.24" />
              <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.7" />
              <stop offset="100%" stopColor="#3B5B8C" stopOpacity="0.12" />
            </linearGradient>
          </defs>

          <g className="ws-orb-ring">
            <ellipse
              cx="160"
              cy="160"
              rx="142"
              ry="58"
              transform="rotate(-22 160 160)"
              stroke="url(#ws-orbit-grad-a)"
              strokeWidth="1.15"
            />
            <circle cx="290" cy="108" r="3" fill="#3B5B8C" fillOpacity="0.45" />
          </g>

          <ellipse
            cx="160"
            cy="160"
            rx="126"
            ry="44"
            transform="rotate(28 160 160)"
            stroke="url(#ws-orbit-grad-b)"
            strokeWidth="1"
            strokeDasharray="4 6"
          />
        </svg>
      </div>
    </div>
  );
}
