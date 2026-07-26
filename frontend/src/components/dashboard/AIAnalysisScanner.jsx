import React, { useRef, useMemo, useState, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { EffectComposer, Bloom } from "@react-three/postprocessing";
import { PerspectiveCamera } from "@react-three/drei";
import * as THREE from "three";
import { motion, AnimatePresence } from "framer-motion";
import gsap from "gsap";

/* ═══════════════════════════════════════════════════════════════════════════
   THEME & CONSTANTS
═══════════════════════════════════════════════════════════════════════════ */
const COLORS = ["#F6C45E", "#FFB347", "#FF8C32", "#FFE29A"];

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
   COMPACT ORBITING PARTICLES
═══════════════════════════════════════════════════════════════════════════ */
function Particles({ count = 50 }) {
  const meshRef = useRef();

  const particles = useMemo(() => {
    const temp = [];
    for (let i = 0; i < count; i++) {
      const radius = 1.2 + Math.random() * 1.8;
      const theta = Math.random() * 2 * Math.PI;
      const phi = Math.acos(Math.random() * 2 - 1);

      const x = radius * Math.sin(phi) * Math.cos(theta);
      const y = radius * Math.sin(phi) * Math.sin(theta);
      const z = radius * Math.cos(phi);

      const speed = 0.4 + Math.random() * 0.8;
      temp.push({ position: new THREE.Vector3(x, y, z), speed, theta, phi, radius });
    }
    return temp;
  }, [count]);

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((state) => {
    if (!meshRef.current) return;
    const time = state.clock.getElapsedTime();

    particles.forEach((p, i) => {
      const currentTheta = p.theta + time * p.speed * 0.3;
      p.position.x = p.radius * Math.sin(p.phi) * Math.cos(currentTheta);
      p.position.z = p.radius * Math.sin(p.phi) * Math.sin(currentTheta);
      p.position.y += Math.sin(time * p.speed + i) * 0.005;

      dummy.position.copy(p.position);
      dummy.scale.setScalar(0.7);
      dummy.lookAt(0, 0, 0);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[null, null, count]}>
      <sphereGeometry args={[0.025, 8, 8]} />
      <meshStandardMaterial
        color={COLORS[0]}
        emissive={COLORS[1]}
        emissiveIntensity={1.8}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   THIN 3D CONCENTRIC RINGS & CORE
═══════════════════════════════════════════════════════════════════════════ */
function ConcentricCore({ isComplete }) {
  const groupRef = useRef();
  const innerRef = useRef();
  const middleRef = useRef();
  const outerRef = useRef();
  const coreRef = useRef();

  useFrame((state) => {
    if (isComplete) return;
    const t = state.clock.getElapsedTime();

    if (innerRef.current) {
      innerRef.current.rotation.x = t * 0.6;
      innerRef.current.rotation.y = t * 0.9;
    }
    if (middleRef.current) {
      middleRef.current.rotation.x = -t * 0.4;
      middleRef.current.rotation.z = t * 0.5;
    }
    if (outerRef.current) {
      outerRef.current.rotation.y = -t * 0.25;
      outerRef.current.rotation.z = -t * 0.15;
    }
    if (coreRef.current) {
      const scale = 1 + Math.sin(t * 3) * 0.08;
      coreRef.current.scale.set(scale, scale, scale);
    }
    if (groupRef.current) {
      groupRef.current.position.y = Math.sin(t * 1.5) * 0.08;
    }
  });

  useEffect(() => {
    if (isComplete && groupRef.current) {
      gsap.to(groupRef.current.scale, {
        x: 0.01,
        y: 0.01,
        z: 0.01,
        duration: 0.6,
        ease: "power4.in",
      });
    }
  }, [isComplete]);

  return (
    <group ref={groupRef}>
      {/* Outer Holographic Precision Ring */}
      <mesh ref={outerRef}>
        <torusGeometry args={[1.8, 0.012, 16, 90]} />
        <meshStandardMaterial
          color={COLORS[2]}
          emissive={COLORS[2]}
          emissiveIntensity={1.2}
          wireframe
          transparent
          opacity={0.5}
        />
      </mesh>

      {/* Middle Precision Ring */}
      <mesh ref={middleRef}>
        <torusGeometry args={[1.3, 0.018, 16, 64]} />
        <meshStandardMaterial
          color={COLORS[1]}
          emissive={COLORS[1]}
          emissiveIntensity={1.6}
          wireframe
        />
      </mesh>

      {/* Inner Energy Ring */}
      <mesh ref={innerRef}>
        <torusGeometry args={[0.85, 0.025, 24, 32]} />
        <meshStandardMaterial
          color={COLORS[0]}
          emissive={COLORS[0]}
          emissiveIntensity={2.2}
          transparent
          opacity={0.85}
        />
      </mesh>

      {/* Central Holographic Core */}
      <mesh ref={coreRef}>
        <sphereGeometry args={[0.3, 32, 32]} />
        <meshStandardMaterial
          color="#ffffff"
          emissive={COLORS[3]}
          emissiveIntensity={3.5}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   3D SCENE
═══════════════════════════════════════════════════════════════════════════ */
function Scene({ isComplete }) {
  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 0, 5.2]} fov={45} />
      <ambientLight intensity={0.4} />
      <pointLight position={[0, 0, 0]} intensity={1.5} color={COLORS[3]} />
      <pointLight position={[3, 3, 3]} intensity={0.8} color={COLORS[1]} />

      <ConcentricCore isComplete={isComplete} />
      <Particles count={50} />

      <EffectComposer disableNormalPass>
        <Bloom luminanceThreshold={0.45} mipmapBlur intensity={0.9} />
      </EffectComposer>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   EXPORTED COMPONENT — NOVA STYLE SCANNER ENGINE
═══════════════════════════════════════════════════════════════════════════ */
export default function AIAnalysisScanner({ isComplete = false, fileName = "" }) {
  const [msgIndex, setMsgIndex] = useState(0);

  useEffect(() => {
    if (isComplete) return;
    const interval = setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % SCANNING_MESSAGES.length);
    }, 2400);
    return () => clearInterval(interval);
  }, [isComplete]);

  return (
    <div
      className="nova-ai-scanner"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        padding: "10px 0 16px",
      }}
    >
      {/* Compact 3D Holographic AI Engine Container (~200px tall) */}
      <div
        style={{
          position: "relative",
          width: "220px",
          height: "200px",
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(246, 196, 94, 0.08) 0%, rgba(0, 0, 0, 0) 70%)",
        }}
      >
        <Canvas gl={{ antialias: true, alpha: true }}>
          <Scene isComplete={isComplete} />
        </Canvas>
      </div>

      {/* Clean Status & Message Typography (positioned naturally beneath 3D engine) */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          marginTop: "4px",
          textAlign: "center",
        }}
      >
        <div
          style={{
            color: "rgba(255, 255, 255, 0.5)",
            fontSize: "11px",
            letterSpacing: "1.8px",
            fontWeight: 700,
            textTransform: "uppercase",
            marginBottom: "6px",
          }}
        >
          {isComplete ? "Analysis Complete" : "AI ENGINE PROCESSING"}
        </div>

        {/* Live Stage Text with Smooth Fade */}
        <div style={{ height: "26px", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <AnimatePresence mode="wait">
            {!isComplete ? (
              <motion.div
                key={msgIndex}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.35 }}
                style={{ color: COLORS[0], fontSize: "16px", fontWeight: 600, letterSpacing: "0.2px" }}
              >
                {SCANNING_MESSAGES[msgIndex]}
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                style={{ color: "#10b981", fontSize: "17px", fontWeight: 600 }}
              >
                Structure Extracted Successfully ✨
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Document Filename Subtext */}
        {fileName && (
          <div
            style={{
              color: "var(--text-muted, rgba(255, 255, 255, 0.45))",
              fontSize: "12px",
              marginTop: "4px",
              maxWidth: "320px",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            📄 {fileName}
          </div>
        )}
      </div>
    </div>
  );
}
