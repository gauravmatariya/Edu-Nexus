import React, { useState, useRef, useMemo } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Float, Sparkles } from "@react-three/drei";
import * as THREE from "three";
import LoginForm from "./LoginForm";
import SignupForm from "./SignupForm";
import "../../styles/PremiumLogin.css"; // The new stylesheet

// ── 3D Nebula Background Component ──
function NebulaStars() {
  const ref = useRef();
  const count = 4000;
  const positions = useMemo(() => {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      // Create a sprawling nebula effect
      const radius = 10 * Math.pow(Math.random(), 1/3); // Distribution
      const theta = Math.random() * 2 * Math.PI;
      const phi = Math.acos(2 * Math.random() - 1);
      
      pos[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = radius * Math.cos(phi);
    }
    return pos;
  }, [count]);

  useFrame((state, delta) => {
    ref.current.rotation.x -= delta * 0.05;
    ref.current.rotation.y -= delta * 0.07;
  });

  return (
    <group>
      <points ref={ref}>
        <bufferGeometry>
          <bufferAttribute
            attach="attributes-position"
            count={positions.length / 3}
            array={positions}
            itemSize={3}
          />
        </bufferGeometry>
        <pointsMaterial 
          size={0.03} 
          color="#a78bfa" 
          transparent 
          opacity={0.6} 
          sizeAttenuation 
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
      <Sparkles count={100} scale={12} size={2} color="#3b82f6" speed={0.4} opacity={0.2} />
    </group>
  );
}

// ── 3D Spinning Logo Component ──
function GlowingLogo3D() {
  const meshRef = useRef();
  useFrame((state, delta) => {
    meshRef.current.rotation.y += delta * 1.2;
    meshRef.current.rotation.z += delta * 0.4;
  });

  return (
    <Float speed={2} rotationIntensity={0.5} floatIntensity={1}>
      <mesh ref={meshRef}>
        <icosahedronGeometry args={[1.5, 0]} />
        <meshStandardMaterial 
          color="#8b5cf6" 
          emissive="#3b82f6"
          emissiveIntensity={0.5}
          wireframe
        />
      </mesh>
      <mesh scale={0.9}>
        <icosahedronGeometry args={[1.5, 0]} />
        <meshStandardMaterial 
          color="#a78bfa" 
          transparent 
          opacity={0.4}
        />
      </mesh>
    </Float>
  );
}

/**
 * LoginPage — full-screen auth container with Login / Sign Up tabs.
 * Overhauled to a Premium 3D Animated Interface.
 */
function LoginPage({ onLoginSuccess }) {
  const [activeTab, setActiveTab] = useState("login"); // "login" | "signup"
  const [prevTab,   setPrevTab]   = useState(null);

  const switchTab = (tab) => {
    if (tab === activeTab) return;
    setPrevTab(activeTab);
    setActiveTab(tab);
  };

  const slideClass = prevTab === null ? "" : activeTab === "signup" ? "panel-slide-in" : "panel-slide-in-rev";

  return (
    <div className="premium-auth-container">
      
      {/* ── 3D Deep Space Nebula Background ── */}
      <div className="premium-canvas-container">
        <Canvas camera={{ position: [0, 0, 5], fov: 60 }}>
          <ambientLight intensity={0.2} />
          <pointLight position={[10, 10, 10]} intensity={1.5} color="#8b5cf6" />
          <pointLight position={[-10, -10, -10]} intensity={1} color="#3b82f6" />
          <NebulaStars />
        </Canvas>
      </div>

      {/* ── Glassmorphism Card ── */}
      <div className="premium-glass-card">
        
        {/* Dynamic Energy Strands */}
        <svg className="premium-energy-strands" viewBox="0 0 440 500" preserveAspectRatio="none">
          <defs>
            <linearGradient id="grad1" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0"/>
              <stop offset="50%" stopColor="#8b5cf6" stopOpacity="1"/>
              <stop offset="100%" stopColor="#3b82f6" stopOpacity="0"/>
            </linearGradient>
            <linearGradient id="grad2" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#3b82f6" stopOpacity="0"/>
              <stop offset="50%" stopColor="#a78bfa" stopOpacity="1"/>
              <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0"/>
            </linearGradient>
            <linearGradient id="grad3" x1="0%" y1="50%" x2="100%" y2="50%">
              <stop offset="0%" stopColor="#a78bfa" stopOpacity="0"/>
              <stop offset="50%" stopColor="#3b82f6" stopOpacity="0.8"/>
              <stop offset="100%" stopColor="#a78bfa" stopOpacity="0"/>
            </linearGradient>
          </defs>
          <path className="strand-path strand-1" d="M -20,100 Q 100,50 220,150 T 460,300" />
          <path className="strand-path strand-2" d="M 460,50 Q 300,150 220,250 T -20,400" />
          <path className="strand-path strand-3" d="M 100,-20 Q 200,200 350,250 T 500,450" />
        </svg>

        {/* Brand */}
        <div className="premium-logo-container">
          <div className="premium-logo-3d-wrapper">
            <Canvas camera={{ position: [0, 0, 4] }}>
              <ambientLight intensity={1} />
              <pointLight position={[5, 5, 5]} intensity={2} color="#8b5cf6"/>
              <GlowingLogo3D />
            </Canvas>
          </div>
          <h1 className="premium-logo-text">
            Edu<span>Nexus</span>
          </h1>
          <p className="premium-subtitle">Smart Academic Management Platform</p>
        </div>

        {/* Toggle Switch */}
        <div className="premium-toggle-wrapper">
          <div 
            className="premium-toggle-pill" 
            style={{ transform: activeTab === "login" ? "translateX(0)" : "translateX(100%)" }}
          />
          <button
            className={`premium-toggle-btn ${activeTab === "login" ? "active" : ""}`}
            onClick={() => switchTab("login")}
            type="button"
          >
            Login
          </button>
          <button
            className={`premium-toggle-btn ${activeTab === "signup" ? "active" : ""}`}
            onClick={() => switchTab("signup")}
            type="button"
          >
            Sign Up
          </button>
        </div>

        {/* Panel Container */}
        <div className="premium-form-container">
          <div key={activeTab} className={slideClass}>
            {activeTab === "login" ? (
              <LoginForm
                onSuccess={onLoginSuccess}
                onSwitchToSignup={() => switchTab("signup")}
              />
            ) : (
              <SignupForm
                onSuccess={onLoginSuccess}
                onSwitchToLogin={() => switchTab("login")}
              />
            )}
          </div>
        </div>

      </div>
    </div>
  );
}

export default LoginPage;
