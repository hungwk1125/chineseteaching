/**
 * 賜豪「閲」遊記 — Three.js 360° 全立體 Q 版保良局校服 3D 角色與即時換裝引擎
 * 特性：
 * - 100% 真實立體體積建模（Volumetric Sculpted Chibi 3D）：正面、90° 側面與 180° 背面皆圓潤立體不扁平
 * - 以 512×512 高解析 CanvasTexture 繪製日系動漫大眼／腮紅／微笑五官與保良局 PLK 校徽胸章
 * - 完整還原男／女同學共 8 套保良局真實校服：夏季校服、PLK 藍黃運動服、冬季長袖（校呔／蝴蝶結百褶裙）、冬季 V 領冷衫外套／背心
 * - 右手實握 3D 文房神兵（4 款）＋ 左側腳邊 3D 進化神獸（書靈小龍／星墨小狐 Lv.1–Lv.5）
 * - iPad Safari 觸控 360° 旋轉（touch-action: pan-y）＋ WebGL 降級 2D 保護＋教師 .glb 預覽介面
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
  celestial: { hemiSky: 0xf0fdfa, hemiGround: 0xfde68a, rim: 0x38bdf8, stage: 0xecfeff, ring: 0xf59e0b },
  sakura: { hemiSky: 0xfff5f8, hemiGround: 0xfbcfe8, rim: 0xf472b6, stage: 0xfff1f5, ring: 0xf59e0b },
  jade: { hemiSky: 0xf0fdfa, hemiGround: 0x99f6e4, rim: 0x14b8a6, stage: 0xecfeff, ring: 0x0ea5e9 },
  starlight: { hemiSky: 0xeef2ff, hemiGround: 0xc7d2fe, rim: 0x818cf8, stage: 0xf5f3ff, ring: 0xfbbf24 }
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
    roughness: opts.roughness ?? 0.62,
    metalness: opts.metalness ?? 0.06,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: Boolean(opts.transparent),
    opacity: opts.opacity ?? 1,
    map: opts.map ?? null,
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

/* ============================================================================
   高解析日系動漫五官貼圖產生器（貼合球形 3D 頭部，正面與側面皆自然圓潤）
   ============================================================================ */
