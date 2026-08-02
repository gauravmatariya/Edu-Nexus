import React, { useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float, MeshDistortMaterial, Sparkles, Environment } from '@react-three/drei';
import { useTheme } from '../../contexts/ThemeContext';

/* ── Animated Orb mesh ── */
function NeuralOrb({ progress, isDark }) {
  const meshRef = useRef();
  const ringRef1 = useRef();
  const ringRef2 = useRef();
  const ringRef3 = useRef();

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (meshRef.current) {
      meshRef.current.rotation.x = Math.sin(t * 0.4) * 0.15;
      meshRef.current.rotation.y = t * 0.3;
    }
    if (ringRef1.current) ringRef1.current.rotation.z = t * 0.6;
    if (ringRef2.current) ringRef2.current.rotation.x = t * -0.45;
    if (ringRef3.current) {
      ringRef3.current.rotation.y = t * 0.35;
      ringRef3.current.rotation.x = t * 0.2;
    }
  });

  const primaryColor = isDark ? '#6366F1' : '#4F46E5';
  const secondaryColor = isDark ? '#8B5CF6' : '#7C3AED';
  const emissiveColor = isDark ? '#4338CA' : '#3730A3';

  return (
    <>
      {/* Central neural orb */}
      <Float speed={2} rotationIntensity={0.4} floatIntensity={0.6}>
        <mesh ref={meshRef}>
          <sphereGeometry args={[1, 64, 64]} />
          <MeshDistortMaterial
            color={primaryColor}
            emissive={emissiveColor}
            emissiveIntensity={0.5}
            metalness={0.3}
            roughness={0.1}
            distort={0.3}
            speed={2}
            transparent
            opacity={0.9}
          />
        </mesh>
      </Float>

      {/* Sparkle particles */}
      <Sparkles
        count={40}
        scale={4}
        size={1.2}
        speed={0.6}
        color={secondaryColor}
        opacity={0.7}
      />

      {/* Orbital ring 1 */}
      <mesh ref={ringRef1} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.7, 0.018, 16, 100]} />
        <meshBasicMaterial color={primaryColor} transparent opacity={0.55} />
      </mesh>

      {/* Orbital ring 2 */}
      <mesh ref={ringRef2} rotation={[Math.PI / 3, Math.PI / 4, 0]}>
        <torusGeometry args={[2.1, 0.012, 16, 100]} />
        <meshBasicMaterial color={secondaryColor} transparent opacity={0.35} />
      </mesh>

      {/* Orbital ring 3 */}
      <mesh ref={ringRef3} rotation={[Math.PI / 6, Math.PI / 2, Math.PI / 4]}>
        <torusGeometry args={[2.6, 0.008, 16, 100]} />
        <meshBasicMaterial color="#A855F7" transparent opacity={0.2} />
      </mesh>

      {/* Ambient + point lights */}
      <ambientLight intensity={isDark ? 0.1 : 0.3} />
      <pointLight position={[4, 4, 4]} intensity={isDark ? 1.5 : 1.0} color={primaryColor} />
      <pointLight position={[-4, -2, -4]} intensity={0.5} color={secondaryColor} />
    </>
  );
}

/**
 * AIOrb3D — Three.js 3D holographic orb for the AI Processing Visualization.
 * Lazy-loaded only on capable hardware devices.
 */
export default function AIOrb3D({ stage, progress, reducedMotion }) {
  const { isDark } = useTheme();

  return (
    <Canvas
      camera={{ position: [0, 0, 5], fov: 50 }}
      style={{ width: '100%', height: '100%', background: 'transparent' }}
      dpr={Math.min(window.devicePixelRatio, 2)}
      gl={{ antialias: true, alpha: true }}
      aria-hidden="true"
    >
      <NeuralOrb progress={progress} isDark={isDark ?? true} />
    </Canvas>
  );
}
