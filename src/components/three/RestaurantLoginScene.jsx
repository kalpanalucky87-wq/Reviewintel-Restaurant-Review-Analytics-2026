import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float, Sparkles } from '@react-three/drei';

function isWebGLAvailable() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

export function CssRestaurantFallback() {
  return (
    <div className="ri-food-scene mx-auto" aria-hidden="true">
      <div className="ri-food-stage">
        <div className="ri-plate-3d">
          <div className="ri-plate-rim-3d" />
          <div className="ri-bowl-3d">
            <div className="ri-curry-3d" />
            <div className="ri-garnish-3d ri-garnish-a" />
            <div className="ri-garnish-3d ri-garnish-b" />
          </div>
        </div>
        <div className="ri-steam-3d ri-steam-1" />
        <div className="ri-steam-3d ri-steam-2" />
        <div className="ri-steam-3d ri-steam-3" />
        <div className="ri-badge-3d">★ 4.8</div>
      </div>
    </div>
  );
}

class WebGLErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return <CssRestaurantFallback />;
    }
    return this.props.children;
  }
}

function DiningTableGroup({ reducedMotion }) {
  const groupRef = useRef(null);
  const flameRef = useRef(null);

  useFrame((state) => {
    if (reducedMotion) return;
    const t = state.clock.getElapsedTime();
    if (groupRef.current) {
      groupRef.current.rotation.y = Math.sin(t * 0.28) * 0.22;
    }
    if (flameRef.current) {
      const pulse = 1 + Math.sin(t * 6.5) * 0.08;
      flameRef.current.scale.set(pulse, 1.25 * pulse, pulse);
    }
  });

  return (
    <group ref={groupRef} position={[0, -0.35, 0]}>
      {/* Fine-dining plum table top */}
      <mesh position={[0, -0.18, 0]} receiveShadow>
        <cylinderGeometry args={[2.05, 1.98, 0.14, 48]} />
        <meshStandardMaterial color="#2A1230" roughness={0.35} metalness={0.25} />
      </mesh>

      {/* Gold table trim ring */}
      <mesh position={[0, -0.11, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.02, 0.028, 16, 64]} />
        <meshStandardMaterial color="#E9B872" roughness={0.22} metalness={0.85} />
      </mesh>

      {/* Table pedestal */}
      <mesh position={[0, -0.85, 0]}>
        <cylinderGeometry args={[0.18, 0.34, 1.2, 24]} />
        <meshStandardMaterial color="#1D0B21" roughness={0.4} metalness={0.5} />
      </mesh>

      {/* Center porcelain charger plate */}
      <mesh position={[-0.18, -0.08, 0.12]}>
        <cylinderGeometry args={[0.78, 0.66, 0.05, 40]} />
        <meshStandardMaterial color="#F8F1F6" roughness={0.2} metalness={0.1} />
      </mesh>
      <mesh position={[-0.18, -0.05, 0.12]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.74, 0.016, 12, 48]} />
        <meshStandardMaterial color="#E9B872" roughness={0.2} metalness={0.88} />
      </mesh>

      {/* Gourmet bowl & signature dish */}
      <mesh position={[-0.18, 0.08, 0.12]}>
        <cylinderGeometry args={[0.48, 0.34, 0.24, 36]} />
        <meshStandardMaterial color="#371940" roughness={0.25} metalness={0.35} />
      </mesh>
      <mesh position={[-0.18, 0.17, 0.12]}>
        <cylinderGeometry args={[0.42, 0.42, 0.04, 32]} />
        <meshStandardMaterial color="#C85A28" roughness={0.32} metalness={0.12} />
      </mesh>

      {/* Floating cloche / dome accent */}
      <Float speed={reducedMotion ? 0 : 1.6} rotationIntensity={0.08} floatIntensity={reducedMotion ? 0 : 0.22}>
        <group position={[-0.18, 0.56, 0.12]}>
          <mesh>
            <sphereGeometry args={[0.46, 32, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color="#E9B872" roughness={0.18} metalness={0.9} transparent opacity={0.86} />
          </mesh>
          <mesh position={[0, 0.48, 0]}>
            <sphereGeometry args={[0.075, 20, 20]} />
            <meshStandardMaterial color="#F3CB8E" roughness={0.15} metalness={0.95} />
          </mesh>
        </group>
      </Float>

      {/* Warm brass candle holder + glowing flame */}
      <group position={[0.92, -0.02, -0.34]}>
        <mesh position={[0, 0.04, 0]}>
          <cylinderGeometry args={[0.14, 0.18, 0.1, 24]} />
          <meshStandardMaterial color="#E9B872" roughness={0.22} metalness={0.88} />
        </mesh>
        <mesh position={[0, 0.2, 0]}>
          <cylinderGeometry args={[0.07, 0.07, 0.24, 20]} />
          <meshStandardMaterial color="#F8F1F6" roughness={0.45} />
        </mesh>
        <mesh ref={flameRef} position={[0, 0.37, 0]}>
          <sphereGeometry args={[0.042, 16, 16]} />
          <meshStandardMaterial color="#FFE194" emissive="#F59E0B" emissiveIntensity={2.2} />
        </mesh>
        <pointLight position={[0, 0.48, 0]} intensity={1.8} distance={4.5} color="#FFD28A" />
      </group>

      {/* Wine goblet */}
      <group position={[-0.95, 0.06, -0.38]}>
        <mesh position={[0, -0.1, 0]}>
          <cylinderGeometry args={[0.12, 0.14, 0.02, 24]} />
          <meshStandardMaterial color="#E9B872" roughness={0.25} metalness={0.8} />
        </mesh>
        <mesh position={[0, 0.06, 0]}>
          <cylinderGeometry args={[0.02, 0.02, 0.32, 16]} />
          <meshStandardMaterial color="#E9B872" roughness={0.25} metalness={0.8} />
        </mesh>
        <mesh position={[0, 0.3, 0]}>
          <cylinderGeometry args={[0.16, 0.08, 0.26, 24]} />
          <meshStandardMaterial color="#F8F1F6" roughness={0.1} metalness={0.2} transparent opacity={0.45} />
        </mesh>
      </group>
    </group>
  );
}

export default function RestaurantLoginScene({ className = '' }) {
  const reducedMotion = usePrefersReducedMotion();
  const webglSupported = useMemo(() => (typeof window !== 'undefined' ? isWebGLAvailable() : false), []);

  if (!webglSupported) {
    return (
      <div className={className}>
        <CssRestaurantFallback />
      </div>
    );
  }

  return (
    <WebGLErrorBoundary>
      <div className={`relative w-full h-full min-h-[210px] ${className}`} aria-hidden="true">
        <Canvas
          dpr={[1, 1.75]}
          camera={{ position: [0, 1.45, 4.1], fov: 40 }}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        >
          <ambientLight intensity={0.65} color="#F8F1F6" />
          <directionalLight position={[3.5, 5, 3]} intensity={1.35} color="#F3CB8E" />
          <pointLight position={[-3, 2, -2]} intensity={0.9} color="#9E47B5" />

          <DiningTableGroup reducedMotion={reducedMotion} />

          <Sparkles
            count={46}
            scale={[5.2, 3.2, 3.5]}
            size={2.4}
            speed={reducedMotion ? 0 : 0.35}
            opacity={0.78}
            color="#E9B872"
          />
        </Canvas>
      </div>
    </WebGLErrorBoundary>
  );
}