function createAnimeFaceTexture(gender) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");

  // 柔和奶油膚色底（完整覆蓋球面 UV，杜絕接縫）
  ctx.fillStyle = "#ffe5cf";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Three.js SphereGeometry 預設正面 (+Z) 對應 UV u = 0.25 (x = 256) 或旋轉後 u = 0.50 (x = 512)
  // 我們把頭部球體 rotation.y = -Math.PI / 2，讓 u = 0.50 (cx = 512) 精準朝向正面 +Z！
  const cx = 512;
  const cy = 264;
  const isGirl = gender === "girl";

  // 柔焦臉頰腮紅
  [-1, 1].forEach(side => {
    const bx = cx + side * 88;
    const by = cy + 44;
    const grad = ctx.createRadialGradient(bx, by, 4, bx, by, 34);
    grad.addColorStop(0, isGirl ? "rgba(251, 113, 133, 0.54)" : "rgba(251, 146, 156, 0.44)");
    grad.addColorStop(1, "rgba(251, 146, 156, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(bx, by, 36, 20, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  // 日系動漫大眼（雙層漸層栗棕虹膜＋上睫毛＋雙重星光高光）
  [-1, 1].forEach(side => {
    const ex = cx + side * 60;
    const ey = cy + 4;
    const rx = isGirl ? 29 : 26;
    const ry = isGirl ? 35 : 31;

    // 眼白底
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(ex, ey, rx + 3, ry + 1, 0, 0, Math.PI * 2);
    ctx.fill();

    // 栗棕色漸層虹膜
    const irisGrad = ctx.createLinearGradient(ex, ey - ry, ex, ey + ry);
    irisGrad.addColorStop(0, "#231410");
    irisGrad.addColorStop(0.45, isGirl ? "#5c3424" : "#4a2c1d");
    irisGrad.addColorStop(0.85, isGirl ? "#b46d3d" : "#9c5e31");
    irisGrad.addColorStop(1, "#e5a96b");
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.ellipse(ex, ey + 1, rx - 1, ry - 2, 0, 0, Math.PI * 2);
    ctx.fill();

    // 瞳孔中心
    ctx.fillStyle = "#1c100d";
    ctx.beginPath();
    ctx.ellipse(ex, ey + 2, rx * 0.45, ry * 0.46, 0, 0, Math.PI * 2);
    ctx.fill();

    // 雙重動漫高光
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(ex - 7, ey - 10, 7.5, 8.5, -0.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(ex + 8, ey + 9, 4.0, 0, Math.PI * 2);
    ctx.fill();

    // 濃密彎曲上睫毛線
    ctx.strokeStyle = "#221512";
    ctx.lineWidth = isGirl ? 6.5 : 5.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.ellipse(ex, ey - 2, rx + 3, ry + 1, 0, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();

    // 女生微翹眼尾睫毛
    if (isGirl) {
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(ex + side * (rx + 1), ey - 10);
      ctx.lineTo(ex + side * (rx + 10), ey - 15);
      ctx.stroke();
    }

    // 眉毛（藏於瀏海邊緣下，表情柔和）
    ctx.strokeStyle = isGirl ? "#4a332a" : "#252936";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(ex - 16, ey - ry - 14);
    ctx.quadraticCurveTo(ex, ey - ry - 20, ex + 16, ey - ry - 14);
    ctx.stroke();
  });

  // 可愛小巧鼻影點
  ctx.fillStyle = "rgba(194, 120, 88, 0.55)";
  ctx.beginPath();
  ctx.arc(cx, cy + 32, 3, 0, Math.PI * 2);
  ctx.fill();

  // 親切開朗微笑嘴弧
  ctx.strokeStyle = "#b4533c";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(cx, cy + 42, 17, Math.PI * 0.16, Math.PI * 0.84);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/* ============================================================================
   保良局校徽與 PLK 運動服字樣胸章貼圖
   ============================================================================ */
function createCrestTexture(mode = "crest") {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, 128, 128);

  if (mode === "plk") {
    ctx.font = "900 44px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fde047";
    ctx.strokeStyle = "#1e3a8a";
    ctx.lineWidth = 5;
    ctx.strokeText("PLK", 64, 64);
    ctx.fillText("PLK", 64, 64);
  } else {
    // 盾形保良局紅金藍校徽
    ctx.beginPath();
    ctx.moveTo(64, 10);
    ctx.lineTo(110, 26);
    ctx.lineTo(110, 68);
    ctx.quadraticCurveTo(110, 104, 64, 118);
    ctx.quadraticCurveTo(18, 104, 18, 68);
    ctx.lineTo(18, 26);
    ctx.closePath();
    ctx.fillStyle = "#b91c1c";
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#fbbf24";
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(64, 22);
    ctx.lineTo(96, 34);
    ctx.lineTo(96, 66);
    ctx.quadraticCurveTo(96, 92, 64, 104);
    ctx.quadraticCurveTo(32, 92, 32, 66);
    ctx.lineTo(32, 34);
    ctx.closePath();
    ctx.fillStyle = "#1e3a5f";
    ctx.fill();

    ctx.fillStyle = "#fde68a";
    ctx.font = "900 42px 'Microsoft JhengHei', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("賜", 64, 65);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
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
      texturesLoaded: true,
      usingCustomGlb: false
    };

    // 旋轉與慶祝動畫參數
    this.targetRotY = this.compact ? 0.14 : 0.22;
    this.currentRotY = this.targetRotY;
    this.celebrateTimer = 0;
    this.celebrateDuration = 0.85;
    this.celebrateKind = "correct";
    this.clock = new THREE.Clock();

    // 貼圖快取與教師 .glb 預覽快取
    this.faceTextures = {};
    this.crestTextures = {};
    this.customModels = { boy: null, girl: null };

    // 場景元件參考
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.rootTurntable = null;
    this.characterGroup = null;
    this.customModelSlot = null;
    this.headGroup = null;
    this.hairSlot = null;
    this.outfitBodySlot = null;
    this.leftArmPivot = null;
    this.rightArmPivot = null;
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

      const camZ = this.compact ? 4.05 : 4.65;
      const camY = this.compact ? 1.24 : 1.38;
      this.camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 30);
      this.camera.position.set(0, camY, camZ);
      this.camera.lookAt(0, 0.98, 0);

      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "low-power",
        preserveDrawingBuffer: true
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(width, height, false);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;

      const canvas = this.renderer.domElement;
      canvas.className = "avatar3d-canvas";
      canvas.setAttribute("aria-label", "360 度全立體 Q 版保良局校服勇者，可左右滑動旋轉");
      this.mountEl.innerHTML = "";
      this.mountEl.appendChild(canvas);

      canvas.addEventListener("webglcontextlost", ev => {
        ev.preventDefault();
        this._activateFallback("webgl_context_lost");
      });

      this.faceTextures.boy = createAnimeFaceTexture("boy");
      this.faceTextures.girl = createAnimeFaceTexture("girl");
      this.crestTextures.crest = createCrestTexture("crest");
      this.crestTextures.plk = createCrestTexture("plk");

      this._setupLights();
      this._buildStage();
      this._buildCharacterRig();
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
    const hemi = new THREE.HemisphereLight(0xf8fafc, 0xfde68a, 1.38);
    hemi.position.set(0, 6, 0);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.25);
    key.position.set(2.8, 4.6, 3.8);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xe0f2fe, 0.62);
    fill.position.set(-3.2, 2.4, 2.4);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0x38bdf8, 0.72);
    rim.position.set(0, 2.8, -3.6);
    this.scene.add(rim);

    this.lights = { hemi, key, fill, rim };
  }

  _buildStage() {
    this.rootTurntable = new THREE.Group();
    this.scene.add(this.rootTurntable);

    // 仙山青玉蓮花底座（頂面 y = 0）
    const baseMat = makeMat(0xecfeff, { roughness: 0.52 });
    const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.14, 1.24, 0.12, 44), baseMat);
    baseMesh.position.y = -0.06;
    this.rootTurntable.add(baseMesh);

    const ringMat = makeMat(0xf59e0b, { roughness: 0.28, metalness: 0.5, emissive: 0xf59e0b, emissiveIntensity: 0.2 });
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(1.14, 0.028, 12, 48), ringMat);
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.position.y = 0.008;
    this.rootTurntable.add(ringMesh);

    // 8 片立體玉瓣圍繞底座
    const petalMat = makeMat(0xfde68a, { roughness: 0.35, metalness: 0.35, emissive: 0xf59e0b, emissiveIntensity: 0.12 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 5), petalMat);
      petal.rotation.z = Math.PI / 2;
      petal.rotation.y = -a;
      petal.position.set(Math.cos(a) * 1.2, -0.02, Math.sin(a) * 1.2);
      this.rootTurntable.add(petal);
    }

    const innerRingMat = makeMat(0x38bdf8, { transparent: true, opacity: 0.36, emissive: 0x38bdf8, emissiveIntensity: 0.38 });
    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.014, 8, 44), innerRingMat);
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.y = 0.01;
    this.rootTurntable.add(innerRing);

    // 人物腳底柔和陰影圓盤
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.42, 28),
      makeMat(0x64748b, { transparent: true, opacity: 0.22, roughness: 1 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0.06, 0.012, 0);
    this.rootTurntable.add(shadow);

    this.stageParts = { baseMat, ringMat, innerRingMat };

    this.particleGroup = new THREE.Group();
    this.rootTurntable.add(this.particleGroup);
  }

  _buildCharacterRig() {
    this.characterGroup = new THREE.Group();
    this.characterGroup.position.set(this.compact ? 0 : 0.08, 0, 0);
    this.rootTurntable.add(this.characterGroup);

    // 教師後台自訂 .glb 預覽專用掛點
    this.customModelSlot = new THREE.Group();
    this.customModelSlot.visible = false;
    this.rootTurntable.add(this.customModelSlot);

    // --- 頭部羣組（中心 y = 1.50，球半徑 0.43，具備 360° 飽滿立體感）---
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 1.50, 0);
    this.characterGroup.add(this.headGroup);

    this.headMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.faceTextures.boy,
      roughness: 0.68,
      metalness: 0.02
    });
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.43, 36, 28), this.headMat);
    // 讓 UV u = 0.50（五官中心）精準朝向 +Z 正面
    headMesh.rotation.y = -Math.PI / 2;
    headMesh.scale.set(1.03, 0.98, 0.98);
    this.headGroup.add(headMesh);

    // 兩側立體圓潤小耳朵
    const skinMat = makeMat(0xffe5cf, { roughness: 0.68 });
    [-1, 1].forEach(side => {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.072, 16, 14), skinMat);
      ear.scale.set(0.75, 1.08, 0.85);
      ear.position.set(side * 0.425, -0.03, -0.01);
      this.headGroup.add(ear);
    });

    // 動態立體髮型掛點（依男女角色完整塑形）
    this.hairSlot = new THREE.Group();
    this.headGroup.add(this.hairSlot);

    // --- 軀幹、雙腿與真實校服動態掛點 ---
    this.outfitBodySlot = new THREE.Group();
    this.characterGroup.add(this.outfitBodySlot);

    // --- 左右臂樞紐（自然向外微張 A-Pose，右手向外前舉實握神兵零貼身）---
    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.position.set(-0.29, 0.99, 0);
    this.leftArmPivot.rotation.set(0, 0, -0.32);
    this.characterGroup.add(this.leftArmPivot);

    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.position.set(0.29, 0.99, 0);
    this.rightArmPivot.rotation.set(this.compact ? 0 : -0.36, 0, this.compact ? 0.32 : 0.42);
    this.characterGroup.add(this.rightArmPivot);

    // 右手武器實握掛點（置於掌心外側並向外優雅展開，360° 零穿模）
    this.rightHandSlot = new THREE.Group();
    this.rightHandSlot.position.set(0.03, -0.35, 0.06);
    this.rightHandSlot.rotation.set(0.18, 0, -0.55);
    this.rightArmPivot.add(this.rightHandSlot);

    // --- 左側腳邊 3D 進化神獸掛點 ---
    this.petSlot = new THREE.Group();
    this.petSlot.position.set(-0.78, 0, 0.20);
    this.petSlot.visible = !this.compact;
    this.rootTurntable.add(this.petSlot);
  }

  /* ==========================================================================
     1. 360° 全立體日系動漫髮型（男同學微翹短髮＋呆毛 / 女同學柔順波波頭＋金髮夾）
     ========================================================================== */
  _rebuildHair(gender) {
    disposeGroup(this.hairSlot);
    const isGirl = gender === "girl";
    this.headMat.map = isGirl ? this.faceTextures.girl : this.faceTextures.boy;
    this.headMat.needsUpdate = true;

    const hairColor = isGirl ? 0x48352e : 0x282d3d;
    const hairMat = makeMat(hairColor, { roughness: 0.56, metalness: 0.08 });
    const hairHighlightMat = makeMat(isGirl ? 0x6b4e43 : 0x3b4259, { roughness: 0.45 });

    // 頂部立體髮罩（圓潤貼合頭頂，90° 側面流暢自然）
    const topCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.456, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.47),
      hairMat
    );
    topCap.position.set(0, 0.025, -0.015);
    topCap.rotation.x = -0.14;
    this.hairSlot.add(topCap);

    // 頭頂絲滑天使光環髮絲亮澤帶
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.026, 8, 32), hairHighlightMat);
    haloRing.rotation.x = Math.PI / 2 - 0.16;
    haloRing.position.set(0, 0.30, -0.02);
    this.hairSlot.add(haloRing);

    if (isGirl) {
      // 女同學：飽滿立體齊肩波波頭（90° 側面與 180° 背面呈優雅內彎包覆弧線）
      const backBob = new THREE.Mesh(
        new THREE.CylinderGeometry(0.445, 0.485, 0.54, 28, 1, false, Math.PI * 0.34, Math.PI * 1.32),
        hairMat
      );
      backBob.position.set(0, -0.14, -0.05);
      this.hairSlot.add(backBob);

      // 後腦飽滿立體層次束（側面看超立體！）
      const backSphere = new THREE.Mesh(new THREE.SphereGeometry(0.455, 24, 20), hairMat);
      backSphere.scale.set(1.02, 1.04, 0.96);
      backSphere.position.set(0, -0.02, -0.10);
      this.hairSlot.add(backSphere);

      for (let i = -3; i <= 3; i++) {
        const angle = i * 0.34;
        const lock = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.34, 8, 12), hairMat);
        lock.position.set(Math.sin(angle) * 0.39, -0.17, -Math.cos(angle) * 0.38 - 0.04);
        lock.rotation.x = 0.12;
        this.hairSlot.add(lock);
      }

      // 兩側包臉長鬢髮（從 90° 側面與正面皆柔和修飾臉頰）
      [-1, 1].forEach(side => {
        const cheekLock = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.34, 8, 12), hairMat);
        cheekLock.position.set(side * 0.39, -0.11, 0.17);
        cheekLock.rotation.z = -side * 0.08;
        cheekLock.rotation.x = -0.06;
        this.hairSlot.add(cheekLock);
      });

      // 貼合額頭曲面的柔順圓弧空氣瀏海（90° 側面零凸出）
      const bangs = [
        { x: -0.24, y: 0.21, z: 0.33, ry: -0.52, rx: -0.36, sx: 0.11, sy: 0.14 },
        { x: -0.09, y: 0.24, z: 0.37, ry: -0.18, rx: -0.42, sx: 0.11, sy: 0.14 },
        { x: 0.08,  y: 0.24, z: 0.37, ry: 0.18,  rx: -0.42, sx: 0.11, sy: 0.14 },
        { x: 0.23,  y: 0.21, z: 0.33, ry: 0.52,  rx: -0.36, sx: 0.11, sy: 0.14 }
      ];
      for (const b of bangs) {
        const strand = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 12), hairMat);
        strand.scale.set(b.sx, b.sy, 0.048);
        strand.position.set(b.x, b.y, b.z);
        strand.rotation.set(b.rx, b.ry, 0);
        this.hairSlot.add(strand);
      }

      // 女同學專屬標誌：左側金色小髮夾（正面、左 90° 側面與背面皆清晰可見）
      const clipMat = makeMat(0xfbbf24, { roughness: 0.25, metalness: 0.65, emissive: 0xd97706, emissiveIntensity: 0.2 });
      const clipBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.11, 6, 10), clipMat);
      clipBar.position.set(0.36, 0.18, 0.25);
      clipBar.rotation.set(0.2, 0.65, 1.32);
      this.hairSlot.add(clipBar);
    } else {
      // 男同學：蓬鬆立體清爽日系短髮＋俏皮頭頂呆毛
      const backCrown = new THREE.Mesh(new THREE.SphereGeometry(0.448, 26, 20), hairMat);
      backCrown.scale.set(1.02, 1.0, 0.98);
      backCrown.position.set(0, 0.0, -0.11);
      this.hairSlot.add(backCrown);

      // 後腦立體分層短髮束（90° 側面與 180° 背面超有層次！）
      for (let i = -3; i <= 3; i++) {
        const angle = i * 0.38;
        const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 10), hairMat);
        tuft.position.set(Math.sin(angle) * 0.37, -0.18, -Math.cos(angle) * 0.37 - 0.06);
        tuft.rotation.x = Math.PI + 0.28;
        tuft.rotation.z = angle * 0.18;
        this.hairSlot.add(tuft);
      }

      // 兩側清爽耳前短髮簇
      [-1, 1].forEach(side => {
        const sideTuft = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.24, 10), hairMat);
        sideTuft.position.set(side * 0.40, -0.02, 0.14);
        sideTuft.rotation.z = Math.PI - side * 0.24;
        this.hairSlot.add(sideTuft);
      });

      // 男生貼合額頭曲面的分層立體瀏海（90° 側面圓潤自然不凸出）
      const boyBangs = [
        { x: -0.26, y: 0.20, z: 0.31, ry: -0.58, rx: -0.34, sx: 0.11, sy: 0.15 },
        { x: -0.11, y: 0.24, z: 0.37, ry: -0.22, rx: -0.42, sx: 0.12, sy: 0.15 },
        { x: 0.06,  y: 0.24, z: 0.37, ry: 0.16,  rx: -0.42, sx: 0.12, sy: 0.15 },
        { x: 0.23,  y: 0.21, z: 0.32, ry: 0.54,  rx: -0.34, sx: 0.11, sy: 0.15 }
      ];
      for (const b of boyBangs) {
        const strand = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 12), hairMat);
        strand.scale.set(b.sx, b.sy, 0.052);
        strand.position.set(b.x, b.y, b.z);
        strand.rotation.set(b.rx, b.ry, 0);
        this.hairSlot.add(strand);
      }

      // 標誌性頭頂可愛立體呆毛（Ahoge）
      const ahoge = new THREE.Mesh(new THREE.TorusGeometry(0.10, 0.026, 8, 16, Math.PI * 0.85), hairMat);
      ahoge.position.set(0.02, 0.49, 0.02);
      ahoge.rotation.set(0.25, 0.4, 0.35);
      this.hairSlot.add(ahoge);
    }
  }

  _clearArmVisuals(pivot, preserveChild = null) {
    for (let i = pivot.children.length - 1; i >= 0; i--) {
      const child = pivot.children[i];
      if (child === preserveChild) continue;
      pivot.remove(child);
      child.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
          else obj.material.dispose();
        }
      });
    }
  }

  /* ==========================================================================
     2. 360° 真實立體 8 套保良局王賜豪（田心谷）小學校服建模
     ========================================================================== */
  _rebuildUniform(gender, outfitId) {
    disposeGroup(this.outfitBodySlot);
    this._clearArmVisuals(this.leftArmPivot);
    this._clearArmVisuals(this.rightArmPivot, this.rightHandSlot);

    const isGirl = gender === "girl";
    const key = UNIFORM_TEXTURE_KEYS[outfitId] || "summer";

    const skinMat = makeMat(0xffe5cf, { roughness: 0.66 });
    const whiteMat = makeMat(0xffffff, { roughness: 0.58 });
    const paleBlueMat = makeMat(0xe2eefa, { roughness: 0.58 });
    const navyMat = makeMat(0x22345a, { roughness: 0.62 });
    const darkNavyMat = makeMat(0x1b2848, { roughness: 0.64 });
    const crimsonMat = makeMat(0xc81e3a, { roughness: 0.5 });
    const peBlueMat = makeMat(0x1d63c8, { roughness: 0.55 });
    const peYellowMat = makeMat(0xfacc15, { roughness: 0.52 });
    const peBlackMat = makeMat(0x1f2633, { roughness: 0.65 });
    const shoeBlackMat = makeMat(0x222630, { roughness: 0.36, metalness: 0.12 });
    const sneakerWhiteMat = makeMat(0xf8fafc, { roughness: 0.48 });
    const soleGreyMat = makeMat(0xcbd5e1, { roughness: 0.65 });
    const goldMat = makeMat(0xfbbf24, { roughness: 0.3, metalness: 0.55 });

    // --- A. 頸部與圓潤立體軀幹基礎 ---
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.098, 0.14, 16), skinMat);
    neck.position.set(0, 1.09, 0);
    this.outfitBodySlot.add(neck);

    const isLongTrousers = !isGirl && (key === "winter" || key === "sweater");
    const isPe = key === "pe";
    const isLongSleeve = key === "winter" || key === "sweater";

    // --- B. 雙腿、襪子與立體鞋子（0°–360° 全圓潤立體）---
    [-1, 1].forEach(side => {
      const lx = side * 0.125;

      // 立體鞋子（運動白波鞋 vs 學院黑皮鞋／女同學瑪麗珍鞋帶）
      const shoeMat = isPe ? sneakerWhiteMat : shoeBlackMat;
      const shoeBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.11, 8, 14), shoeMat);
      shoeBody.rotation.x = Math.PI / 2;
      shoeBody.scale.set(1.05, 0.85, 1.0);
      shoeBody.position.set(lx, 0.068, 0.035);
      this.outfitBodySlot.add(shoeBody);

      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.028, 0.22), isPe ? soleGreyMat : shoeBlackMat);
      sole.position.set(lx, 0.016, 0.032);
      this.outfitBodySlot.add(sole);

      if (isGirl && !isPe) {
        const strap = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.012, 8, 16, Math.PI), shoeBlackMat);
        strap.position.set(lx, 0.085, 0.03);
        this.outfitBodySlot.add(strap);
      }

      if (isLongTrousers) {
        // 男生冬季深藍立體長褲（從腰部直落覆蓋至鞋面）
        const legPants = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.084, 0.44, 18), navyMat);
        legPants.position.set(lx, 0.30, 0);
        this.outfitBodySlot.add(legPants);
      } else {
        // 白襪＋光滑小腿
        const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.07, 0.16, 16), whiteMat);
        sock.position.set(lx, 0.17, 0);
        this.outfitBodySlot.add(sock);

        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.072, 0.24, 16), skinMat);
        leg.position.set(lx, 0.35, 0);
        this.outfitBodySlot.add(leg);
      }
    });

    // --- C. 下身剪裁（3D 立體百褶裙 / 夏季 A 字紅邊裙 / 運動條紋短褲 / 校服短褲長褲）---
    if (isPe) {
      // PLK 黑底藍邊運動短褲（男女同款）
      const hipBox = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.16, 24), peBlackMat);
      hipBox.position.set(0, 0.50, 0);
      this.outfitBodySlot.add(hipBox);

      [-1, 1].forEach(side => {
        const shortLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.20, 18), peBlackMat);
        shortLeg.position.set(side * 0.125, 0.40, 0);
        this.outfitBodySlot.add(shortLeg);

        const blueStripe = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.21, 0.055), peBlueMat);
        blueStripe.position.set(side * 0.24, 0.42, 0);
        this.outfitBodySlot.add(blueStripe);
      });
    } else if (isGirl) {
      if (key === "summer") {
        // 女生夏季校服：深藍 A 字裙＋經典暗紅滾邊
        const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.33, 0.30, 28), navyMat);
        skirt.position.set(0, 0.46, 0);
        this.outfitBodySlot.add(skirt);

        const redTrim = new THREE.Mesh(new THREE.TorusGeometry(0.326, 0.014, 8, 32), crimsonMat);
        redTrim.rotation.x = Math.PI / 2;
        redTrim.position.set(0, 0.32, 0);
        this.outfitBodySlot.add(redTrim);
      } else {
        // 女生冬季校服／冷衫背心：14 褶立體深藍百褶裙（360° 都有真實褶皺起伏！）
        const skirtCore = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 0.32, 28), navyMat);
        skirtCore.position.set(0, 0.45, 0);
        this.outfitBodySlot.add(skirtCore);

        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          const pleat = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.31, 0.055), i % 2 === 0 ? navyMat : darkNavyMat);
          pleat.position.set(Math.sin(a) * 0.27, 0.45, Math.cos(a) * 0.27);
          pleat.rotation.y = a;
          pleat.rotation.x = -0.22;
          this.outfitBodySlot.add(pleat);
        }
      }
    } else {
      // 男生校服褲（夏季短褲／冬季長褲腰臀銜接）
      const hipMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.25, 0.16, 24), navyMat);
      hipMesh.position.set(0, 0.50, 0);
      this.outfitBodySlot.add(hipMesh);

      if (!isLongTrousers) {
        [-1, 1].forEach(side => {
          const shortLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.115, 0.19, 18), navyMat);
          shortLeg.position.set(side * 0.125, 0.40, 0);
          this.outfitBodySlot.add(shortLeg);
        });
      }
    }

    // --- D. 上身立體校服軀幹（360° 飽滿胸背厚度）---
    let torsoMat = whiteMat;
    if (isPe) torsoMat = peBlueMat;
    else if (key === "winter") torsoMat = paleBlueMat;
    else if (key === "sweater") torsoMat = darkNavyMat;

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.255, 0.52, 28), torsoMat);
    torso.scale.set(1.04, 1, 0.88);
    torso.position.set(0, 0.81, 0);
    this.outfitBodySlot.add(torso);

    // 圓潤肩線過渡（讓 90° 側面肩膀飽滿自然）
    const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.225, 22, 16), torsoMat);
    shoulderCap.scale.set(1.18, 0.55, 0.90);
    shoulderCap.position.set(0, 1.02, 0);
    this.outfitBodySlot.add(shoulderCap);

    // 上衣專屬立體細節（領口、校呔／蝴蝶結、V 領冷衫滾邊、PLK 胸章）
    if (isPe) {
      // 黃色圓領滾邊
      const peCollar = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.024, 10, 24), peYellowMat);
      peCollar.rotation.x = Math.PI / 2;
      peCollar.position.set(0, 1.06, 0.01);
      this.outfitBodySlot.add(peCollar);

      // 左胸金色 PLK 標誌
      const plkBadge = new THREE.Mesh(
        new THREE.PlaneGeometry(0.14, 0.14),
        new THREE.MeshBasicMaterial({ map: this.crestTextures.plk, transparent: true })
      );
      plkBadge.position.set(0.10, 0.91, 0.215);
      plkBadge.rotation.y = 0.22;
      this.outfitBodySlot.add(plkBadge);
    } else {
      const shirtCollarMat = key === "summer" ? whiteMat : paleBlueMat;

      // 立體翻領
      const collarRing = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.028, 10, 24), shirtCollarMat);
      collarRing.rotation.x = Math.PI / 2;
      collarRing.position.set(0, 1.06, 0.01);
      this.outfitBodySlot.add(collarRing);

      // 冬季冷衫（男生開胸外套 / 女生針織背心）：V 領內襯＋紅白間條飾邊
      if (key === "sweater") {
        const innerV = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.22, 4), paleBlueMat);
        innerV.rotation.z = Math.PI;
        innerV.rotation.y = Math.PI / 4;
        innerV.scale.set(1, 1, 0.35);
        innerV.position.set(0, 0.96, 0.195);
        this.outfitBodySlot.add(innerV);

        // V 領紅白經典滾邊
        [-1, 1].forEach(side => {
          const trimWhite = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.22, 0.022), whiteMat);
          trimWhite.position.set(side * 0.065, 0.96, 0.21);
          trimWhite.rotation.z = side * 0.42;
          this.outfitBodySlot.add(trimWhite);

          const trimRed = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.21, 0.026), crimsonMat);
          trimRed.position.set(side * 0.075, 0.96, 0.212);
          trimRed.rotation.z = side * 0.42;
          this.outfitBodySlot.add(trimRed);
        });

        // 男生開胸冷衫：中央門襟＋金鈕扣
        if (!isGirl) {
          const placket = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.30, 0.022), whiteMat);
          placket.position.set(0, 0.72, 0.225);
          this.outfitBodySlot.add(placket);
          for (let i = 0; i < 3; i++) {
            const btn = new THREE.Mesh(new THREE.SphereGeometry(0.017, 10, 10), goldMat);
            btn.position.set(0, 0.81 - i * 0.085, 0.24);
            this.outfitBodySlot.add(btn);
          }
        }
      }

      // 校呔或女同學冬季蝴蝶結
      if (isGirl && key === "winter") {
        // 立體蝴蝶結（雙翼＋中結＋兩條垂帶）
        const knot = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), crimsonMat);
        knot.position.set(0, 0.99, 0.225);
        this.outfitBodySlot.add(knot);
        [-1, 1].forEach(side => {
          const wing = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.09, 6), navyMat);
          wing.rotation.z = side * Math.PI / 2;
          wing.scale.set(1, 1, 0.5);
          wing.position.set(side * 0.055, 0.99, 0.222);
          this.outfitBodySlot.add(wing);

          const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.10, 0.015), navyMat);
          ribbon.position.set(side * 0.028, 0.92, 0.222);
          ribbon.rotation.z = side * 0.22;
          this.outfitBodySlot.add(ribbon);
        });
      } else {
        // 經典紅藍間條校呔
        const tieKnot = new THREE.Mesh(new THREE.OctahedronGeometry(0.036, 0), navyMat);
        tieKnot.position.set(0, 1.00, 0.225);
        this.outfitBodySlot.add(tieKnot);

        const tieLen = key === "sweater" ? 0.14 : 0.22;
        const tieBody = new THREE.Mesh(new THREE.BoxGeometry(0.048, tieLen, 0.018), navyMat);
        tieBody.position.set(0, 0.98 - tieLen / 2, 0.226);
        this.outfitBodySlot.add(tieBody);

        const tieStripe = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.02), crimsonMat);
        tieStripe.position.set(0, 0.90, 0.228);
        tieStripe.rotation.z = 0.35;
        this.outfitBodySlot.add(tieStripe);
      }

      // 左胸保良局盾形校徽（精確浮貼於前胸）
      const crestBadge = new THREE.Mesh(
        new THREE.PlaneGeometry(0.105, 0.105),
        new THREE.MeshBasicMaterial({ map: this.crestTextures.crest, transparent: true })
      );
      crestBadge.position.set(0.11, 0.89, 0.225);
      crestBadge.rotation.y = 0.28;
      this.outfitBodySlot.add(crestBadge);
    }

    // --- E. 立體左右手臂與袖子（短袖露手臂 / 長袖包覆至手腕 / PLK 黃色插肩袖）---
    let sleeveMat = whiteMat;
    if (isPe) sleeveMat = peYellowMat;
    else if (key === "winter") sleeveMat = paleBlueMat;
    else if (key === "sweater") sleeveMat = isGirl ? paleBlueMat : darkNavyMat;

    [this.leftArmPivot, this.rightArmPivot].forEach(pivot => {
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.088, 16, 14), sleeveMat);
      pivot.add(shoulder);

      if (isLongSleeve) {
        const longSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.064, 0.30, 16), sleeveMat);
        longSleeve.position.y = -0.16;
        pivot.add(longSleeve);

        const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.014, 8, 16), key === "sweater" && !isGirl ? whiteMat : sleeveMat);
        cuff.rotation.x = Math.PI / 2;
        cuff.position.y = -0.30;
        pivot.add(cuff);
      } else {
        const shortSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.084, 0.14, 16), sleeveMat);
        shortSleeve.position.y = -0.075;
        pivot.add(shortSleeve);

        const bareArm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.054, 0.20, 14), skinMat);
        bareArm.position.y = -0.22;
        pivot.add(bareArm);
      }

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 12), skinMat);
      hand.position.y = -0.34;
      pivot.add(hand);
    });
  }

  /* ==========================================================================
     3. 右手實握 3D 文房神兵（4 款獨立 3D 模型）
     ========================================================================== */
  _rebuildWeapon(weaponId) {
    disposeGroup(this.rightHandSlot);
    if (this.compact) return;
    const id = weaponId || "wp_basic";

    if (id === "wp_jade_brush") {
      const jadeMat = makeMat(0x10b981, { roughness: 0.25, metalness: 0.18, emissive: 0x047857, emissiveIntensity: 0.28 });
      const goldMat = makeMat(0xfbbf24, { roughness: 0.28, metalness: 0.6 });
      const tipMat = makeMat(0xecfeff, { emissive: 0x38bdf8, emissiveIntensity: 0.42 });

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.76, 14), jadeMat);
      shaft.position.y = 0.18;
      this.rightHandSlot.add(shaft);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.066, 0.015, 10, 20), goldMat);
      ring.position.y = 0.52;
      this.rightHandSlot.add(ring);

      const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.034, 0.08, 14), goldMat);
      ferrule.position.y = 0.57;
      this.rightHandSlot.add(ferrule);

      const bristles = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 14), tipMat);
      bristles.position.y = 0.72;
      this.rightHandSlot.add(bristles);
    } else if (id === "wp_star_pen") {
      const bodyMat = makeMat(0x1d4ed8, { roughness: 0.24, metalness: 0.45 });
      const goldMat = makeMat(0xf59e0b, { roughness: 0.22, metalness: 0.72, emissive: 0xd97706, emissiveIntensity: 0.25 });

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.034, 0.66, 16), bodyMat);
      barrel.position.y = 0.16;
      this.rightHandSlot.add(barrel);

      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.055, 16), goldMat);
      band.position.y = 0.44;
      this.rightHandSlot.add(band);

      const nib = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.22, 6), goldMat);
      nib.position.y = 0.59;
      this.rightHandSlot.add(nib);

      const starFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.072, 0), goldMat);
      starFinial.position.y = -0.22;
      this.rightHandSlot.add(starFinial);
    } else if (id === "wp_dragon_ruler") {
      const woodMat = makeMat(0x92400e, { roughness: 0.42, metalness: 0.15 });
      const goldMat = makeMat(0xfbbf24, { roughness: 0.24, metalness: 0.65, emissive: 0xf59e0b, emissiveIntensity: 0.25 });
      const gemMat = makeMat(0xef4444, { emissive: 0xdc2626, emissiveIntensity: 0.48 });

      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.90, 0.032), woodMat);
      blade.position.y = 0.26;
      this.rightHandSlot.add(blade);

      for (let i = 0; i < 6; i++) {
        const tick = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.015, 0.038), goldMat);
        tick.position.set(0.024, -0.06 + i * 0.132, 0);
        this.rightHandSlot.add(tick);
      }

      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.05, 0.055), goldMat);
      guard.position.y = -0.18;
      this.rightHandSlot.add(guard);

      const dragonOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), gemMat);
      dragonOrb.position.y = 0.75;
      this.rightHandSlot.add(dragonOrb);
    } else {
      const woodMat = makeMat(0xb45309, { roughness: 0.62 });
      const brassMat = makeMat(0xd97706, { roughness: 0.35, metalness: 0.45 });
      const tipMat = makeMat(0x1e293b, { roughness: 0.7 });

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.026, 0.64, 12), woodMat);
      shaft.position.y = 0.14;
      this.rightHandSlot.add(shaft);

      const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.03, 0.065, 12), brassMat);
      ferrule.position.y = 0.48;
      this.rightHandSlot.add(ferrule);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.15, 12), tipMat);
      tip.position.y = 0.59;
      this.rightHandSlot.add(tip);
    }
  }

  /* ==========================================================================
     4. 左側腳邊 3D 進化神獸（書靈小龍／星墨小狐 Lv.1–Lv.5）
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
     教師後台自訂 .glb / .vrm 預覽載入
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
      model.scale.setScalar(1.75 / maxDim);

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
      this.characterGroup.visible = false;
      this.state.usingCustomGlb = true;
    } else {
      this.customModelSlot.visible = false;
      this.characterGroup.visible = true;
      this.state.usingCustomGlb = false;
    }
  }

  /* ==========================================================================
     V2 公開 API
     ========================================================================== */
  syncFromState(partial = {}) {
    const nextGender = this.fixedGender || (partial.gender !== undefined ? (partial.gender === "girl" ? "girl" : "boy") : this.state.gender);
    const nextOutfit = partial.outfitId !== undefined ? (partial.outfitId || "outfit_summer_uniform") : this.state.outfitId;
    const nextWeapon = partial.weaponId !== undefined ? (partial.weaponId || "wp_basic") : this.state.weaponId;
    const nextPet = partial.petId !== undefined ? (partial.petId || null) : this.state.petId;
    const nextStage = partial.petStage !== undefined ? Math.max(1, Number(partial.petStage) || 1) : this.state.petStage;
    const nextTheme = partial.theme !== undefined ? (partial.theme || "celestial") : this.state.theme;

    const urls = resolveAvatarUrls(nextGender, nextOutfit);
    this.state = {
      ...this.state,
      gender: nextGender,
      outfitId: nextOutfit,
      weaponId: nextWeapon,
      petId: nextPet,
      petStage: nextStage,
      theme: nextTheme,
      frontTextureUrl: urls.front,
      backTextureUrl: urls.back,
      texturesLoaded: true
    };
    this._syncFallbackImage();

    if (!this.isWebGL) return;

    this._refreshCustomModelVisibility();
    this._rebuildHair(nextGender);
    this._rebuildUniform(nextGender, nextOutfit);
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
    if (this.stageParts.innerRingMat) {
      this.stageParts.innerRingMat.color.setHex(cfg.rim);
      this.stageParts.innerRingMat.emissive.setHex(cfg.rim);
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
    this.targetRotY = this.compact ? 0.14 : 0.22;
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
    Object.values(this.faceTextures).forEach(t => t?.dispose?.());
    Object.values(this.crestTextures).forEach(t => t?.dispose?.());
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
      volumetric3D: true,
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

    const breath = Math.sin(elapsed * 2.5) * 0.018;
    let jumpY = 0;
    let armWave = 0;
    let celebrateSpin = 0;

    if (this.celebrateTimer > 0) {
      this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);
      const progress = 1 - this.celebrateTimer / this.celebrateDuration;
      const height = this.celebrateKind === "levelup" ? 0.36 : 0.24;
      jumpY = Math.sin(progress * Math.PI) * height;
      armWave = Math.sin(progress * Math.PI * 2) * 0.48;
      if (this.celebrateKind === "levelup") {
        celebrateSpin = progress * Math.PI * 2;
      }
    }

    this.rootTurntable.rotation.y = this.currentRotY + celebrateSpin;
    this.characterGroup.position.y = jumpY;
    this.headGroup.position.y = 1.50 + breath;
    this.headGroup.rotation.z = Math.sin(elapsed * 1.4) * 0.032;

    const baseLeftZ = -0.32;
    const baseRightZ = this.compact ? 0.32 : 0.42;
    this.leftArmPivot.rotation.z = baseLeftZ - Math.sin(elapsed * 2.5) * 0.035 - Math.max(0, armWave);
    this.rightArmPivot.rotation.z = baseRightZ + Math.sin(elapsed * 2.5) * 0.035 + Math.max(0, armWave * 0.8);

    if (this.customModelSlot.visible) {
      this.customModelSlot.position.y = jumpY;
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
