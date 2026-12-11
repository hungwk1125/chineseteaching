/**
 * 賜豪「閲」遊記 — Three.js GLTFLoader + @pixiv/three-vrm 卡通渲染 3D 角色引擎
 * 核心升級特性：
 * - 嚴格以 GLTFLoader + VRMLoaderPlugin 載入 assets/models/ 之真實骨骼動畫 .glb / .vrm 男女角色、神獸與神兵
 * - 自動套用三階 Toon Shading（MeshToonMaterial / VRM MToon）、Inverted-Hull 賽璐珞外描邊
 * - 三點打光（暖金主光＋柔天藍補光＋輪廓光 Rim Light）＋柔和地面陰影＋發光青玉蓮花底座
 * - 真實骨骼動畫（AnimationMixer 播放 Idle 呼吸擺動與 Cheer 歡呼跳躍，並支援 VRM Humanoid 骨骼）
 * - 支援男女角色專屬換裝、右手骨骼掛載 3D 神兵、腳邊跟隨 3D 神獸及教師即時預覽替換 .vrm/.glb
 */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";

// 依性別區分服飾配色，讓男女同學換裝皆具鮮明細節
const OUTFIT_PALETTES = {
  boy: {
    outfit_uniform: {
      OutfitPrimary: 0xc2272d,
      OutfitInner: 0xfcf6e8,
      OutfitTrim: 0xf3be3c,
      OutfitAccent: 0x1ea694,
      OutfitBottom: 0x26314c,
      Shoes: 0x4a2719,
      accessory: "none"
    },
    outfit_sakura_cape: {
      OutfitPrimary: 0xe85a8b,
      OutfitInner: 0xfff5f8,
      OutfitTrim: 0xf9cf58,
      OutfitAccent: 0xf472b6,
      OutfitBottom: 0x4c1d3d,
      Shoes: 0x6b2144,
      accessory: "sakura_cape"
    },
    outfit_scholar_robe: {
      OutfitPrimary: 0x2d3a8c,
      OutfitInner: 0xf1f5ff,
      OutfitTrim: 0xf5b935,
      OutfitAccent: 0x3b82f6,
      OutfitBottom: 0x1b2254,
      Shoes: 0x1e293b,
      accessory: "scholar_hat"
    },
    outfit_jade_hanfu: {
      OutfitPrimary: 0x0f8a7d,
      OutfitInner: 0xf0fdfa,
      OutfitTrim: 0xf4c44e,
      OutfitAccent: 0x2dd4bf,
      OutfitBottom: 0x114e4a,
      Shoes: 0x1a3f3c,
      accessory: "jade_sash"
    },
    outfit_festival_gala: {
      OutfitPrimary: 0x5b21b6,
      OutfitInner: 0xfef8e6,
      OutfitTrim: 0xfacc15,
      OutfitAccent: 0xf59e0b,
      OutfitBottom: 0x2e1065,
      Shoes: 0x29184d,
      accessory: "star_crown"
    }
  },
  girl: {
    outfit_uniform: {
      OutfitPrimary: 0x1e948c,
      OutfitInner: 0xfff9f0,
      OutfitTrim: 0xf5c84c,
      OutfitAccent: 0xf27292,
      OutfitBottom: 0xfaf5eb,
      Shoes: 0x5c302c,
      accessory: "none"
    },
    outfit_sakura_cape: {
      OutfitPrimary: 0xf472b6,
      OutfitInner: 0xfff3f7,
      OutfitTrim: 0xfde047,
      OutfitAccent: 0xfda4af,
      OutfitBottom: 0xffe4ec,
      Shoes: 0x831843,
      accessory: "sakura_cape"
    },
    outfit_scholar_robe: {
      OutfitPrimary: 0x3b48a8,
      OutfitInner: 0xf5f7ff,
      OutfitTrim: 0xf6c445,
      OutfitAccent: 0x60a5fa,
      OutfitBottom: 0xe6ecff,
      Shoes: 0x242c5c,
      accessory: "scholar_hat"
    },
    outfit_jade_hanfu: {
      OutfitPrimary: 0x149a8e,
      OutfitInner: 0xf2fdfa,
      OutfitTrim: 0xf5c842,
      OutfitAccent: 0x5eead4,
      OutfitBottom: 0xdcfcf7,
      Shoes: 0x134e4a,
      accessory: "jade_sash"
    },
    outfit_festival_gala: {
      OutfitPrimary: 0x6d28d9,
      OutfitInner: 0xfff9ec,
      OutfitTrim: 0xfde047,
      OutfitAccent: 0xf9a8d4,
      OutfitBottom: 0xf3e8ff,
      Shoes: 0x3b1870,
      accessory: "star_crown"
    }
  }
};

