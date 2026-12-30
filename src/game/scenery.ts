import * as THREE from 'three';

/**
 * Generates an accurate procedural Algerian flag CanvasTexture:
 * Vertical green (#006233) & white halves with centered red (#D21034) crescent and 5-pointed star.
 */
function createAlgeriaFlagTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 340;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Hoist green half & fly white half
  ctx.fillStyle = '#006233';
  ctx.fillRect(0, 0, w / 2, h);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(w / 2, 0, w / 2, h);

  const cx = w / 2;
  const cy = h / 2;
  const outerR = h * 0.25;
  const innerR = h * 0.2;

  // Red crescent (drawn via evenodd offscreen cutout so green/white split remains crisp)
  const crescentCanvas = document.createElement('canvas');
  crescentCanvas.width = w;
  crescentCanvas.height = h;
  const cc = crescentCanvas.getContext('2d')!;
  cc.fillStyle = '#d21034';
  cc.beginPath();
  cc.arc(cx, cy, outerR, 0, Math.PI * 2);
  cc.fill();
  cc.globalCompositeOperation = 'destination-out';
  cc.beginPath();
  cc.arc(cx + h * 0.068, cy, innerR, 0, Math.PI * 2);
  cc.fill();
  ctx.drawImage(crescentCanvas, 0, 0);

  // 5-pointed red star nestled inside crescent opening
  const sx = cx + h * 0.115;
  const sy = cy;
  const starOuter = h * 0.105;
  const starInner = starOuter * 0.39;
  ctx.fillStyle = '#d21034';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? starOuter : starInner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5 - 0.18;
    const px = sx + Math.cos(angle) * r;
    const py = sy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Simple deterministic PRNG for rich natural roadside scatter */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface RoadsideScenery {
  group: THREE.Group;
  update: (dz: number, elapsed: number) => void;
  dispose: () => void;
}

interface FlagClothEntry {
  mesh: THREE.Mesh;
  baseZ: Float32Array;
  phase: number;
}

/**
 * Builds continuous, recycling rows of Algerian autoroute scenery:
 * - Diverse trees lining BOTH edges continuously: Date Palms (نخيل), Aleppo Pines (صنوبر), Olive Trees (زيتون)
 * - Scattered Maghrebi houses (بيوت عشوائية) beyond the tree line
 * - Waving Algerian flags (علم الجزائر) along the median, shoulders, and ceremonial roadside poles
 */
