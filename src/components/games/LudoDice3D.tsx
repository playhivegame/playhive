import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

interface LudoDice3DProps {
  value: number;
  rollTrigger: number;
  size?: number;
}

const PIP_COORDS_2D: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [
    [0.72, 0.28],
    [0.28, 0.72],
  ],
  3: [
    [0.72, 0.28],
    [0.5, 0.5],
    [0.28, 0.72],
  ],
  4: [
    [0.28, 0.28],
    [0.72, 0.28],
    [0.28, 0.72],
    [0.72, 0.72],
  ],
  5: [
    [0.28, 0.28],
    [0.72, 0.28],
    [0.5, 0.5],
    [0.28, 0.72],
    [0.72, 0.72],
  ],
  6: [
    [0.28, 0.25],
    [0.72, 0.25],
    [0.28, 0.5],
    [0.72, 0.5],
    [0.28, 0.75],
    [0.72, 0.75],
  ],
};

function createFaceTexture(face: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Warm porcelain ivory die body with subtle vignette around edge
    const bgGrad = ctx.createRadialGradient(
      size * 0.44,
      size * 0.42,
      size * 0.08,
      size * 0.5,
      size * 0.5,
      size * 0.68
    );
    bgGrad.addColorStop(0, '#FFFDF9');
    bgGrad.addColorStop(0.72, '#F7F1E3');
    bgGrad.addColorStop(1, '#E6DCCB');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle circular dish indentation in the middle (classic casino/board die)
    const dishGrad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.14,
      size * 0.5,
      size * 0.5,
      size * 0.42
    );
    dishGrad.addColorStop(0, 'rgba(255,255,255,0.35)');
    dishGrad.addColorStop(0.85, 'rgba(218,206,186,0.18)');
    dishGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = dishGrad;
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.5, size * 0.42, 0, Math.PI * 2);
    ctx.fill();

    const pips = PIP_COORDS_2D[face] || PIP_COORDS_2D[1];
    const pipRadius = face === 1 ? size * 0.122 : size * 0.082;
    const isCrimsonOne = face === 1;

    for (const [nx, ny] of pips) {
      const cx = nx * size;
      const cy = ny * size;

      // Recessed socket shadow (top-left inner bevel)
      ctx.beginPath();
      ctx.arc(cx, cy - 1.5, pipRadius + 2.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.2)';
      ctx.fill();

      // Main pip enamel fill
      const pipGrad = ctx.createRadialGradient(
        cx + pipRadius * 0.22,
        cy + pipRadius * 0.25,
        pipRadius * 0.12,
        cx,
        cy,
        pipRadius
      );
      if (isCrimsonOne) {
        pipGrad.addColorStop(0, '#FB7185');
        pipGrad.addColorStop(0.45, '#E11D48');
        pipGrad.addColorStop(1, '#9F1239');
      } else {
        pipGrad.addColorStop(0, '#334155');
        pipGrad.addColorStop(0.55, '#0F172A');
        pipGrad.addColorStop(1, '#020617');
      }
      ctx.beginPath();
      ctx.arc(cx, cy, pipRadius, 0, Math.PI * 2);
      ctx.fillStyle = pipGrad;
      ctx.fill();

      // Specular rim catch at bottom-right edge of pip well
      ctx.beginPath();
      ctx.arc(cx + pipRadius * 0.22, cy + pipRadius * 0.24, pipRadius * 0.26, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Target Euler rotations that orient the matching RoundedBoxGeometry face toward +Z (camera)
// RoundedBoxGeometry material groups: 0:+X(2), 1:-X(5), 2:+Y(3), 3:-Y(4), 4:+Z(1), 5:-Z(6)
function getTargetQuaternion(face: number): THREE.Quaternion {
  const safeFace = Math.min(6, Math.max(1, Math.round(face || 1)));
  const baseEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  switch (safeFace) {
    case 1:
      baseEuler.set(0.08, -0.08, 0);
      break;
    case 2:
      baseEuler.set(0.08, -Math.PI / 2 - 0.08, 0);
      break;
    case 3:
      baseEuler.set(Math.PI / 2 + 0.08, -0.08, 0);
      break;
    case 4:
      baseEuler.set(-Math.PI / 2 + 0.08, -0.08, 0);
      break;
    case 5:
      baseEuler.set(0.08, Math.PI / 2 - 0.08, 0);
      break;
    case 6:
      baseEuler.set(0.08, Math.PI - 0.08, 0);
      break;
  }
  return new THREE.Quaternion().setFromEuler(baseEuler);
}

const CSS_PIP_LAYOUTS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export const LudoDice3D: React.FC<LudoDice3DProps> = ({ value, rollTrigger, size = 84 }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const animRef = useRef<{
    rolling: boolean;
    rollStartedAt: number;
    rollDuration: number;
    startQuat: THREE.Quaternion;
    targetQuat: THREE.Quaternion;
    spinAxis: THREE.Vector3;
    spinAngle: number;
    mesh: THREE.Mesh | null;
  }>({
    rolling: false,
    rollStartedAt: 0,
    rollDuration: 520,
    startQuat: new THREE.Quaternion(),
    targetQuat: getTargetQuaternion(value),
    spinAxis: new THREE.Vector3(1, 0.85, 0.45).normalize(),
    spinAngle: Math.PI * 4.5,
    mesh: null,
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container || typeof window === 'undefined') return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const gl = renderer.getContext();
    if (!gl) {
      renderer.dispose();
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(size, size);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = false;

    container.innerHTML = '';
    renderer.domElement.style.width = `${size}px`;
    renderer.domElement.style.height = `${size}px`;
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
    camera.position.set(0, 0.18, 4.15);
    camera.lookAt(0, 0, 0);

    // PMREM studio environment lighting so porcelain bevels shimmer naturally
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const keyLight = new THREE.DirectionalLight(0xfffcf5, 1.35);
    keyLight.position.set(2.4, 3.2, 4.0);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdbeafe, 0.55);
    fillLight.position.set(-2.6, -1.2, 2.2);
    scene.add(fillLight);

    const ambient = new THREE.AmbientLight(0xffffff, 0.45);
    scene.add(ambient);

    // Contact shadow plane directly below die
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sCtx = shadowCanvas.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 58);
      grad.addColorStop(0, 'rgba(15, 23, 42, 0.46)');
      grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.2)');
      grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 128, 128);
    }
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowGeo = new THREE.PlaneGeometry(1.9, 1.9);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.set(0, -0.92, 0);
    scene.add(shadowMesh);

    // RoundedBoxGeometry group order: 0:+X(2), 1:-X(5), 2:+Y(3), 3:-Y(4), 4:+Z(1), 5:-Z(6)
    const faceOrder = [2, 5, 3, 4, 1, 6];
    const textures = faceOrder.map((face) => createFaceTexture(face));
    const materials = textures.map(
      (tex) =>
        new THREE.MeshPhysicalMaterial({
          map: tex,
          roughness: 0.24,
          metalness: 0.02,
          clearcoat: 0.55,
          clearcoatRoughness: 0.18,
          reflectivity: 0.65,
        })
    );

    const geometry = new RoundedBoxGeometry(1.44, 1.44, 1.44, 5, 0.22);
    const dieMesh = new THREE.Mesh(geometry, materials);
    dieMesh.quaternion.copy(getTargetQuaternion(value));
    scene.add(dieMesh);
    animRef.current.mesh = dieMesh;

    let rafId = 0;
    const spinQuat = new THREE.Quaternion();
    const interpQuat = new THREE.Quaternion();
    const basePosY = 0.04;
    dieMesh.position.y = basePosY;

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const state = animRef.current;

      if (state.rolling) {
        const elapsed = now - state.rollStartedAt;
        const t = Math.min(1, elapsed / state.rollDuration);
        // Smooth ease-out cubic
        const ease = 1 - Math.pow(1 - t, 3);

        // Interpolate base orientation and add decaying tumble spin on top
        interpQuat.slerpQuaternions(state.startQuat, state.targetQuat, ease);
        const remainingSpin = state.spinAngle * (1 - ease);
        spinQuat.setFromAxisAngle(state.spinAxis, remainingSpin);
        dieMesh.quaternion.multiplyQuaternions(spinQuat, interpQuat).normalize();

        // Hop bounce arc while tumbling
        const bounce = Math.sin(t * Math.PI) * 0.26;
        dieMesh.position.y = basePosY + bounce;
        const scalePop = 1 + Math.sin(t * Math.PI) * 0.1;
        dieMesh.scale.setScalar(scalePop);
        shadowMesh.scale.setScalar(1 - Math.sin(t * Math.PI) * 0.18);

        if (t >= 1) {
          state.rolling = false;
          dieMesh.quaternion.copy(state.targetQuat);
          dieMesh.position.y = basePosY;
          dieMesh.scale.setScalar(1);
          shadowMesh.scale.setScalar(1);
        }
      } else {
        // Gentle micro-settle toward target orientation
        dieMesh.quaternion.slerp(state.targetQuat, 0.24);
        dieMesh.position.y = basePosY;
      }

      renderer?.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      animRef.current.mesh = null;
      geometry.dispose();
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      envTarget.dispose();
      renderer?.dispose();
      if (renderer?.domElement && renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [size]);

  // Trigger tumble whenever a roll fires or value changes
  useEffect(() => {
    const state = animRef.current;
    const nextTarget = getTargetQuaternion(value);
    state.targetQuat.copy(nextTarget);

    if (rollTrigger > 0) {
      if (state.mesh) {
        state.startQuat.copy(state.mesh.quaternion);
      } else {
        state.startQuat.copy(nextTarget);
      }
      // Vary spin axis so consecutive rolls look organic
      const angleSeed = rollTrigger * 1.618;
      state.spinAxis
        .set(
          Math.cos(angleSeed) * 0.9 + 0.35,
          Math.sin(angleSeed * 1.3) * 0.95 + 0.3,
          Math.cos(angleSeed * 0.7) * 0.55
        )
        .normalize();
      state.spinAngle = Math.PI * 4; // Exact multiple of 2*PI so spin = 0 when ease = 1
      state.rollStartedAt = performance.now();
      state.rollDuration = 520;
      state.rolling = true;
    }
  }, [value, rollTrigger]);

  if (webglFailed) {
    const activePips = CSS_PIP_LAYOUTS[value] || CSS_PIP_LAYOUTS[1];
    const isOne = value === 1;
    const boxSize = Math.max(40, Math.round(size * 0.76));
    const pipSize = Math.max(5, Math.round(boxSize * 0.14));
    const onePipSize = Math.max(8, Math.round(boxSize * 0.22));
    return (
      <div
        className={`ludo-dice-scene flex items-center justify-center ${rollTrigger > 0 ? 'ludo-dice-rolling' : ''}`}
        style={{ width: size, height: size }}
      >
        <div
          style={{ width: boxSize, height: boxSize, padding: Math.max(6, Math.round(boxSize * 0.15)) }}
          className="rounded-2xl border-2 border-amber-200/70 bg-gradient-to-br from-[#FFFDF9] to-[#E6DCCB] shadow-lg grid grid-cols-3 grid-rows-3 gap-1"
        >
          {Array.from({ length: 9 }, (_, idx) => (
            <div key={idx} className="flex items-center justify-center">
              {activePips.includes(idx) && (
                <span
                  style={{
                    width: isOne ? onePipSize : pipSize,
                    height: isOne ? onePipSize : pipSize,
                  }}
                  className={`rounded-full shadow-inner ${isOne ? 'bg-[#E11D48]' : 'bg-slate-900'}`}
                />
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      style={{ width: size, height: size }}
      className="relative flex items-center justify-center select-none pointer-events-none"
      aria-hidden="true"
    />
  );
};
