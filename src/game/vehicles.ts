import * as THREE from 'three';

export interface VehicleRig {
  group: THREE.Group;
  bodyPivot: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  steeringWheel: THREE.Object3D | null;
  brakeMat: THREE.MeshStandardMaterial;
  halfWidth: number;
  halfLength: number;
  height: number;
  wheelRadius: number;
  setInteriorView: (interior: boolean) => void;
  setBackfire: (intensity: number, isNitro?: boolean) => void;
}

export interface VehicleBuildOptions {
  color: number;
  isPlayer?: boolean;
  isTaxi?: boolean;
  bodyType?: 'sedan' | 'hatch' | 'suv' | 'van';
  shadowTexture: THREE.Texture;
}

/**
 * Shared reusable high-detail geometries & PBR materials across vehicles for 60 FPS performance.
 */
interface SharedCarResources {
  tireGeo: THREE.CylinderGeometry;
  rimOuterGeo: THREE.TorusGeometry;
  hubGeo: THREE.CylinderGeometry;
  spokeGeo: THREE.BoxGeometry;
  discGeo: THREE.CylinderGeometry;
  tireMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshPhysicalMaterial;
  discMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  trimMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  grilleMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  drlMat: THREE.MeshStandardMaterial;
  amberMat: THREE.MeshStandardMaterial;
  plateMat: THREE.MeshStandardMaterial;
  rearPlateMat: THREE.MeshStandardMaterial;
  playerRearPlateMat: THREE.MeshStandardMaterial;
  taxiSignMat: THREE.MeshStandardMaterial;
  shadowPlaneGeo: THREE.PlaneGeometry;
  shadowMat: THREE.MeshBasicMaterial;
  wheelArchGeo: THREE.CylinderGeometry;
  dispose: () => void;
}

function makePlateTexture(text: string, bg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#18181b';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 58);
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 34px "Chakra Petch", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTaxiSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 88);
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 54px "Chakra Petch", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('TAXI', 128, 52);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSharedCarResources(shadowTexture: THREE.Texture): SharedCarResources {
  const tireGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 24);
  tireGeo.rotateZ(Math.PI / 2);

  const rimOuterGeo = new THREE.TorusGeometry(0.205, 0.028, 10, 22);
  rimOuterGeo.rotateY(Math.PI / 2);

  const hubGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.255, 14);
  hubGeo.rotateZ(Math.PI / 2);

  const spokeGeo = new THREE.BoxGeometry(0.04, 0.38, 0.045);

  const discGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.18, 14);
  discGeo.rotateZ(Math.PI / 2);

  // Dark wheel arch recess
  const wheelArchGeo = new THREE.CylinderGeometry(0.39, 0.39, 0.28, 18, 1, false, 0, Math.PI);
  wheelArchGeo.rotateZ(Math.PI / 2);

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x16181c,
    roughness: 0.9,
    metalness: 0.05,
  });

  const rimMat = new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.94,
    clearcoat: 0.6,
    clearcoatRoughness: 0.12,
  });

  const discMat = new THREE.MeshStandardMaterial({
    color: 0x4b5563,
    roughness: 0.42,
    metalness: 0.85,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x101e2c,
    roughness: 0.05,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.84,
    envMapIntensity: 1.35,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d22,
    roughness: 0.58,
    metalness: 0.22,
  });

  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: 0xf1f5f9,
    roughness: 0.12,
    metalness: 0.96,
    clearcoat: 0.8,
  });

  const grilleMat = new THREE.MeshStandardMaterial({
    color: 0x111317,
    roughness: 0.52,
    metalness: 0.5,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff3d4,
    emissiveIntensity: 1.2,
    roughness: 0.08,
    metalness: 0.15,
  });

  const drlMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 1.65,
    roughness: 0.1,
  });

  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.55,
    roughness: 0.2,
  });

  const frontPlateTex = makePlateTexture('00419 · 116 · 16', '#f4f4f0');
  const rearPlateTex = makePlateTexture('00419 · 116 · 16', '#eab308');
  const playerRearPlateTex = makePlateTexture('by rahim', '#facc15');
  const taxiTex = makeTaxiSignTexture();

  const plateMat = new THREE.MeshStandardMaterial({
    map: frontPlateTex,
    roughness: 0.35,
    metalness: 0.12,
  });
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.35,
    metalness: 0.12,
  });
  const playerRearPlateMat = new THREE.MeshStandardMaterial({
    map: playerRearPlateTex,
    roughness: 0.28,
    metalness: 0.15,
  });
  const taxiSignMat = new THREE.MeshStandardMaterial({
    map: taxiTex,
    emissive: 0xfacc15,
    emissiveIntensity: 0.35,
    roughness: 0.25,
  });

  const shadowPlaneGeo = new THREE.PlaneGeometry(2.45, 5.2);
  shadowPlaneGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTexture,
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  });

  return {
    tireGeo,
    rimOuterGeo,
    hubGeo,
    spokeGeo,
    discGeo,
    wheelArchGeo,
    tireMat,
    rimMat,
    discMat,
    glassMat,
    trimMat,
    chromeMat,
    grilleMat,
    headlightMat,
    drlMat,
    amberMat,
    plateMat,
    rearPlateMat,
    playerRearPlateMat,
    taxiSignMat,
    shadowPlaneGeo,
    shadowMat,
    dispose() {
      tireGeo.dispose();
      rimOuterGeo.dispose();
      hubGeo.dispose();
      spokeGeo.dispose();
      discGeo.dispose();
      wheelArchGeo.dispose();
      tireMat.dispose();
      rimMat.dispose();
      discMat.dispose();
      glassMat.dispose();
      trimMat.dispose();
      chromeMat.dispose();
      grilleMat.dispose();
      headlightMat.dispose();
      drlMat.dispose();
      amberMat.dispose();
      frontPlateTex.dispose();
      rearPlateTex.dispose();
      playerRearPlateTex.dispose();
      taxiTex.dispose();
      plateMat.dispose();
      rearPlateMat.dispose();
      playerRearPlateMat.dispose();
      taxiSignMat.dispose();
      shadowPlaneGeo.dispose();
      shadowMat.dispose();
    },
  };
}

