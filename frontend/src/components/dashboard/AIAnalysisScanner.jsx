import React, { useRef, useMemo, useState, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { EffectComposer, Bloom } from "@react-three/postprocessing";
import * as THREE from "three";
import { motion, AnimatePresence } from "framer-motion";

/* ═══════════════════════════════════════════════════════════════════════════
   EduNexus AI Engine — Color Palette
   Deep violet / indigo / electric blue core with warm gold AI accent
═══════════════════════════════════════════════════════════════════════════ */
const VIOLET      = "#8b5cf6";
const INDIGO      = "#6366f1";
const BLUE        = "#3b82f6";
const CYAN        = "#06b6d4";
const LAVENDER    = "#a78bfa";
const GOLD_CORE   = "#F6C45E";
const GOLD_DIM    = "#d4a843";

/* pre-allocated THREE object — reused every frame, zero GC pressure */
const _dummy = new THREE.Object3D();

const SCANNING_MESSAGES = [
  "Reading PDF...",
  "Extracting Tables...",
  "OCR Detection...",
  "Detecting Modules...",
  "Matching Templates...",
  "Building Knowledge Graph...",
  "Running AI Engine...",
  "Validating Fields...",
  "Creating Smart Structure...",
  "Almost Ready...",
];

/* ═══════════════════════════════════════════════════════════════════════════
   PRECISION RING — a single ultra-thin torus with independent rotation
   All geometries are memoised; useFrame only mutates rotation quaternion.
═══════════════════════════════════════════════════════════════════════════ */
const PrecisionRing = React.memo(function PrecisionRing({
  radius,
  tube,
  color,
  emissiveIntensity,
  opacity,
  rotSpeed,       // [rx, ry, rz] radians / sec
  tiltAxis,       // initial euler [x, y, z]
}) {
  const ref = useRef();

  useFrame((_, delta) => {
    if (!ref.current) return;
    ref.current.rotation.x += rotSpeed[0] * delta;
    ref.current.rotation.y += rotSpeed[1] * delta;
    ref.current.rotation.z += rotSpeed[2] * delta;
  });

  return (
    <mesh ref={ref} rotation={tiltAxis}>
      <torusGeometry args={[radius, tube, 12, 80]} />
      <meshBasicMaterial
        color={color}
        transparent
        opacity={opacity}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
});

/* ═══════════════════════════════════════════════════════════════════════════
   ENERGY CORE — pulsing sphere with warm gold glow at center
═══════════════════════════════════════════════════════════════════════════ */
function EnergyCore() {
  const ref = useRef();
  const glowRef = useRef();

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (ref.current) {
      const s = 1 + Math.sin(t * 2.2) * 0.07;
      ref.current.scale.setScalar(s);
    }
    if (glowRef.current) {
      const gs = 1.3 + Math.sin(t * 1.6 + 1.0) * 0.12;
      glowRef.current.scale.setScalar(gs);
      glowRef.current.material.opacity = 0.10 + Math.sin(t * 2.8) * 0.04;
    }
  });

  return (
    <group>
      {/* Inner bright core */}
      <mesh ref={ref}>
        <sphereGeometry args={[0.14, 24, 24]} />
        <meshBasicMaterial
          color="#fffbe6"
          toneMapped={false}
        />
      </mesh>
      {/* Outer volumetric glow shell */}
      <mesh ref={glowRef}>
        <sphereGeometry args={[0.32, 16, 16]} />
        <meshBasicMaterial
          color={GOLD_CORE}
          transparent
          opacity={0.12}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
          side={THREE.BackSide}
        />
      </mesh>
    </group>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   ORBITAL PARTICLES — Points-based (single draw call, GPU-friendly)
   Each particle orbits on a unique 3D ellipse with phase offset.
═══════════════════════════════════════════════════════════════════════════ */
function OrbitalParticles({ count = 40 }) {
  const pointsRef = useRef();

  const { positions, meta } = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const m = [];
    for (let i = 0; i < count; i++) {
      const r = 0.7 + Math.random() * 1.1;
      const theta0 = Math.random() * Math.PI * 2;
      const phi0 = Math.acos(Math.random() * 2 - 1);
      const speed = 0.2 + Math.random() * 0.5;
      const tiltX = (Math.random() - 0.5) * Math.PI;
      const tiltZ = (Math.random() - 0.5) * Math.PI;
      m.push({ r, theta0, phi0, speed, tiltX, tiltZ });
      pos[i * 3] = 0;
      pos[i * 3 + 1] = 0;
      pos[i * 3 + 2] = 0;
    }
    return { positions: pos, meta: m };
  }, [count]);

  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return g;
  }, [positions]);

  useFrame((state) => {
    if (!pointsRef.current) return;
    const t = state.clock.elapsedTime;
    const posAttr = pointsRef.current.geometry.attributes.position;
    for (let i = 0; i < count; i++) {
      const p = meta[i];
      const angle = p.theta0 + t * p.speed;
      const x = p.r * Math.cos(angle);
      const y = p.r * Math.sin(angle) * Math.cos(p.tiltX);
      const z = p.r * Math.sin(angle) * Math.sin(p.tiltX) + Math.sin(t * 0.8 + i) * 0.08;
      posAttr.array[i * 3] = x;
      posAttr.array[i * 3 + 1] = y;
      posAttr.array[i * 3 + 2] = z;
    }
    posAttr.needsUpdate = true;
  });

  const mat = useMemo(
    () =>
      new THREE.PointsMaterial({
        color: LAVENDER,
        size: 0.03,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      }),
    []
  );

  return <points ref={pointsRef} geometry={geo} material={mat} />;
}

