"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";
import type { MotionValue } from "framer-motion";

const VERT = /* glsl */ `
  uniform float uTime;
  uniform vec2 uMouse;
  uniform float uAmp;
  uniform float uPhase;
  uniform float uMouseStrength;
  varying float vHeight;
  varying float vFade;

  float terrain(vec2 p) {
    float a = sin(p.x * 0.24 + uTime * 0.16 + uPhase) * cos(p.y * 0.22 - uTime * 0.12);
    float b = sin(p.x * 0.62 + p.y * 0.48 + uTime * 0.22) * 0.34;
    float c = sin(length(p - vec2(6.0, -8.0)) * 0.7 - uTime * 0.26) * 0.3;
    return (a + b + c) * uAmp;
  }

  void main() {
    vec3 p = position;
    float y = terrain(p.xz);
    float d = distance(p.xz, uMouse);
    y += exp(-d * d * 0.05) * uMouseStrength;
    p.y = y;
    vHeight = y;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float dist = -mv.z;
    float edge = 1.0 - smoothstep(34.0, 46.0, abs(p.x));
    vFade = smoothstep(62.0, 16.0, dist) * edge;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uAccent;
  uniform float uAlpha;
  uniform float uAccentOn;
  varying float vHeight;
  varying float vFade;

  void main() {
    float hot = step(0.7, vHeight) * uAccentOn;
    vec3 col = hot > 0.5 ? uAccent : uBase;
    gl_FragColor = vec4(col, clamp(uAlpha * vFade * (hot > 0.5 ? 1.25 : 1.0), 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

function buildGrid(cols: number, rows: number, width: number, depth: number) {
  const p: number[] = [];
  const dx = width / cols;
  const dz = depth / rows;
  for (let r = 0; r <= rows; r++) {
    const z = -depth / 2 + r * dz;
    for (let c = 0; c < cols; c++) {
      const x = -width / 2 + c * dx;
      p.push(x, 0, z, x + dx, 0, z);
    }
  }
  for (let c = 0; c <= cols; c++) {
    const x = -width / 2 + c * dx;
    for (let r = 0; r < rows; r++) {
      const z = -depth / 2 + r * dz;
      p.push(x, 0, z, x, 0, z + dz);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  return g;
}

type LayerConfig = {
  y: number;
  amp: number;
  phase: number;
  alpha: number;
  color: string;
  accent: boolean;
  mouse: number;
  scale: number;
};

// Two layers give depth: a pale lavender plane below, a sky-blue plane above with violet crests.
const LAYERS: LayerConfig[] = [
  { y: -3.4, amp: 1.7, phase: 2.1, alpha: 0.55, color: "#B9B0F5", accent: false, mouse: 0.5, scale: 0.55 },
  { y: 0, amp: 1.15, phase: 0, alpha: 0.85, color: "#7FA8F2", accent: true, mouse: 1.2, scale: 1 },
];

const GROUP_Z = -22;

type SharedState = {
  time: number;
  tx: number;
  ty: number;
  mx: number;
  my: number;
  ndc: THREE.Vector2;
  mouseWorld: THREE.Vector2;
  hasPointer: boolean;
};

function Scene({
  progress,
  lite,
  reduced,
}: {
  progress: MotionValue<number>;
  lite: boolean;
  reduced: boolean;
}) {
  const shared = useRef<SharedState>({
    time: 4,
    tx: 0,
    ty: 0,
    mx: 0,
    my: 0,
    ndc: new THREE.Vector2(),
    mouseWorld: new THREE.Vector2(999, 999),
    hasPointer: false,
  });

  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  const hit = useMemo(() => new THREE.Vector3(), []);

  const activeLayers = useMemo(() => (lite ? LAYERS.slice(1) : LAYERS), [lite]);

  const geometries = useMemo(
    () =>
      activeLayers.map((cfg) => {
        const cols = Math.round((lite ? 44 : 96) * cfg.scale);
        const rows = Math.round((lite ? 34 : 76) * cfg.scale);
        return buildGrid(cols, rows, 96, 76);
      }),
    [activeLayers, lite],
  );

  const materialRefs = useRef<Array<THREE.ShaderMaterial | null>>([]);
  const shaderArgs = useMemo(
    () =>
      activeLayers.map((cfg) => ({
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uMouse: { value: new THREE.Vector2(999, 999) },
          uAmp: { value: cfg.amp },
          uPhase: { value: cfg.phase },
          uAlpha: { value: cfg.alpha },
          uBase: { value: new THREE.Color(cfg.color) },
          uAccent: { value: new THREE.Color("#6C5CE7") },
          uAccentOn: { value: cfg.accent ? 1 : 0 },
          uMouseStrength: { value: cfg.mouse },
        },
      })),
    [activeLayers],
  );

  useEffect(() => {
    return () => {
      for (const g of geometries) g.dispose();
    };
  }, [geometries]);

  useEffect(() => {
    if (reduced) return;
    const onMove = (e: PointerEvent) => {
      const s = shared.current;
      s.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
      s.tx = s.ndc.x;
      s.ty = s.ndc.y;
      s.hasPointer = true;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [reduced]);

  useFrame(({ camera }, delta) => {
    const s = shared.current;
    if (!reduced) s.time += Math.min(delta, 0.05);
    s.mx += (s.tx - s.mx) * 0.05;
    s.my += (s.ty - s.my) * 0.05;
    const p = progress.get();

    // A high, shallow camera lets the terrain fill the whole opening screen.
    camera.position.set(s.mx * 2, 5.2 + p * 3.2 - s.my * 0.6, 15 - p * 5);
    camera.lookAt(s.mx * 0.6, -0.8 - p * 2.4, -9);
    camera.updateMatrixWorld();

    if (s.hasPointer) {
      raycaster.setFromCamera(s.ndc, camera);
      if (raycaster.ray.intersectPlane(plane, hit)) s.mouseWorld.set(hit.x, hit.z - GROUP_Z);
    }

    for (let i = 0; i < activeLayers.length; i++) {
      const mat = materialRefs.current[i];
      if (!mat) continue;
      mat.uniforms.uTime.value = s.time;
      mat.uniforms.uMouse.value.copy(s.mouseWorld);
      mat.uniforms.uAmp.value = activeLayers[i].amp * (1 + p * 0.6);
    }
  });

  return (
    <group position={[0, 0, GROUP_Z]}>
      {activeLayers.map((cfg, i) => (
        <lineSegments key={i} geometry={geometries[i]} position={[0, cfg.y, 0]} frustumCulled={false}>
          <shaderMaterial
            ref={(el) => {
              materialRefs.current[i] = el;
            }}
            args={[shaderArgs[i]]}
          />
        </lineSegments>
      ))}
    </group>
  );
}

export type HeroGridProps = {
  progress: MotionValue<number>;
  lite: boolean;
  reduced: boolean;
  active: boolean;
  onReady: () => void;
};

export default function HeroGrid({ progress, lite, reduced, active, onReady }: HeroGridProps) {
  return (
    <Canvas
      className="!absolute inset-0"
      dpr={lite ? [1, 1.25] : [1, 1.75]}
      gl={{ antialias: !lite, alpha: true, powerPreference: "high-performance" }}
      camera={{ position: [0, 5.2, 15], fov: 52, near: 0.1, far: 140 }}
      frameloop={active && !reduced ? "always" : "demand"}
      onCreated={onReady}
    >
      <Scene progress={progress} lite={lite} reduced={reduced} />
    </Canvas>
  );
}
