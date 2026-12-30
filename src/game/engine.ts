import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EngineAudio } from './audio';
import { createRoadsideScenery, type RoadsideScenery } from './scenery';
import { createRoadTextures, type ProceduralTextureSet } from './textures';
import { buildVehicle, createSharedCarResources, type VehicleRig } from './vehicles';
import {
  NEAR_MISS_MESSAGES,
  ROAD,
  SPEED,
  TRAFFIC_DENSITY_CONFIG,
  loadSettings,
  saveSettings,
  type CameraMode,
  type ControlMode,
  type GamePhase,
  type GameSettings,
  type HudSnapshot,
  type InputState,
  type NearMissEvent,
} from './types';

interface TrafficCar {
  rig: VehicleRig;
  lane: number;
  x: number;
  z: number;
  speedKmh: number;
  active: boolean;
  passed: boolean; // Tracks whether near-miss / whoosh was already evaluated
}

interface SparkParticle {
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const BEST_DIST_KEY = 'khayat_stage1_best_m';
const BEST_SCORE_KEY = 'khayat_best_score_v1';
const COMBO_DURATION_S = 4.2;
const NEAR_MISS_DISPLAY_S = 1.5;

const TRAFFIC_COLORS = [
  0xf8fafc, // Pearl White
  0xcbd5e1, // Metallic Silver
  0x475569, // Gunmetal Gray
  0x0f172a, // Gloss Black
  0x1d4ed8, // Royal Blue
  0x991b1b, // Deep Burgundy
  0xeab308, // Algerian Taxi Yellow
  0x0f766e, // Emerald Teal
  0xd6d3d1, // Champagne Beige
  0x334155, // Steel Slate
  0xb45309, // Copper Bronze
];

const TRAFFIC_BODY_TYPES: Array<'sedan' | 'hatch' | 'suv' | 'van'> = [
  'sedan',
  'sedan',
  'hatch',
  'hatch',
  'sedan',
  'suv',
  'van',
  'sedan',
  'hatch',
  'suv',
];

const LANE_SPEED_RANGES: Array<[number, number]> = [
  [104, 122], // Lane 0 (leftmost, fastest)
  [88, 104],  // Lane 1
  [72, 86],   // Lane 2
  [54, 68],   // Lane 3 (rightmost, slowest)
];

const MAX_TRAFFIC_POOL = 20;
const SPARK_COUNT = 72;

// Pre-allocated scratch math helpers to avoid GC allocations in the render loop
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RoadTailorEngine {
  private container: HTMLElement;
  private onHud: (snapshot: HudSnapshot) => void;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private sunLight!: THREE.DirectionalLight;
  private textures!: ProceduralTextureSet;
  private sharedCars!: ReturnType<typeof createSharedCarResources>;
  private scenery!: RoadsideScenery;
  private audio = new EngineAudio();
  private isSoftwareGl = false;
  private webglError = false;

  private roadSegments: THREE.Group[] = [];
  private groundMesh!: THREE.Mesh;
  private roadsidePosts: THREE.InstancedMesh | null = null;

  private player!: VehicleRig;
  private traffic: TrafficCar[] = [];

  // Spark particle pool
  private sparkPoints!: THREE.Points;
  private sparkPositions!: Float32Array;
  private sparkData: SparkParticle[] = [];
  private sparkCursor = 0;

  // Game & Settings state
  private phase: GamePhase = 'menu';
  private cameraMode: CameraMode = 'chase';
  private controlMode: ControlMode = 'buttons';
  private settings: GameSettings;
  private input: InputState = {
    left: false,
    right: false,
    throttle: false,
    brake: false,
    nitro: false,
    horn: false,
    tiltAxis: 0,
  };

  private playerX = ROAD.laneCenterX(1);
  private playerVX = 0;
  private playerYaw = 0;
  private playerRoll = 0;
  private playerPitch = 0;
  private speedKmh: number = SPEED.CRUISE_KMH;
  private distanceM = 0;
  private bestDistanceM = 0;
  private score = 0;
  private bestScore = 0;
  private combo = 0;
  private comboTimer = 0;
  private nitro = 65; // Start partially charged so players can test Nitro + backfire right away!
  private isBoosting = false;
  private wasBoosting = false;

  // Rotating near-miss message state
  private nearMissMsgIdx = 0;
  private nearMissEventId = 0;
  private activeNearMiss: NearMissEvent | null = null;
  private nearMissTimer = 0;

  // Exhaust backfire burst scheduler
  private backfireShotsLeft = 0;
  private backfireNextDelay = 0;
  private backfireFlash = 0;

  private scrollOffset = 0;
  private wheelSpin = 0;
  private shakeIntensity = 0;
  private collisionSpeedKmh = 0;
  private isScraping = false;
  private elapsedTotal = 0;

  // Smooth camera state
  private camPos = new THREE.Vector3(0, 4.2, 8.8);
  private camLook = new THREE.Vector3(0, 1.1, -24);
  private camFov = 62;
  private menuOrbitTime = 0;

  // Loop & lifecycle
  private clock = new THREE.Clock();
  private frameId = 0;
  private isTimeoutId = false;
  private disposed = false;
  private hudEmitAccum = 0;
  private tiltSupported = false;
  private tiltActive = false;

  // Bound listeners
  private boundResize: () => void;
  private boundContextLost: (e: Event) => void;
  private boundContextRestored: () => void;
  private boundOrientation: (e: DeviceOrientationEvent) => void;

  constructor(container: HTMLElement, onHud: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHud = onHud;
    this.settings = loadSettings();
    this.audio.setVolume(this.settings.volume, this.settings.muted);

    try {
      const savedDist = Number(localStorage.getItem(BEST_DIST_KEY) || '0');
      if (Number.isFinite(savedDist) && savedDist > 0) this.bestDistanceM = Math.floor(savedDist);
      const savedScore = Number(localStorage.getItem(BEST_SCORE_KEY) || '0');
      if (Number.isFinite(savedScore) && savedScore > 0) this.bestScore = Math.floor(savedScore);
    } catch {
      // ignore storage failure
    }

    this.tiltSupported =
      typeof window !== 'undefined' && typeof window.DeviceOrientationEvent !== 'undefined';

    this.boundResize = () => this.handleResize();
    this.boundContextLost = (e: Event) => {
      e.preventDefault();
      this.webglError = true;
      this.emitHud();
    };
    this.boundContextRestored = () => {
      this.webglError = false;
      this.emitHud();
    };
    this.boundOrientation = (e: DeviceOrientationEvent) => {
      if (this.controlMode !== 'tilt' || this.phase !== 'playing') return;
      const gamma = typeof e.gamma === 'number' ? e.gamma : 0;
      const dz = 2.2;
      let val = 0;
      if (Math.abs(gamma) > dz) {
        val = (Math.abs(gamma) - dz) / 20;
        val = Math.min(1, val) * Math.sign(gamma);
      }
      this.input.tiltAxis = val;
    };

    try {
      this.initThree();
      this.buildWorld();
      this.buildVehicles();
      this.buildSparks();
      this.applyGraphicsQuality();
      this.seedInitialTraffic();
      if (!this.isSoftwareGl) {
        this.renderer.compile(this.scene, this.camera);
      }
    } catch {
      this.webglError = true;
      this.emitHud();
      return;
    }

    window.addEventListener('resize', this.boundResize);
    this.renderer.domElement.addEventListener('webglcontextlost', this.boundContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.boundContextRestored);

    this.emitHud();
    this.clock.start();
    this.scheduleNextFrame();
  }

  private initThree(): void {
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color(0x7fb8e6);
    const horizonColor = new THREE.Color(0xdfecf7);
    this.scene.background = this.createSkyGradientTexture(skyColor, horizonColor);
    this.scene.fog = new THREE.Fog(0xdbe7f0, 105, 400);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.12, 480);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    const hemi = new THREE.HemisphereLight(0xc2e2ff, 0xa88b60, 0.98);
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff2d9, 2.35);
    this.sunLight.position.set(42, 56, 26);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 200;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rim = new THREE.DirectionalLight(0xc7e4ff, 0.65);
    rim.position.set(-32, 22, -45);
    this.scene.add(rim);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createRoadTextures(maxAniso);
    this.sharedCars = createSharedCarResources(this.textures.shadowMap);
  }

  private applyGraphicsQuality(): void {
    if (!this.renderer || this.webglError) return;
    const q = this.settings.graphicsQuality;

    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.scene.fog = new THREE.Fog(0xdbe7f0, 95, 360);
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    if (q === 'low') {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.sunLight.castShadow = false;
      this.scene.fog = new THREE.Fog(0xdbe7f0, 75, 265);
    } else if (q === 'medium') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.scene.fog = new THREE.Fog(0xdbe7f0, 95, 345);
    } else {
      this.renderer.setPixelRatio(Math.min(dpr, 2));
      this.renderer.shadowMap.enabled = true;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
      this.scene.fog = new THREE.Fog(0xdbe7f0, 115, 420);
    }
    this.renderer.shadowMap.needsUpdate = true;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
  }

  private createSkyGradientTexture(top: THREE.Color, horizon: THREE.Color): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, `#${top.getHexString()}`);
    grad.addColorStop(0.45, '#b2d8f2');
    grad.addColorStop(0.56, `#${horizon.getHexString()}`);
    grad.addColorStop(0.62, '#ebe7de');
    grad.addColorStop(1.0, '#b99c72');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 16, 256);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildWorld(): void {
    const groundGeo = new THREE.PlaneGeometry(820, 820);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.textures.groundMap,
      roughness: 0.94,
      metalness: 0.0,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, groundMat);
    this.groundMesh.position.set(0, -0.08, -150);
    this.groundMesh.receiveShadow = true;
    this.scene.add(this.groundMesh);

    const ridgeMat = new THREE.MeshStandardMaterial({
      color: 0x9fa399,
      roughness: 0.95,
      metalness: 0.0,
    });
    for (const side of [-1, 1]) {
      const ridgeGeo = new THREE.BoxGeometry(260, 34, 760);
      const ridge = new THREE.Mesh(ridgeGeo, ridgeMat);
      ridge.position.set(side * 305, 8, -160);
      ridge.rotation.z = side * 0.1;
      this.scene.add(ridge);
    }

    const roadGeo = new THREE.PlaneGeometry(ROAD.TOTAL_WIDTH, ROAD.SEGMENT_LENGTH);
    roadGeo.rotateX(-Math.PI / 2);
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.textures.asphaltMap,
      roughnessMap: this.textures.asphaltRoughnessMap,
      roughness: 0.84,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const barrierShape = new THREE.Shape();
    barrierShape.moveTo(-0.34, 0);
    barrierShape.lineTo(0.34, 0);
    barrierShape.lineTo(0.24, 0.3);
    barrierShape.lineTo(0.14, 0.92);
    barrierShape.lineTo(-0.14, 0.92);
    barrierShape.lineTo(-0.24, 0.3);
    barrierShape.closePath();

    const barrierGeo = new THREE.ExtrudeGeometry(barrierShape, {
      depth: ROAD.SEGMENT_LENGTH,
      bevelEnabled: false,
    });
    barrierGeo.translate(0, 0, -ROAD.SEGMENT_LENGTH / 2);

    const concreteMat = new THREE.MeshStandardMaterial({
      map: this.textures.concreteMap,
      roughness: 0.82,
      metalness: 0.05,
    });

    const railGeo = new THREE.BoxGeometry(0.12, 0.28, ROAD.SEGMENT_LENGTH);
    const railMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.32,
      metalness: 0.82,
    });

    const oppGeo = new THREE.PlaneGeometry(11.5, ROAD.SEGMENT_LENGTH);
    oppGeo.rotateX(-Math.PI / 2);
    const oppMat = new THREE.MeshStandardMaterial({
      color: 0x3b3e44,
      roughness: 0.9,
      metalness: 0.02,
    });

    const barrierOffset = ROAD.HALF_CARRIAGEWAY + ROAD.SHOULDER_WIDTH + 0.15;

    for (let i = 0; i < ROAD.SEGMENT_COUNT; i++) {
      const seg = new THREE.Group();
      seg.position.z = 40 - i * ROAD.SEGMENT_LENGTH;

      const asphalt = new THREE.Mesh(roadGeo, roadMat);
      asphalt.receiveShadow = true;
      asphalt.position.y = 0;
      seg.add(asphalt);

      const leftBarrier = new THREE.Mesh(barrierGeo, concreteMat);
      leftBarrier.position.set(-barrierOffset, 0, 0);
      leftBarrier.castShadow = true;
      leftBarrier.receiveShadow = true;
      seg.add(leftBarrier);

      const rightBarrier = new THREE.Mesh(barrierGeo, concreteMat);
      rightBarrier.position.set(barrierOffset, 0, 0);
      rightBarrier.scale.set(0.75, 0.55, 1);
      rightBarrier.castShadow = true;
      rightBarrier.receiveShadow = true;
      seg.add(rightBarrier);

      const rightRail = new THREE.Mesh(railGeo, railMat);
      rightRail.position.set(barrierOffset + 0.05, 0.74, 0);
      rightRail.castShadow = true;
      seg.add(rightRail);

      const opp = new THREE.Mesh(oppGeo, oppMat);
      opp.position.set(-barrierOffset - 6.3, -0.02, 0);
      opp.receiveShadow = true;
      seg.add(opp);

      const farGuard = new THREE.Mesh(railGeo, railMat);
      farGuard.position.set(-barrierOffset - 12.2, 0.58, 0);
      seg.add(farGuard);

      this.scene.add(seg);
      this.roadSegments.push(seg);
    }

    const postCount = 112;
    const postGeo = new THREE.BoxGeometry(0.14, 0.95, 0.08);
    const postMat = new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      roughness: 0.45,
      metalness: 0.3,
    });
    const inst = new THREE.InstancedMesh(postGeo, postMat, postCount);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < postCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const idx = Math.floor(i / 2);
      const z = 50 - idx * 10;
      dummy.position.set(side * (barrierOffset + 0.16), 0.48, z);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      color.setHex(side === -1 ? 0xf59e0b : 0xf1f5f9);
      inst.setColorAt(i, color);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.frustumCulled = false;
    this.roadsidePosts = inst;
    this.scene.add(inst);

    this.scenery = createRoadsideScenery(barrierOffset);
    this.scene.add(this.scenery.group);
  }

  private buildVehicles(): void {
    // Player car: sporty pearl-crimson Algerian sedan with "by rahim" rear plate & backfire flame
    this.player = buildVehicle(this.sharedCars, {
      color: 0xdc2626,
      isPlayer: true,
      bodyType: 'sedan',
      shadowTexture: this.textures.shadowMap,
    });
    this.player.group.position.set(this.playerX, 0, 0);
    this.scene.add(this.player.group);

    for (let i = 0; i < MAX_TRAFFIC_POOL; i++) {
      const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      const bodyType = TRAFFIC_BODY_TYPES[i % TRAFFIC_BODY_TYPES.length];
      const isTaxi = color === 0xeab308 && (bodyType === 'sedan' || bodyType === 'hatch');
      const rig = buildVehicle(this.sharedCars, {
        color,
        isTaxi,
        bodyType,
        shadowTexture: this.textures.shadowMap,
      });
      rig.group.visible = false;
      this.scene.add(rig.group);
      this.traffic.push({
        rig,
        lane: i % ROAD.LANE_COUNT,
        x: ROAD.laneCenterX(i % ROAD.LANE_COUNT),
        z: -320,
        speedKmh: 75,
        active: false,
        passed: false,
      });
    }
  }

  private buildSparks(): void {
    this.sparkPositions = new Float32Array(SPARK_COUNT * 3);
    for (let i = 0; i < SPARK_COUNT; i++) {
      this.sparkPositions[i * 3 + 1] = -99;
      this.sparkData.push({ vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.4 });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffb347,
      size: 0.25,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.sparkPoints = new THREE.Points(geo, mat);
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);
  }

  private emitSparks(x: number, y: number, z: number, count: number, burstSpeed: number): void {
    for (let n = 0; n < count; n++) {
      const i = this.sparkCursor % SPARK_COUNT;
      this.sparkCursor++;
      this.sparkPositions[i * 3] = x + (Math.random() - 0.5) * 0.25;
      this.sparkPositions[i * 3 + 1] = y + Math.random() * 0.22;
      this.sparkPositions[i * 3 + 2] = z + (Math.random() - 0.5) * 0.35;
      const p = this.sparkData[i];
      p.vx = (Math.random() - 0.5) * burstSpeed;
      p.vy = 1.8 + Math.random() * (burstSpeed * 0.55);
      p.vz = 4 + Math.random() * burstSpeed;
      p.maxLife = 0.22 + Math.random() * 0.28;
      p.life = p.maxLife;
    }
    this.sparkPoints.geometry.attributes.position.needsUpdate = true;
  }

  private scheduleBackfire(shots: number): void {
    this.backfireShotsLeft = Math.max(this.backfireShotsLeft, shots);
    if (this.backfireNextDelay <= 0) {
      this.backfireNextDelay = 0.01;
    }
  }

  private seedInitialTraffic(): void {
    for (const t of this.traffic) {
      t.active = false;
      t.passed = false;
      t.rig.group.visible = false;
    }
    const cfg = TRAFFIC_DENSITY_CONFIG[this.settings.trafficDensity];
    const desired = Math.min(cfg.targetActive, this.traffic.length);

    let z = -36;
    for (let i = 0; i < desired; i++) {
      const car = this.traffic[i];
      const lane = (i * 3 + (i % 2)) % ROAD.LANE_COUNT;
      this.activateTrafficCar(car, lane, z);
      z -= cfg.minGapZ * (0.72 + Math.random() * 0.48);
    }
  }

  private activateTrafficCar(car: TrafficCar, lane: number, z: number): void {
    car.lane = lane;
    car.x = ROAD.laneCenterX(lane);
    car.z = z;
    const [minS, maxS] = LANE_SPEED_RANGES[lane];
    car.speedKmh = minS + Math.random() * (maxS - minS);
    car.active = true;
    car.passed = false;
    car.rig.group.position.set(car.x, 0, car.z);
    car.rig.group.rotation.set(0, 0, 0);
    car.rig.group.visible = true;
  }

  private trySpawnTraffic(): void {
    const cfg = TRAFFIC_DENSITY_CONFIG[this.settings.trafficDensity];
    const activeCount = this.traffic.reduce((acc, t) => acc + (t.active ? 1 : 0), 0);
    if (activeCount >= cfg.targetActive) return;

    const free = this.traffic.find((t) => !t.active);
    if (!free) return;

    const spawnZ = -230 - Math.random() * 65;
    const lanes = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    for (const lane of lanes) {
      let laneClear = true;
      const occupiedNearby = new Set<number>();
      for (const other of this.traffic) {
        if (!other.active) continue;
        const dz = Math.abs(other.z - spawnZ);
        if (other.lane === lane && dz < cfg.minGapZ) {
          laneClear = false;
          break;
        }
        if (dz < Math.max(20, cfg.minGapZ * 0.9)) {
          occupiedNearby.add(other.lane);
        }
      }
      if (laneClear && occupiedNearby.size < Math.min(cfg.maxNearbyLanes, ROAD.LANE_COUNT - 1)) {
        this.activateTrafficCar(free, lane, spawnZ);
        return;
      }
    }
  }

  // --- Public Controls & Settings API ---

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public start(): void {
    this.audio.unlock();
    this.resetRun();
    this.phase = 'playing';
    this.emitHud();
  }

  public restart(): void {
    this.audio.unlock();
    this.resetRun();
    this.phase = 'playing';
    this.emitHud();
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.audio.setHorn(false);
      this.emitHud();
    } else if (this.phase === 'paused') {
      this.audio.unlock();
      this.phase = 'playing';
      this.clock.getDelta();
      this.emitHud();
    }
  }

  public setCameraMode(mode: CameraMode): void {
    if (this.cameraMode === mode) return;
    this.cameraMode = mode;
    this.player.setInteriorView(mode === 'cockpit');
    this.emitHud();
  }

  public toggleCamera(): void {
    this.setCameraMode(this.cameraMode === 'chase' ? 'cockpit' : 'chase');
  }

  public setHorn(active: boolean): void {
    this.input.horn = active;
    if (active) this.audio.unlock();
    this.audio.setHorn(active && this.phase === 'playing');
  }

  public updateSettings(partial: Partial<GameSettings>): void {
    const prevQuality = this.settings.graphicsQuality;
    const prevDensity = this.settings.trafficDensity;
    this.settings = { ...this.settings, ...partial };
    saveSettings(this.settings);
    this.audio.setVolume(this.settings.volume, this.settings.muted);

    if (partial.graphicsQuality && partial.graphicsQuality !== prevQuality) {
      this.applyGraphicsQuality();
    }
    if (partial.trafficDensity && partial.trafficDensity !== prevDensity) {
      const target = TRAFFIC_DENSITY_CONFIG[this.settings.trafficDensity].targetActive;
      let count = 0;
      for (const car of this.traffic) {
        if (!car.active) continue;
        count++;
        if (count > target && car.z < -45) {
          car.active = false;
          car.rig.group.visible = false;
        }
      }
    }
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.updateSettings({ muted: !this.settings.muted });
  }

  public async setControlMode(mode: ControlMode): Promise<void> {
    if (mode === 'tilt') {
      if (!this.tiltSupported) {
        this.controlMode = 'buttons';
        this.tiltActive = false;
        this.emitHud();
        return;
      }
      const DOE = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof DOE.requestPermission === 'function') {
        try {
          const res = await DOE.requestPermission();
          if (res !== 'granted') {
            this.controlMode = 'buttons';
            this.tiltActive = false;
            this.emitHud();
            return;
          }
        } catch {
          this.controlMode = 'buttons';
          this.tiltActive = false;
          this.emitHud();
          return;
        }
      }
      this.controlMode = 'tilt';
      this.tiltActive = true;
      window.addEventListener('deviceorientation', this.boundOrientation);
    } else {
      this.controlMode = 'buttons';
      this.tiltActive = false;
      this.input.tiltAxis = 0;
      window.removeEventListener('deviceorientation', this.boundOrientation);
    }
    this.emitHud();
  }

  public setInput(partial: Partial<InputState>): void {
    Object.assign(this.input, partial);
    if (partial.horn !== undefined) {
      this.audio.setHorn(partial.horn && this.phase === 'playing');
    }
  }

  private resetRun(): void {
    this.playerX = ROAD.laneCenterX(1);
    this.playerVX = 0;
    this.playerYaw = 0;
    this.playerRoll = 0;
    this.playerPitch = 0;
    this.speedKmh = SPEED.CRUISE_KMH;
    this.distanceM = 0;
    this.score = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.nitro = 65;
    this.isBoosting = false;
    this.wasBoosting = false;
    this.nearMissMsgIdx = 0;
    this.activeNearMiss = null;
    this.nearMissTimer = 0;
    this.backfireShotsLeft = 0;
    this.backfireNextDelay = 0;
    this.backfireFlash = 0;
    this.shakeIntensity = 0;
    this.collisionSpeedKmh = 0;
    this.isScraping = false;

    this.input.left = false;
    this.input.right = false;
    this.input.throttle = false;
    this.input.brake = false;
    this.input.nitro = false;
    this.input.horn = false;
    this.audio.setHorn(false);

    this.player.group.position.set(this.playerX, 0, 0);
    this.player.group.rotation.set(0, 0, 0);
    this.player.bodyPivot.rotation.set(0, 0, 0);
    this.player.setInteriorView(this.cameraMode === 'cockpit');
    this.player.setBackfire(0);

    for (let i = 0; i < SPARK_COUNT; i++) {
      this.sparkData[i].life = 0;
      this.sparkPositions[i * 3 + 1] = -99;
    }
    this.sparkPoints.geometry.attributes.position.needsUpdate = true;

    this.seedInitialTraffic();

    if (this.cameraMode === 'chase') {
      this.camPos.set(this.playerX * 0.72, 4.15, 8.8);
      this.camLook.set(this.playerX * 0.85, 1.15, -24);
    } else {
      this.camPos.set(this.playerX - 0.36, 1.24, -0.22);
      this.camLook.set(this.playerX - 0.36, 1.05, -45);
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  private registerNearMiss(car: TrafficCar, edgeGap: number): void {
    let basePoints = 50;
    let tierLabel = 'قريب';
    let nitroBonus = 12;
    let whooshIntensity = 0.65;

    if (edgeGap <= 0.42) {
      basePoints = 200;
      tierLabel = 'لاصق';
      nitroBonus = 28;
      whooshIntensity = 1.0;
    } else if (edgeGap <= 0.85) {
      basePoints = 100;
      tierLabel = 'قريب جدًا';
      nitroBonus = 20;
      whooshIntensity = 0.85;
    }

    // Increment combo & refresh timer
    this.combo = this.comboTimer > 0 ? Math.min(20, this.combo + 1) : 1;
    this.comboTimer = COMBO_DURATION_S;

    const totalPoints = basePoints * this.combo;
    this.score += totalPoints;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
    }
    this.nitro = Math.min(100, this.nitro + nitroBonus);

    // Exact rotating message sequence: 1 → 2 → 3 → 1 ...
    const message = NEAR_MISS_MESSAGES[this.nearMissMsgIdx];
    this.nearMissMsgIdx = (this.nearMissMsgIdx + 1) % NEAR_MISS_MESSAGES.length;

    this.nearMissEventId++;
    this.activeNearMiss = {
      id: this.nearMissEventId,
      message,
      tierLabel,
      basePoints,
      combo: this.combo,
      totalPoints,
    };
    this.nearMissTimer = NEAR_MISS_DISPLAY_S;

    // Play passing Doppler "whoosh" scaled to speed & closeness
    const speedFactor = Math.min(1.2, this.speedKmh / 160);
    this.audio.playWhoosh(whooshIntensity * speedFactor);
    this.shakeIntensity = Math.max(this.shakeIntensity, edgeGap <= 0.42 ? 0.16 : 0.08);
    this.emitHud();
    void car;
  }

  // --- Per-Frame Update ---

  private updateSimulation(dt: number): void {
    this.elapsedTotal += dt;

    if (this.phase === 'menu') {
      this.audio.update(dt, false, this.speedKmh, false, false, false, 0);
      this.menuOrbitTime += dt;
      const roadSpeed = SPEED.kmhToMs(78);
      this.advanceWorld(roadSpeed, dt);
      for (const car of this.traffic) {
        if (!car.active) continue;
        car.z += (roadSpeed - SPEED.kmhToMs(car.speedKmh)) * dt;
        car.rig.group.position.z = car.z;
        for (const w of car.rig.wheels) w.rotation.x -= (SPEED.kmhToMs(car.speedKmh) * dt) / 0.33;
        if (car.z > 28) {
          car.active = false;
          car.rig.group.visible = false;
        }
      }
      this.trySpawnTraffic();

      const sway = Math.sin(this.menuOrbitTime * 0.45) * 1.9;
      this.camPos.set(this.playerX + sway, 2.85 + Math.sin(this.menuOrbitTime * 0.7) * 0.16, 7.6);
      this.camLook.set(this.playerX * 0.4, 1.0, -16);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camLook);
      this.wheelSpin -= (roadSpeed * dt) / this.player.wheelRadius;
      for (const w of this.player.wheels) w.rotation.x = this.wheelSpin;
      return;
    }

    if (this.phase === 'paused') {
      this.audio.update(dt, false, this.speedKmh, false, false, false, 0);
      return;
    }

    if (this.phase === 'crashed') {
      this.audio.update(dt, false, 0, false, false, false, 0);
      this.player.setBackfire(0);
      this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 5.2, dt);
      this.speedKmh = THREE.MathUtils.damp(this.speedKmh, 0, 3.8, dt);
      const residualMs = SPEED.kmhToMs(this.speedKmh);
      this.advanceWorld(residualMs, dt);

      for (const car of this.traffic) {
        if (!car.active) continue;
        car.z += (residualMs - SPEED.kmhToMs(car.speedKmh * 0.55)) * dt;
        car.rig.group.position.z = car.z;
        if (car.z > 32) {
          car.active = false;
          car.rig.group.visible = false;
        }
      }

      this.updateSparks(dt);
      this.updateCamera(dt);
      return;
    }

    // --- Active Playing State ---
    // Nitro activation
    this.isBoosting = this.input.nitro && this.nitro > 1.5;
    if (this.isBoosting) {
      this.nitro = Math.max(0, this.nitro - 26 * dt);
    } else if (this.wasBoosting) {
      // Ending Nitro triggers dramatic rapid exhaust backfire pops & flames!
      this.scheduleBackfire(4);
      this.audio.triggerBlowOff(1.0, false);
    }
    this.wasBoosting = this.isBoosting;

    // Speed dynamics
    let targetAccel = 0;
    let maxCap: number = SPEED.MAX_KMH;
    if (this.isBoosting) {
      targetAccel = SPEED.NITRO_ACCEL_KMH_S;
      maxCap = SPEED.NITRO_MAX_KMH;
    } else if (this.input.throttle) {
      targetAccel = SPEED.ACCEL_KMH_S;
    } else if (this.input.brake) {
      targetAccel = -SPEED.BRAKE_KMH_S;
    } else {
      if (this.speedKmh > SPEED.CRUISE_KMH + 22) {
        targetAccel = -SPEED.COAST_DECEL_KMH_S;
      } else if (this.speedKmh < SPEED.CRUISE_KMH) {
        targetAccel = 18;
      }
    }
    this.speedKmh = THREE.MathUtils.clamp(
      this.speedKmh + targetAccel * dt,
      SPEED.MIN_KMH,
      maxCap,
    );

    // Subtle passive nitro refill while cruising fast
    if (!this.isBoosting && this.speedKmh > 140) {
      this.nitro = Math.min(100, this.nitro + 2.4 * dt);
    }

    const playerMs = SPEED.kmhToMs(this.speedKmh);
    this.distanceM += playerMs * dt;
    if (Math.floor(this.distanceM) > this.bestDistanceM) {
      this.bestDistanceM = Math.floor(this.distanceM);
    }

    // Lateral steering
    let steerInput = 0;
    if (this.input.left) steerInput -= 1;
    if (this.input.right) steerInput += 1;
    if (this.controlMode === 'tilt' && Math.abs(this.input.tiltAxis) > Math.abs(steerInput)) {
      steerInput = this.input.tiltAxis;
    }

    const speedFactor = 0.72 + (this.speedKmh / SPEED.MAX_KMH) * 0.55;
    const maxLatSpeed = 10.6 * speedFactor;
    const targetVX = steerInput * maxLatSpeed;
    const steerResponsiveness = Math.abs(steerInput) > 0.01 ? 13.5 : 15.0;
    this.playerVX = THREE.MathUtils.damp(this.playerVX, targetVX, steerResponsiveness, dt);
    this.playerX += this.playerVX * dt;

    // Tire screech slip calculation (hard braking at speed OR sharp high-speed lateral whip)
    const brakeSlip = this.input.brake && this.speedKmh > 65 ? Math.min(1, this.speedKmh / 155) : 0;
    const latSlip =
      Math.abs(this.playerVX) > 6.8 && this.speedKmh > 115
        ? Math.min(0.85, (Math.abs(this.playerVX) - 6.8) / 5.5)
        : 0;
    const tireSlip = Math.max(brakeSlip, latSlip);

    // Audio update (4-layer engine, turbo whistle, blow-off valve, screech)
    const audioRes = this.audio.update(
      dt,
      true,
      this.speedKmh,
      this.input.throttle,
      this.input.brake,
      this.isBoosting,
      tireSlip,
    );

    // Trigger exhaust backfire crackles on lift-off at speed OR high-speed upshift!
    if (audioRes.liftedOffHighRpm) {
      this.scheduleBackfire(2 + (this.speedKmh > 165 ? 1 : 0));
    }
    if (audioRes.upshifted && this.speedKmh >= 120) {
      this.scheduleBackfire(this.isBoosting ? 2 : 1);
    }

    // Execute queued exhaust backfire shots & 3D flame flash
    if (this.backfireShotsLeft > 0) {
      this.backfireNextDelay -= dt;
      if (this.backfireNextDelay <= 0) {
        this.backfireShotsLeft--;
        this.backfireNextDelay = 0.075 + Math.random() * 0.075;
        const popStrength = 0.78 + Math.random() * 0.35;
        this.audio.playBackfirePop(popStrength);
        this.backfireFlash = 1.0;
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.09);
        this.emitSparks(this.playerX - 0.5, 0.28, 2.55, 4, 5.5);
      }
    }

    if (this.backfireFlash > 0) {
      this.backfireFlash = Math.max(0, this.backfireFlash - dt * 10.5);
      this.player.setBackfire(this.backfireFlash, false);
    } else if (this.isBoosting) {
      this.player.setBackfire(0.88, true);
    } else {
      this.player.setBackfire(0, false);
    }

    // Combo & near-miss message decay timers
    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer === 0) {
        this.combo = 0;
      }
    }
    if (this.nearMissTimer > 0) {
      this.nearMissTimer = Math.max(0, this.nearMissTimer - dt);
      if (this.nearMissTimer === 0) {
        this.activeNearMiss = null;
      }
    }

    // Guardrail scraping check
    const maxLatX = ROAD.HALF_DRIVABLE - this.player.halfWidth;
    this.isScraping = false;
    if (this.playerX < -maxLatX) {
      this.playerX = -maxLatX;
      if (this.playerVX < -0.5) {
        this.isScraping = true;
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.14);
        this.emitSparks(this.playerX - this.player.halfWidth, 0.55, 0, 2, 6);
        this.audio.playScrape();
      }
      this.playerVX = Math.max(0, this.playerVX * -0.2);
      this.speedKmh = Math.max(SPEED.MIN_KMH, this.speedKmh - 26 * dt);
    } else if (this.playerX > maxLatX) {
      this.playerX = maxLatX;
      if (this.playerVX > 0.5) {
        this.isScraping = true;
        this.shakeIntensity = Math.max(this.shakeIntensity, 0.14);
        this.emitSparks(this.playerX + this.player.halfWidth, 0.55, 0, 2, 6);
        this.audio.playScrape();
      }
      this.playerVX = Math.min(0, this.playerVX * -0.2);
      this.speedKmh = Math.max(SPEED.MIN_KMH, this.speedKmh - 26 * dt);
    }

    // Body dynamics
    const targetYaw = -this.playerVX * 0.018;
    const targetRoll = this.playerVX * 0.012;
    const targetPitch = this.input.brake ? -0.028 : this.isBoosting ? 0.024 : this.input.throttle ? 0.015 : 0;

    this.playerYaw = THREE.MathUtils.damp(this.playerYaw, targetYaw, 14, dt);
    this.playerRoll = THREE.MathUtils.damp(this.playerRoll, targetRoll, 12, dt);
    this.playerPitch = THREE.MathUtils.damp(this.playerPitch, targetPitch, 10, dt);

    this.player.group.position.x = this.playerX;
    this.player.group.rotation.y = this.playerYaw;
    this.player.bodyPivot.rotation.z = this.playerRoll;
    this.player.bodyPivot.rotation.x = this.playerPitch;

    const wheelSteer = -steerInput * 0.28;
    for (const fp of this.player.frontWheelPivots) {
      fp.rotation.y = THREE.MathUtils.damp(fp.rotation.y, wheelSteer, 16, dt);
    }
    this.wheelSpin -= (playerMs * dt) / this.player.wheelRadius;
    for (const w of this.player.wheels) w.rotation.x = this.wheelSpin;

    if (this.player.steeringWheel) {
      this.player.steeringWheel.rotation.z = THREE.MathUtils.damp(
        this.player.steeringWheel.rotation.z,
        -steerInput * 0.95,
        14,
        dt,
      );
    }

    this.player.brakeMat.emissiveIntensity = this.input.brake ? 2.6 : 0.55;

    this.advanceWorld(playerMs, dt);

    // Traffic update, collision & near-miss scoring
    const pHalfW = this.player.halfWidth - 0.1;
    const pHalfL = this.player.halfLength - 0.18;

    for (const car of this.traffic) {
      if (!car.active) continue;
      const trafficMs = SPEED.kmhToMs(car.speedKmh);
      car.z += (playerMs - trafficMs) * dt;
      car.rig.group.position.z = car.z;
      for (const w of car.rig.wheels) {
        w.rotation.x -= (trafficMs * dt) / car.rig.wheelRadius;
      }

      if (car.z > 24 || car.z < -340) {
        car.active = false;
        car.rig.group.visible = false;
        continue;
      }

      const dx = Math.abs(this.playerX - car.x);
      const dz = Math.abs(0 - car.z);
      const hitW = pHalfW + car.rig.halfWidth - 0.1;
      const hitL = pHalfL + car.rig.halfLength - 0.2;

      if (dx < hitW && dz < hitL) {
        this.triggerCrash(car);
        break;
      }

      // Near-miss & Doppler passing whoosh evaluation when safely clearing car nose-to-tail
      if (!car.passed && car.z > 0.65 && car.z < 5.5) {
        car.passed = true;
        const edgeGap = dx - (this.player.halfWidth + car.rig.halfWidth);
        if (edgeGap >= -0.2 && edgeGap <= 1.55) {
          this.registerNearMiss(car, Math.max(0, edgeGap));
        } else if (edgeGap <= 4.5 && this.speedKmh > 105) {
          // Subtle softer whoosh even for wide overtakes at high speed
          this.audio.playWhoosh(0.4);
        }
      }
    }

    this.trySpawnTraffic();

    const speedShake =
      (this.isBoosting ? 0.065 : 0) + Math.max(0, (this.speedKmh - 165) / 65) * 0.032;
    this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, speedShake, 8, dt);

    this.sunLight.position.x = this.playerX + 42;
    this.sunLight.target.position.x = this.playerX;
    this.sunLight.target.updateMatrixWorld();

    this.updateSparks(dt);
    this.updateCamera(dt);
  }

  private triggerCrash(other: TrafficCar): void {
    this.phase = 'crashed';
    this.collisionSpeedKmh = Math.round(this.speedKmh);
    this.shakeIntensity = 0.72;
    this.input.left = false;
    this.input.right = false;
    this.input.throttle = false;
    this.input.brake = false;
    this.input.nitro = false;
    this.input.horn = false;
    this.isBoosting = false;
    this.backfireShotsLeft = 0;
    this.backfireFlash = 0;
    this.activeNearMiss = null;
    this.nearMissTimer = 0;

    this.audio.setHorn(false);
    this.audio.playCrash();

    try {
      localStorage.setItem(BEST_DIST_KEY, String(this.bestDistanceM));
      localStorage.setItem(BEST_SCORE_KEY, String(this.bestScore));
    } catch {
      // ignore
    }

    const pushDir = this.playerX <= other.x ? -1 : 1;
    this.player.group.rotation.y = pushDir * 0.34;
    this.player.bodyPivot.rotation.z = -pushDir * 0.08;
    other.rig.group.rotation.y = -pushDir * 0.26;
    other.rig.bodyPivot.rotation.z = pushDir * 0.07;

    const cx = (this.playerX + other.x) * 0.5;
    const cz = other.z * 0.5;
    this.emitSparks(cx, 0.85, cz, 38, 16);
    this.emitHud();
  }

  private advanceWorld(speedMs: number, dt: number): void {
    const dz = speedMs * dt;
    this.scrollOffset += dz;

    const totalLen = ROAD.SEGMENT_LENGTH * ROAD.SEGMENT_COUNT;
    for (const seg of this.roadSegments) {
      seg.position.z += dz;
      if (seg.position.z > 80) {
        seg.position.z -= totalLen;
      }
    }

    this.textures.groundMap.offset.y += dz / (820 / 14);

    if (this.roadsidePosts) {
      for (let i = 0; i < this.roadsidePosts.count; i++) {
        this.roadsidePosts.getMatrixAt(i, _mat4);
        _mat4.elements[14] += dz;
        if (_mat4.elements[14] > 55) {
          _mat4.elements[14] -= 560;
        }
        this.roadsidePosts.setMatrixAt(i, _mat4);
      }
      this.roadsidePosts.instanceMatrix.needsUpdate = true;
    }

    this.scenery.update(dz, this.elapsedTotal);
  }

  private updateSparks(dt: number): void {
    let anyActive = false;
    for (let i = 0; i < SPARK_COUNT; i++) {
      const p = this.sparkData[i];
      if (p.life <= 0) continue;
      anyActive = true;
      p.life -= dt;
      if (p.life <= 0) {
        this.sparkPositions[i * 3 + 1] = -99;
        continue;
      }
      p.vy -= 18 * dt;
      this.sparkPositions[i * 3] += p.vx * dt;
      this.sparkPositions[i * 3 + 1] = Math.max(0.05, this.sparkPositions[i * 3 + 1] + p.vy * dt);
      this.sparkPositions[i * 3 + 2] += p.vz * dt;
    }
    if (anyActive) {
      this.sparkPoints.geometry.attributes.position.needsUpdate = true;
    }
  }

  private updateCamera(dt: number): void {
    const speedRatio = THREE.MathUtils.clamp((this.speedKmh - 70) / (SPEED.NITRO_MAX_KMH - 70), 0, 1);

    if (this.cameraMode === 'chase') {
      const targetX = this.playerX * 0.86;
      const targetY = 3.85 - speedRatio * 0.28;
      const targetZ = 8.4 + speedRatio * 0.9;

      _vec3A.set(targetX, targetY, targetZ);
      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _vec3A.x, 8.5, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _vec3A.y, 7.5, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _vec3A.z, 6.5, dt);

      _vec3B.set(this.playerX * 0.96, 1.15, -28);
      this.camLook.x = THREE.MathUtils.damp(this.camLook.x, _vec3B.x, 12, dt);
      this.camLook.y = THREE.MathUtils.damp(this.camLook.y, _vec3B.y, 10, dt);
      this.camLook.z = _vec3B.z;

      const targetFov = 60 + speedRatio * 18 + (this.isBoosting ? 5 : 0);
      this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 6, dt);
    } else {
      const driverX = this.playerX - 0.36;
      this.camPos.set(driverX, 1.24 + this.playerPitch * 0.6, -0.18);
      this.camLook.set(driverX + this.playerVX * 0.18, 1.08, -42);
      const targetFov = 68 + speedRatio * 12 + (this.isBoosting ? 4 : 0);
      this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 6, dt);
    }

    const sx = (Math.random() - 0.5) * this.shakeIntensity;
    const sy = (Math.random() - 0.5) * this.shakeIntensity * 0.7;
    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLook);

    if (this.cameraMode === 'chase') {
      this.camera.rotation.z += -this.playerVX * 0.0022;
    }

    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }
  }

  private emitHud(): void {
    this.onHud({
      phase: this.phase,
      speedKmh: Math.round(this.speedKmh),
      gear: this.audio.gear,
      score: this.score,
      bestScore: this.bestScore,
      combo: this.combo,
      comboTimerRatio: this.combo > 0 ? this.comboTimer / COMBO_DURATION_S : 0,
      nitro: Math.round(this.nitro),
      isBoosting: this.isBoosting,
      nearMiss: this.activeNearMiss,
      distanceM: Math.floor(this.distanceM),
      bestDistanceM: this.bestDistanceM,
      cameraMode: this.cameraMode,
      controlMode: this.controlMode,
      brakeActive: this.input.brake,
      collisionSpeedKmh: this.collisionSpeedKmh,
      isScraping: this.isScraping,
      tiltSupported: this.tiltSupported,
      tiltActive: this.tiltActive,
      webglError: this.webglError,
      settings: { ...this.settings },
    });
  }

  private handleResize(): void {
    if (this.disposed || this.webglError) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyGraphicsQuality();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.isTimeoutId = true;
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.isTimeoutId = true;
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.isTimeoutId = true;
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.isTimeoutId = false;
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.disposed || this.webglError) return;
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);

    this.updateSimulation(dt);
    this.renderer.render(this.scene, this.camera);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.06) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.scheduleNextFrame();
  }

  public dispose(): void {
    this.disposed = true;
    if (this.isTimeoutId) {
      clearTimeout(this.frameId);
    } else {
      cancelAnimationFrame(this.frameId);
    }
    window.removeEventListener('resize', this.boundResize);
    window.removeEventListener('deviceorientation', this.boundOrientation);

    this.audio.dispose();
    this.scenery?.dispose();

    if (this.renderer) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this.boundContextLost);
      this.renderer.domElement.removeEventListener('webglcontextrestored', this.boundContextRestored);
      this.renderer.dispose();
      if (this.renderer.domElement.parentNode === this.container) {
        this.container.removeChild(this.renderer.domElement);
      }
    }
    this.textures?.dispose();
    this.sharedCars?.dispose();
  }
}