export function createRoadsideScenery(roadHalfEdgeX: number): RoadsideScenery {
  const group = new THREE.Group();
  const rand = seeded(20260705);
  const disposables: Array<{ dispose: () => void }> = [];

  // Shared PBR materials
  const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x7c5c3e, roughness: 0.92, metalness: 0.0 });
  const palmLeafMat = new THREE.MeshStandardMaterial({
    color: 0x2f6b2f,
    roughness: 0.72,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const pineTrunkMat = new THREE.MeshStandardMaterial({ color: 0x5c402b, roughness: 0.9, metalness: 0.0 });
  const pineLeafMat = new THREE.MeshStandardMaterial({ color: 0x1e4d2b, roughness: 0.8, metalness: 0.02 });
  const oliveTrunkMat = new THREE.MeshStandardMaterial({ color: 0x6b5d4d, roughness: 0.94, metalness: 0.0 });
  const oliveLeafMat = new THREE.MeshStandardMaterial({ color: 0x6a7c56, roughness: 0.82, metalness: 0.02 });

  const poleMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.3, metalness: 0.82 });
  const concreteBaseMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.85, metalness: 0.05 });

  const houseWallColors = [0xf2eadf, 0xe8d9c5, 0xdfd3bf, 0xf7f4ef, 0xe5cbb0, 0xd9cbb8];
  const houseWallMats = houseWallColors.map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.86, metalness: 0.02 }),
  );
  const terracottaRoofMat = new THREE.MeshStandardMaterial({ color: 0xa64b32, roughness: 0.78, metalness: 0.04 });
  const flatRoofMat = new THREE.MeshStandardMaterial({ color: 0xc2b8aa, roughness: 0.9, metalness: 0.0 });
  const windowDarkMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.25, metalness: 0.45 });
  const waterTankMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, roughness: 0.35, metalness: 0.2 });

  const flagTex = createAlgeriaFlagTexture();
  const flagMat = new THREE.MeshStandardMaterial({
    map: flagTex,
    roughness: 0.62,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  disposables.push(
    palmTrunkMat,
    palmLeafMat,
    pineTrunkMat,
    pineLeafMat,
    oliveTrunkMat,
    oliveLeafMat,
    poleMat,
    concreteBaseMat,
    terracottaRoofMat,
    flatRoofMat,
    windowDarkMat,
    waterTankMat,
    flagTex,
    flagMat,
    ...houseWallMats,
  );

  // Reusable geometries
  const palmSegGeo = new THREE.CylinderGeometry(0.18, 0.28, 7.6, 8);
  const palmFrondGeo = new THREE.BoxGeometry(0.46, 0.06, 3.1);
  palmFrondGeo.translate(0, 0, 1.55);

  const pineTrunkGeo = new THREE.CylinderGeometry(0.16, 0.27, 4.4, 7);
  const pineCone1Geo = new THREE.ConeGeometry(2.3, 3.6, 8);
  const pineCone2Geo = new THREE.ConeGeometry(1.75, 3.0, 8);
  const pineCone3Geo = new THREE.ConeGeometry(1.1, 2.3, 8);

  const oliveTrunkGeo = new THREE.CylinderGeometry(0.19, 0.3, 2.2, 7);
  const oliveCrownGeo = new THREE.IcosahedronGeometry(1.85, 1);
  const oliveCrownSubGeo = new THREE.IcosahedronGeometry(1.25, 1);

  const poleGeo = new THREE.CylinderGeometry(0.055, 0.09, 9.2, 8);
  const poleBaseGeo = new THREE.BoxGeometry(0.7, 0.55, 0.7);
  const flagGeoTemplate = new THREE.PlaneGeometry(3.2, 2.1, 10, 4);
  flagGeoTemplate.translate(1.6, 0, 0);

  disposables.push(
    palmSegGeo,
    palmFrondGeo,
    pineTrunkGeo,
    pineCone1Geo,
    pineCone2Geo,
    pineCone3Geo,
    oliveTrunkGeo,
    oliveCrownGeo,
    oliveCrownSubGeo,
    poleGeo,
    poleBaseGeo,
    flagGeoTemplate,
  );

  // --- Builders ---
  const createPalm = (): THREE.Group => {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(palmSegGeo, palmTrunkMat);
    trunk.position.y = 3.8;
    trunk.rotation.z = (rand() - 0.5) * 0.09;
    trunk.castShadow = true;
    g.add(trunk);

    const crown = new THREE.Group();
    crown.position.set(Math.sin(trunk.rotation.z) * -3.5, 7.55, 0);
    const frondCount = 9;
    for (let i = 0; i < frondCount; i++) {
      const frond = new THREE.Mesh(palmFrondGeo, palmLeafMat);
      frond.rotation.y = (i / frondCount) * Math.PI * 2 + rand() * 0.25;
      frond.rotation.x = 0.26 + (i % 2) * 0.24;
      frond.castShadow = true;
      crown.add(frond);
    }
    g.add(crown);
    const sc = 0.85 + rand() * 0.42;
    g.scale.setScalar(sc);
    return g;
  };

  const createPine = (): THREE.Group => {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(pineTrunkGeo, pineTrunkMat);
    trunk.position.y = 2.2;
    trunk.castShadow = true;
    g.add(trunk);

    const c1 = new THREE.Mesh(pineCone1Geo, pineLeafMat);
    c1.position.y = 4.6;
    c1.castShadow = true;
    const c2 = new THREE.Mesh(pineCone2Geo, pineLeafMat);
    c2.position.y = 6.35;
    c2.castShadow = true;
    const c3 = new THREE.Mesh(pineCone3Geo, pineLeafMat);
    c3.position.y = 7.8;
    c3.castShadow = true;
    g.add(c1, c2, c3);
    const sc = 0.82 + rand() * 0.46;
    g.scale.setScalar(sc);
    return g;
  };

  const createOlive = (): THREE.Group => {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(oliveTrunkGeo, oliveTrunkMat);
    trunk.position.y = 1.1;
    trunk.rotation.z = (rand() - 0.5) * 0.14;
    trunk.castShadow = true;
    g.add(trunk);

    const main = new THREE.Mesh(oliveCrownGeo, oliveLeafMat);
    main.position.set(0, 2.85, 0);
    main.scale.set(1.25, 0.72, 1.18);
    main.castShadow = true;
    g.add(main);

    const sub = new THREE.Mesh(oliveCrownSubGeo, oliveLeafMat);
    sub.position.set((rand() > 0.5 ? 1 : -1) * 1.15, 2.55, (rand() - 0.5) * 0.9);
    sub.scale.set(1.05, 0.68, 1.0);
    sub.castShadow = true;
    g.add(sub);

    const sc = 0.85 + rand() * 0.36;
    g.scale.setScalar(sc);
    return g;
  };

  const createHouse = (): THREE.Group => {
    const g = new THREE.Group();
    const wallMat = houseWallMats[Math.floor(rand() * houseWallMats.length)];
    const w = 6.5 + rand() * 5.2;
    const h = 4.2 + rand() * 4.8;
    const d = 6.2 + rand() * 4.5;

    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const hasPitched = rand() > 0.45;
    if (hasPitched) {
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(w, d) * 0.78, 2.1, 4),
        terracottaRoofMat,
      );
      roof.position.y = h + 1.05;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      g.add(roof);
    } else {
      // Classic flat North African terrace parapet + rooftop water tank
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 0.35, 0.38, d + 0.35), flatRoofMat);
      slab.position.y = h + 0.19;
      g.add(slab);
      if (rand() > 0.3) {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.15, 10), waterTankMat);
        tank.position.set(w * 0.25, h + 0.9, d * 0.2);
        g.add(tank);
      }
    }

    // Simple dark windows along highway-facing walls
    const winGeo = new THREE.BoxGeometry(0.12, 1.05, 0.95);
    const rows = h > 6.5 ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      const wy = 2.0 + r * 2.8;
      for (let side of [-1, 1]) {
        const w1 = new THREE.Mesh(winGeo, windowDarkMat);
        w1.position.set(side * (w / 2 + 0.02), wy, -d * 0.24);
        const w2 = new THREE.Mesh(winGeo, windowDarkMat);
        w2.position.set(side * (w / 2 + 0.02), wy, d * 0.24);
        g.add(w1, w2);
      }
    }
    return g;
  };

  const flagCloths: FlagClothEntry[] = [];
  const createFlagPole = (scale = 1): THREE.Group => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(poleBaseGeo, concreteBaseMat);
    base.position.y = 0.27;
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 4.6;
    pole.castShadow = true;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.25,
      metalness: 0.85,
    }));
    finial.position.y = 9.25;

    const geo = flagGeoTemplate.clone();
    disposables.push(geo);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const baseZ = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) baseZ[i] = pos.getZ(i);

    const cloth = new THREE.Mesh(geo, flagMat);
    cloth.position.set(0.06, 8.05, 0);
    cloth.rotation.y = Math.PI * 0.14 + (rand() - 0.5) * 0.16;
    cloth.castShadow = true;

    flagCloths.push({ mesh: cloth, baseZ, phase: rand() * Math.PI * 2 });
    g.add(base, pole, finial, cloth);
    g.scale.setScalar(scale);
    return g;
  };

  // --- Recycling Pools ---
  const spanZ = 520;
  const minZ = -440;
  const maxZ = 80;

  // 1. Continuous diverse tree rows along BOTH sides (right side + beyond opposing carriageway on left)
  const treeItems: THREE.Group[] = [];
  const treeStep = 10.5;
  const treeRowCount = Math.floor(spanZ / treeStep);
  for (let i = 0; i < treeRowCount; i++) {
    const zBase = maxZ - i * treeStep;
    for (const side of [-1, 1]) {
      const roll = rand();
      const tree = roll < 0.36 ? createPalm() : roll < 0.68 ? createPine() : createOlive();
      const xOffset =
        side === 1
          ? roadHalfEdgeX + 2.8 + rand() * 3.8
          : -(roadHalfEdgeX + 14.5 + rand() * 4.2);
      tree.position.set(xOffset, 0, zBase + (rand() - 0.5) * 3.2);
      tree.rotation.y = rand() * Math.PI * 2;
      group.add(tree);
      treeItems.push(tree);

      // Secondary sparser background row for lush highway depth
      if (i % 2 === 0) {
        const bgRoll = rand();
        const bgTree = bgRoll < 0.4 ? createOlive() : bgRoll < 0.72 ? createPine() : createPalm();
        const bgX =
          side === 1
            ? roadHalfEdgeX + 9.5 + rand() * 8.5
            : -(roadHalfEdgeX + 22 + rand() * 9.5);
        bgTree.position.set(bgX, 0, zBase + (rand() - 0.5) * 5.0);
        bgTree.rotation.y = rand() * Math.PI * 2;
        bgTree.scale.multiplyScalar(0.95 + rand() * 0.25);
        group.add(bgTree);
        treeItems.push(bgTree);
      }
    }
  }

  // 2. Scattered Algerian houses (بيوت عشوائية) behind the tree rows
  const houseItems: THREE.Group[] = [];
  for (let i = 0; i < 20; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const h = createHouse();
    const x =
      side === 1
        ? roadHalfEdgeX + 20 + rand() * 34
        : -(roadHalfEdgeX + 32 + rand() * 36);
    const z = maxZ - (i / 20) * spanZ + (rand() - 0.5) * 14;
    h.position.set(x, 0, z);
    h.rotation.y = (rand() - 0.5) * 0.35;
    group.add(h);
    houseItems.push(h);
  }

  // 3. Numerous Algerian flags along median divider & right edge
  const flagItems: THREE.Group[] = [];
  const flagCountPerSide = 8;
  const flagSpacing = spanZ / flagCountPerSide;
  for (let i = 0; i < flagCountPerSide; i++) {
    const z = maxZ - 20 - i * flagSpacing;
    // Median flag (proudly visible straight ahead!)
    const medFlag = createFlagPole(0.95);
    medFlag.position.set(-roadHalfEdgeX, 0, z);
    group.add(medFlag);
    flagItems.push(medFlag);

    // Right shoulder ceremonial flag (staggered between median flags)
    const rightFlag = createFlagPole(1.05);
    rightFlag.position.set(roadHalfEdgeX + 1.5, 0, z - flagSpacing * 0.5);
    group.add(rightFlag);
    flagItems.push(rightFlag);
  }

  const update = (dz: number, elapsed: number) => {
    for (const item of treeItems) {
      item.position.z += dz;
      if (item.position.z > maxZ) item.position.z -= spanZ;
    }
    for (const item of houseItems) {
      item.position.z += dz;
      if (item.position.z > maxZ + 20) item.position.z -= spanZ;
    }
    for (const item of flagItems) {
      item.position.z += dz;
      if (item.position.z > maxZ) item.position.z -= spanZ;
    }

    // Gentle wind ripple animation on Algerian flags
    for (let f = 0; f < flagCloths.length; f++) {
      const entry = flagCloths[f];
      const pos = entry.mesh.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i); // 0 at pole .. 3.2 at fly edge
        const pin = x / 3.2;
        const wave = Math.sin(elapsed * 5.2 - x * 2.1 + entry.phase) * 0.28 * pin;
        pos.setZ(i, entry.baseZ[i] + wave);
      }
      pos.needsUpdate = true;
    }
  };

  const dispose = () => {
    for (const d of disposables) d.dispose();
  };

  return { group, update, dispose };
}