const THEME_LIGHTS = {
  celestial: {
    key: 0xfff4dc,
    hemiSky: 0xfff7e6,
    hemiGround: 0x3a6f68,
    rim: 0xffd268,
    lotusCore: 0x68f2de,
    lotusPetal: 0x2b8b7f,
    lotusGold: 0xf4c44e
  },
  sakura: {
    key: 0xfff5f8,
    hemiSky: 0xffeef4,
    hemiGround: 0xd88ca8,
    rim: 0xffb3d1,
    lotusCore: 0xffb6d9,
    lotusPetal: 0xd95f94,
    lotusGold: 0xf6c959
  },
  jade: {
    key: 0xf6fffe,
    hemiSky: 0xe6fffa,
    hemiGround: 0x2f7d73,
    rim: 0x7ff5e3,
    lotusCore: 0x5ef2d6,
    lotusPetal: 0x197f73,
    lotusGold: 0xf2c85b
  },
  starlight: {
    key: 0xf3f1ff,
    hemiSky: 0xdbe2ff,
    hemiGround: 0x3a3275,
    rim: 0xa78bfa,
    lotusCore: 0x93c5fd,
    lotusPetal: 0x4c3c99,
    lotusGold: 0xfacc15
  }
};

function createToonGradientTexture() {
  const data = new Uint8Array([
    138, 138, 146, 255,
    208, 206, 210, 255,
    255, 255, 255, 255
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createOutlineMaterial(color = 0x3d241c) {
  return new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.82
  });
}

function disposeObject3D(root) {
  if (!root) return;
  root.traverse(obj => {
    if (obj.isMesh) {
      obj.geometry?.dispose?.();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach(m => {
        if (!m) return;
        if (m.map) m.map.dispose?.();
        m.dispose?.();
      });
    }
  });
}

/**
 * 打造參考圖同款「青玉金邊發光蓮花光環底座」
 */
function buildLotusPedestal(themeCfg) {
  const group = new THREE.Group();
  group.name = "LotusPedestal";

  // 外圈金色雲紋底座
  const baseMat = new THREE.MeshToonMaterial({ color: 0x1c5c58 });
  const goldMat = new THREE.MeshStandardMaterial({
    color: themeCfg.lotusGold,
    roughness: 0.28,
    metalness: 0.55,
    emissive: 0x5c3c00,
    emissiveIntensity: 0.22
  });
  const petalMat = new THREE.MeshToonMaterial({
    color: themeCfg.lotusPetal,
    emissive: 0x0b3a36,
    emissiveIntensity: 0.18
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: themeCfg.lotusCore,
    transparent: true,
    opacity: 0.72
  });

  // 底座圓盤
  const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.18, 0.14, 40), baseMat);
  baseDisc.position.y = -0.09;
  baseDisc.receiveShadow = true;
  group.add(baseDisc);

  // 金色描邊環
  const topGoldRing = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.036, 12, 48), goldMat);
  topGoldRing.rotation.x = Math.PI / 2;
  topGoldRing.position.y = -0.01;
  group.add(topGoldRing);

  const outerGoldRing = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.025, 10, 52), goldMat);
  outerGoldRing.rotation.x = Math.PI / 2;
  outerGoldRing.position.y = -0.14;
  group.add(outerGoldRing);

  // 發光靈池水面
  const corePool = new THREE.Mesh(new THREE.CircleGeometry(0.94, 40), coreMat);
  corePool.rotation.x = -Math.PI / 2;
  corePool.position.y = 0.002;
  group.add(corePool);

  // 柔和陰影接收面
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.24 });
  const shadowPlane = new THREE.Mesh(new THREE.CircleGeometry(0.92, 32), shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.005;
  shadowPlane.receiveShadow = true;
  group.add(shadowPlane);

  // 12 片立體青玉金邊蓮瓣環繞底座
  const petalShape = new THREE.Shape();
  petalShape.moveTo(0, 0);
  petalShape.quadraticCurveTo(0.22, 0.14, 0.18, 0.34);
  petalShape.quadraticCurveTo(0, 0.44, 0, 0.46);
  petalShape.quadraticCurveTo(0, 0.44, -0.18, 0.34);
  petalShape.quadraticCurveTo(-0.22, 0.14, 0, 0);

  const petalGeo = new THREE.ExtrudeGeometry(petalShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.015,
    bevelSegments: 3
  });
  petalGeo.center();

  const petalsGroup = new THREE.Group();
  const petalCount = 12;
  for (let i = 0; i < petalCount; i++) {
    const angle = (i / petalCount) * Math.PI * 2;
    const holder = new THREE.Group();
    holder.rotation.y = angle;
    const pMesh = new THREE.Mesh(petalGeo, petalMat);
    pMesh.position.set(0, -0.02, 1.04);
    pMesh.rotation.x = 0.56;
    holder.add(pMesh);

    // 蓮瓣金色外框高光點
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), goldMat);
    bead.position.set(0, 0.08, 1.15);
    holder.add(bead);
    petalsGroup.add(holder);
  }
  group.add(petalsGroup);

  // 懸浮旋轉仙氣光環
  const haloRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.32, 0.016, 8, 64),
    new THREE.MeshBasicMaterial({ color: themeCfg.lotusGold, transparent: true, opacity: 0.58 })
  );
  haloRing.rotation.x = Math.PI / 2;
  haloRing.position.y = 0.06;
  group.add(haloRing);

  // 上升金色靈點粒子
  const pCount = 26;
  const pPos = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.55 + Math.random() * 0.78;
    pPos[i * 3] = Math.cos(a) * r;
    pPos[i * 3 + 1] = Math.random() * 1.65;
    pPos[i * 3 + 2] = Math.sin(a) * r;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xffe28a,
    size: 0.055,
    transparent: true,
    opacity: 0.85
  });
  const dustPoints = new THREE.Points(dustGeo, dustMat);
  group.add(dustPoints);

  group.userData = { baseMat, goldMat, petalMat, coreMat, haloRing, dustPoints };
  return group;
}

