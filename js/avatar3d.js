/**
 * 賜豪文學院 — Three.js Q 版風格化（Stylized Chibi / Low-Poly）3D 全身角色與即時換裝引擎
 * 特性：
 * - 100% 輕量程式幾何建模（Procedural Geometry），零大型外部模型，iPad Safari 秒速載入不發熱
 * - 支援 360° 觸控水平旋轉，搭配 touch-action: pan-y 避免與頁面上下捲動衝突
 * - 即時換裝掛點：學院服飾（身體＋披風＋頭飾）、右手文具神兵、腳邊進化神獸，嚴格間距防穿模
 * - 內建 WebGL 降級保護：若裝置不支援 WebGL 或 Context 遺失，自動平滑退回 2D 原圖展示
 */

import * as THREE from "../vendor/three.module.min.js";

const OUTFIT_PALETTES = {
  outfit_uniform: {
    jacket: 0x1e3a5f,
    shirt: 0xfffdf7,
    accent: 0xe11d48,
    shorts: 0x334155,
    sleeve: 0x1e3a5f,
    shoes: 0x451a03,
    trim: 0xfbbf24,
    style: "uniform"
  },
  outfit_sakura_cape: {
    jacket: 0xf472b6,
    shirt: 0xfff1f5,
    accent: 0xfbbf24,
    shorts: 0x9d174d,
    sleeve: 0xf9a8d4,
    shoes: 0x831843,
    trim: 0xfde68a,
    style: "sakura_cape"
  },
  outfit_scholar_robe: {
    jacket: 0x312e81,
    shirt: 0xeef2ff,
    accent: 0xf59e0b,
    shorts: 0x1e1b4b,
    sleeve: 0x3730a3,
    shoes: 0x1e293b,
    trim: 0xfcd34d,
    style: "scholar_robe"
  },
  outfit_jade_hanfu: {
    jacket: 0x0d9488,
    shirt: 0xecfeff,
    accent: 0xf59e0b,
    shorts: 0x115e59,
    sleeve: 0x14b8a6,
    shoes: 0x134e4a,
    trim: 0x99f6e4,
    style: "jade_hanfu"
  },
  outfit_festival_gala: {
    jacket: 0x4c1d95,
    shirt: 0xfef3c7,
    accent: 0xfbbf24,
    shorts: 0x2e1065,
    sleeve: 0x5b21b6,
    shoes: 0x1e1b4b,
    trim: 0xfde047,
    style: "festival_gala"
  }
};

const THEME_LIGHTS = {
  sakura: { hemiSky: 0xfff5f8, hemiGround: 0xfbcfe8, rim: 0xf472b6, stage: 0xfff1f5, ring: 0xf59e0b },
  jade: { hemiSky: 0xf0fdfa, hemiGround: 0x99f6e4, rim: 0x14b8a6, stage: 0xecfeff, ring: 0x0ea5e9 },
  starlight: { hemiSky: 0xeef2ff, hemiGround: 0xc7d2fe, rim: 0x818cf8, stage: 0xf5f3ff, ring: 0xfbbf24 }
};

function makeMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.52,
    metalness: opts.metalness ?? 0.08,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: Boolean(opts.transparent),
    opacity: opts.opacity ?? 1,
    side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide
  });
}

