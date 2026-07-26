import React, { useRef, useMemo, useState, useEffect } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { EffectComposer, Bloom, DepthOfField } from "@react-three/postprocessing";
import { PerspectiveCamera } from "@react-three/drei";
import * as THREE from "three";
import { motion, AnimatePresence } from "framer-motion";
import gsap from "gsap";

/* ═══════════════════════════════════════════════════════════════════════════
   CONSTANTS & THEME
═══════════════════════════════════════════════════════════════════════════ */
const COLORS = ["#F6C45E", "#FFB347", "#FF8C32", "#FFE29A"];

const SCANNING_MESSAGES = [
  "Reading PDF...",
  "Extracting Tables...",
  "OCR Detection...",
  "Detecting Modules...",
  "Matching Templates...",
  "Building Knowledge Graph...",
  "Running AI...",
  "Validating Fields...",
  "Creating Smart Structure...",
  "Almost Ready...",
];

/* ═══════════════════════════════════════════════════════════════════════════
   PARTICLES (Data Nodes)
═══════════════════════════════════════════════════════════════════════════ */
function Particles({ count = 100 }) {
  const meshRef = useRef();
  
  const particles = useMemo(() => {
    const temp = [];
    for (let i = 0; i < count; i++) {
      const radius = 2 + Math.random() * 4;
      const theta = Math.random() * 2 * Math.PI;
      const phi = Math.acos((Math.random() * 2) - 1);
      
      const x = radius * Math.sin(phi) * Math.cos(theta);
      const y = radius * Math.sin(phi) * Math.sin(theta);
      const z = radius * Math.cos(phi);
      
      const speed = 0.5 + Math.random() * 1.5;
      temp.push({ position: new THREE.Vector3(x, y, z), speed, theta, phi, radius });
    }
    return temp;
  }, [count]);

  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((state) => {
    if (!meshRef.current) return;
    const time = state.clock.getElapsedTime();

    particles.forEach((p, i) => {
      // Orbiting motion
      const currentTheta = p.theta + time * p.speed * 0.2;
      p.position.x = p.radius * Math.sin(p.phi) * Math.cos(currentTheta);
      p.position.z = p.radius * Math.sin(p.phi) * Math.sin(currentTheta);
      
      // Floating motion
      p.position.y += Math.sin(time * p.speed + i) * 0.01;

      dummy.position.copy(p.position);
      
      // Look at center
      dummy.lookAt(0, 0, 0);
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[null, null, count]}>
      <boxGeometry args={[0.05, 0.05, 0.2]} />
      <meshStandardMaterial 
        color={COLORS[0]} 
        emissive={COLORS[1]} 
        emissiveIntensity={2} 
        toneMapped={false} 
      />
    </instancedMesh>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   CONCENTRIC RINGS
═══════════════════════════════════════════════════════════════════════════ */
function Rings({ isComplete }) {
  const groupRef = useRef();
  const innerRef = useRef();
  const middleRef = useRef();
  const outerRef = useRef();
  const coreRef = useRef();

  useFrame((state) => {
    if (isComplete) return; // Let GSAP handle it during completion
    const t = state.clock.getElapsedTime();
    
    // Independent rotations
    if (innerRef.current) {
      innerRef.current.rotation.x = t * 0.5;
      innerRef.current.rotation.y = t * 0.8;
    }
    if (middleRef.current) {
      middleRef.current.rotation.x = -t * 0.3;
      middleRef.current.rotation.z = t * 0.4;
    }
    if (outerRef.current) {
      outerRef.current.rotation.y = -t * 0.2;
      outerRef.current.rotation.z = -t * 0.1;
    }
    if (coreRef.current) {
      // Core pulsing
      const scale = 1 + Math.sin(t * 4) * 0.1;
      coreRef.current.scale.set(scale, scale, scale);
    }
    
    // Group breathing
    if (groupRef.current) {
      groupRef.current.position.y = Math.sin(t) * 0.2;
    }
  });

  useEffect(() => {
    if (isComplete && groupRef.current) {
      // Collapse animation
      gsap.to(groupRef.current.scale, {
        x: 0.01,
        y: 0.01,
        z: 0.01,
        duration: 0.8,
        ease: "power4.in",
      });
      // Flash effect could be done via a state change to the core, or just scaling
    }
  }, [isComplete]);

  return (
    <group ref={groupRef}>
      {/* Outer Holographic Ring */}
      <mesh ref={outerRef}>
        <torusGeometry args={[3, 0.02, 16, 100]} />
        <meshStandardMaterial 
          color={COLORS[2]} 
          emissive={COLORS[2]} 
          emissiveIntensity={1.5} 
          wireframe 
          transparent 
          opacity={0.6} 
        />
      </mesh>

      {/* Middle Data Ring */}
      <mesh ref={middleRef}>
        <torusGeometry args={[2.2, 0.05, 16, 64]} />
        <meshStandardMaterial 
          color={COLORS[1]} 
          emissive={COLORS[1]} 
          emissiveIntensity={2}
          wireframe
        />
      </mesh>

      {/* Inner Energy Ring */}
      <mesh ref={innerRef}>
        <torusGeometry args={[1.4, 0.08, 32, 32]} />
        <meshStandardMaterial 
          color={COLORS[0]} 
          emissive={COLORS[0]} 
          emissiveIntensity={3}
          wireframe={false}
          transparent
          opacity={0.8}
        />
      </mesh>

      {/* Center Core */}
      <mesh ref={coreRef}>
        <sphereGeometry args={[0.5, 32, 32]} />
        <meshStandardMaterial 
          color="#ffffff" 
          emissive={COLORS[3]} 
          emissiveIntensity={5} 
          toneMapped={false} 
        />
      </mesh>

      {/* Scanning Beams (Cylinders pointing out) */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.1, 4, 0.1, 32, 1, true]} />
        <meshBasicMaterial 
          color={COLORS[2]} 
          transparent 
          opacity={0.15} 
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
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
      <PerspectiveCamera makeDefault position={[0, 0, 8]} fov={45} />
      
      {/* Lighting */}
      <ambientLight intensity={0.5} />
      <pointLight position={[0, 0, 0]} intensity={2} color={COLORS[3]} />
      <pointLight position={[5, 5, 5]} intensity={1} color={COLORS[1]} />
      
      {/* Objects */}
      <Rings isComplete={isComplete} />
      <Particles count={150} />

      {/* Post Processing */}
      <EffectComposer disableNormalPass>
        <Bloom 
          luminanceThreshold={0.2} 
          mipmapBlur 
          intensity={1.5} 
        />
        <DepthOfField 
          focusDistance={0} 
          focalLength={0.02} 
          bokehScale={2} 
          height={480} 
        />
      </EffectComposer>
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════════════
   MAIN COMPONENT
═══════════════════════════════════════════════════════════════════════════ */
export default function AIAnalysisScanner({ isComplete = false, fileName = "" }) {
  const [msgIndex, setMsgIndex] = useState(0);

  // Cycle messages
  useEffect(() => {
    if (isComplete) return;
    const interval = setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % SCANNING_MESSAGES.length);
    }, 2500);
    return () => clearInterval(interval);
  }, [isComplete]);

  return (
    <div className="ai-scanner-container" style={{ position: "relative", width: "100%", height: "400px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
      
      {/* 3D Canvas */}
      <div style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", zIndex: 1 }}>
        <Canvas>
          <Scene isComplete={isComplete} />
        </Canvas>
      </div>

      {/* Overlay UI */}
      <div style={{ position: "relative", zIndex: 2, pointerEvents: "none", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", marginTop: "140px" }}>
        
        {/* Title / Status */}
        <div style={{ color: "#ffffff", fontSize: "14px", letterSpacing: "2px", fontWeight: 600, textTransform: "uppercase", marginBottom: "8px", opacity: 0.7 }}>
          {isComplete ? "Analysis Complete" : "AI Analyzing Document"}
        </div>
        
        {/* Cycling Text */}
        <div style={{ height: "30px", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <AnimatePresence mode="wait">
            {!isComplete && (
              <motion.div
                key={msgIndex}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.5 }}
                style={{ color: COLORS[0], fontSize: "18px", fontWeight: 500 }}
              >
                {SCANNING_MESSAGES[msgIndex]}
              </motion.div>
            )}
            {isComplete && (
              <motion.div
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                style={{ color: "#10b981", fontSize: "20px", fontWeight: 600 }}
              >
                Structure Generated ✨
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* File Name */}
        <div style={{ color: "rgba(255,255,255,0.4)", fontSize: "13px", marginTop: "12px", maxWidth: "80%", textAlign: "center", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {fileName}
        </div>
      </div>
    </div>
  );
}
