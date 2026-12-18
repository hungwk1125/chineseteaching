/**
 * 賜豪「閲」遊記 — Three.js 3D 雙面立體保良局校服人偶＋即時換裝引擎（V2 全介面相容版）
 * 特性：
 * - 以 16 張正背面真實保良局王賜豪（田心谷）小學校服去背原畫建構多層厚邊 3D 雙面立體人偶
 * - 正面與背面 360° 旋轉精準對齊，支援男同學／女同學及 4 款校服套裝（共 8 組正背面外觀）
 * - 右側浮空 3D 文房神兵（4 款）＋ 左側腳邊 3D 進化神獸（書靈小龍／星墨小狐 Lv.1–Lv.5）
 * - 完整相容 V2 大廳、雙 3D 入學選角（compact 模式）、天宮寶庫試穿與教師自訂 .glb 預覽
 * - iPad Safari 觸控 360° 旋轉（touch-action: pan-y）＋ WebGL 降級 2D 保護
 */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export const UNIFORM_TEXTURE_KEYS = {
  outfit_summer_uniform: "summer",
  outfit_pe_kit: "pe",
  outfit_winter_uniform: "winter",
  outfit_winter_sweater: "sweater",
  // 舊版存檔與測試名稱相容對映
  outfit_uniform: "summer",
  outfit_sakura_cape: "pe",
  outfit_scholar_robe: "winter",
  outfit_jade_hanfu: "winter",
  outfit_festival_gala: "sweater"
};

const THEME_LIGHTS = {
  celestial: { hemiSky: 0xf0fdfa, hemiGround: 0xfde68a, rim: 0x38bdf8, stage: 0xecfeff, ring: 0xf59e0b, acrylic: 0xdffaf6 },
  sakura: { hemiSky: 0xfff5f8, hemiGround: 0xfbcfe8, rim: 0xf472b6, stage: 0xfff1f5, ring: 0xf59e0b, acrylic: 0xffe4ec },
  jade: { hemiSky: 0xf0fdfa, hemiGround: 0x99f6e4, rim: 0x14b8a6, stage: 0xecfeff, ring: 0x0ea5e9, acrylic: 0xdffaf6 },
  starlight: { hemiSky: 0xeef2ff, hemiGround: 0xc7d2fe, rim: 0x818cf8, stage: 0xf5f3ff, ring: 0xfbbf24, acrylic: 0xe8e5ff }
};

export function resolveAvatarUrls(gender, outfitId) {
  const safeGender = gender === "girl" ? "girl" : "boy";
  const key = UNIFORM_TEXTURE_KEYS[outfitId] || "summer";
  return {
    front: `assets/avatars/${safeGender}_${key}_front.png`,
    back: `assets/avatars/${safeGender}_${key}_back.png`
  };
}

function makeMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.5,
    metalness: opts.metalness ?? 0.1,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: Boolean(opts.transparent),
    opacity: opts.opacity ?? 1,
    side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide
  });
}

function disposeGroup(group) {
  if (!group) return;
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse(obj => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
        else obj.material.dispose();
      }
    });
  }
}

export class Avatar3DStage {
  constructor(mountEl, options = {}) {
    this.mountEl = mountEl;
    this.compact = Boolean(options.compact);
    this.fixedGender = options.fixedGender || null;
    this.fallbackEl = options.fallbackEl || null;
    this.onFallback = options.onFallback || null;

    this.isWebGL = false;
    this.disposed = false;
    this.rafId = 0;

    this.state = {
      gender: this.fixedGender || "boy",
      outfitId: "outfit_summer_uniform",
      weaponId: "wp_basic",
      petId: null,
      petStage: 1,
      theme: "celestial",
      frontTextureUrl: "",
      backTextureUrl: "",
      texturesLoaded: false,
      usingCustomGlb: false
    };

    // 旋轉與慶祝動畫參數
    this.targetRotY = this.compact ? 0.08 : 0.14;
    this.currentRotY = this.targetRotY;
    this.celebrateTimer = 0;
    this.celebrateDuration = 0.82;
    this.celebrateKind = "correct";
    this.clock = new THREE.Clock();

    // 貼圖快取與自訂 GLB 預覽快取
    this.textureLoader = new THREE.TextureLoader();
    this.textureCache = new Map();
    this.customModels = { boy: null, girl: null };
    this.loadEpoch = 0;

    // 場景元件參考
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.rootTurntable = null;
    this.figureGroup = null;
    this.customModelSlot = null;
    this.frontMat = null;
    this.backMat = null;
    this.coreMats = [];
    this.weaponFloatGroup = null;
    this.rightHandSlot = null;
    this.petSlot = null;
    this.particleGroup = null;
    this.particles = [];
    this.lights = {};
    this.stageParts = {};
    this.resizeObserver = null;
    this._onWindowResize = () => this.resize();

    this._init();
  }