function disposeGroup(group) {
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
  constructor({ mountEl, fallbackEl, onFallback }) {
    this.mountEl = mountEl;
    this.fallbackEl = fallbackEl;
    this.onFallback = onFallback;

    this.isWebGL = false;
    this.disposed = false;
    this.rafId = 0;

    this.state = {
      outfitId: "outfit_uniform",
      weaponId: "wp_basic",
      petId: null,
      petStage: 1,
      theme: "sakura"
    };

    // 互動旋轉與慶祝動畫參數
    this.targetRotY = 0.18;
    this.currentRotY = 0.18;
    this.autoSpinPausedUntil = 0;
    this.celebrateTimer = 0;
    this.celebrateDuration = 0.85;
    this.celebrateKind = "correct";
    this.clock = new THREE.Clock();

    // 場景元件參考
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.rootTurntable = null;
    this.characterGroup = null;
    this.headGroup = null;
    this.leftArmPivot = null;
    this.rightArmPivot = null;
    this.outfitBodySlot = null;
    this.hatSlot = null;
    this.capeSlot = null;
    this.rightHandSlot = null;
    this.petSlot = null;
    this.particleGroup = null;
    this.particles = [];
    this.lights = {};
    this.stageParts = {};
    this.resizeObserver = null;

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

  _activateFallback(reason) {
    this.isWebGL = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.mountEl) {
      this.mountEl.style.display = "none";
    }
    if (this.fallbackEl) {
      this.fallbackEl.style.display = "flex";
    }
    if (typeof this.onFallback === "function") {
      this.onFallback(reason);
    }
  }

  _init() {
    if (!this.mountEl || !this._canUseWebGL()) {
      this._activateFallback("webgl_unavailable");
      return;
    }

    try {
      const width = Math.max(220, this.mountEl.clientWidth || 260);
      const height = Math.max(220, this.mountEl.clientHeight || 260);

      this.scene = new THREE.Scene();

      this.camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 30);
      this.camera.position.set(0, 1.48, 4.92);
      this.camera.lookAt(0, 1.04, 0);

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
      canvas.setAttribute("aria-label", "3D Q 版勇者形象，可左右滑動 360 度旋轉");
      this.mountEl.innerHTML = "";
      this.mountEl.appendChild(canvas);

      canvas.addEventListener("webglcontextlost", ev => {
        ev.preventDefault();
        this._activateFallback("webgl_context_lost");
      });

      this._setupLights();
      this._buildStage();
      this._buildBaseCharacter();
      this._bindPointerRotation(canvas);
      this._bindResize();

      this.isWebGL = true;
      if (this.fallbackEl) this.fallbackEl.style.display = "none";
      this.mountEl.style.display = "block";

      // 套用初始外觀
      this.updateAppearance(this.state);
      this._animate();
    } catch (err) {
      this._activateFallback(String(err));
    }
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xfff5f8, 0xfbcfe8, 1.25);
    hemi.position.set(0, 6, 0);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.25);
    key.position.set(2.6, 4.4, 3.6);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0xe0f2fe, 0.55);
    fill.position.set(-3.0, 2.2, 2.2);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0xf472b6, 0.65);
    rim.position.set(0, 2.6, -3.4);
    this.scene.add(rim);

    this.lights = { hemi, key, fill, rim };
  }

  _buildStage() {
    this.rootTurntable = new THREE.Group();
    this.scene.add(this.rootTurntable);

    // 圓形學院底座（頂面精確對齊 y = 0）
    const baseMat = makeMat(0xfff1f5, { roughness: 0.65 });
    const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.2, 0.12, 40), baseMat);
    baseMesh.position.y = -0.06;
    this.rootTurntable.add(baseMesh);

    const ringMat = makeMat(0xf59e0b, { roughness: 0.3, metalness: 0.45, emissive: 0xf59e0b, emissiveIntensity: 0.16 });
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.026, 12, 48), ringMat);
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.position.y = 0.006;
    this.rootTurntable.add(ringMesh);

    // 柔和落地陰影圓盤
    const shadowMat = makeMat(0x94a3b8, { transparent: true, opacity: 0.24, roughness: 1 });
    const heroShadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 28), shadowMat);
    heroShadow.rotation.x = -Math.PI / 2;
    heroShadow.position.set(0.08, 0.008, 0);
    this.rootTurntable.add(heroShadow);

    this.stageParts = { baseMat, ringMat };

    // 慶祝星光粒子羣組
    this.particleGroup = new THREE.Group();
    this.rootTurntable.add(this.particleGroup);
  }

  _buildBaseCharacter() {
    this.characterGroup = new THREE.Group();
    // 略微偏右 0.10，為左側神獸留出均衡舞台構圖
    this.characterGroup.position.set(0.10, 0, 0);
    this.rootTurntable.add(this.characterGroup);

    // --- 頭部羣組（中心 y = 1.54，半徑 0.42，底 1.12，頂 1.96）---
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 1.54, 0);
    this.characterGroup.add(this.headGroup);

    const skinMat = makeMat(0xffe4c9, { roughness: 0.62 });
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.42, 32, 24), skinMat);
    this.headGroup.add(headMesh);

    // 耳朵（精確貼合兩側）
    const earGeo = new THREE.SphereGeometry(0.075, 14, 12);
    const leftEar = new THREE.Mesh(earGeo, skinMat);
    leftEar.position.set(-0.40, -0.02, -0.01);
    const rightEar = new THREE.Mesh(earGeo, skinMat);
    rightEar.position.set(0.40, -0.02, -0.01);
    this.headGroup.add(leftEar, rightEar);

    // 可愛動漫雙眼＋高光
    const eyeDarkMat = makeMat(0x1e1b2e, { roughness: 0.2, metalness: 0.1 });
    const eyeShineMat = makeMat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.45 });
    const blushMat = makeMat(0xfda4af, { transparent: true, opacity: 0.58, roughness: 0.8 });

    [-1, 1].forEach(side => {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 14), eyeDarkMat);
      eye.scale.set(0.95, 1.18, 0.55);
      eye.position.set(side * 0.155, -0.02, 0.375);
      this.headGroup.add(eye);

      const shine = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), eyeShineMat);
      shine.position.set(side * 0.155 + 0.022, 0.015, 0.415);
      this.headGroup.add(shine);

      const blush = new THREE.Mesh(new THREE.CircleGeometry(0.055, 16), blushMat);
      blush.position.set(side * 0.245, -0.105, 0.345);
      blush.rotation.y = side * 0.48;
      this.headGroup.add(blush);
    });

    // 微笑嘴弧
    const mouthMat = makeMat(0xc2410c, { roughness: 0.5 });
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.013, 8, 18, Math.PI), mouthMat);
    mouth.rotation.z = Math.PI;
    mouth.position.set(0, -0.125, 0.388);
    this.headGroup.add(mouth);

    // 立體日系短髮造型（前額止於眉上，完整露出大眼與微笑；預留 y = 0.45 以上給 hatSlot）
    const hairMat = makeMat(0x3b261d, { roughness: 0.58 });
    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.448, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.44),
      hairMat
    );
    hairCap.position.set(0, 0.03, -0.02);
    hairCap.rotation.x = -0.26;
    this.headGroup.add(hairCap);

    // 後腦蓬鬆髮量（嚴格置於後腦 z = -0.11，不穿過前臉）
    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.415, 22, 18), hairMat);
    hairBack.position.set(0, -0.02, -0.11);
    this.headGroup.add(hairBack);

    // 前額瀏海束（輕盈點綴額頭，完整露出明亮雙眼）
    const bangOffsets = [
      { x: -0.24, y: 0.21, z: 0.35, rz: 0.36, sx: 0.078, sy: 0.14 },
      { x: -0.09, y: 0.25, z: 0.38, rz: 0.14, sx: 0.082, sy: 0.13 },
      { x: 0.09, y: 0.25, z: 0.38, rz: -0.14, sx: 0.082, sy: 0.13 },
      { x: 0.24, y: 0.21, z: 0.35, rz: -0.36, sx: 0.078, sy: 0.14 }
    ];
    for (const b of bangOffsets) {
      const bang = new THREE.Mesh(new THREE.ConeGeometry(b.sx, b.sy, 10), hairMat);
      bang.rotation.z = Math.PI + b.rz;
      bang.rotation.x = 0.22;
      bang.position.set(b.x, b.y, b.z);
      this.headGroup.add(bang);
    }

    // 側鬢角
    [-1, 1].forEach(side => {
      const sideLock = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.20, 6, 10), hairMat);
      sideLock.position.set(side * 0.38, -0.05, 0.14);
      sideLock.rotation.z = side * 0.14;
      this.headGroup.add(sideLock);
    });

    // 頭飾掛點（位於髮頂 y = 0.45 處，局部座標系）
    this.hatSlot = new THREE.Group();
    this.hatSlot.position.set(0, 0.45, 0);
    this.headGroup.add(this.hatSlot);

    // --- 身體與服飾動態掛點（含雙腿、軀幹、領結）---
    this.outfitBodySlot = new THREE.Group();
    this.characterGroup.add(this.outfitBodySlot);

    // --- 背後披風掛點（嚴格置於 z = -0.27 後方，杜絕穿模）---
    this.capeSlot = new THREE.Group();
    this.capeSlot.position.set(0, 1.08, -0.26);
    this.characterGroup.add(this.capeSlot);

    // --- 左右臂與右手武器掛點 ---
    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.position.set(-0.34, 1.02, 0);
    this.leftArmPivot.rotation.z = 0.24;
    this.characterGroup.add(this.leftArmPivot);

    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.position.set(0.34, 1.02, 0);
    this.rightArmPivot.rotation.z = -0.34;
    this.rightArmPivot.rotation.x = -0.30;
    this.characterGroup.add(this.rightArmPivot);

    this.rightHandSlot = new THREE.Group();
    this.rightHandSlot.position.set(0, -0.36, 0.06);
    this.rightHandSlot.rotation.set(0.32, 0, -0.22);
    this.rightArmPivot.add(this.rightHandSlot);

    // --- 腳邊伴隨神獸掛點（置於角色左前方 x = -0.74, z = 0.22，預留充裕安全間距）---
    this.petSlot = new THREE.Group();
    this.petSlot.position.set(-0.74, 0, 0.22);
    this.rootTurntable.add(this.petSlot);
  }

  /* ==========================================================================
     換裝構建 1：學院服飾（軀幹、雙臂袖子、下身、披風、頭飾）
     ========================================================================== */
  _rebuildOutfit(outfitId) {
    const pal = OUTFIT_PALETTES[outfitId] || OUTFIT_PALETTES.outfit_uniform;
    disposeGroup(this.outfitBodySlot);
    disposeGroup(this.hatSlot);
    disposeGroup(this.capeSlot);

    // 清除左右臂舊袖子但保留 rightHandSlot
    this._clearArmVisuals(this.leftArmPivot);
    this._clearArmVisuals(this.rightArmPivot, this.rightHandSlot);

    const skinMat = makeMat(0xffe4c9, { roughness: 0.62 });
    const jacketMat = makeMat(pal.jacket, { roughness: 0.55 });
    const shirtMat = makeMat(pal.shirt, { roughness: 0.6 });
    const accentMat = makeMat(pal.accent, { roughness: 0.42, metalness: 0.15 });
    const shortsMat = makeMat(pal.shorts, { roughness: 0.62 });
    const sleeveMat = makeMat(pal.sleeve, { roughness: 0.55 });
    const shoeMat = makeMat(pal.shoes, { roughness: 0.45 });
    const trimMat = makeMat(pal.trim, { roughness: 0.32, metalness: 0.48 });

    // 1. 雙腿與學院皮鞋（y = 0..0.48）
    [-1, 1].forEach(side => {
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.11, 0.23), shoeMat);
      shoe.position.set(side * 0.14, 0.055, 0.03);
      this.outfitBodySlot.add(shoe);

      const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.14, 14), shirtMat);
      sock.position.set(side * 0.14, 0.17, 0);
      this.outfitBodySlot.add(sock);

      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.072, 0.26, 14), skinMat);
      leg.position.set(side * 0.14, 0.34, 0);
      this.outfitBodySlot.add(leg);
    });

    // 2. 下身（長袍款式 vs 學院短褲）
    const isLongRobe = pal.style === "scholar_robe" || pal.style === "jade_hanfu";
    if (isLongRobe) {
      const robeSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.38, 0.52, 24), jacketMat);
      robeSkirt.position.set(0, 0.42, 0);
      this.outfitBodySlot.add(robeSkirt);

      const hemTrim = new THREE.Mesh(new THREE.TorusGeometry(0.375, 0.022, 10, 32), trimMat);
      hemTrim.rotation.x = Math.PI / 2;
      hemTrim.position.set(0, 0.18, 0);
      this.outfitBodySlot.add(hemTrim);
    } else {
      const shorts = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.24, 22), shortsMat);
      shorts.position.set(0, 0.50, 0);
      this.outfitBodySlot.add(shorts);
    }

    // 3. 軀幹主體（y = 0.56..1.12）
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.58, 24), jacketMat);
    torso.position.set(0, 0.85, 0);
    this.outfitBodySlot.add(torso);

    // 頸部銜接
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.12, 14), skinMat);
    neck.position.set(0, 1.15, 0);
    this.outfitBodySlot.add(neck);

    // 襯衫領口與蝴蝶領結／金扣（精確貼合前胸表面，零穿模）
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.036, 10, 22), shirtMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.11, 0.02);
    this.outfitBodySlot.add(collar);

    const chestV = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 4), shirtMat);
    chestV.rotation.z = Math.PI;
    chestV.rotation.y = Math.PI / 4;
    chestV.scale.set(1, 1, 0.35);
    chestV.position.set(0, 1.01, 0.225);
    this.outfitBodySlot.add(chestV);

    const tieKnot = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), accentMat);
    tieKnot.position.set(0, 1.04, 0.255);
    this.outfitBodySlot.add(tieKnot);

    const tieTail = new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.16, 4), accentMat);
    tieTail.rotation.y = Math.PI / 4;
    tieTail.scale.set(1, 1, 0.35);
    tieTail.position.set(0, 0.94, 0.262);
    this.outfitBodySlot.add(tieTail);

    // 學院金鈕扣
    for (let i = 0; i < 2; i++) {
      const btn = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), trimMat);
      btn.position.set(0, 0.78 - i * 0.10, 0.268 + i * 0.01);
      this.outfitBodySlot.add(btn);
    }

    // 4. 左右手臂袖子與圓潤小手
    [this.leftArmPivot, this.rightArmPivot].forEach(pivot => {
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.092, 14, 12), sleeveMat);
      pivot.add(shoulder);

      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.072, 0.28, 14), sleeveMat);
      sleeve.position.y = -0.15;
      pivot.add(sleeve);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.074, 0.015, 8, 16), trimMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -0.28;
      pivot.add(cuff);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.068, 14, 12), skinMat);
      hand.position.y = -0.34;
      pivot.add(hand);
    });

    // 5. 各服飾專屬 3D 配件（披風／學士帽／玉帶／星冠）
    if (pal.style === "sakura_cape") {
      this._buildFlowingCape(0xf472b6, 0xfde68a);
      // 左鬢可愛櫻花髮飾
      const flowerCenter = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), trimMat);
      flowerCenter.position.set(-0.34, 0.24, 0.22);
      this.hatSlot.add(flowerCenter);
      const petalMat = makeMat(0xfbcfe8, { roughness: 0.4, emissive: 0xf472b6, emissiveIntensity: 0.15 });
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2;
        const p = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 10), petalMat);
        p.scale.set(1, 1, 0.45);
        p.position.set(-0.34 + Math.cos(angle) * 0.055, 0.24 + Math.sin(angle) * 0.055, 0.23);
        this.hatSlot.add(p);
      }
    } else if (pal.style === "scholar_robe") {
      // 學士金色披肩領帶
      [-1, 1].forEach(side => {
        const stole = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.42, 0.025), trimMat);
        stole.position.set(side * 0.125, 0.90, 0.265);
        stole.rotation.z = side * 0.12;
        this.outfitBodySlot.add(stole);
      });
      // 四方學士帽＋垂墜金流蘇（精確置於 hatSlot y >= 0）
      const capBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.30, 0.12, 22), jacketMat);
      capBase.position.set(0, 0.04, 0);
      this.hatSlot.add(capBase);

      const board = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.04, 0.66), jacketMat);
      board.position.set(0, 0.12, 0);
      board.rotation.y = Math.PI / 4;
      this.hatSlot.add(board);

      const button = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), trimMat);
      button.position.set(0, 0.15, 0);
      this.hatSlot.add(button);

      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 8), trimMat);
      cord.position.set(0.32, -0.02, 0.05);
      this.hatSlot.add(cord);

      const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.11, 10), trimMat);
      tassel.position.set(0.32, -0.20, 0.05);
      this.hatSlot.add(tassel);
    } else if (pal.style === "jade_hanfu") {
      // 雲紋金腰帶與翠玉腰佩
      const sash = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.036, 10, 28), trimMat);
      sash.rotation.x = Math.PI / 2;
      sash.position.set(0, 0.72, 0);
      this.outfitBodySlot.add(sash);

      const jadeMat = makeMat(0x10b981, { roughness: 0.22, metalness: 0.18, emissive: 0x059669, emissiveIntensity: 0.25 });
      const pendant = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), jadeMat);
      pendant.position.set(-0.24, 0.56, 0.19);
      this.outfitBodySlot.add(pendant);

      // 頭頂玉冠小髮髻
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 14), makeMat(0x3b261d));
      bun.position.set(0, 0.08, -0.02);
      this.hatSlot.add(bun);

      const crown = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.024, 10, 20), trimMat);
      crown.rotation.x = Math.PI / 2;
      crown.position.set(0, 0.06, -0.02);
      this.hatSlot.add(crown);

      const hairpin = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.44, 8), jadeMat);
      hairpin.rotation.z = Math.PI / 2;
      hairpin.position.set(0, 0.09, -0.02);
      this.hatSlot.add(hairpin);
    } else if (pal.style === "festival_gala") {
      this._buildFlowingCape(0x3b0764, 0xfde047);
      // 雙肩金色禮服肩章
      [-1, 1].forEach(side => {
        const ep = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.16), trimMat);
        ep.position.set(side * 0.28, 1.11, 0);
        ep.rotation.z = -side * 0.22;
        this.outfitBodySlot.add(ep);
      });
      // 皇家星耀金冠
      const crownRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.032, 10, 24), trimMat);
      crownRing.rotation.x = Math.PI / 2;
      crownRing.position.set(0, 0.05, 0);
      this.hatSlot.add(crownRing);

      const gemMat = makeMat(0x38bdf8, { emissive: 0x0284c7, emissiveIntensity: 0.45, roughness: 0.15 });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.048, 0.14, 4), trimMat);
        spike.position.set(Math.cos(a) * 0.21, 0.13, Math.sin(a) * 0.21);
        this.hatSlot.add(spike);
      }
      const frontGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), gemMat);
      frontGem.position.set(0, 0.11, 0.24);
      this.hatSlot.add(frontGem);
    }
  }

  _buildFlowingCape(mainColor, trimColor) {
    const capeMat = makeMat(mainColor, { roughness: 0.55, doubleSided: true });
    const trimMat = makeMat(trimColor, { roughness: 0.35, metalness: 0.45 });

    // 外展半圓錐披風，向後微傾 0.22 rad，完全避開軀幹與雙腿
    const cape = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.46, 0.78, 18, 1, true, Math.PI * 0.62, Math.PI * 0.76),
      capeMat
    );
    cape.position.set(0, -0.38, 0.12);
    cape.rotation.x = 0.22;
    this.capeSlot.add(cape);

    const clasp = new THREE.Mesh(new THREE.SphereGeometry(0.046, 12, 12), trimMat);
    clasp.position.set(0, -0.02, 0.51);
    this.capeSlot.add(clasp);
  }

  _clearArmVisuals(pivot, preserveChild = null) {
    for (let i = pivot.children.length - 1; i >= 0; i--) {
      const child = pivot.children[i];
      if (child === preserveChild) continue;
      pivot.remove(child);
      child.traverse(obj => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
    }
  }

  /* ==========================================================================
     換裝構建 2：右手文具神兵（rightHandSlot）
     ========================================================================== */
  _rebuildWeapon(weaponId) {
    disposeGroup(this.rightHandSlot);
    const id = weaponId || "wp_basic";

    if (id === "wp_jade_brush") {
      // 青玉文心筆
      const jadeMat = makeMat(0x10b981, { roughness: 0.25, metalness: 0.18, emissive: 0x047857, emissiveIntensity: 0.25 });
      const goldMat = makeMat(0xfbbf24, { roughness: 0.28, metalness: 0.6 });
      const tipMat = makeMat(0xecfeff, { emissive: 0x38bdf8, emissiveIntensity: 0.35 });

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.03, 0.78, 14), jadeMat);
      shaft.position.y = 0.18;
      this.rightHandSlot.add(shaft);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.016, 10, 20), goldMat);
      ring.position.y = 0.54;
      this.rightHandSlot.add(ring);

      const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.038, 0.08, 14), goldMat);
      ferrule.position.y = 0.58;
      this.rightHandSlot.add(ferrule);

      const bristles = new THREE.Mesh(new THREE.ConeGeometry(0.054, 0.24, 14), tipMat);
      bristles.position.y = 0.74;
      this.rightHandSlot.add(bristles);
    } else if (id === "wp_star_pen") {
      // 星輝金鋼筆
      const bodyMat = makeMat(0x1d4ed8, { roughness: 0.24, metalness: 0.45 });
      const goldMat = makeMat(0xf59e0b, { roughness: 0.22, metalness: 0.72, emissive: 0xd97706, emissiveIntensity: 0.2 });

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.036, 0.68, 16), bodyMat);
      barrel.position.y = 0.16;
      this.rightHandSlot.add(barrel);

      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.06, 16), goldMat);
      band.position.y = 0.46;
      this.rightHandSlot.add(band);

      const nib = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.24, 6), goldMat);
      nib.position.y = 0.62;
      this.rightHandSlot.add(nib);

      const starFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), goldMat);
      starFinial.position.y = -0.22;
      this.rightHandSlot.add(starFinial);
    } else if (id === "wp_dragon_ruler") {
      // 金龍神木尺
      const woodMat = makeMat(0x92400e, { roughness: 0.42, metalness: 0.15 });
      const goldMat = makeMat(0xfbbf24, { roughness: 0.24, metalness: 0.65, emissive: 0xf59e0b, emissiveIntensity: 0.22 });
      const gemMat = makeMat(0xef4444, { emissive: 0xdc2626, emissiveIntensity: 0.45 });

      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.96, 0.032), woodMat);
      blade.position.y = 0.28;
      this.rightHandSlot.add(blade);

      // 金色刻度鑲邊
      for (let i = 0; i < 6; i++) {
        const tick = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.016, 0.038), goldMat);
        tick.position.set(0.025, -0.05 + i * 0.14, 0);
        this.rightHandSlot.add(tick);
      }

      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.055, 0.06), goldMat);
      guard.position.y = -0.18;
      this.rightHandSlot.add(guard);

      const dragonOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.072, 0), gemMat);
      dragonOrb.position.y = 0.80;
      this.rightHandSlot.add(dragonOrb);
    } else {
      // 預設：木製練習筆
      const woodMat = makeMat(0xb45309, { roughness: 0.62 });
      const brassMat = makeMat(0xd97706, { roughness: 0.35, metalness: 0.45 });
      const tipMat = makeMat(0x1e293b, { roughness: 0.7 });

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.028, 0.68, 12), woodMat);
      shaft.position.y = 0.14;
      this.rightHandSlot.add(shaft);

      const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.07, 12), brassMat);
      ferrule.position.y = 0.50;
      this.rightHandSlot.add(ferrule);

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.16, 12), tipMat);
      tip.position.y = 0.61;
      this.rightHandSlot.add(tip);
    }
  }

  /* ==========================================================================
     換裝構建 3：腳邊 Q 版 3D 神獸（支援 Lv.1 / Lv.3 / Lv.5 進化外觀）
     ========================================================================== */
  _rebuildPet(petId, petStage = 1) {
    disposeGroup(this.petSlot);
    if (!petId) return;

    const stage = Math.max(1, Number(petStage) || 1);

    // 神獸腳下柔和光影盤
    const shadowColor = stage >= 3 ? 0xfbbf24 : stage === 2 ? 0x38bdf8 : 0x94a3b8;
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.28, 22),
      makeMat(shadowColor, { transparent: true, opacity: stage >= 2 ? 0.35 : 0.22, emissive: shadowColor, emissiveIntensity: stage >= 2 ? 0.3 : 0 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.01;
    this.petSlot.add(shadow);

    const petBodyGroup = new THREE.Group();
    petBodyGroup.name = "petAnimatedBody";
    this.petSlot.add(petBodyGroup);

    const eyeMat = makeMat(0x0f172a, { roughness: 0.15 });
    const shineMat = makeMat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.5 });

    if (petId === "pet_dragon") {
      // 書靈小龍 → 靈墨青龍（Lv.3）→ 文昌聖龍（Lv.5）
      const bodyColor = stage >= 3 ? 0x10b981 : stage === 2 ? 0x14b8a6 : 0x22c55e;
      const bodyMat = makeMat(bodyColor, { roughness: 0.42 });
      const bellyMat = makeMat(0xfef3c7, { roughness: 0.6 });
      const hornMat = makeMat(stage >= 3 ? 0xfde047 : 0xf59e0b, {
        roughness: 0.25,
        metalness: 0.55,
        emissive: stage >= 2 ? 0xf59e0b : 0x000000,
        emissiveIntensity: stage >= 3 ? 0.35 : 0.15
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

      // 雙眼與金角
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

        // 小翅膀
        const wing = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.22, 4), stage >= 3 ? hornMat : bodyMat);
        wing.scale.set(0.35, 1, 1);
        wing.position.set(side * 0.22, 0.30, -0.06);
        wing.rotation.z = -side * 0.85;
        petBodyGroup.add(wing);
      });

      // 翹尾巴
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.26, 10), bodyMat);
      tail.position.set(0, 0.18, -0.22);
      tail.rotation.x = -1.1;
      petBodyGroup.add(tail);

      // Lv.5 覺醒期：文昌聖光環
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
      // 星墨小狐 → 月華靈狐（Lv.3）→ 星穹天狐（Lv.5）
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

      // 大狐耳與雙眼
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

      // 隨進化展開 1 尾 / 3 尾 / 5 尾星辰狐尾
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
     外部公開 API：換裝、主題燈光、慶祝跳躍、視角重置
     ========================================================================== */
  updateAppearance({ outfitId, weaponId, petId, petStage, theme }) {
    const nextOutfit = outfitId || "outfit_uniform";
    const nextWeapon = weaponId || "wp_basic";
    const nextPet = petId || null;
    const nextStage = Math.max(1, Number(petStage) || 1);
    const nextTheme = theme || this.state.theme || "sakura";

    this.state = {
      outfitId: nextOutfit,
      weaponId: nextWeapon,
      petId: nextPet,
      petStage: nextStage,
      theme: nextTheme
    };

    if (!this.isWebGL) return;

    this._rebuildOutfit(nextOutfit);
    this._rebuildWeapon(nextWeapon);
    this._rebuildPet(nextPet, nextStage);
    this.setTheme(nextTheme);
  }

  setTheme(themeName) {
    this.state.theme = themeName || "sakura";
    if (!this.isWebGL) return;
    const cfg = THEME_LIGHTS[this.state.theme] || THEME_LIGHTS.sakura;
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
  }

  celebrate(kind = "correct") {
    if (!this.isWebGL) return;
    this.celebrateKind = kind;
    this.celebrateDuration = kind === "levelup" ? 1.05 : 0.78;
    this.celebrateTimer = this.celebrateDuration;
    this._spawnStarParticles(kind === "levelup" ? 12 : 7);
  }

  resetView() {
    this.targetRotY = 0.18;
  }

  rotateBy(deltaRad) {
    this.targetRotY += deltaRad;
    this.autoSpinPausedUntil = performance.now() + 2500;
  }

  getState() {
    let meshCount = 0;
    if (this.scene) {
      this.scene.traverse(obj => {
        if (obj.isMesh) meshCount++;
      });
    }
    return {
      isWebGL: this.isWebGL,
      ...this.state,
      rotationY: Number(this.currentRotY.toFixed(3)),
      celebrating: this.celebrateTimer > 0,
      meshCount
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
      const radius = 0.25 + Math.random() * 0.45;
      mesh.position.set(Math.cos(angle) * radius, 0.7 + Math.random() * 0.7, Math.sin(angle) * radius);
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

  /* ==========================================================================
     iPad 觸控 360° 旋轉（與頁面上下捲動和平共存）
     ========================================================================== */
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
      this.autoSpinPausedUntil = performance.now() + 4000;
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
            // 略過不支援 capture 的瀏覽器
          }
        } else {
          // 垂直滑動交還給瀏覽器順暢捲動頁面
          dragging = false;
          return;
        }
      }
      if (lockedHorizontal) {
        const deltaX = e.clientX - lastX;
        lastX = e.clientX;
        this.targetRotY += deltaX * 0.015;
        this.autoSpinPausedUntil = performance.now() + 3500;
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
    const updateSize = () => {
      if (!this.isWebGL || !this.mountEl || !this.renderer || !this.camera) return;
      const w = this.mountEl.clientWidth;
      const h = this.mountEl.clientHeight;
      if (w < 40 || h < 40) return;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
    };

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(updateSize);
      this.resizeObserver.observe(this.mountEl);
    }
    window.addEventListener("resize", updateSize);
  }

  _animate() {
    if (this.disposed || !this.isWebGL) return;
    this.rafId = requestAnimationFrame(() => this._animate());

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    // 絲滑旋轉阻尼（慶祝升級時以額外完整 360° 旋轉疊加，結束後必回正面朝向鏡頭）
    this.currentRotY += (this.targetRotY - this.currentRotY) * Math.min(1, dt * 11);

    // 待機呼吸微動
    const breath = Math.sin(elapsed * 2.5) * 0.022;
    let jumpY = 0;
    let armWave = 0;
    let celebrateSpin = 0;

    if (this.celebrateTimer > 0) {
      this.celebrateTimer = Math.max(0, this.celebrateTimer - dt);
      const progress = 1 - this.celebrateTimer / this.celebrateDuration;
      const height = this.celebrateKind === "levelup" ? 0.36 : 0.26;
      jumpY = Math.sin(progress * Math.PI) * height;
      armWave = Math.sin(progress * Math.PI * 2) * 0.52;
      if (this.celebrateKind === "levelup") {
        celebrateSpin = progress * Math.PI * 2;
      }
    }

    this.rootTurntable.rotation.y = this.currentRotY + celebrateSpin;

    this.characterGroup.position.y = jumpY;
    this.headGroup.position.y = 1.54 + breath;
    this.headGroup.rotation.z = Math.sin(elapsed * 1.4) * 0.035;
    this.leftArmPivot.rotation.z = 0.24 + Math.sin(elapsed * 2.5) * 0.04 + Math.max(0, armWave);
    this.rightArmPivot.rotation.z = -0.34 - Math.sin(elapsed * 2.5) * 0.04 - Math.max(0, armWave * 0.8);

    // 神獸跟隨輕輕彈跳
    const petBody = this.petSlot.getObjectByName("petAnimatedBody");
    if (petBody) {
      const hop = Math.abs(Math.sin(elapsed * 3.2)) * 0.09 + jumpY * 0.85;
      petBody.position.y = hop;
      petBody.rotation.y = Math.sin(elapsed * 1.8) * 0.14;
    }

    // 更新星光粒子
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
