"use client";

import { useEffect, useRef } from "react";

export interface PastelShaderBackgroundProps {
  variant?: "hero" | "ambient";
  className?: string;
  opacity?: number;
}

const VERTEX_SHADER = `
  attribute vec2 a_position;
  varying vec2 v_uv;

  void main() {
    v_uv = a_position * 0.5 + 0.5;
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;
  uniform vec2 u_resolution;
  uniform float u_time;
  uniform float u_strength;
  varying vec2 v_uv;

  vec2 hash2(vec2 p) {
    return fract(sin(vec2(
      dot(p, vec2(127.1, 311.7)),
      dot(p, vec2(269.5, 183.3))
    )) * 43758.5453);
  }

  void main() {
    vec2 pixel = v_uv * u_resolution;
    vec2 centered = (v_uv - 0.5) * vec2(u_resolution.x / u_resolution.y, 1.0);
    float wave = sin(centered.x * 5.2 + u_time * 0.16 + sin(centered.y * 3.2))
      + cos(centered.y * 5.0 - centered.x * 2.4 - u_time * 0.11) * 0.55;
    float wash = sin(centered.x * 2.6 + centered.y * 2.2 + u_time * 0.08);

    vec2 grid = pixel / 12.0;
    vec2 cellId = floor(grid);
    vec2 cellRandom = hash2(cellId);
    vec2 drift = vec2(
      sin(centered.y * 3.4 + centered.x * 1.2 + u_time * 0.05),
      cos(centered.x * 2.8 - centered.y * 2.1 - u_time * 0.04)
    );
    vec2 jitter = (cellRandom - 0.5) * 0.56 + drift * 0.34;
    vec2 cellPosition = fract(grid + jitter) - 0.5;
    float lowFrequency = 0.5 + 0.5 * sin(centered.x * 3.1 + centered.y * 2.7 + u_time * 0.035);
    float depth = 0.72 + 0.28 * smoothstep(-0.85, 0.95, wave);

    vec3 lavender = vec3(0.73, 0.67, 0.96);
    vec3 sky = vec3(0.57, 0.78, 0.98);
    vec3 pink = vec3(0.96, 0.73, 0.84);
    vec3 peach = vec3(1.0, 0.84, 0.70);
    vec3 tint = mix(lavender, sky, smoothstep(-1.0, 0.85, wave));
    tint = mix(tint, pink, smoothstep(0.0, 1.0, wash) * 0.48);
    tint = mix(tint, peach, smoothstep(0.48, 1.0, wave) * 0.24);

    float radius = (0.06 + cellRandom.x * 0.06 + lowFrequency * 0.02)
      * mix(0.84, 1.16, depth);
    float dot = 1.0 - smoothstep(radius, radius + 0.025, length(cellPosition));
    float edgeFade = 1.0 - smoothstep(0.38, 0.72, abs(centered.y));
    float dotAlpha = dot * (0.28 + smoothstep(-0.3, 1.0, wave) * 0.16)
      * edgeFade * u_strength * (0.52 + cellRandom.y * 0.48)
      * (0.58 + lowFrequency * 0.42) * depth;
    float hazeAlpha = (0.045 + smoothstep(-0.8, 1.25, wave) * 0.06)
      * edgeFade * u_strength;
    float alpha = dotAlpha + hazeAlpha * (1.0 - dotAlpha);

    gl_FragColor = vec4(tint * alpha, alpha);
  }
`;

function seededNoise(seed: number): number {
  let value = seed >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  value ^= value >>> 16;
  return (value >>> 0) / 4294967296;
}

const FALLBACK_DOTS = Array.from({ length: 460 }, (_, index) => {
  const x = (seededNoise(index + 1) * 1440).toFixed(1);
  const y = (seededNoise(index + 501) * 900).toFixed(1);
  const radius = (0.85 + seededNoise(index + 1001) * 1.1).toFixed(2);
  const opacity = (0.17 + seededNoise(index + 1501) * 0.2).toFixed(2);
  return `<circle cx="${x}" cy="${y}" r="${radius}" fill="#7567b2" fill-opacity="${opacity}"/>`;
}).join("");

const FALLBACK_SVG = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
    ${FALLBACK_DOTS}
  </svg>