  _canUseWebGL() {
    try {
      const testCanvas = document.createElement("canvas");
      const gl = testCanvas.getContext("webgl2") || testCanvas.getContext("webgl");
      return Boolean(gl);
    } catch {
      return false;
    }
  }

  _syncFallbackImage() {
    if (!this.fallbackEl) return;
    const img = this.fallbackEl.querySelector("img");
    if (img) {
      const urls = resolveAvatarUrls(this.state.gender, this.state.outfitId);
      img.src = urls.front;
    }
  }

  _activateFallback(reason) {
    this.isWebGL = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.mountEl) this.mountEl.style.display = "none";
    this._syncFallbackImage();
    if (this.fallbackEl) this.fallbackEl.style.display = "flex";
    if (typeof this.onFallback === "function") this.onFallback(reason);
  }

  _init() {
    if (!this.mountEl || !this._canUseWebGL()) {
      this._activateFallback("webgl_unavailable");
      return;
    }

    try {
      const width = Math.max(180, this.mountEl.clientWidth || (this.compact ? 220 : 320));
      const height = Math.max(180, this.mountEl.clientHeight || (this.compact ? 220 : 320));

      this.scene = new THREE.Scene();

      const camZ = this.compact ? 3.85 : 4.45;
      const camY = this.compact ? 1.15 : 1.32;
      this.camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 30);
      this.camera.position.set(0, camY, camZ);
      this.camera.lookAt(0, 0.96, 0);

      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "low-power",
        preserveDrawingBuffer: true
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(width, height, false);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.NoToneMapping;

      const canvas = this.renderer.domElement;
      canvas.className = "avatar3d-canvas";
      canvas.setAttribute("aria-label", "3D 雙面立體保良局校服勇者，可左右滑動 360 度旋轉");
      this.mountEl.innerHTML = "";
      this.mountEl.appendChild(canvas);

      canvas.addEventListener("webglcontextlost", ev => {
        ev.preventDefault();
        this._activateFallback("webgl_context_lost");
      });

      this._setupLights();
      this._buildStage();
      this._buildStandeeFigure();
      this._bindPointerRotation(canvas);
      this._bindResize();

      this.isWebGL = true;
      if (this.fallbackEl) this.fallbackEl.style.display = "none";
      this.mountEl.style.display = "block";

      this.syncFromState(this.state);
      this._animate();
    } catch (err) {
      this._activateFallback(String(err));
    }
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xf0fdfa, 0xfde68a, 1.35);
    hemi.position.set(0, 6, 0);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.25);
    key.position.set(2.6, 4.4, 3.6);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xe0f2fe, 0.6);
    fill.position.set(-3.0, 2.2, 2.2);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0x38bdf8, 0.72);
    rim.position.set(0, 2.6, -3.4);
    this.scene.add(rim);

    this.lights = { hemi, key, fill, rim };
  }

  _buildStage() {
    this.rootTurntable = new THREE.Group();
    this.scene.add(this.rootTurntable);

    // 仙山青玉蓮花底座（頂面精確對齊 y = 0）
    const baseMat = makeMat(0xecfeff, { roughness: 0.52 });
    const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.22, 0.12, 44), baseMat);
    baseMesh.position.y = -0.06;
    this.rootTurntable.add(baseMesh);

    const ringMat = makeMat(0xf59e0b, { roughness: 0.28, metalness: 0.5, emissive: 0xf59e0b, emissiveIntensity: 0.2 });
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.028, 12, 48), ringMat);
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.position.y = 0.008;
    this.rootTurntable.add(ringMesh);

    // 蓮花花瓣裝飾環（8 片立體玉瓣圍繞底座外緣）
    const petalMat = makeMat(0xfde68a, { roughness: 0.35, metalness: 0.35, emissive: 0xf59e0b, emissiveIntensity: 0.12 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 5), petalMat);
      petal.rotation.z = Math.PI / 2;
      petal.rotation.y = -a;
      petal.position.set(Math.cos(a) * 1.18, -0.02, Math.sin(a) * 1.18);
      this.rootTurntable.add(petal);
    }

    // 透明壓克力立牌底座插槽（托住雙腳）
    const acrylicMat = makeMat(0xdffaf6, { roughness: 0.18, metalness: 0.08, transparent: true, opacity: 0.65 });
    const slotPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.50, 0.045, 28), acrylicMat);
    slotPedestal.position.set(0, 0.022, 0);
    this.rootTurntable.add(slotPedestal);

    const innerRingMat = makeMat(0x38bdf8, { transparent: true, opacity: 0.38, emissive: 0x38bdf8, emissiveIntensity: 0.4 });
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.014, 8, 44), innerRingMat);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = 0.01;
    this.rootTurntable.add(innerRing);

    this.stageParts = { baseMat, ringMat, acrylicMat, innerRingMat };

    // 慶祝星光粒子羣組
    this.particleGroup = new THREE.Group();
    this.rootTurntable.add(this.particleGroup);
  }

  _buildStandeeFigure() {
    this.figureGroup = new THREE.Group();
    this.figureGroup.position.set(0, 0.04, 0);
    this.rootTurntable.add(this.figureGroup);

    // 教師後台自訂 .glb 預覽專用掛點（平時隱藏）
    this.customModelSlot = new THREE.Group();
    this.customModelSlot.visible = false;
    this.rootTurntable.add(this.customModelSlot);

    const figSize = 1.94;
    const planeGeo = new THREE.PlaneGeometry(figSize, figSize);
    const halfDepth = 0.032;

    // 5 層柔光立體厚邊核心層（側轉 90° 呈現壓克力立牌實體厚度）
    const coreOffsets = [-0.022, -0.011, 0, 0.011, 0.022];
    this.coreMats = [];
    for (const zOff of coreOffsets) {
      const cMat = new THREE.MeshBasicMaterial({
        color: 0xe6faf8,
        transparent: true,
        alphaTest: 0.35,
        side: THREE.DoubleSide
      });
      this.coreMats.push(cMat);
      const coreMesh = new THREE.Mesh(planeGeo, cMat);
      coreMesh.position.set(0, figSize / 2 - 0.03, zOff);
      this.figureGroup.add(coreMesh);
    }

    // 正面真實保良局校服（+Z）
    this.frontMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      alphaTest: 0.2,
      side: THREE.FrontSide
    });
    const frontMesh = new THREE.Mesh(planeGeo, this.frontMat);
    frontMesh.position.set(0, figSize / 2 - 0.03, halfDepth);
    this.figureGroup.add(frontMesh);

    // 背面真實保良局校服（-Z，旋轉 180° 與正面完美對齊）
    this.backMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      alphaTest: 0.2,
      side: THREE.FrontSide
    });
    const backMesh = new THREE.Mesh(planeGeo, this.backMat);
    backMesh.rotation.y = Math.PI;
    backMesh.position.set(0, figSize / 2 - 0.03, -halfDepth);
    this.figureGroup.add(backMesh);

    // 右側浮空 3D 文房神兵掛點（非 compact 模式顯示，零穿模）
    this.weaponFloatGroup = new THREE.Group();
    this.weaponFloatGroup.position.set(0.68, 0.88, 0.14);
    this.weaponFloatGroup.visible = !this.compact;
    this.rootTurntable.add(this.weaponFloatGroup);

    const auraRingMat = makeMat(0xfbbf24, {
      roughness: 0.25,
      metalness: 0.55,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.38,
      transparent: true,
      opacity: 0.75
    });
    const weaponAura = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.014, 10, 28), auraRingMat);
    weaponAura.rotation.x = Math.PI / 2;
    weaponAura.position.y = -0.26;
    this.weaponFloatGroup.add(weaponAura);

    this.rightHandSlot = new THREE.Group();
    this.rightHandSlot.rotation.set(0.14, 0, -0.26);
    this.weaponFloatGroup.add(this.rightHandSlot);

    // 左側腳邊 3D 進化神獸掛點
    this.petSlot = new THREE.Group();
    this.petSlot.position.set(-0.76, 0, 0.22);
    this.petSlot.visible = !this.compact;
    this.rootTurntable.add(this.petSlot);
  }

  _loadTexture(url) {
    if (this.textureCache.has(url)) {
      return Promise.resolve(this.textureCache.get(url));
    }
    return new Promise((resolve, reject) => {
      this.textureLoader.load(
        url,
        tex => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          if (this.renderer) {
            tex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
          }
          tex.needsUpdate = true;
          this.textureCache.set(url, tex);
          resolve(tex);
        },
        undefined,
        reject
      );
    });
  }

  async _applyUniformTextures(gender, outfitId) {
    const urls = resolveAvatarUrls(gender, outfitId);
    this.state.frontTextureUrl = urls.front;
    this.state.backTextureUrl = urls.back;
    this._syncFallbackImage();

    if (!this.isWebGL) return;

    const myEpoch = ++this.loadEpoch;
    this.state.texturesLoaded = false;

    try {
      const [frontTex, backTex] = await Promise.all([
        this._loadTexture(urls.front),
        this._loadTexture(urls.back)
      ]);
      if (myEpoch !== this.loadEpoch || this.disposed) return;

      this.frontMat.map = frontTex;
      this.frontMat.needsUpdate = true;

      this.backMat.map = backTex;
      this.backMat.needsUpdate = true;

      for (const cMat of this.coreMats) {
        cMat.map = frontTex;
        cMat.needsUpdate = true;
      }

      this.state.texturesLoaded = true;
      if (this.renderer && this.scene && this.camera) {
        this.renderer.render(this.scene, this.camera);
      }
    } catch (err) {
      console.error("載入校服角色貼圖失敗：", err);
    }
  }

  /* ==========================================================================
     右側浮空 3D 文房神兵
     ========================================================================== */
  _rebuildWeapon(weaponId) {
    disposeGroup(this.rightHandSlot);
    if (this.compact) return;
    const id = weaponId || "wp_basic";

    if (id === "wp_jade_brush") {
      const jadeMat = makeMat(0x10b981, { roughness: 0.25, metalness: 0.18, emissive: 0x047857, emissiveIntensity: 0.28 });
      const goldMat = makeMat(0xfbbf24, { roughness: 0.28, metalness: 0.6 });
      const tipMat = makeMat(0xecfeff, { emissive: 0x38bdf8, emissiveIntensity: 0.42 });

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.76, 14), jadeMat);
      shaft.position.y = 0.08;
      this.rightHandSlot.add(shaft);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.016, 10, 20), goldMat);
      ring.position.y = 0.42;
      this.rightHandSlot.add(ring);

      const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.038, 0.08, 14), goldMat);
      ferrule.position.y = 0.48;
      this.rightHandSlot.add(ferrule);

      const bristles = new THREE.Mesh(new THREE.ConeGeometry(0.054, 0.24, 14), tipMat);
      bristles.position.y = 0.64;
      this.rightHandSlot.add(bristles);
    } else if (id === "wp_star_pen") {
      const bodyMat = makeMat(0x1d4ed8, { roughness: 0.24, metalness: 0.45 });
      const goldMat = makeMat(0xf59e0b, { roughness: 0.22, metalness: 0.72, emissive: 0xd97706, emissiveIntensity: 0.25 });

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.038, 0.66, 16), bodyMat);
      barrel.position.y = 0.08;
      this.rightHandSlot.add(barrel);

      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 16), goldMat);
      band.position.y = 0.36;
      this.rightHandSlot.add(band);

      const nib = new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.24, 6), goldMat);
      nib.position.y = 0.52;
      this.rightHandSlot.add(nib);

      const starFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.078, 0), goldMat);
      starFinial.position.y = -0.30;
      this.rightHandSlot.add(starFinial);
    } else if (id === "wp_dragon_ruler") {
      const woodMat = makeMat(0x92400e, { roughness: 0.42, metalness: 0.15 });
      const goldMat = makeMat(0xfbbf24, { roughness: 0.24, metalness: 0.65, emissive: 0xf59e0b, emissiveIntensity: 0.25 });
      const gemMat = makeMat(0xef4444, { emissive: 0xdc2626, emissiveIntensity: 0.48 });

      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.92, 0.034), woodMat);
      blade.position.y = 0.16;
      this.rightHandSlot.add(blade);

      for (let i = 0; i < 6; i++) {
        const tick = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.016, 0.04), goldMat);
        tick.position.set(0.026, -0.16 + i * 0.135, 0);
        this.rightHandSlot.add(tick);
      }

      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.055, 0.06), goldMat);
      guard.position.y = -0.28;
      this.rightHandSlot.add(guard);

      const dragonOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.074, 0), gemMat);
      dragonOrb.position.y = 0.66;
      this.rightHandSlot.add(dragonOrb);
    } else {
      const woodMat = makeMat(0xb45309, { roughness: 0.62 });
      const brassMat = makeMat(0xd97706, { roughness: 0.35, metalness: 0.45 });
      const tipMat = makeMat(0x1e293b, { roughness: 0.7 });

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.028, 0.64, 12), woodMat);
      shaft.position.y = 0.06;
      this.rightHandSlot.add(shaft);

      const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.07, 12), brassMat);
      ferrule.position.y = 0.40;
      this.rightHandSlot.add(ferrule);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.16, 12), tipMat);
      tip.position.y = 0.51;
      this.rightHandSlot.add(tip);
    }
  }

  /* ==========================================================================
     左側腳邊 3D 進化神獸（書靈小龍／星墨小狐 Lv.1–Lv.5）
     ========================================================================== */
  _rebuildPet(petId, petStage = 1) {
    disposeGroup(this.petSlot);
    if (this.compact || !petId) return;

    const stage = Math.max(1, Number(petStage) || 1);
    const shadowColor = stage >= 3 ? 0xfbbf24 : stage === 2 ? 0x38bdf8 : 0x94a3b8;
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.27, 22),
      makeMat(shadowColor, {
        transparent: true,
        opacity: stage >= 2 ? 0.38 : 0.22,
        emissive: shadowColor,
        emissiveIntensity: stage >= 2 ? 0.35 : 0
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.012;
    this.petSlot.add(shadow);

    const petBodyGroup = new THREE.Group();
    petBodyGroup.name = "petAnimatedBody";
    this.petSlot.add(petBodyGroup);

    const eyeMat = makeMat(0x0f172a, { roughness: 0.15 });
    const shineMat = makeMat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.55 });

    if (petId === "pet_dragon") {
      const bodyColor = stage >= 3 ? 0x10b981 : stage === 2 ? 0x14b8a6 : 0x22c55e;
      const bodyMat = makeMat(bodyColor, { roughness: 0.42 });
      const bellyMat = makeMat(0xfef3c7, { roughness: 0.6 });
      const hornMat = makeMat(stage >= 3 ? 0xfde047 : 0xf59e0b, {
        roughness: 0.25,
        metalness: 0.55,
        emissive: stage >= 2 ? 0xf59e0b : 0x000000,
        emissiveIntensity: stage >= 3 ? 0.38 : 0.16
      });

      const body = new THREE.Mesh(new THREE.SphereGeometry(0.20, 20, 16), bodyMat);
      body.scale.set(1, 1.08, 1.1);
      body.position.set(0, 0.22, 0);
      petBodyGroup.add(body);

      const belly = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 14), bellyMat);
      belly.position.set(0, 0.21, 0.10);
      petBodyGroup.add(belly);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 16), bodyMat);
      head.position.set(0, 0.48, 0.05);
      petBodyGroup.add(head);

      [-1, 1].forEach(side => {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), eyeMat);
        eye.position.set(side * 0.085, 0.50, 0.21);
        petBodyGroup.add(eye);

        const shine = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), shineMat);
        shine.position.set(side * 0.085 + 0.01, 0.515, 0.242);
        petBodyGroup.add(shine);

        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.035, stage >= 2 ? 0.16 : 0.11, 10), hornMat);
        horn.position.set(side * 0.095, 0.67, 0.03);
        horn.rotation.z = -side * 0.26;
        petBodyGroup.add(horn);

        const wing = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.22, 4), stage >= 3 ? hornMat : bodyMat);
        wing.scale.set(0.35, 1, 1);
        wing.position.set(side * 0.22, 0.30, -0.06);
        wing.rotation.z = -side * 0.85;
        petBodyGroup.add(wing);
      });

      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.26, 10), bodyMat);
      tail.position.set(0, 0.18, -0.22);
      tail.rotation.x = -1.1;
      petBodyGroup.add(tail);

      if (stage >= 3) {
        const halo = new THREE.Mesh(
          new THREE.TorusGeometry(0.18, 0.02, 10, 28),
          makeMat(0xfde047, { emissive: 0xf59e0b, emissiveIntensity: 0.65, metalness: 0.5 })
        );
        halo.rotation.x = Math.PI / 2;
        halo.position.set(0, 0.80, 0.04);
        petBodyGroup.add(halo);
      }
    } else if (petId === "pet_fox") {
      const furMat = makeMat(0xf8fafc, { roughness: 0.55 });
      const tipMat = makeMat(stage >= 3 ? 0x818cf8 : 0xa78bfa, {
        roughness: 0.4,
        emissive: stage >= 2 ? 0x6366f1 : 0x000000,
        emissiveIntensity: stage >= 3 ? 0.38 : 0.16
      });
      const goldMat = makeMat(0xfbbf24, { roughness: 0.25, metalness: 0.55, emissive: 0xf59e0b, emissiveIntensity: 0.2 });

      const body = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 16), furMat);
      body.scale.set(0.95, 1.05, 1.15);
      body.position.set(0, 0.20, 0);
      petBodyGroup.add(body);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.185, 20, 16), furMat);
      head.position.set(0, 0.44, 0.06);
      petBodyGroup.add(head);

      const snout = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.11, 10), furMat);
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, 0.40, 0.24);
      petBodyGroup.add(snout);

      const collarGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), goldMat);
      collarGem.position.set(0, 0.29, 0.19);
      petBodyGroup.add(collarGem);

      [-1, 1].forEach(side => {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.18, 10), tipMat);
        ear.position.set(side * 0.115, 0.62, 0.04);
        ear.rotation.z = -side * 0.24;
        petBodyGroup.add(ear);

        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), eyeMat);
        eye.position.set(side * 0.082, 0.46, 0.22);
        petBodyGroup.add(eye);

        const shine = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), shineMat);
        shine.position.set(side * 0.082 + 0.01, 0.472, 0.248);
        petBodyGroup.add(shine);
      });

      const tailCount = stage >= 3 ? 5 : stage === 2 ? 3 : 1;
      for (let i = 0; i < tailCount; i++) {
        const spread = tailCount === 1 ? 0 : ((i / (tailCount - 1)) - 0.5) * 1.15;
        const tail = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 12), i % 2 === 0 ? furMat : tipMat);
        tail.scale.set(0.65, 1.55, 0.65);
        tail.position.set(Math.sin(spread) * 0.18, 0.24 + Math.abs(spread) * 0.04, -0.22);
        tail.rotation.z = -spread * 0.7;
        tail.rotation.x = -0.45;
        petBodyGroup.add(tail);
      }

      if (stage >= 3) {
        const starCrown = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.062, 0),
          makeMat(0xfde047, { emissive: 0xf59e0b, emissiveIntensity: 0.6 })
        );
        starCrown.position.set(0, 0.74, 0.06);
        petBodyGroup.add(starCrown);
      }
    }
  }

  /* ==========================================================================
     教師後台自訂 .glb / .vrm 即時預覽載入（保留擴充能力）
     ========================================================================== */
  async loadCustomPreviewFile(gender, file) {
    const g = gender === "girl" ? "girl" : "boy";
    try {
      const loader = new GLTFLoader();
      const objUrl = URL.createObjectURL(file);
      const gltf = await new Promise((resolve, reject) => {
        loader.load(objUrl, resolve, undefined, reject);
      });
      URL.revokeObjectURL(objUrl);

      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      const scale = 1.75 / maxDim;
      model.scale.setScalar(scale);

      const boxScaled = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      boxScaled.getCenter(center);
      model.position.set(-center.x, -boxScaled.min.y + 0.02, -center.z);

      this.customModels[g] = model;
      this._refreshCustomModelVisibility();
      return { ok: true, fileName: file.name };
    } catch (err) {
      return { ok: false, message: `無法解析 3D 檔案：${err?.message || err}` };
    }
  }

  async resetCustomModel(gender) {
    const g = gender === "girl" ? "girl" : "boy";
    this.customModels[g] = null;
    this._refreshCustomModelVisibility();
  }

  _refreshCustomModelVisibility() {
    if (!this.isWebGL || !this.customModelSlot) return;
    while (this.customModelSlot.children.length > 0) {
      this.customModelSlot.remove(this.customModelSlot.children[0]);
    }
    const custom = this.customModels[this.state.gender];
    if (custom) {
      this.customModelSlot.add(custom);
      this.customModelSlot.visible = true;
      this.figureGroup.visible = false;
      this.state.usingCustomGlb = true;
    } else {
      this.customModelSlot.visible = false;
      this.figureGroup.visible = true;
      this.state.usingCustomGlb = false;
    }
  }

  /* ==========================================================================
     V2 公開 API：syncFromState / triggerCelebrate / rotateBy / resetView / resize / dispose / getDebugInfo
     ========================================================================== */
  syncFromState(partial = {}) {
    const nextGender = this.fixedGender || (partial.gender !== undefined ? (partial.gender === "girl" ? "girl" : "boy") : this.state.gender);
    const nextOutfit = partial.outfitId !== undefined ? (partial.outfitId || "outfit_summer_uniform") : this.state.outfitId;
    const nextWeapon = partial.weaponId !== undefined ? (partial.weaponId || "wp_basic") : this.state.weaponId;
    const nextPet = partial.petId !== undefined ? (partial.petId || null) : this.state.petId;
    const nextStage = partial.petStage !== undefined ? Math.max(1, Number(partial.petStage) || 1) : this.state.petStage;
    const nextTheme = partial.theme !== undefined ? (partial.theme || "celestial") : this.state.theme;

    const texChanged =
      nextGender !== this.state.gender ||
      nextOutfit !== this.state.outfitId ||
      !this.state.frontTextureUrl;

    this.state = {
      ...this.state,
      gender: nextGender,
      outfitId: nextOutfit,
      weaponId: nextWeapon,
      petId: nextPet,
      petStage: nextStage,
      theme: nextTheme
    };

    if (texChanged) {
      this._applyUniformTextures(nextGender, nextOutfit);
    }

    if (!this.isWebGL) return;

    this._refreshCustomModelVisibility();
    this._rebuildWeapon(nextWeapon);
    this._rebuildPet(nextPet, nextStage);
    this.setTheme(nextTheme);
  }

  setTheme(themeName) {
    this.state.theme = themeName || "celestial";
    if (!this.isWebGL) return;
    const cfg = THEME_LIGHTS[this.state.theme] || THEME_LIGHTS.celestial;
    if (this.lights.hemi) {
      this.lights.hemi.color.setHex(cfg.hemiSky);
      this.lights.hemi.groundColor.setHex(cfg.hemiGround);
    }
    if (this.lights.rim) this.lights.rim.color.setHex(cfg.rim);
    if (this.stageParts.baseMat) this.stageParts.baseMat.color.setHex(cfg.stage);
    if (this.stageParts.ringMat) {
      this.stageParts.ringMat.color.setHex(cfg.ring);
      this.stageParts.ringMat.emissive.setHex(cfg.ring);
    }
    if (this.stageParts.acrylicMat) this.stageParts.acrylicMat.color.setHex(cfg.acrylic);
    if (this.stageParts.innerRingMat) {
      this.stageParts.innerRingMat.color.setHex(cfg.rim);
      this.stageParts.innerRingMat.emissive.setHex(cfg.rim);
    }
    for (const cMat of this.coreMats) {
      cMat.color.setHex(cfg.acrylic);
    }
  }

  triggerCelebrate(kind = "correct") {
    if (!this.isWebGL) return;
    this.celebrateKind = kind;
    this.celebrateDuration = kind === "levelup" ? 1.05 : 0.78;
    this.celebrateTimer = this.celebrateDuration;
    this._spawnStarParticles(kind === "levelup" ? 12 : 7);
  }

  resetView() {
    this.targetRotY = this.compact ? 0.08 : 0.14;
  }

  rotateBy(deltaRad) {
    this.targetRotY += deltaRad;
  }

  resize() {
    if (!this.isWebGL || !this.mountEl || !this.renderer || !this.camera) return;
    const w = this.mountEl.clientWidth;
    const h = this.mountEl.clientHeight;
    if (w < 40 || h < 40) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  dispose() {
    this.disposed = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    window.removeEventListener("resize", this._onWindowResize);
    if (this.scene) {
      this.scene.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
          else obj.material.dispose();
        }
      });
    }
    this.textureCache.forEach(tex => tex.dispose());
    this.textureCache.clear();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement?.remove();
      this.renderer = null;
    }
  }

  getDebugInfo() {
    let meshCount = 0;
    if (this.scene) {
      this.scene.traverse(obj => {
        if (obj.isMesh) meshCount++;
      });
    }
    return {
      webglReady: this.isWebGL,
      gender: this.state.gender,
      outfitId: this.state.outfitId,
      weaponId: this.state.weaponId,
      petId: this.state.petId,
      petStage: this.state.petStage,
      rotY: Number(this.currentRotY.toFixed(3)),
      meshCount,
      frontTextureUrl: this.state.frontTextureUrl,
      backTextureUrl: this.state.backTextureUrl,
      texturesLoaded: this.state.texturesLoaded
    };
  }

  _spawnStarParticles(count) {
    if (!this.particleGroup) return;
    const colors = [0xfbbf24, 0xf472b6, 0x38bdf8, 0x34d399];
    for (let i = 0; i < count; i++) {
      const mat = makeMat(colors[i % colors.length], {
        emissive: colors[i % colors.length],
        emissiveIntensity: 0.6,
        transparent: true,
        opacity: 1
      });
      const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), mat);
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const radius = 0.3 + Math.random() * 0.5;
      mesh.position.set(Math.cos(angle) * radius, 0.75 + Math.random() * 0.75, Math.sin(angle) * radius);
      this.particleGroup.add(mesh);
      this.particles.push({
        mesh,
        vy: 0.9 + Math.random() * 0.7,
        vx: Math.cos(angle) * 0.35,
        vz: Math.sin(angle) * 0.35,
        life: 0.85,
        maxLife: 0.85
      });
    }
  }

  _bindPointerRotation(canvas) {
    let dragging = false;
    let lockedHorizontal = false;
    let startX = 0;
    let startY = 0;
    let lastX = 0;

    canvas.addEventListener("pointerdown", e => {
      dragging = true;
      lockedHorizontal = false;
      startX = e.clientX;
      startY = e.clientY;
      lastX = e.clientX;
    });

    canvas.addEventListener("pointermove", e => {
      if (!dragging) return;
      const dxTotal = Math.abs(e.clientX - startX);
      const dyTotal = Math.abs(e.clientY - startY);
      if (!lockedHorizontal && (dxTotal > 4 || dyTotal > 4)) {
        if (dxTotal >= dyTotal) {
          lockedHorizontal = true;
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch {
            // 略過
          }
        } else {
          dragging = false;
          return;
        }
      }
      if (lockedHorizontal) {
        const deltaX = e.clientX - lastX;
        lastX = e.clientX;
        this.targetRotY += deltaX * 0.015;
      }
    });

    const endDrag = e => {
      dragging = false;
      lockedHorizontal = false;
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch {
        // 略過
      }
    };

    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
  }

  _bindResize() {
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.mountEl);
    }
    window.addEventListener("resize", this._onWindowResize);
  }

  _animate() {
    if (this.disposed || !this.isWebGL) return;
    this.rafId = requestAnimationFrame(() => this._animate());

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    this.currentRotY += (this.targetRotY - this.currentRotY) * Math.min(1, dt * 11);

    const breathScale = 1 + Math.sin(elapsed * 2.4) * 0.012;
    let jumpY = 0;
    let celebrateSpin = 0;

    if (this.celebrateTimer > 0) {
      this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);
      const progress = 1 - this.celebrateTimer / this.celebrateDuration;
      const height = this.celebrateKind === "levelup" ? 0.34 : 0.22;
      jumpY = Math.sin(progress * Math.PI) * height;
      if (this.celebrateKind === "levelup") {
        celebrateSpin = progress * Math.PI * 2;
      }
    }

    this.rootTurntable.rotation.y = this.currentRotY + celebrateSpin;
    this.figureGroup.position.y = 0.04 + jumpY;
    this.figureGroup.scale.set(1, breathScale, 1);
    if (this.customModelSlot.visible) {
      this.customModelSlot.position.y = jumpY;
    }

    if (this.weaponFloatGroup && this.weaponFloatGroup.visible) {
      this.weaponFloatGroup.position.y = 0.88 + Math.sin(elapsed * 2.8) * 0.065 + jumpY * 0.7;
      this.rightHandSlot.rotation.y = elapsed * 0.9;
    }

    const petBody = this.petSlot.getObjectByName("petAnimatedBody");
    if (petBody) {
      const hop = Math.abs(Math.sin(elapsed * 3.2)) * 0.09 + jumpY * 0.85;
      petBody.position.y = hop;
      petBody.rotation.y = Math.sin(elapsed * 1.8) * 0.14;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particleGroup.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      } else {
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.y += dt * 4.5;
        p.mesh.material.opacity = Math.max(0, p.life / p.maxLife);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}
