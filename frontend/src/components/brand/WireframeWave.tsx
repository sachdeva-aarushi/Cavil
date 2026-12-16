"use client";

import React, { useEffect, useRef } from "react";

interface WireframeWaveProps {
  variant?: "hero" | "ambient";
  className?: string;
}

/**
 * Lightweight 3D wireframe terrain/wave rendered on HTML5 Canvas.
 * Respects `prefers-reduced-motion`, pauses when tab is hidden,
 * and never intercepts pointer events or screen readers.
 */
export function WireframeWave({
  variant = "hero",
  className = "",
}: WireframeWaveProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let prefersReduced = motionQuery.matches;
    let isHidden = document.visibilityState === "hidden";
    let rafId: number | null = null;
    let time = 0;

    const isHero = variant === "hero";
    const cols = isHero ? 44 : 36;
    const rows = isHero ? 26 : 20;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const heightAt = (nx: number, nz: number, t: number) => {
      const wave1 = Math.sin(nx * 5.2 + t * 0.45) * Math.cos(nz * 3.8 - t * 0.3);
      const wave2 = Math.sin((nx * 2.7 - nz * 4.4) + t * 0.25) * 0.55;
      const ridge = Math.cos(nx * 8.0 + nz * 2.5 + t * 0.18) * 0.22;
      return (wave1 + wave2 + ridge) * (isHero ? 0.16 : 0.12);
    };

    const drawFrame = (t: number) => {
      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      if (width <= 0 || height <= 0) return;

      ctx.clearRect(0, 0, width, height);

      // Perspective projection parameters
      const fov = width * 0.72;
      const camY = isHero ? 0.46 : 0.52;
      const camZ = 1.65;
      const yOffset = isHero ? height * 0.56 : height * 0.58;

      const points: { x: number; y: number; depth: number }[][] = [];

      for (let r = 0; r <= rows; r++) {
        const rowPts: { x: number; y: number; depth: number }[] = [];
        const nz = r / rows; // 0 (near) to 1 (far)
        const worldZ = 0.25 + nz * 2.35;

        for (let c = 0; c <= cols; c++) {
          const nx = c / cols - 0.5; // -0.5 to 0.5
          const worldX = nx * 3.1;
          const worldY = heightAt(nx, nz, t);

          const dz = worldZ + camZ * 0.15;
          const scale = fov / (dz + 0.85);
          const screenX = width * 0.5 + worldX * scale;
          const screenY = yOffset + (camY - worldY) * scale - nz * height * 0.22;

          rowPts.push({ x: screenX, y: screenY, depth: nz });
        }
        points.push(rowPts);
      }

      // Subtle vertical edge fade mask via stroke alpha
      const baseGrayAlpha = isHero ? 0.22 : 0.11;
      const accentAlpha = isHero ? 0.55 : 0.26;

      ctx.lineWidth = isHero ? 0.9 : 0.75;

      // Draw latitude (horizontal) mesh lines
      for (let r = 0; r <= rows; r++) {
        const nz = r / rows;
        const depthFade = 1 - nz * 0.65;
        // Sparse terracotta accent curves on selected rows
        const isAccentRow = r === 5 || r === 11 || r === 17;

        ctx.beginPath();
        for (let c = 0; c <= cols; c++) {
          const p = points[r][c];
          if (c === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }

        if (isAccentRow) {
          ctx.strokeStyle = `rgba(198, 90, 50, ${(accentAlpha * depthFade).toFixed(3)})`;
        } else {
          ctx.strokeStyle = `rgba(255, 255, 255, ${(baseGrayAlpha * depthFade).toFixed(3)})`;
        }
        ctx.stroke();
      }

      // Draw longitude (vertical) mesh lines
      for (let c = 0; c <= cols; c++) {
        const isAccentCol = c === 12 || c === 28;
        ctx.beginPath();
        for (let r = 0; r <= rows; r++) {
          const p = points[r][c];
          if (r === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        }

        if (isAccentCol) {
          ctx.strokeStyle = `rgba(198, 90, 50, ${(accentAlpha * 0.65).toFixed(3)})`;
        } else {
          ctx.strokeStyle = `rgba(215, 215, 211, ${(baseGrayAlpha * 0.62).toFixed(3)})`;
        }
        ctx.stroke();
      }
    };

    let lastTimestamp = performance.now();

    const tick = (now: number) => {
      const dt = Math.min((now - lastTimestamp) / 1000, 0.05);
      lastTimestamp = now;

      if (!prefersReduced && !isHidden) {
        time += dt * 0.55;
        drawFrame(time);
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const startOrRenderStatic = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      drawFrame(time);
      if (!prefersReduced && !isHidden) {
        lastTimestamp = performance.now();
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      prefersReduced = e.matches;
      startOrRenderStatic();
    };

    const handleVisibilityChange = () => {
      isHidden = document.visibilityState === "hidden";
      if (!isHidden) {
        startOrRenderStatic();
      } else if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    resize();
    startOrRenderStatic();

    const observer = new ResizeObserver(() => {
      resize();
      drawFrame(time);
    });
    observer.observe(canvas);

    motionQuery.addEventListener("change", handleMotionChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      observer.disconnect();
      motionQuery.removeEventListener("change", handleMotionChange);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [variant]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none select-none block h-full w-full ${className}`}
    />
  );
}