/* ═══════════════════════════════════════════════════════════════════════════
   SCAN ARC — thin partial-circle that sweeps around at varying speed
═══════════════════════════════════════════════════════════════════════════ */
function ScanArc({ radius, color, speed, arcLength = Math.PI * 0.55, tilt }) {
  const ref = useRef();

  const geo = useMemo(() => {
    const curve = new THREE.EllipseCurve(0, 0, radius, radius, 0, arcLength, false, 0);
    const pts = curve.getPoints(32);
    return new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y, 0)));
  }, [radius, arcLength]);

  useFrame((state) => {
    if (!ref.current) return;
    const t = state.clock.elapsedTime;
    ref.current.rotation.z = t * speed;
    ref.current.material.opacity = 0.12 + Math.sin(t * 2.5 + radius) * 0.06;
  });

  return (
    <line ref={ref} geometry={geo} rotation={tilt}>
      <lineBasicMaterial
        color={color}
        transparent
        opacity={0.15}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </line>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   NEURAL PULSE LINES — thin line segments connecting outer shell points,
   with opacity that fades in and out so they appear/disappear organically.
═══════════════════════════════════════════════════════════════════════════ */
function NeuralLines({ count = 8 }) {
  const groupRef = useRef();

  const lines = useMemo(() => {
    const arr = [];
    for (let i = 0; i < count; i++) {
      const r1 = 0.8 + Math.random() * 0.7;
      const r2 = 0.8 + Math.random() * 0.7;
      const a1 = Math.random() * Math.PI * 2;
      const a2 = Math.random() * Math.PI * 2;
      const p1 = Math.acos(Math.random() * 2 - 1);
      const p2 = Math.acos(Math.random() * 2 - 1);
      const pts = [
        new THREE.Vector3(
          r1 * Math.sin(p1) * Math.cos(a1),
          r1 * Math.sin(p1) * Math.sin(a1),
          r1 * Math.cos(p1)
        ),
        new THREE.Vector3(
          r2 * Math.sin(p2) * Math.cos(a2),
          r2 * Math.sin(p2) * Math.sin(a2),
          r2 * Math.cos(p2)
        ),
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      arr.push({ geo, phase: Math.random() * Math.PI * 2, speed: 0.6 + Math.random() * 1.2 });
    }
    return arr;
  }, [count]);

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = state.clock.elapsedTime;
    groupRef.current.children.forEach((child, i) => {
      const l = lines[i];
      if (l && child.material) {
        child.material.opacity = Math.max(0, Math.sin(t * l.speed + l.phase) * 0.18);
      }
    });
    // slow overall drift rotation to prevent static feel
    groupRef.current.rotation.y = t * 0.08;
    groupRef.current.rotation.x = Math.sin(t * 0.15) * 0.1;
  });

  return (
    <group ref={groupRef}>
      {lines.map((l, i) => (
        <line key={i} geometry={l.geo}>
          <lineBasicMaterial
            color={CYAN}
            transparent
            opacity={0.1}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </line>
      ))}
    </group>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   LIGHT PULSE DOTS — small bright dots that travel along ring paths
═══════════════════════════════════════════════════════════════════════════ */
function LightPulses({ count = 6 }) {
  const meshRef = useRef();

  const pulses = useMemo(() => {
    const arr = [];
    for (let i = 0; i < count; i++) {
      arr.push({
        radius: 0.6 + Math.random() * 1.0,
        speed: 0.8 + Math.random() * 1.5,
        phase: Math.random() * Math.PI * 2,
        tiltX: (Math.random() - 0.5) * Math.PI,
        tiltZ: (Math.random() - 0.5) * Math.PI * 0.5,
      });
    }
    return arr;
  }, [count]);

  useFrame((state) => {
    if (!meshRef.current) return;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const p = pulses[i];
      const angle = p.phase + t * p.speed;
      _dummy.position.set(
        p.radius * Math.cos(angle),
        p.radius * Math.sin(angle) * Math.cos(p.tiltX),
        p.radius * Math.sin(angle) * Math.sin(p.tiltX)
      );
      const sc = 0.7 + Math.sin(t * 4 + i * 1.5) * 0.3;
      _dummy.scale.setScalar(sc);
      _dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, _dummy.matrix);
    }
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[null, null, count]}>
      <sphereGeometry args={[0.022, 6, 6]} />
      <meshBasicMaterial
        color="#ffffff"
        transparent
        opacity={0.9}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   MAIN SCENE — assembled and rendered once, all animation via useFrame
═══════════════════════════════════════════════════════════════════════════ */
function AIScene({ isComplete }) {
  const groupRef = useRef();

  useFrame((state) => {
    if (!groupRef.current) return;
    const t = state.clock.elapsedTime;
    // gentle organic breathing
    groupRef.current.position.y = Math.sin(t * 1.1) * 0.03;
  });

  // fade-out on complete
  useEffect(() => {
    if (isComplete && groupRef.current) {
      const start = groupRef.current.scale.x;
      const startTime = performance.now();
      const duration = 500;
      const animate = (now) => {
        if (!groupRef.current) return;
        const progress = Math.min((now - startTime) / duration, 1);
        const eased = 1 - Math.pow(progress, 3);
        groupRef.current.scale.setScalar(start * eased);
        if (progress < 1) requestAnimationFrame(animate);
      };
      requestAnimationFrame(animate);
    }
  }, [isComplete]);

  return (
    <>
      <ambientLight intensity={0.15} />

      <group ref={groupRef}>
        {/* ── Energy Core ── */}
        <EnergyCore />

        {/* ── Precision Rings — 6 rings, each unique axis/speed ── */}
        <PrecisionRing radius={1.75} tube={0.005} color={VIOLET}   emissiveIntensity={1.0} opacity={0.32} rotSpeed={[0.6,  0.9,  0.0]} tiltAxis={[0, 0, 0]} />
        <PrecisionRing radius={1.48} tube={0.006} color={INDIGO}   emissiveIntensity={1.2} opacity={0.40} rotSpeed={[-0.4, 0.0,  0.7]} tiltAxis={[0.5, 0, 0.3]} />
        <PrecisionRing radius={1.22} tube={0.007} color={BLUE}     emissiveIntensity={1.4} opacity={0.45} rotSpeed={[0.0, -0.5,  0.4]} tiltAxis={[0.8, 0.2, 0]} />
        <PrecisionRing radius={0.96} tube={0.006} color={LAVENDER} emissiveIntensity={1.3} opacity={0.38} rotSpeed={[0.35, 0.6, -0.2]} tiltAxis={[0.3, 0.7, 0.1]} />
        <PrecisionRing radius={0.70} tube={0.005} color={CYAN}     emissiveIntensity={1.0} opacity={0.32} rotSpeed={[-0.7, 0.3,  0.5]} tiltAxis={[1.0, 0, 0.6]} />
        <PrecisionRing radius={0.48} tube={0.007} color={GOLD_DIM} emissiveIntensity={1.6} opacity={0.45} rotSpeed={[0.5, -0.8,  0.0]} tiltAxis={[0.2, 0.4, 0.9]} />

        {/* ── Scanning Arcs ── */}
        <ScanArc radius={1.70} color={VIOLET}   speed={0.6}  tilt={[0, 0, 0]} />
        <ScanArc radius={1.35} color={INDIGO}   speed={-0.8} tilt={[0.9, 0, 0.4]} />
        <ScanArc radius={1.00} color={CYAN}     speed={0.5}  arcLength={Math.PI * 0.7} tilt={[0.5, 0.3, 0]} />

        {/* ── Neural Connection Lines ── */}
        <NeuralLines count={8} />

        {/* ── Orbital Particles ── */}
        <OrbitalParticles count={40} />

        {/* ── Light Pulse Dots ── */}
        <LightPulses count={6} />
      </group>

      {/* Bloom — restrained, crisp halos only on brightest elements */}
      <EffectComposer disableNormalPass multisampling={0}>
        <Bloom
          luminanceThreshold={0.6}
          luminanceSmoothing={0.15}
          mipmapBlur
          intensity={0.55}
          radius={0.35}
        />
      </EffectComposer>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   EXPORTED COMPONENT
═══════════════════════════════════════════════════════════════════════════ */
export default function AIAnalysisScanner({ isComplete = false, fileName = "" }) {
  const [msgIndex, setMsgIndex] = useState(0);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (isComplete) return;
    const iv = setInterval(() => {
      setMsgIndex((p) => (p + 1) % SCANNING_MESSAGES.length);
      setProgress((p) => Math.min(p + Math.random() * 12 + 4, 92));
    }, 2400);
    return () => clearInterval(iv);
  }, [isComplete]);

  useEffect(() => {
    if (isComplete) setProgress(100);
  }, [isComplete]);

  return (
    <div className="ai-scanner-shell">

      {/* ── 3D Canvas — existing scene unchanged ── */}
      <div style={{ width: "260px", height: "230px", position: "relative", zIndex: 1 }}>
        <Canvas
          camera={{ position: [0, 0, 3.4], fov: 45 }}
          dpr={[1, 1.5]}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: "high-performance",
            stencil: false,
            depth: true,
          }}
          style={{ background: "transparent" }}
          frameloop="always"
        >
          <AIScene isComplete={isComplete} />
        </Canvas>
      </div>

      {/* ── Stage label ── */}
      <div
        style={{
          color: "rgba(255,255,255,0.32)",
          fontSize: "9.5px",
          letterSpacing: "2.5px",
          fontWeight: 700,
          textTransform: "uppercase",
          marginTop: "4px",
          position: "relative",
          zIndex: 1,
        }}
      >
        {isComplete ? "ANALYSIS COMPLETE" : "AI ENGINE ACTIVE"}
      </div>

      {/* ── Animated scanning message ── */}
      <div className="ai-scanner-stage-label" style={{ zIndex: 1 }}>
        <AnimatePresence mode="wait">
          {!isComplete ? (
            <motion.span
              key={msgIndex}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              style={{ color: LAVENDER }}
            >
              {SCANNING_MESSAGES[msgIndex]}
            </motion.span>
          ) : (
            <motion.span
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
              style={{ color: "#10b981" }}
            >
              Structure Extracted ✓
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {/* ── Premium progress track ── */}
      <div className="ai-scanner-progress-track" style={{ zIndex: 1 }}>
        <div
          className="ai-scanner-progress-fill"
          style={{ width: `${progress}%`, "--progress": `${progress}%` }}
        />
      </div>

      {/* ── File name sub-label ── */}
      {fileName && (
        <div
          className="ai-scanner-substage"
          style={{ zIndex: 1 }}
        >
          {fileName.length > 36 ? fileName.slice(0, 34) + "…" : fileName}
        </div>
      )}

      {/* ── Cinematic completion overlay ── */}
      {isComplete && (
        <motion.div
          className="ai-scanner-completion"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="ai-scanner-completion-icon">✦</div>
          <div style={{
            fontFamily: "var(--font-heading, 'Outfit', sans-serif)",
            fontSize: "1.1rem",
            fontWeight: 700,
            color: "var(--color-text-primary)",
            letterSpacing: "-0.02em",
          }}>
            Analysis Complete
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--color-success, #10B981)" }}>
            All modules extracted successfully
          </div>
        </motion.div>
      )}
    </div>
  );
}