/**
 * Smooth, organically curved automotive side profile silhouettes (front points toward -Z after rotation).
 */
function buildProfileShape(bodyType: 'sedan' | 'hatch' | 'suv' | 'van'): THREE.Shape {
  const s = new THREE.Shape();
  if (bodyType === 'hatch') {
    s.moveTo(-1.98, 0.29);
    s.quadraticCurveTo(-2.06, 0.54, -1.94, 0.74);
    s.quadraticCurveTo(-1.82, 0.94, -1.24, 1.0);
    s.bezierCurveTo(-0.92, 1.04, -0.74, 1.38, -0.44, 1.46);
    s.quadraticCurveTo(0.18, 1.54, 1.12, 1.48);
    s.bezierCurveTo(1.52, 1.44, 1.72, 1.16, 1.9, 0.9);
    s.quadraticCurveTo(2.04, 0.72, 1.95, 0.29);
    s.closePath();
  } else if (bodyType === 'suv') {
    s.moveTo(-2.18, 0.35);
    s.quadraticCurveTo(-2.26, 0.68, -2.14, 0.96);
    s.quadraticCurveTo(-1.96, 1.16, -1.24, 1.2);
    s.bezierCurveTo(-0.98, 1.24, -0.82, 1.66, -0.5, 1.74);
    s.quadraticCurveTo(0.45, 1.82, 1.68, 1.76);
    s.bezierCurveTo(1.98, 1.7, 2.08, 1.4, 2.18, 1.06);
    s.quadraticCurveTo(2.26, 0.72, 2.16, 0.35);
    s.closePath();
  } else if (bodyType === 'van') {
    s.moveTo(-2.36, 0.35);
    s.quadraticCurveTo(-2.46, 0.74, -2.32, 1.04);
    s.quadraticCurveTo(-2.12, 1.28, -1.5, 1.36);
    s.bezierCurveTo(-1.32, 1.42, -1.16, 1.96, -0.9, 2.04);
    s.quadraticCurveTo(0.55, 2.12, 2.1, 2.06);
    s.quadraticCurveTo(2.38, 2.0, 2.4, 1.64);
    s.lineTo(2.36, 0.35);
    s.closePath();
  } else {
    // Sleek sculpted Algerian sedan (Symbol / Logan / Accent inspired curves)
    s.moveTo(-2.18, 0.29);
    s.quadraticCurveTo(-2.28, 0.56, -2.12, 0.78);
    s.quadraticCurveTo(-1.96, 0.96, -1.24, 1.02);
    s.bezierCurveTo(-0.96, 1.06, -0.76, 1.4, -0.44, 1.48);
    s.quadraticCurveTo(0.18, 1.56, 0.84, 1.48);
    s.bezierCurveTo(1.16, 1.44, 1.32, 1.12, 1.56, 1.04);
    s.quadraticCurveTo(2.0, 1.0, 2.16, 0.84);
    s.quadraticCurveTo(2.28, 0.66, 2.16, 0.29);
    s.closePath();
  }
  return s;
}