`;

const FALLBACK_BACKGROUND = [
  `url("data:image/svg+xml,${encodeURIComponent(FALLBACK_SVG)}")`,
  "radial-gradient(ellipse at 74% 69%, rgba(196, 184, 255, 0.48), transparent 54%)",
  "radial-gradient(ellipse at 36% 76%, rgba(169, 216, 250, 0.4), transparent 50%)",
  "radial-gradient(ellipse at 83% 30%, rgba(244, 197, 220, 0.3), transparent 46%)",
].join(", ");

function createShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;

  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl: WebGLRenderingContext): WebGLProgram | null {
  const vertexShader = createShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!vertexShader || !fragmentShader) {
    if (vertexShader) gl.deleteShader(vertexShader);
    if (fragmentShader) gl.deleteShader(fragmentShader);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    return null;
  }

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    return null;
  }

  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);
  return program;
}

export function PastelShaderBackground({
  variant = "ambient",
  className = "",
  opacity,
}: PastelShaderBackgroundProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let gl: WebGLRenderingContext | null = null;
    try {
      gl = canvas.getContext("webgl", {
        alpha: true,
        antialias: false,
        depth: false,
        powerPreference: "low-power",
        stencil: false,
      });
    } catch {
      return;
    }
    if (!gl) return;

    const program = createProgram(gl);
    const buffer = gl.createBuffer();
    if (!program || !buffer) {
      if (program) gl.deleteProgram(program);
      if (buffer) gl.deleteBuffer(buffer);
      return;
    }

    const positionLocation = gl.getAttribLocation(program, "a_position");
    const resolutionLocation = gl.getUniformLocation(program, "u_resolution");
    const timeLocation = gl.getUniformLocation(program, "u_time");
    const strengthLocation = gl.getUniformLocation(program, "u_strength");
    const positions = new Float32Array([
      -1, -1, 1, -1, -1, 1,
      -1, 1, 1, -1, 1, 1,
    ]);

    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    gl.useProgram(program);
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let prefersReducedMotion = motionQuery.matches;
    let isDocumentHidden = document.visibilityState === "hidden";
    let isInViewport = true;
    let contextLost = false;
    let frameId: number | null = null;
    let time = 0;
    let lastTimestamp = performance.now();

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      gl?.viewport(0, 0, canvas.width, canvas.height);
      drawFrame(time);
    };

    const drawFrame = (frameTime: number) => {
      if (!gl || contextLost || gl.isContextLost()) return;
      const rect = container.getBoundingClientRect();
      gl.useProgram(program);
      gl.uniform2f(resolutionLocation, Math.max(1, rect.width), Math.max(1, rect.height));
      gl.uniform1f(timeLocation, frameTime);
      gl.uniform1f(strengthLocation, variant === "hero" ? 1 : 0.68);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      canvas.style.visibility = "visible";
    };

    const shouldAnimate = () =>
      !prefersReducedMotion && !isDocumentHidden && isInViewport && !contextLost;

    const stop = () => {
      if (frameId !== null) {
        window.cancelAnimationFrame(frameId);
        frameId = null;
      }
    };

    const tick = (now: number) => {
      if (!shouldAnimate()) {
        frameId = null;
        return;
      }
      time += Math.min((now - lastTimestamp) / 1000, 0.05) * 0.22;
      lastTimestamp = now;
      drawFrame(time);
      frameId = window.requestAnimationFrame(tick);
    };

    const renderAndSchedule = () => {
      stop();
      drawFrame(time);
      if (shouldAnimate()) {
        lastTimestamp = performance.now();
        frameId = window.requestAnimationFrame(tick);
      }
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      renderAndSchedule();
    };
    const handleVisibilityChange = () => {
      isDocumentHidden = document.visibilityState === "hidden";
      if (isDocumentHidden) stop();
      else renderAndSchedule();
    };
    const handleContextLost = () => {
      contextLost = true;
      canvas.style.visibility = "hidden";
      stop();
    };

    const resizeObserver = typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(resize)
      : null;
    resizeObserver?.observe(container);
    if (!resizeObserver) window.addEventListener("resize", resize);

    const intersectionObserver = new IntersectionObserver(([entry]) => {
      isInViewport = entry.isIntersecting;
      if (isInViewport) renderAndSchedule();
      else stop();
    }, { rootMargin: "80px" });
    intersectionObserver.observe(container);

    if (motionQuery.addEventListener) {
      motionQuery.addEventListener("change", handleMotionChange);
    } else {
      motionQuery.addListener(handleMotionChange);
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    canvas.addEventListener("webglcontextlost", handleContextLost);

    resize();
    renderAndSchedule();

    return () => {
      stop();
      resizeObserver?.disconnect();
      intersectionObserver.disconnect();
      if (!resizeObserver) window.removeEventListener("resize", resize);
      if (motionQuery.removeEventListener) {
        motionQuery.removeEventListener("change", handleMotionChange);
      } else {
        motionQuery.removeListener(handleMotionChange);
      }
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      gl?.deleteBuffer(buffer);
      gl?.deleteProgram(program);
    };
  }, [variant]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 select-none overflow-hidden ${className}`}
      style={{
        backgroundImage: FALLBACK_BACKGROUND,
        backgroundPosition: "center",
        backgroundSize: "cover, auto, auto, auto",
        opacity: opacity ?? (variant === "hero" ? 0.9 : 0.7),
      }}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full"
        style={{ visibility: "hidden" }}
      />
    </div>
  );
}