/**
 * 掛載於頭骨／脊椎骨之可換裝立體飾物（學士帽、星耀皇冠、櫻花披風）
 */
function buildAccessoryNode(type, palette) {
  const g = new THREE.Group();
  g.name = `Accessory_${type}`;

  if (type === "scholar_hat") {
    const capMat = new THREE.MeshToonMaterial({ color: 0x1e2554 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.28, metalness: 0.5 });
    const capBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.14, 24), capMat);
    capBase.position.y = 0.04;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.045, 0.76), capMat);
    board.position.y = 0.14;
    board.rotation.y = Math.PI / 4;
    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.025, 0.24, 10), goldMat);
    tassel.position.set(0.32, 0.02, 0.14);
    tassel.rotation.z = -0.25;
    g.add(capBase, board, tassel);
  } else if (type === "star_crown") {
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      roughness: 0.22,
      metalness: 0.65,
      emissive: 0x5c4200,
      emissiveIntensity: 0.28
    });
    const gemMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.032, 12, 28), goldMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.05;
    g.add(ring);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.19, 6), goldMat);
      spike.position.set(Math.sin(a) * 0.23, 0.14, Math.cos(a) * 0.23);
      g.add(spike);
    }
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), gemMat);
    gem.position.set(0, 0.16, 0.24);
    g.add(gem);
  } else if (type === "sakura_cape") {
    const capeMat = new THREE.MeshToonMaterial({
      color: palette.OutfitPrimary,
      side: THREE.DoubleSide
    });
    const capeGeo = new THREE.CylinderGeometry(0.22, 0.46, 0.56, 20, 1, true, Math.PI * 0.72, Math.PI * 0.56);
    const cape = new THREE.Mesh(capeGeo, capeMat);
    cape.position.set(0, -0.26, -0.02);
    cape.rotation.x = 0.22;
    g.add(cape);
  }
  return g;
}

export class Avatar3DStage {
  constructor(mountEl, options = {}) {
    this.mountEl = mountEl;
    this.fallbackEl = options.fallbackEl || null;
    this.compact = Boolean(options.compact);
    this.fixedGender = options.fixedGender || null;

    this.webglReady = false;
    this.disposed = false;
    this.manifest = null;
    this.manifestPromise = null;

    this.state = {
      gender: options.fixedGender || "boy",
      outfitId: "outfit_uniform",
      weaponId: "wp_basic",
      petId: null,
      petStage: 1,
      theme: "celestial"
    };

    this.customModelOverrides = {
      boy: null,
      girl: null
    };

    this.loader = new GLTFLoader();
    this.loader.register(parser => new VRMLoaderPlugin(parser));
    this.toonGradient = createToonGradientTexture();
    this.outlineMat = createOutlineMaterial(0x3d241c);

    // 場景與羣組節點
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.turnTable = null;
    this.heroHolder = null;
    this.petHolder = null;
    this.pedestal = null;

    // 載入中之實例參照
    this.currentHero = null;
    this.currentHeroVrm = null;
    this.heroMixer = null;
    this.heroActions = {};
    this.currentHeroGender = null;
    this.currentHeroSourceKey = null;
    this.currentWeaponNode = null;
    this.currentAccessoryNode = null;

    this.currentPet = null;
    this.currentPetId = null;
    this.petMixer = null;
    this.petHalo = null;

    // 動畫與觸控旋轉狀態
    this.clock = new THREE.Clock();
    this.rafId = null;
    this.targetRotY = 0.12;
    this.currentRotY = 0.12;
    this.dragging = false;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragLockedAxis = null;
    this.lastPointerX = 0;
    this.cheerTimer = 0;
    this.loadEpoch = 0;

    this._initWebGL();
  }

