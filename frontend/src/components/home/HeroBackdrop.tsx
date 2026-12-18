"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useReducedMotion, type MotionValue } from "framer-motion";
import { StaticGrid } from "./StaticGrid";

// Three.js and React Three Fiber download only when this chunk is requested.
const HeroGrid = dynamic(() => import("./HeroGrid"), { ssr: false });

function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function HeroBackdrop({ progress }: { progress: MotionValue<number> }) {
  const reduced = !!useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [mount, setMount] = useState(false);
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(true);
  const [lite, setLite] = useState(false);

  useEffect(() => {
    if (!hasWebGL()) return;
    const start = () => {
      setLite(window.matchMedia("(max-width: 767px), (pointer: coarse)").matches);
      setMount(true);
    };
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(start, { timeout: 1500 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(start, 300);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setActive(entry.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} aria-hidden="true" className="absolute inset-0">
      <StaticGrid visible={!ready} />
      {mount && (
        <HeroGrid progress={progress} lite={lite} reduced={reduced} active={active} onReady={() => setReady(true)} />
      )}
    </div>
  );
}