export function buildVehicle(
  shared: SharedCarResources,
  opts: VehicleBuildOptions,
): VehicleRig {
  const bodyType = opts.bodyType ?? 'sedan';
  const isPlayer = Boolean(opts.isPlayer);

  const dims = {
    sedan: { width: 1.8,  length: 4.52, height: 1.54, wheelX: 0.87, frontZ: -1.36, rearZ: 1.38, glassLen: 1.94, glassZ: 0.16, glassY: 1.22 },
    hatch: { width: 1.76, length: 4.06, height: 1.52, wheelX: 0.85, frontZ: -1.22, rearZ: 1.22, glassLen: 1.84, glassZ: 0.32, glassY: 1.21 },
    suv:   { width: 1.9,  length: 4.54, height: 1.8,  wheelX: 0.91, frontZ: -1.36, rearZ: 1.4,  glassLen: 2.38, glassZ: 0.44, glassY: 1.45 },
    van:   { width: 1.96, length: 4.9,  height: 2.1,  wheelX: 0.94, frontZ: -1.5,  rearZ: 1.52, glassLen: 2.86, glassZ: 0.34, glassY: 1.64 },
  }[bodyType];

  const group = new THREE.Group();
  const bodyPivot = new THREE.Group();
  group.add(bodyPivot);

  // Grounded soft contact shadow
  const contactShadow = new THREE.Mesh(shared.shadowPlaneGeo, shared.shadowMat);
  contactShadow.position.y = 0.025;
  contactShadow.scale.set(dims.width / 1.8, 1, dims.length / 4.4);
  group.add(contactShadow);

  // Glossy metallic clearcoat automotive paint
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: opts.color,
    roughness: isPlayer ? 0.18 : 0.24,
    metalness: 0.65,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    reflectivity: 0.92,
    envMapIntensity: isPlayer ? 1.35 : 1.15,
  });

  // High-segment smoothly beveled body silhouette
  const extrudeWidth = dims.width - 0.18;
  const profile = buildProfileShape(bodyType);
  const bodyGeo = new THREE.ExtrudeGeometry(profile, {
    depth: extrudeWidth,
    bevelEnabled: true,
    bevelThickness: 0.09,
    bevelSize: 0.065,
    bevelSegments: 5,
    curveSegments: 16,
  });
  bodyGeo.translate(0, 0, -extrudeWidth / 2);
  bodyGeo.rotateY(-Math.PI / 2);

  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyPivot.add(bodyMesh);

  // Subtle side character crease trim
  const sideTrimGeo = new THREE.BoxGeometry(dims.width + 0.015, 0.045, dims.length * 0.52);
  const sideTrim = new THREE.Mesh(sideTrimGeo, shared.trimMat);
  sideTrim.position.set(0, 0.56, 0.05);
  bodyPivot.add(sideTrim);

  // Tinted greenhouse cabin glass
  const glassW = dims.width - 0.12;
  const glassH = bodyType === 'van' ? 0.56 : 0.43;
  const glassGeo = new THREE.BoxGeometry(glassW, glassH, dims.glassLen);
  const glassMesh = new THREE.Mesh(glassGeo, shared.glassMat);
  glassMesh.position.set(0, dims.glassY, dims.glassZ);
  bodyPivot.add(glassMesh);

  // Painted B-pillar vertical separators for realistic window breakdown
  const bPillarGeo = new THREE.BoxGeometry(dims.width - 0.09, glassH + 0.02, 0.09);
  const bPillar = new THREE.Mesh(bPillarGeo, shared.trimMat);
  bPillar.position.set(0, dims.glassY, dims.glassZ - 0.08);
  bodyPivot.add(bPillar);

  // Windshield (slanted curved glass feel)
  const wsLen = bodyType === 'van' ? 0.64 : 0.74;
  const wsGeo = new THREE.PlaneGeometry(dims.width - 0.22, wsLen);
  const windshield = new THREE.Mesh(wsGeo, shared.glassMat);
  const wsZ = bodyType === 'van' ? -1.32 : bodyType === 'suv' ? -0.94 : -0.9;
  const wsY = bodyType === 'van' ? 1.65 : bodyType === 'suv' ? 1.46 : 1.24;
  windshield.position.set(0, wsY, wsZ);
  windshield.rotation.x = bodyType === 'van' ? -0.58 : -0.82;
  windshield.rotation.y = Math.PI;
  bodyPivot.add(windshield);

  // Rear window
  const rwGeo = new THREE.PlaneGeometry(dims.width - 0.24, bodyType === 'sedan' ? 0.68 : 0.54);
  const rearWin = new THREE.Mesh(rwGeo, shared.glassMat);
  const rwZ = bodyType === 'sedan' ? 1.18 : bodyType === 'hatch' ? 1.59 : bodyType === 'suv' ? 1.98 : 2.34;
  const rwY = bodyType === 'sedan' ? 1.26 : bodyType === 'hatch' ? 1.24 : bodyType === 'suv' ? 1.5 : 1.64;
  rearWin.position.set(0, rwY, rwZ);
  rearWin.rotation.x = bodyType === 'sedan' ? -0.85 : bodyType === 'hatch' ? -0.35 : -0.15;
  bodyPivot.add(rearWin);

  // Front grille + chrome crossbar accent
  const frontZ = -dims.length / 2;
  const rearZ = dims.length / 2;
  const grille = new THREE.Mesh(new THREE.BoxGeometry(dims.width * 0.56, 0.22, 0.08), shared.grilleMat);
  grille.position.set(0, 0.57, frontZ + 0.04);
  bodyPivot.add(grille);

  const chromeBar = new THREE.Mesh(new THREE.BoxGeometry(dims.width * 0.54, 0.032, 0.095), shared.chromeMat);
  chromeBar.position.set(0, 0.62, frontZ + 0.04);
  bodyPivot.add(chromeBar);

  // Sculpted lower front & rear bumpers + chrome exhaust tip
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(dims.width + 0.03, 0.21, 0.16), shared.trimMat);
  frontBumper.position.set(0, 0.34, frontZ + 0.06);
  bodyPivot.add(frontBumper);

  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(dims.width + 0.03, 0.22, 0.18), shared.trimMat);
  rearBumper.position.set(0, 0.36, rearZ - 0.06);
  bodyPivot.add(rearBumper);

  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.16, 12), shared.chromeMat);
  exhaust.rotation.x = Math.PI / 2;
  exhaust.position.set(-dims.width * 0.28, 0.26, rearZ + 0.02);
  bodyPivot.add(exhaust);

  // Multi-element front headlights + crisp LED DRL strip
  const hlGeo = new THREE.BoxGeometry(0.38, 0.14, 0.08);
  const drlGeo = new THREE.BoxGeometry(0.34, 0.032, 0.09);
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(hlGeo, shared.headlightMat);
    hl.position.set(side * dims.width * 0.34, 0.74, frontZ + 0.06);
    const drl = new THREE.Mesh(drlGeo, shared.drlMat);
    drl.position.set(side * dims.width * 0.34, 0.68, frontZ + 0.07);
    bodyPivot.add(hl, drl);
  }

  // Detailed brake/tail lights + amber corner indicators + center stop light
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: 0xdc2626,
    emissiveIntensity: 0.55,
    roughness: 0.18,
    metalness: 0.12,
  });
  const tlY = bodyType === 'van' ? 0.98 : 0.78;
  const tlGeo = new THREE.BoxGeometry(0.42, 0.15, 0.09);
  const ambGeo = new THREE.BoxGeometry(0.11, 0.1, 0.095);
  for (const side of [-1, 1]) {
    const tl = new THREE.Mesh(tlGeo, brakeMat);
    tl.position.set(side * dims.width * 0.32, tlY, rearZ - 0.05);
    const amb = new THREE.Mesh(ambGeo, shared.amberMat);
    amb.position.set(side * (dims.width * 0.32 + 0.14), tlY + 0.02, rearZ - 0.04);
    bodyPivot.add(tl, amb);
  }
  const chmsl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.06), brakeMat);
  chmsl.position.set(0, bodyType === 'sedan' ? 1.44 : dims.height - 0.12, bodyType === 'sedan' ? 0.94 : rearZ - 0.18);
  bodyPivot.add(chmsl);

  // License plates ("by rahim" on the player's rear plate ONLY!)
  const plateGeo = new THREE.BoxGeometry(0.56, 0.13, 0.04);
  const fPlate = new THREE.Mesh(plateGeo, shared.plateMat);
  fPlate.position.set(0, 0.42, frontZ - 0.01);
  const rPlate = new THREE.Mesh(plateGeo, isPlayer ? shared.playerRearPlateMat : shared.rearPlateMat);
  rPlate.position.set(0, bodyType === 'van' ? 0.62 : 0.57, rearZ + 0.03);
  bodyPivot.add(fPlate, rPlate);

  // Sculpted side mirrors on angled stalks + door handles
  const mirrorGeo = new THREE.BoxGeometry(0.24, 0.11, 0.14);
  const stalkGeo = new THREE.BoxGeometry(0.12, 0.05, 0.06);
  const handleGeo = new THREE.BoxGeometry(0.04, 0.04, 0.18);
  const mirrorY = bodyType === 'van' ? 1.34 : 1.03;
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(mirrorGeo, paintMat);
    m.position.set(side * (dims.width / 2 + 0.12), mirrorY, -0.68);
    const stalk = new THREE.Mesh(stalkGeo, shared.trimMat);
    stalk.position.set(side * (dims.width / 2 + 0.03), mirrorY - 0.04, -0.66);
    const hFront = new THREE.Mesh(handleGeo, shared.chromeMat);
    hFront.position.set(side * (dims.width / 2 + 0.01), 0.9, -0.15);
    const hRear = new THREE.Mesh(handleGeo, shared.chromeMat);
    hRear.position.set(side * (dims.width / 2 + 0.01), 0.9, 0.66);
    bodyPivot.add(m, stalk, hFront, hRear);
  }

  // Optional Algerian yellow Taxi roof sign
  if (opts.isTaxi) {
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.19, 0.2), shared.taxiSignMat);
    sign.position.set(0, dims.height + 0.08, -0.1);
    sign.castShadow = true;
    bodyPivot.add(sign);
  }

  // Subtle roof shark-fin antenna
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.18), shared.trimMat);
  fin.position.set(0, dims.height + 0.03, bodyType === 'sedan' ? 0.65 : 0.9);
  bodyPivot.add(fin);

  // Dark wheel arch recesses + 4 multi-spoke spinning wheels
  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const wheelCoords: Array<[number, number, boolean]> = [
    [-dims.wheelX, dims.frontZ, true],
    [dims.wheelX, dims.frontZ, true],
    [-dims.wheelX, dims.rearZ, false],
    [dims.wheelX, dims.rearZ, false],
  ];
  for (const [wx, wz, isFront] of wheelCoords) {
    const arch = new THREE.Mesh(shared.wheelArchGeo, shared.trimMat);
    arch.position.set(wx * 0.96, 0.34, wz);
    bodyPivot.add(arch);

    const pivot = new THREE.Group();
    pivot.position.set(wx, 0.33, wz);
    const wheelGroup = new THREE.Group();

    const tire = new THREE.Mesh(shared.tireGeo, shared.tireMat);
    tire.castShadow = true;
    const disc = new THREE.Mesh(shared.discGeo, shared.discMat);
    const rimOuter = new THREE.Mesh(shared.rimOuterGeo, shared.rimMat);
    rimOuter.position.x = wx > 0 ? 0.105 : -0.105;
    const hub = new THREE.Mesh(shared.hubGeo, shared.rimMat);

    // 5-spoke sporty alloy star pattern
    for (let sp = 0; sp < 3; sp++) {
      const spoke = new THREE.Mesh(shared.spokeGeo, shared.rimMat);
      spoke.position.x = wx > 0 ? 0.105 : -0.105;
      spoke.rotation.x = (sp * Math.PI) / 3;
      wheelGroup.add(spoke);
    }

    wheelGroup.add(tire, disc, rimOuter, hub);
    pivot.add(wheelGroup);
    group.add(pivot);
    wheels.push(wheelGroup);
    if (isFront) frontWheelPivots.push(pivot);
  }

  // Player interior cockpit details (dashboard, hood, A-pillars, turning steering wheel)
  let steeringWheel: THREE.Object3D | null = null;
  const interiorOnlyGroup = new THREE.Group();
  interiorOnlyGroup.visible = false;
  if (isPlayer) {
    bodyPivot.add(interiorOnlyGroup);

    const hoodGeo = new THREE.BoxGeometry(dims.width - 0.14, 0.12, 1.48);
    const hood = new THREE.Mesh(hoodGeo, paintMat);
    hood.position.set(0, 0.89, -1.42);
    hood.rotation.x = 0.08;
    interiorOnlyGroup.add(hood);

    const crease = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.03, 1.32), paintMat);
    crease.position.set(0, 0.96, -1.36);
    crease.rotation.x = 0.08;
    interiorOnlyGroup.add(crease);

    const pillarGeo = new THREE.BoxGeometry(0.085, 0.68, 0.11);
    const leftPillar = new THREE.Mesh(pillarGeo, shared.trimMat);
    leftPillar.position.set(-dims.width / 2 + 0.12, 1.24, -0.68);
    leftPillar.rotation.x = -0.62;
    leftPillar.rotation.z = -0.14;
    const rightPillar = leftPillar.clone();
    rightPillar.position.x = dims.width / 2 - 0.12;
    rightPillar.rotation.z = 0.14;
    interiorOnlyGroup.add(leftPillar, rightPillar);

    const roofHeader = new THREE.Mesh(
      new THREE.BoxGeometry(dims.width - 0.18, 0.075, 0.18),
      shared.trimMat,
    );
    roofHeader.position.set(0, 1.5, -0.46);
    interiorOnlyGroup.add(roofHeader);

    const dash = new THREE.Mesh(
      new THREE.BoxGeometry(dims.width - 0.2, 0.28, 0.48),
      shared.trimMat,
    );
    dash.position.set(0, 0.92, -0.66);
    interiorOnlyGroup.add(dash);

    const clusterMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.9,
      roughness: 0.3,
    });
    const cluster = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.04), clusterMat);
    cluster.position.set(-0.36, 1.0, -0.45);
    cluster.rotation.x = -0.22;
    interiorOnlyGroup.add(cluster);

    // Steering wheel assembly (left-hand drive — Algeria)
    steeringWheel = new THREE.Group();
    steeringWheel.position.set(-0.36, 0.97, -0.34);
    steeringWheel.rotation.x = -0.32;
    const swRimGeo = new THREE.TorusGeometry(0.155, 0.022, 10, 22);
    const swRim = new THREE.Mesh(swRimGeo, shared.tireMat);
    const swHub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.04, 12), shared.trimMat);
    swHub.rotation.x = Math.PI / 2;
    const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.024, 0.022), shared.rimMat);
    const swBottom = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.13, 0.022), shared.rimMat);
    swBottom.position.y = -0.065;
    steeringWheel.add(swRim, swHub, swSpoke, swBottom);
    interiorOnlyGroup.add(steeringWheel);
  }

  // 3D exhaust backfire flame & nitro jet (player car only)
  const flameGroup = new THREE.Group();
  flameGroup.position.set(-dims.width * 0.28, 0.26, rearZ + 0.14);
  flameGroup.visible = false;
  let outerFlameMat: THREE.MeshBasicMaterial | null = null;
  let innerFlameMat: THREE.MeshBasicMaterial | null = null;
  let exhaustFlash: THREE.PointLight | null = null;
  if (isPlayer) {
    const outerGeo = new THREE.ConeGeometry(0.11, 0.72, 10);
    outerGeo.rotateX(Math.PI / 2);
    outerGeo.translate(0, 0, 0.36);
    outerFlameMat = new THREE.MeshBasicMaterial({
      color: 0xff6b00,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const outerFlame = new THREE.Mesh(outerGeo, outerFlameMat);

    const innerGeo = new THREE.ConeGeometry(0.06, 0.44, 8);
    innerGeo.rotateX(Math.PI / 2);
    innerGeo.translate(0, 0, 0.22);
    innerFlameMat = new THREE.MeshBasicMaterial({
      color: 0xfff3b0,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerFlame = new THREE.Mesh(innerGeo, innerFlameMat);

    exhaustFlash = new THREE.PointLight(0xff7a18, 0, 7.5, 2);
    exhaustFlash.position.set(0, 0.08, 0.28);

    flameGroup.add(outerFlame, innerFlame, exhaustFlash);
    bodyPivot.add(flameGroup);
  }

  const exteriorMeshes = [bodyMesh, sideTrim, glassMesh, bPillar, windshield, rearWin];
  const setInteriorView = (interior: boolean) => {
    if (!isPlayer) return;
    for (const m of exteriorMeshes) m.visible = !interior;
    interiorOnlyGroup.visible = interior;
  };

  const setBackfire = (intensity: number, isNitro = false) => {
    if (!isPlayer || !outerFlameMat || !innerFlameMat || !exhaustFlash) return;
    if (intensity <= 0.02) {
      flameGroup.visible = false;
      exhaustFlash.intensity = 0;
      return;
    }
    flameGroup.visible = true;
    const flick = 0.8 + Math.random() * 0.45;
    flameGroup.scale.set(
      (0.75 + intensity * 0.45) * flick,
      (0.75 + intensity * 0.45) * flick,
      (0.7 + intensity * (isNitro ? 1.55 : 0.95)) * flick,
    );
    if (isNitro) {
      outerFlameMat.color.setHex(0x0ea5e9);
      innerFlameMat.color.setHex(0xe0f2fe);
      exhaustFlash.color.setHex(0x38bdf8);
    } else {
      outerFlameMat.color.setHex(0xff5a00);
      innerFlameMat.color.setHex(0xfff3b0);
      exhaustFlash.color.setHex(0xff8c1a);
    }
    outerFlameMat.opacity = Math.min(1, 0.55 + intensity * 0.45);
    innerFlameMat.opacity = Math.min(1, 0.65 + intensity * 0.35);
    exhaustFlash.intensity = intensity * (isNitro ? 6.5 : 10.5);
  };

  return {
    group,
    bodyPivot,
    wheels,
    frontWheelPivots,
    steeringWheel,
    brakeMat,
    halfWidth: dims.width / 2,
    halfLength: dims.length / 2,
    height: dims.height,
    wheelRadius: 0.33,
    setInteriorView,
    setBackfire,
  };
}
