import * as THREE from 'three';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughnessMap: THREE.CanvasTexture;
  groundMap: THREE.CanvasTexture;
  concreteMap: THREE.CanvasTexture;
  shadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates crisp procedural textures for the Algerian autoroute using HTML5 2D Canvas.
 * Zero external image requests — guarantees zero 404s.
 */
export function createRoadTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Asphalt color texture (full width across 4 lanes + 2 shoulders)
  const w = 1024;
  const h = 1024;
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = w;
  asphaltCanvas.height = h;
  const ctx = asphaltCanvas.getContext('2d')!;
  const rand = seededRand(4219);

  // Base warm-dark Algerian sun-baked asphalt
  ctx.fillStyle = '#33363b';
  ctx.fillRect(0, 0, w, h);

  // Shoulders slightly lighter/dustier
  const shoulderRatio = 2.3 / 19.4;
  const shoulderPx = Math.round(w * shoulderRatio);
  ctx.fillStyle = '#404246';
  ctx.fillRect(0, 0, shoulderPx, h);
  ctx.fillRect(w - shoulderPx, 0, shoulderPx, h);

  // Subtle dark tire wear tracks in each of the 4 lanes
  const laneAreaPx = w - shoulderPx * 2;
  const lanePx = laneAreaPx / 4;
  for (let lane = 0; lane < 4; lane++) {
    const cx = shoulderPx + (lane + 0.5) * lanePx;
    const g1 = ctx.createLinearGradient(cx - lanePx * 0.28, 0, cx - lanePx * 0.06, 0);
    g1.addColorStop(0, 'rgba(18,20,24,0)');
    g1.addColorStop(0.5, 'rgba(18,20,24,0.28)');
    g1.addColorStop(1, 'rgba(18,20,24,0)');
    ctx.fillStyle = g1;
    ctx.fillRect(cx - lanePx * 0.28, 0, lanePx * 0.22, h);

    const g2 = ctx.createLinearGradient(cx + lanePx * 0.06, 0, cx + lanePx * 0.28, 0);
    g2.addColorStop(0, 'rgba(18,20,24,0)');
    g2.addColorStop(0.5, 'rgba(18,20,24,0.28)');
    g2.addColorStop(1, 'rgba(18,20,24,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(cx + lanePx * 0.06, 0, lanePx * 0.22, h);
  }

  // Fine asphalt mineral grain
  for (let i = 0; i < 24000; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const v = 35 + Math.floor(rand() * 48);
    const alpha = 0.08 + rand() * 0.14;
    ctx.fillStyle = `rgba(${v},${v},${v + 2},${alpha})`;
    ctx.fillRect(x, y, 2, 2 + rand() * 2);
  }

  // Subtle dusty edge drift near barriers
  const leftDust = ctx.createLinearGradient(0, 0, shoulderPx * 0.9, 0);
  leftDust.addColorStop(0, 'rgba(166,144,112,0.38)');
  leftDust.addColorStop(1, 'rgba(166,144,112,0)');
  ctx.fillStyle = leftDust;
  ctx.fillRect(0, 0, shoulderPx * 0.9, h);

  const rightDust = ctx.createLinearGradient(w, 0, w - shoulderPx * 0.9, 0);
  rightDust.addColorStop(0, 'rgba(166,144,112,0.38)');
  rightDust.addColorStop(1, 'rgba(166,144,112,0)');
  ctx.fillStyle = rightDust;
  ctx.fillRect(w - shoulderPx * 0.9, 0, shoulderPx * 0.9, h);

  // Subtle longitudinal asphalt seam cracks
  ctx.strokeStyle = 'rgba(20,21,24,0.24)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    const lx = shoulderPx + i * lanePx;
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx, h);
    ctx.stroke();
  }

  // Left solid yellow line (median side — Algerian autoroute style)
  ctx.fillStyle = '#e5a928';
  ctx.fillRect(shoulderPx - 8, 0, 11, h);

  // Right solid white shoulder line with slight weathering
  ctx.fillStyle = '#e8e6de';
  ctx.fillRect(w - shoulderPx - 3, 0, 11, h);

  // Right shoulder rumble strip notches
  ctx.fillStyle = 'rgba(28,30,34,0.45)';
  for (let y = 0; y < h; y += 24) {
    ctx.fillRect(w - shoulderPx + 14, y, 16, 10);
    ctx.fillRect(shoulderPx - 30, y, 16, 10);
  }

  // Dashed white lane dividers between the 4 lanes
  ctx.fillStyle = '#ebe9e0';
  const dashCount = 4;
  const dashCycle = h / dashCount;
  const dashLen = dashCycle * 0.42;
  for (let i = 1; i < 4; i++) {
    const lx = shoulderPx + i * lanePx;
    for (let d = 0; d < dashCount; d++) {
      ctx.fillRect(lx - 5, d * dashCycle + 22, 10, dashLen);
    }
  }

  const asphaltMap = new THREE.CanvasTexture(asphaltCanvas);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = THREE.ClampToEdgeWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.repeat.set(1, 2);
  asphaltMap.anisotropy = maxAnisotropy;

  // 2. Roughness map (linear space — tire tracks slightly shinier than shoulder dust)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#cfcfcf';
  rctx.fillRect(0, 0, 256, 256);
  for (let lane = 0; lane < 4; lane++) {
    const sp = Math.round(256 * shoulderRatio);
    const lp = (256 - sp * 2) / 4;
    const cx = sp + (lane + 0.5) * lp;
    rctx.fillStyle = '#9e9e9e';
    rctx.fillRect(cx - lp * 0.25, 0, lp * 0.14, 256);
    rctx.fillRect(cx + lp * 0.11, 0, lp * 0.14, 256);
  }
  const rrand = seededRand(8812);
  for (let i = 0; i < 3500; i++) {
    const v = 165 + Math.floor(rrand() * 65);
    rctx.fillStyle = `rgb(${v},${v},${v})`;
    rctx.fillRect(rrand() * 256, rrand() * 256, 2, 2);
  }
  const asphaltRoughnessMap = new THREE.CanvasTexture(roughCanvas);
  asphaltRoughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  asphaltRoughnessMap.wrapT = THREE.RepeatWrapping;
  asphaltRoughnessMap.repeat.set(1, 2);
  asphaltRoughnessMap.anisotropy = maxAnisotropy;

  // 3. Roadside Algerian High Plateaux earth texture (warm ochre / dry olive)
  const groundCanvas = document.createElement('canvas');
  groundCanvas.width = 512;
  groundCanvas.height = 512;
  const gctx = groundCanvas.getContext('2d')!;
  const grand = seededRand(1203);
  gctx.fillStyle = '#b99c72';
  gctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4000; i++) {
    const x = grand() * 512;
    const y = grand() * 512;
    const r = 4 + grand() * 18;
    const pick = grand();
    if (pick < 0.33) {
      gctx.fillStyle = 'rgba(154,126,88,0.22)';
    } else if (pick < 0.66) {
      gctx.fillStyle = 'rgba(198,174,132,0.22)';
    } else {
      gctx.fillStyle = 'rgba(122,128,84,0.16)';
    }
    gctx.beginPath();
    gctx.arc(x, y, r, 0, Math.PI * 2);
    gctx.fill();
  }
  const groundMap = new THREE.CanvasTexture(groundCanvas);
  groundMap.colorSpace = THREE.SRGBColorSpace;
  groundMap.wrapS = THREE.RepeatWrapping;
  groundMap.wrapT = THREE.RepeatWrapping;
  groundMap.repeat.set(14, 14);
  groundMap.anisotropy = maxAnisotropy;

  // 4. Concrete barrier texture
  const concCanvas = document.createElement('canvas');
  concCanvas.width = 256;
  concCanvas.height = 128;
  const cctx = concCanvas.getContext('2d')!;
  const crand = seededRand(7741);
  cctx.fillStyle = '#b7b4aa';
  cctx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 2500; i++) {
    const v = 150 + Math.floor(crand() * 55);
    cctx.fillStyle = `rgba(${v},${v - 2},${v - 6},0.25)`;
    cctx.fillRect(crand() * 256, crand() * 128, 3, 2);
  }
  // Expansion joint lines
  cctx.fillStyle = 'rgba(70,68,62,0.45)';
  cctx.fillRect(0, 0, 4, 128);
  cctx.fillRect(128, 0, 3, 128);
  // Subtle red/white highway reflector stripes near top
  cctx.fillStyle = '#c83e2b';
  cctx.fillRect(18, 18, 22, 14);
  cctx.fillStyle = '#f0eee8';
  cctx.fillRect(40, 18, 22, 14);
  const concreteMap = new THREE.CanvasTexture(concCanvas);
  concreteMap.colorSpace = THREE.SRGBColorSpace;
  concreteMap.wrapS = THREE.RepeatWrapping;
  concreteMap.wrapT = THREE.ClampToEdgeWrapping;
  concreteMap.repeat.set(10, 1);
  concreteMap.anisotropy = maxAnisotropy;

  // 5. Soft radial contact shadow beneath vehicles
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 256;
  const sctx = shCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(64, 128, 12, 64, 128, 62);
  grad.addColorStop(0, 'rgba(6,8,12,0.72)');
  grad.addColorStop(0.55, 'rgba(6,8,12,0.38)');
  grad.addColorStop(1, 'rgba(6,8,12,0)');
  sctx.save();
  sctx.scale(1, 2);
  sctx.translate(0, -64);
  sctx.fillStyle = grad;
  sctx.beginPath();
  sctx.arc(64, 128, 62, 0, Math.PI * 2);
  sctx.fill();
  sctx.restore();
  const shadowMap = new THREE.CanvasTexture(shCanvas);
  shadowMap.colorSpace = THREE.SRGBColorSpace;

  return {
    asphaltMap,
    asphaltRoughnessMap,
    groundMap,
    concreteMap,
    shadowMap,
    dispose() {
      asphaltMap.dispose();
      asphaltRoughnessMap.dispose();
      groundMap.dispose();
      concreteMap.dispose();
      shadowMap.dispose();
    },
  };
}