  _initWebGL() {
    if (!this.mountEl) return;
    try {
      this.scene = new THREE.Scene();

      const w = this.mountEl.clientWidth || (this.compact ? 240 : 420);
      const h = this.mountEl.clientHeight || (this.compact ? 260 : 460);

      this.camera = new THREE.PerspectiveCamera(32, w / Math.max(h, 1), 0.1, 40);
      this.camera.position.set(0, 1.38, this.compact ? 4.35 : 4.65);
      this.camera.lookAt(0, 0.92, 0);

      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
        preserveDrawingBuffer: true
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;

      this.renderer.domElement.className = "avatar3d-canvas";
      this.renderer.domElement.style.touchAction = "pan-y";
      this.mountEl.innerHTML = "";
      this.mountEl.appendChild(this.renderer.domElement);

      // 三點打光：暖金主光 + 柔天藍補光 + 金色輪廓光 (Rim Light)
      const themeCfg = THEME_LIGHTS[this.state.theme] || THEME_LIGHTS.celestial;
      this.hemiLight = new THREE.HemisphereLight(themeCfg.hemiSky, themeCfg.hemiGround, 1.05);
      this.scene.add(this.hemiLight);

      this.keyLight = new THREE.DirectionalLight(themeCfg.key, 1.45);
      this.keyLight.position.set(2.4, 4.2, 3.4);
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.camera.near = 0.5;
      this.keyLight.shadow.camera.far = 14;
      this.keyLight.shadow.bias = -0.0005;
      this.scene.add(this.keyLight);

      this.rimLight = new THREE.DirectionalLight(themeCfg.rim, 1.15);
      this.rimLight.position.set(-2.6, 2.8, -2.8);
      this.scene.add(this.rimLight);

      // 主舞台轉盤
      this.turnTable = new THREE.Group();
      this.turnTable.position.y = -0.02;
      this.scene.add(this.turnTable);

      this.pedestal = buildLotusPedestal(themeCfg);
      this.turnTable.add(this.pedestal);

      this.heroHolder = new THREE.Group();
      this.heroHolder.name = "HeroHolder";
      this.turnTable.add(this.heroHolder);

      this.petHolder = new THREE.Group();
      this.petHolder.name = "PetHolder";
      this.turnTable.add(this.petHolder);

      this._bindInteractions();
      this._bindResize();

      this.webglReady = true;
      if (this.fallbackEl) this.fallbackEl.style.display = "none";

      // 啟動渲染循環與載入預設模型
      this._animate();
      this.syncFromState(this.state);
    } catch (err) {
      console.warn("[Avatar3D] WebGL 啟動失敗，啟用 2D 降級顯示：", err);
      this.webglReady = false;
      if (this.fallbackEl) this.fallbackEl.style.display = "flex";
    }
  }

  async _loadManifest() {
    if (this.manifest) return this.manifest;
    if (!this.manifestPromise) {
      this.manifestPromise = fetch("assets/models/manifest.json")
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
        .then(data => {
          this.manifest = data || {
            heroes: {
              boy: { preferredUrl: "assets/models/hero-boy.glb", scale: 1.0, yOffset: 0 },
              girl: { preferredUrl: "assets/models/hero-girl.glb", scale: 1.0, yOffset: 0 }
            },
            pets: {
              pet_dragon: { url: "assets/models/pet-dragon.glb", scale: 0.9, offset: [0.95, 0.35, -0.15] },
              pet_fox: { url: "assets/models/pet-fox.glb", scale: 0.9, offset: [0.95, 0.32, -0.15] }
            },
            weapons: {
              wp_basic: "assets/models/weapons/wp_basic.glb",
              wp_jade_brush: "assets/models/weapons/wp_jade_brush.glb",
              wp_star_pen: "assets/models/weapons/wp_star_pen.glb",
              wp_dragon_ruler: "assets/models/weapons/wp_dragon_ruler.glb"
            }
          };
          return this.manifest;
        });
    }
    return this.manifestPromise;
  }

