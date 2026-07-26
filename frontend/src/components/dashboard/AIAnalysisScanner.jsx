import React, { useRef, useMemo, useState, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { EffectComposer, Bloom } from "@react-three/postprocessing";
import { PerspectiveCamera } from "@react-three/drei";
import * as THREE from "three";
import { motion, AnimatePresence } from "framer-motion";
import gsap from "gsap";

/* ═══════════════════════════════════════════════════════════════════════════
   THEME
═══════════════════════════════════════════════════════════════════════════ */
const GOLD = "#F6C45E";
const GOLD_LIGHT = "#FFE29A";
const AMBER = "#FFB347";
const ORANGE = "#FF8C32";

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
   MICRO ORBITING PARTICLES
   Small, sparse, elegant — like data flowing into a processor
═══════════════════════════════════════════════════════════════════════════ */
function OrbitalParticles({ count = 30 }) {
  const meshRef = useRef();

  const particles = useMemo(() => {
    const arr = [];
    for (let i = 0; i < count; i++) {
      const radius = 0.9 + Math.random() * 1.1;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 2 - 1);
      const speed = 0.3 + Math.random() * 0.6;
      arr.push({
        pos: new THREE.Vector3(
          radius * Math.sin(phi) * Math.cos(theta),
          radius * Math.sin(phi) * Math.sin(theta),
          radius * Math.cos(phi)
        ),
        speed,
        theta,
        phi,
        radius,
      });
    }
    return arr;
  }, [count]);

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    const t = clock.getElapsedTime();
    particles.forEach((p, i) => {
      const angle = p.theta + t * p.speed * 0.4;
      p.pos.x = p.radius * Math.sin(p.phi) * Math.cos(angle);
      p.pos.z = p.radius * Math.sin(p.phi) * Math.sin(angle);
      p.pos.y += Math.sin(t * p.speed + i * 0.7) * 0.003;
      dummy.position.copy(p.pos);
      dummy.scale.setScalar(0.6 + Math.sin(t * 2 + i) * 0.2);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[null, null, count]}>
      <sphereGeometry args={[0.018, 6, 6]} />
      <meshStandardMaterial
        color={GOLD}
        emissive={AMBER}
        emissiveIntensity={1.4}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   SCANNING ARC — a thin arc that sweeps around periodically
═══════════════════════════════════════════════════════════════════════════ */
function ScanArc({ radius = 1.5, color = ORANGE }) {
  const ref = useRef();

  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = clock.getElapsedTime();
    ref.current.rotation.z = t * 0.7;
    ref.current.rotation.x = Math.sin(t * 0.4) * 0.3;
    // Pulse opacity
    ref.current.material.opacity = 0.15 + Math.sin(t * 3) * 0.1;
  });

  const arcGeo = useMemo(() => {
    const curve = new THREE.EllipseCurve(0, 0, radius, radius, 0, Math.PI * 0.6, false, 0);
    const pts = curve.getPoints(40);
    return new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, p.y, 0)));
  }, [radius]);

  return (
    <line ref={ref} geometry={arcGeo}>
      <lineBasicMaterial
        color={color}
        transparent
        opacity={0.2}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </line>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   HOLOGRAPHIC CORE — ultra-thin rings + soft glowing center
═══════════════════════════════════════════════════════════════════════════ */
function HolographicCore({ isComplete }) {
  const groupRef = useRef();
  const ring1 = useRef();
  const ring2 = useRef();
  const ring3 = useRef();
  const ring4 = useRef();
  const coreRef = useRef();

  useFrame(({ clock }) => {
    if (isComplete) return;
    const t = clock.getElapsedTime();

    // Each ring on a different axis/speed for a 3D gyroscopic look
    if (ring1.current) {
      ring1.current.rotation.x = t * 0.7;
      ring1.current.rotation.y = t * 1.0;
    }
    if (ring2.current) {
      ring2.current.rotation.x = -t * 0.5;
      ring2.current.rotation.z = t * 0.6;
    }
    if (ring3.current) {
      ring3.current.rotation.y = -t * 0.35;
      ring3.current.rotation.z = -t * 0.2;
    }
    if (ring4.current) {
      ring4.current.rotation.x = t * 0.25;
      ring4.current.rotation.y = t * 0.45;
      ring4.current.rotation.z = -t * 0.3;
    }

    // Core soft pulse
    if (coreRef.current) {
      const s = 1 + Math.sin(t * 2.5) * 0.06;
      coreRef.current.scale.set(s, s, s);
    }
    // Gentle breathing
    if (groupRef.current) {
      groupRef.current.position.y = Math.sin(t * 1.2) * 0.04;
    }
  });

  useEffect(() => {
    if (isComplete && groupRef.current) {
      gsap.to(groupRef.current.scale, {
        x: 0,
        y: 0,
        z: 0,
        duration: 0.5,
        ease: "power3.in",
      });
    }
  }, [isComplete]);

  return (
    <group ref={groupRef}>
      {/* Ring 1 — outermost, ultra-thin */}
      <mesh ref={ring1}>
        <torusGeometry args={[1.5, 0.006, 12, 100]} />
        <meshStandardMaterial
          color={ORANGE}
          emissive={ORANGE}
          emissiveIntensity={1.0}
          transparent
          opacity={0.4}
        />
      </mesh>

      {/* Ring 2 */}
      <mesh ref={ring2}>
        <torusGeometry args={[1.2, 0.008, 12, 80]} />
        <meshStandardMaterial
          color={AMBER}
          emissive={AMBER}
          emissiveIntensity={1.2}
          transparent
          opacity={0.5}
        />
      </mesh>

      {/* Ring 3 */}
      <mesh ref={ring3}>
        <torusGeometry args={[0.9, 0.01, 16, 60]} />
        <meshStandardMaterial
          color={GOLD}
          emissive={GOLD}
          emissiveIntensity={1.6}
          transparent
          opacity={0.6}
        />
      </mesh>

      {/* Ring 4 — innermost accent ring */}
      <mesh ref={ring4}>
        <torusGeometry args={[0.6, 0.007, 12, 48]} />
        <meshStandardMaterial
          color={GOLD_LIGHT}
          emissive={GOLD_LIGHT}
          emissiveIntensity={1.3}
          transparent
          opacity={0.45}
        />
      </mesh>

      {/* Central Energy Core — soft golden sphere */}
      <mesh ref={coreRef}>
        <sphereGeometry args={[0.18, 32, 32]} />
        <meshStandardMaterial
          color="#fff8e7"
          emissive={GOLD}
          emissiveIntensity={2.8}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   SCENE
═══════════════════════════════════════════════════════════════════════════ */
function Scene({ isComplete }) {
  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 0, 4.6]} fov={40} />

      {/* Ambient + subtle point lights — no harsh illumination */}
      <ambientLight intensity={0.3} />
      <pointLight position={[0, 0, 0]} intensity={1.0} color={GOLD_LIGHT} distance={6} decay={2} />
      <pointLight position={[2, 2, 2]} intensity={0.4} color={AMBER} distance={8} decay={2} />

      <HolographicCore isComplete={isComplete} />
      <OrbitalParticles count={30} />
      <ScanArc radius={1.5} color={ORANGE} />
      <ScanArc radius={1.2} color={GOLD} />

      <EffectComposer disableNormalPass>
        <Bloom luminanceThreshold={0.55} mipmapBlur intensity={0.65} radius={0.4} />
      </EffectComposer>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   EXPORTED COMPONENT
═══════════════════════════════════════════════════════════════════════════ */
export default function AIAnalysisScanner({ isComplete = false, fileName = "" }) {
  const [msgIndex, setMsgIndex] = useState(0);

  useEffect(() => {
    if (isComplete) return;
    const iv = setInterval(() => {
      setMsgIndex((p) => (p + 1) % SCANNING_MESSAGES.length);
    }, 2400);
    return () => clearInterval(iv);
  }, [isComplete]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "100%",
        padding: "4px 0 12px",
      }}
    >
      {/* 3D Canvas — fully transparent, no visible container */}
      <div style={{ width: "200px", height: "190px" }}>
        <Canvas
          gl={{ antialias: true, alpha: true }}
          style={{ background: "transparent" }}
        >
          <Scene isComplete={isComplete} />
        </Canvas>
      </div>

      {/* Typography — minimal, positioned naturally below */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginTop: "2px" }}>
        <div
          style={{
            color: "rgba(255,255,255,0.4)",
            fontSize: "10px",
            letterSpacing: "2.2px",
            fontWeight: 700,
            textTransform: "uppercase",
            marginBottom: "5px",
          }}
        >
          {isComplete ? "ANALYSIS COMPLETE" : "AI ENGINE ACTIVE"}
        </div>

        <div style={{ height: "24px", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <AnimatePresence mode="wait">
            {!isComplete ? (
              <motion.div
                key={msgIndex}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                transition={{ duration: 0.3 }}
                style={{ color: GOLD, fontSize: "14px", fontWeight: 600 }}
              >
                {SCANNING_MESSAGES[msgIndex]}
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                style={{ color: "#10b981", fontSize: "14px", fontWeight: 600 }}
              >
                Structure Extracted ✓
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {fileName && (
          <div
            style={{
              color: "var(--text-muted, rgba(255,255,255,0.35))",
              fontSize: "11px",
              marginTop: "3px",
              maxWidth: "300px",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {fileName}
          </div>
        )}
      </div>
    </div>
  );
}