  /**
   * 將一般 GLB 材質升級為三階賽璐珞 MeshToonMaterial 並加上外描邊
   */
  _applyToonAndOutline(root, isVrm = false, outlineScale = 1.028) {
    const meshes = [];
    root.traverse(obj => {
      if (obj.isMesh && !obj.userData.isOutline) {
        meshes.push(obj);
      }
    });

    for (const mesh of meshes) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      if (!isVrm) {
        const convertMat = m => {
          if (!m || m.isMeshToonMaterial) return m;
          const toon = new THREE.MeshToonMaterial({
            name: m.name,
            color: m.color ? m.color.clone() : new THREE.Color(0xffffff),
            map: m.map || null,
            emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0x000000),
            emissiveIntensity: m.emissiveIntensity ?? 1,
            gradientMap: this.toonGradient,
            side: m.side,
            transparent: Boolean(m.transparent),
            opacity: m.opacity ?? 1
          });
          toon.userData.slotName = m.name || "";
          return toon;
        };

        if (Array.isArray(mesh.material)) {
          mesh.material = mesh.material.map(convertMat);
        } else {
          mesh.material = convertMat(mesh.material);
        }

        // Inverted-Hull 卡通外描邊（臉部貼圖保持微細描邊不遮五官）
        const matName = mesh.material?.name || "";
        if (mesh.geometry && matName !== "FaceSkin" && matName !== "PetFace") {
          const outlineMesh = new THREE.Mesh(mesh.geometry, this.outlineMat);
          outlineMesh.name = `${mesh.name}_Outline`;
          outlineMesh.userData.isOutline = true;
          outlineMesh.scale.setScalar(outlineScale);
          mesh.add(outlineMesh);
        }
      }
    }
  }

  async _loadHeroModel(gender, forceReload = false) {
    const manifest = await this._loadManifest();
    const gKey = gender === "girl" ? "girl" : "boy";
    const override = this.customModelOverrides[gKey];
    const cfg = manifest.heroes?.[gKey] || { preferredUrl: `assets/models/hero-${gKey}.glb`, scale: 1.0 };
    const url = override?.url || cfg.preferredUrl;
    const sourceKey = `${gKey}::${url}`;

    if (!forceReload && this.currentHero && this.currentHeroSourceKey === sourceKey) {
      return;
    }

    const epoch = ++this.loadEpoch;

    try {
      const gltf = await this.loader.loadAsync(url);
      if (this.disposed || epoch !== this.loadEpoch) return;

      // 清理舊角色
      if (this.heroMixer) {
        this.heroMixer.stopAllAction();
        this.heroMixer = null;
      }
      if (this.currentHero) {
        this.heroHolder.remove(this.currentHero);
        disposeObject3D(this.currentHero);
        this.currentHero = null;
      }
      this.currentHeroVrm = null;
      this.currentWeaponNode = null;
      this.currentAccessoryNode = null;

      const vrm = gltf.userData?.vrm || null;
      const root = vrm ? vrm.scene : gltf.scene;

      if (vrm) {
        VRMUtils.removeUnnecessaryVertices(root);
        VRMUtils.removeUnnecessaryJoints(root);
        // VRM 0.x 預設面向 -Z，轉回面向鏡頭 +Z
        if (vrm.meta?.metaVersion === "0") {
          VRMUtils.rotateVRM0(vrm);
        }
        this.currentHeroVrm = vrm;
      }

      // 自動歸一化高度至約 1.78 單位，腳底貼齊蓮花底座 y = 0
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const targetHeight = 1.78 * (cfg.scale || 1.0);
      const normScale = size.y > 0.01 ? targetHeight / size.y : 1.0;
      root.scale.setScalar(normScale);

      const scaledBox = new THREE.Box3().setFromObject(root);
      root.position.set(
        -center.x * normScale,
        -scaledBox.min.y + (cfg.yOffset || 0.01),
        -center.z * normScale
      );

      this._applyToonAndOutline(root, Boolean(vrm), 1.016);

      const wrapper = new THREE.Group();
      wrapper.name = `Hero_${gKey}`;
      wrapper.add(root);
      this.heroHolder.add(wrapper);

      this.currentHero = wrapper;
      this.currentHeroGender = gKey;
      this.currentHeroSourceKey = sourceKey;

      // 綁定真實骨骼動畫（Idle / Cheer）
      this.heroActions = {};
      if (Array.isArray(gltf.animations) && gltf.animations.length > 0) {
        this.heroMixer = new THREE.AnimationMixer(root);
        for (const clip of gltf.animations) {
          const act = this.heroMixer.clipAction(clip);
          this.heroActions[clip.name.toLowerCase()] = act;
        }
        const idle = this.heroActions.idle || this.heroMixer.clipAction(gltf.animations[0]);
        idle.play();
      }

      // 套用目前服飾與右手神兵
      this._applyOutfitToCurrentHero();
      await this._applyWeaponToCurrentHero();
    } catch (err) {
      console.error("[Avatar3D] 載入角色模型失敗：", url, err);
    }
  }

  _findHeroBone(boneKey) {
    if (!this.currentHero) return null;
    if (this.currentHeroVrm?.humanoid) {
      const vrmMap = {
        RightHand: "rightHand",
        HatAttach: "head",
        CapeAttach: "upperChest",
        Hips: "hips"
      };
      const vrmBone = this.currentHeroVrm.humanoid.getNormalizedBoneNode(vrmMap[boneKey] || "hips");
      if (vrmBone) return vrmBone;
    }
    let found = null;
    this.currentHero.traverse(obj => {
      if (!found && obj.name === boneKey) found = obj;
    });
    return found;
  }

  _applyOutfitToCurrentHero() {
    if (!this.currentHero) return;
    const gKey = this.currentHeroGender === "girl" ? "girl" : "boy";
    const genderPalettes = OUTFIT_PALETTES[gKey] || OUTFIT_PALETTES.boy;
    const palette = genderPalettes[this.state.outfitId] || genderPalettes.outfit_uniform;

    // 僅針對命名材質槽位換色（不覆蓋外掛 VRM 原有貼圖）
    if (!this.currentHeroVrm) {
      this.currentHero.traverse(obj => {
        if (!obj.isMesh || obj.userData.isOutline) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          const slot = m?.userData?.slotName || m?.name || "";
          if (palette[slot] !== undefined && m.color) {
            m.color.setHex(palette[slot]);
          }
        }
      });
    }

    // 清除舊飾物並掛載新頭飾／披風
    if (this.currentAccessoryNode) {
      this.currentAccessoryNode.parent?.remove(this.currentAccessoryNode);
      disposeObject3D(this.currentAccessoryNode);
      this.currentAccessoryNode = null;
    }
    if (palette.accessory && palette.accessory !== "none" && palette.accessory !== "jade_sash") {
      const targetBoneName = palette.accessory === "sakura_cape" ? "CapeAttach" : "HatAttach";
      const anchor = this._findHeroBone(targetBoneName);
      if (anchor) {
        const acc = buildAccessoryNode(palette.accessory, palette);
        anchor.add(acc);
        this.currentAccessoryNode = acc;
      }
    }
  }

  async _applyWeaponToCurrentHero() {
    if (!this.currentHero) return;
    const manifest = await this._loadManifest();
    const weaponId = this.state.weaponId || "wp_basic";
    const url = manifest.weapons?.[weaponId] || manifest.weapons?.wp_basic;
    if (!url) return;

    const handBone = this._findHeroBone("RightHand");
    if (!handBone) return;

    if (this.currentWeaponNode) {
      this.currentWeaponNode.parent?.remove(this.currentWeaponNode);
      disposeObject3D(this.currentWeaponNode);
      this.currentWeaponNode = null;
    }

    try {
      const gltf = await this.loader.loadAsync(url);
      if (this.disposed || !this.currentHero) return;
      const wpRoot = gltf.scene;
      this._applyToonAndOutline(wpRoot, false, 1.04);
      wpRoot.name = `Weapon_${weaponId}`;
      handBone.add(wpRoot);
      this.currentWeaponNode = wpRoot;
    } catch (err) {
      console.warn("[Avatar3D] 載入神兵模型失敗：", url, err);
    }
  }

  async _syncPetModel() {
    const petId = this.state.petId;
    const stage = Math.max(1, Math.min(3, Number(this.state.petStage) || 1));

    if (!petId) {
      if (this.petMixer) {
        this.petMixer.stopAllAction();
        this.petMixer = null;
      }
      if (this.currentPet) {
        this.petHolder.remove(this.currentPet);
        disposeObject3D(this.currentPet);
        this.currentPet = null;
      }
      this.currentPetId = null;
      this.petHalo = null;
      return;
    }

    const manifest = await this._loadManifest();
    const cfg = manifest.pets?.[petId];
    if (!cfg) return;

    if (this.currentPetId !== petId) {
      if (this.petMixer) {
        this.petMixer.stopAllAction();
        this.petMixer = null;
      }
      if (this.currentPet) {
        this.petHolder.remove(this.currentPet);
        disposeObject3D(this.currentPet);
        this.currentPet = null;
      }

      try {
        const gltf = await this.loader.loadAsync(cfg.url);
        if (this.disposed || this.state.petId !== petId) return;

        const petRoot = gltf.scene;
        this._applyToonAndOutline(petRoot, false, 1.032);

        const petGroup = new THREE.Group();
        petGroup.name = `Pet_${petId}`;
        petGroup.add(petRoot);

        // 進化光環（Lv.3 / Lv.5 進化可見仙氣光環）
        const halo = new THREE.Mesh(
          new THREE.TorusGeometry(0.32, 0.018, 10, 32),
          new THREE.MeshBasicMaterial({
            color: petId === "pet_dragon" ? 0x5ef2d6 : 0xfacc15,
            transparent: true,
            opacity: 0.78
          })
        );
        halo.position.set(0, 0.65, -0.18);
        petGroup.add(halo);
        this.petHalo = halo;

        const [ox, oy, oz] = cfg.offset || [0.95, 0.35, -0.15];
        petGroup.position.set(ox, oy, oz);
        petGroup.rotation.y = -0.35;
        this.petHolder.add(petGroup);
        this.currentPet = petGroup;
        this.currentPetId = petId;

        if (Array.isArray(gltf.animations) && gltf.animations.length > 0) {
          this.petMixer = new THREE.AnimationMixer(petRoot);
          this.petMixer.clipAction(gltf.animations[0]).play();
        }
      } catch (err) {
        console.warn("[Avatar3D] 載入神獸模型失敗：", cfg.url, err);
        return;
      }
    }

    // 依進化階段調整體型與光環能量
    if (this.currentPet) {
      const baseScale = cfg.scale || 0.9;
      const stageScale = baseScale * (stage === 3 ? 1.18 : stage === 2 ? 1.08 : 0.96);
      this.currentPet.scale.setScalar(stageScale);
      if (this.petHalo) {
        this.petHalo.visible = stage >= 2;
        this.petHalo.scale.setScalar(stage === 3 ? 1.25 : 0.95);
      }
    }
  }

  /**
   * 外部即時狀態同步（性別、服飾、武器、神獸、主題）
   */
  async syncFromState(nextState = {}) {
    this.state = {
      ...this.state,
      ...nextState,
      gender: this.fixedGender || nextState.gender || this.state.gender || "boy"
    };

    if (!this.webglReady) return;

    this._applyThemeLights(this.state.theme);
    await this._loadHeroModel(this.state.gender, false);
    this._applyOutfitToCurrentHero();
    await this._applyWeaponToCurrentHero();
    await this._syncPetModel();
  }

  /**
   * 教師後台即時預覽替換本地 .vrm 或 .glb 模型
   */
  async loadCustomPreviewFile(gender, file) {
    if (!file) return { ok: false, message: "請先選取 .vrm 或 .glb 模型檔案" };
    const ext = file.name.toLowerCase().split(".").pop();
    if (ext !== "vrm" && ext !== "glb") {
      return { ok: false, message: "僅支援 .vrm 或 .glb 格式的 3D 模型" };
    }
    const gKey = gender === "girl" ? "girl" : "boy";
    if (this.customModelOverrides[gKey]?.url) {
      URL.revokeObjectURL(this.customModelOverrides[gKey].url);
    }
    const blobUrl = URL.createObjectURL(file);
    this.customModelOverrides[gKey] = { url: blobUrl, fileName: file.name };

    if (this.state.gender === gKey || !this.fixedGender) {
      this.state.gender = gKey;
      await this._loadHeroModel(gKey, true);
      this.triggerCelebrate();
    }
    return { ok: true, fileName: file.name, gender: gKey };
  }

  async resetCustomModel(gender) {
    const gKey = gender === "girl" ? "girl" : "boy";
    if (this.customModelOverrides[gKey]?.url) {
      URL.revokeObjectURL(this.customModelOverrides[gKey].url);
    }
    this.customModelOverrides[gKey] = null;
    if (this.state.gender === gKey) {
      await this._loadHeroModel(gKey, true);
    }
  }

  _applyThemeLights(themeName) {
    const cfg = THEME_LIGHTS[themeName] || THEME_LIGHTS.celestial;
    if (this.keyLight) this.keyLight.color.setHex(cfg.key);
    if (this.hemiLight) {
      this.hemiLight.color.setHex(cfg.hemiSky);
      this.hemiLight.groundColor.setHex(cfg.hemiGround);
    }
    if (this.rimLight) this.rimLight.color.setHex(cfg.rim);
    if (this.pedestal?.userData) {
      this.pedestal.userData.petalMat.color.setHex(cfg.lotusPetal);
      this.pedestal.userData.coreMat.color.setHex(cfg.lotusCore);
      this.pedestal.userData.goldMat.color.setHex(cfg.lotusGold);
      this.pedestal.userData.haloRing.material.color.setHex(cfg.lotusGold);
    }
  }

  /**
   * 觸發骨骼歡呼跳躍動作（答對題目／換裝／互動鍵）
   */
  triggerCelebrate() {
    this.cheerTimer = 1.25;
    if (this.heroActions?.cheer && this.heroActions?.idle) {
      const cheer = this.heroActions.cheer;
      const idle = this.heroActions.idle;
      cheer.reset();
      cheer.setLoop(THREE.LoopOnce, 1);
      cheer.clampWhenFinished = false;
      idle.crossFadeTo(cheer, 0.14, false);
      cheer.play();
      setTimeout(() => {
        if (!this.disposed && this.heroActions?.idle) {
          this.heroActions.idle.reset().play();
          cheer.crossFadeTo(this.heroActions.idle, 0.25, false);
        }
      }, 1150);
    }
  }

  resetView() {
    this.targetRotY = 0.12;
  }

  rotateBy(deltaRad) {
    this.targetRotY += deltaRad;
  }

  getDebugInfo() {
    let meshCount = 0;
    if (this.scene) {
      this.scene.traverse(o => {
        if (o.isMesh) meshCount++;
      });
    }
    return {
      webglReady: this.webglReady,
      gender: this.currentHeroGender || this.state.gender,
      source: this.currentHeroSourceKey,
      isVrm: Boolean(this.currentHeroVrm),
      meshCount,
      rotY: Number(this.currentRotY.toFixed(3)),
      outfitId: this.state.outfitId,
      weaponId: this.state.weaponId,
      petId: this.state.petId
    };
  }

  _bindInteractions() {
    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", e => {
      this.dragging = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.lastPointerX = e.clientX;
      this.dragLockedAxis = null;
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {
        // 忽略
      }
    });

    dom.addEventListener("pointermove", e => {
      if (!this.dragging) return;
      const totalDx = Math.abs(e.clientX - this.dragStartX);
      const totalDy = Math.abs(e.clientY - this.dragStartY);
      if (!this.dragLockedAxis && (totalDx > 5 || totalDy > 5)) {
        this.dragLockedAxis = totalDx >= totalDy ? "x" : "y";
      }
      if (this.dragLockedAxis === "x") {
        const dx = e.clientX - this.lastPointerX;
        this.targetRotY += dx * 0.013;
      }
      this.lastPointerX = e.clientX;
    });

    const stopDrag = e => {
      this.dragging = false;
      this.dragLockedAxis = null;
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {
        // 忽略
      }
    };
    dom.addEventListener("pointerup", stopDrag);
    dom.addEventListener("pointercancel", stopDrag);
  }

  _bindResize() {
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.mountEl);
  }

  resize() {
    if (!this.webglReady || !this.mountEl || !this.renderer || !this.camera) return;
    const w = this.mountEl.clientWidth;
    const h = this.mountEl.clientHeight;
    if (w < 20 || h < 20) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  _animate() {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(() => this._animate());

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    // 阻尼平滑 360° 旋轉
    this.currentRotY += (this.targetRotY - this.currentRotY) * Math.min(1, dt * 11);
    if (this.turnTable) {
      this.turnTable.rotation.y = this.currentRotY;
    }

    // 骨骼動畫更新
    if (this.heroMixer) this.heroMixer.update(dt);
    if (this.petMixer) this.petMixer.update(dt);

    // 若載入的是外部 VRM 模型，以 Humanoid 骨骼驅動自然呼吸與歡呼
    if (this.currentHeroVrm) {
      const h = this.currentHeroVrm.humanoid;
      const spine = h?.getNormalizedBoneNode("spine");
      const head = h?.getNormalizedBoneNode("head");
      const lArm = h?.getNormalizedBoneNode("leftUpperArm");
      const rArm = h?.getNormalizedBoneNode("rightUpperArm");
      if (spine) spine.rotation.x = Math.sin(elapsed * 2.0) * 0.03;
      if (head) head.rotation.y = Math.sin(elapsed * 1.1) * 0.09;
      if (this.cheerTimer > 0) {
        const wave = Math.sin(elapsed * 14) * 0.35;
        if (lArm) lArm.rotation.z = -1.2 + wave;
        if (rArm) rArm.rotation.z = 1.2 - wave;
      } else {
        if (lArm) lArm.rotation.z = 1.12;
        if (rArm) rArm.rotation.z = -1.12;
      }
      this.currentHeroVrm.update(dt);
    }

    // 歡呼計時與額外柔和躍動
    if (this.cheerTimer > 0) {
      this.cheerTimer = Math.max(0, this.cheerTimer - dt);
      if (this.currentHeroVrm && this.heroHolder) {
        this.heroHolder.position.y = Math.abs(Math.sin(this.cheerTimer * Math.PI * 2.2)) * 0.22;
      }
    } else if (this.heroHolder) {
      this.heroHolder.position.y = 0;
    }

    // 蓮花底座仙氣光環與靈塵粒子上升動畫
    if (this.pedestal?.userData) {
      const { haloRing, dustPoints } = this.pedestal.userData;
      if (haloRing) {
        haloRing.rotation.z = elapsed * 0.45;
        haloRing.position.y = 0.06 + Math.sin(elapsed * 2.1) * 0.03;
      }
      if (dustPoints) {
        const attr = dustPoints.geometry.attributes.position;
        for (let i = 0; i < attr.count; i++) {
          let y = attr.getY(i) + dt * 0.28;
          if (y > 1.75) y = 0.04;
          attr.setY(i, y);
        }
        attr.needsUpdate = true;
        dustPoints.rotation.y = elapsed * 0.18;
      }
    }

    if (this.petHalo && this.petHalo.visible) {
      this.petHalo.rotation.z = elapsed * 1.6;
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect?.();
    if (this.scene) disposeObject3D(this.scene);
    this.toonGradient?.dispose?.();
    this.outlineMat?.dispose?.();
    this.renderer?.dispose?.();
  }
}
