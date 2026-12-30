// Project Zero 3.0 — anime demonstration film: VEYR (procedural anime character) in a rainy neon-noir street.
// Same deterministic __seek(t) contract as the other runtimes. Film id: "anime_veyr_demo".
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeSkyTexture, makeGlowTexture } from './textures.js';
import { CharacterBuilder } from '../anime/character/builder.js';
import { VEYR_DEF } from '../anime/character/presets/veyr.js';
import { setAnimeKeyLight } from '../anime/toon.js';
import { createCaptions } from './captions.js';
import { CLIP_SPEEDS } from '../anime/character/animation.js';

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function facadeTex(seed, cols, rows, coolChance) {
  const W = 192, H = 384;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  g.fillStyle = '#0b0f18'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 50; i++) { g.fillStyle = `rgba(${18 + rnd() * 18},${24 + rnd() * 22},${38 + rnd() * 26},0.25)`; g.fillRect(rnd() * W, rnd() * H, 3 + rnd() * 20, 2 + rnd() * 6); }
  const cw = W / cols, ch = H / rows;
  for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
    const x = col * cw + cw * 0.22, y = r * ch + ch * 0.2, ww = cw * 0.56, wh = ch * 0.58;
    if (rnd() < 0.46) {
      const cool = rnd() < coolChance;
      const base = cool ? [176, 205, 255] : [255, 214, 140];
      const dim = 0.55 + rnd() * 0.45;
      g.fillStyle = `rgb(${base[0] * dim},${base[1] * dim},${base[2] * dim})`;
      g.fillRect(x, y, ww, wh);
      if (rnd() < 0.35) { g.fillStyle = 'rgba(10,12,20,0.5)'; g.fillRect(x, y, ww, wh * (0.3 + rnd() * 0.4)); }
      g.fillStyle = 'rgba(10,12,20,0.7)'; g.fillRect(x + ww * 0.48, y, ww * 0.05, wh); g.fillRect(x, y + wh * 0.48, ww, wh * 0.05);
    } else { g.fillStyle = `rgb(${13 + rnd() * 8},${19 + rnd() * 9},${32 + rnd() * 14})`; g.fillRect(x, y, ww, wh); }
    g.strokeStyle = 'rgba(8,10,16,0.9)'; g.lineWidth = 2; g.strokeRect(x, y, ww, wh);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

function clockDialTex() {
  const S = 256;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2, R = S / 2 - 4;
  const gr = g.createRadialGradient(cx, cx, 8, cx, cx, R);
  gr.addColorStop(0, '#fff7e2'); gr.addColorStop(0.6, '#f3d59a'); gr.addColorStop(0.9, '#dcb271'); gr.addColorStop(1, '#a87c44');
  g.fillStyle = gr; g.beginPath(); g.arc(cx, cx, R, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(90,60,26,0.55)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cx, R * 0.86, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r0 = R * 0.86, r1 = R * (i % 3 === 0 ? 0.72 : 0.79);
    g.strokeStyle = '#2a1d10'; g.lineWidth = i % 3 === 0 ? 7 : 4;
    g.beginPath(); g.moveTo(cx + Math.sin(a) * r0, cx - Math.cos(a) * r0); g.lineTo(cx + Math.sin(a) * r1, cx - Math.cos(a) * r1); g.stroke();
  }
  const hand = (deg, len, wid, col) => {
    g.save(); g.translate(cx, cx); g.rotate((deg * Math.PI) / 180);
    g.fillStyle = col; g.fillRect(-wid / 2, -len, wid, len + 6); g.restore();
  };
  hand((11 + 59 / 60) / 12 * 360, R * 0.5, 11, '#1d150c');
  hand(59 / 60 * 360, R * 0.72, 8, '#1d150c');
  hand(318, R * 0.8, 4, '#d63a3a');
  g.fillStyle = '#1d150c'; g.beginPath(); g.arc(cx, cx, 11, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function createAnimeVeyrDemo({ episode, timeline, scene, camera, bloomPass, height = 1920 }) {
  const CUES = Object.assign({
    walkStart: 5.1, walkEnd: 8.25,
    revealAt: 8.5, eyesAt: 10.0, watchAt: 11.4, watchEnd: 13.8, lookupAt: 14.0, pushAt: 16.4,
    fadeOut: 19.1, endCardAt: 19.3, endCardText: 'VEYR', endCardSub: 'PROJECT ZERO 3.0 · CHARACTER DEMO',
  }, timeline.cues || {});
  const DUR = timeline.duration;
  const VE = { x: 0.35, z: 0.55 };
  const WALK0 = { x: 0.72, z: -3.15 };
  const WALK_SPEED = Math.hypot(VE.x - WALK0.x, VE.z - WALK0.z) / Math.max(0.1, CUES.walkEnd - CUES.walkStart);
  const TOWER = { x: 0, z: -44 };

  // ---------- DOM ----------
  const captionsEl = document.getElementById('captions');
  const captions = createCaptions(captionsEl, timeline.lines || [], { height });
  const tagEl = document.getElementById('tag');
  const fadeEl = document.getElementById('fade');
  const endEl = document.getElementById('endcard');
  const endBig = document.getElementById('endBig');
  const endSmall = document.getElementById('endSmall');
  if (episode.tag || timeline.tag) { tagEl.textContent = episode.tag || timeline.tag; tagEl.style.display = 'block'; }
  endBig.textContent = CUES.endCardText;
  endSmall.textContent = CUES.endCardSub;

  // ---------- scene basics ----------
  scene.background = makeSkyTexture([[0, '#03050c'], [0.45, '#081022'], [0.78, '#142246'], [1, '#26386a']]);
  scene.fog = new THREE.Fog('#0a1228', 16, 112);
  const glowTex = makeGlowTexture('#ffffff');
  const hemi = new THREE.HemisphereLight('#687fd0', '#0c1020', 0.5);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight('#a9bcff', 0.38);
  moon.position.set(8, 16, 10);
  scene.add(moon); scene.add(moon.target); moon.target.position.set(0, 3, -6);

  // ---------- static city ----------
  const st = new THREE.Group();
  scene.add(st);
  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); st.add(m); return m; };
  const wallA = new THREE.MeshLambertMaterial({ color: '#1e2538' });
  const wallB = new THREE.MeshLambertMaterial({ color: '#242c44' });
  const facA = facadeTex(11, 4, 7, 0.2), facB = facadeTex(29, 4, 7, 0.45);
  const facMats = [];
  const facadeMat = (tex, rx, ry, hdr) => {
    const t = tex.clone(); t.needsUpdate = true; t.repeat.set(rx, ry); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshBasicMaterial({ map: t, toneMapped: false }); m.color.setRGB(hdr[0], hdr[1], hdr[2]); facMats.push(m); return m;
  };
  const addFacade = (tex, x, y, z, w, h, ry, rx) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), facadeMat(tex, rx ?? 1.1, h / 7.5, [1.08, 1.06, 1.2]));
    m.position.set(x, y, z); m.rotation.y = ry; st.add(m);
  };
  // street canyon buildings (front faces at |x| = 3.75)
  const rowsL = [12, 8, 4, 0, -4, -8, -12, -16, -20, -24, -28, -34, -40];
  let k = 0;
  for (const z of rowsL) {
    const hL = 8 + ((k * 37) % 9) + (z < -20 ? 4 : 0), hR = 9 + ((k * 53 + 11) % 8) + (z < -20 ? 3 : 0);
    box(5.5, hL, 3.6, k % 2 ? wallA : wallB, -6.5, hL / 2, z);
    addFacade(k % 2 ? facB : facA, -3.73, hL / 2, z, 3.45, hL, Math.PI / 2);
    box(5.5, hR, 3.6, k % 2 ? wallB : wallA, 6.5, hR / 2, z);
    addFacade(k % 2 ? facA : facB, 3.73, hR / 2, z, 3.45, hR, -Math.PI / 2);
    k++;
  }
  // far towers behind the clock tower
  for (let i = 0; i < 9; i++) {
    const x = -24 + i * 6 + (i % 2) * 1.5, z = -52 - (i % 3) * 6, h = 24 + ((i * 29) % 16), w = 6.5;
    box(w, h, 6, i % 2 ? wallA : wallB, x, h / 2, z);
    addFacade(i % 2 ? facA : facB, x, h / 2, z + 3.05, w - 0.6, h - 0.8, 0, w / 9);
  }
  // plaza floor
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(40, 20), new THREE.MeshLambertMaterial({ color: '#2b334c' }));
  plaza.rotation.x = -Math.PI / 2; plaza.position.set(0, 0.02, -40); st.add(plaza);

  // clock tower (glowing 11:59 dial)
  const towerMat = new THREE.MeshLambertMaterial({ color: '#565d7c' });
  box(5.0, 15, 4.2, towerMat, 0, 7.5, -46);
  box(6.2, 5.8, 3.4, new THREE.MeshLambertMaterial({ color: '#666e90' }), 0, 18.2, -45.7);
  const dial = new THREE.Mesh(new THREE.CircleGeometry(2.15, 40), (() => { const m = new THREE.MeshBasicMaterial({ map: clockDialTex(), toneMapped: false }); m.color.setRGB(0.96, 0.86, 0.68); return m; })());
  dial.position.set(0, 18.2, -43.98); st.add(dial);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.34, 0.2, 8, 36), new THREE.MeshLambertMaterial({ color: '#7a6748', emissive: '#2a1f10', emissiveIntensity: 0.5 }));
  ring.position.set(0, 18.2, -43.95); st.add(ring);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(4.0, 6.5, 4), new THREE.MeshLambertMaterial({ color: '#262c42' }));
  spire.position.set(0, 24.3, -45.7); spire.rotation.y = Math.PI / 4; st.add(spire);

  // street lamps
  const lampPos = [[-3.15, 4.2], [3.15, -1.0], [-3.15, -6.5], [3.15, -12.5], [-3.15, -19], [3.15, -26]];
  const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.8, 0.52).multiplyScalar(2.7), toneMapped: false });
  const poleMat = new THREE.MeshLambertMaterial({ color: '#1d2236' });
  for (const [lx, lz] of lampPos) {
    box(0.14, 4.0, 0.14, poleMat, lx, 2.0, lz);
    box(0.7, 0.1, 0.1, poleMat, lx * 0.9, 4.0, lz);
    box(0.36, 0.28, 0.36, bulbMat, lx * 0.86, 3.92, lz);
    const sm = new THREE.SpriteMaterial({ map: glowTex, color: '#ffc47a', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const sp = new THREE.Sprite(sm); sp.position.set(lx * 0.86, 3.9, lz); sp.scale.setScalar(1.7); scene.add(sp);
  }
  const pl1 = new THREE.PointLight('#ffcf8f', 8, 11, 1.9); pl1.position.set(-3.1, 3.8, 4.0); scene.add(pl1);
  const pl2 = new THREE.PointLight('#ffcf8f', 8, 11, 1.9); pl2.position.set(3.1, 3.8, -1.2); scene.add(pl2);
  // dial glow light + sprite
  const clockLight = new THREE.PointLight('#ffe2ac', 26, 26, 1.7); clockLight.position.set(0, 17.5, -41.5); scene.add(clockLight);
  {
    const sm = new THREE.SpriteMaterial({ map: glowTex, color: '#ffd48a', transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const sp = new THREE.Sprite(sm); sp.position.set(0, 18.2, -43.4); sp.scale.setScalar(4.4); scene.add(sp);
  }
  // merge static city
  {
    st.updateMatrixWorld(true);
    const buckets = new Map();
    st.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      const key = `${m.uuid}|${o.castShadow ? 1 : 0}`;
      if (!buckets.has(key)) buckets.set(key, { mat: m, geos: [], meshes: [] });
      const b = buckets.get(key);
      b.geos.push((o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld));
      b.meshes.push(o);
    });
    for (const b of buckets.values()) {
      for (const o of b.meshes) o.parent.remove(o);
      const geo = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
      const mesh = new THREE.Mesh(geo, b.mat); mesh.castShadow = false; mesh.receiveShadow = false; st.add(mesh);
    }
  }

  // ---------- wet street (shader) ----------
  const wetU = {
    uTime: { value: 0 },
    uLamps: { value: new THREE.Vector4(lampPos[0][0], lampPos[0][1], lampPos[1][0], lampPos[1][1]) },
    uLamps2: { value: new THREE.Vector4(lampPos[2][0], lampPos[2][1], lampPos[3][0], lampPos[3][1]) },
    uLamps3: { value: new THREE.Vector4(lampPos[4][0], lampPos[4][1], lampPos[5][0], lampPos[5][1]) },
    uFogColor: { value: new THREE.Color('#0a1228') },
  };
  const wetMat = new THREE.ShaderMaterial({
    uniforms: wetU,
    vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec4 uLamps; uniform vec4 uLamps2; uniform vec4 uLamps3;
      uniform vec3 uFogColor;
      varying vec3 vW;
      float wave(vec2 p, float t){ return sin(p.x*1.9 + t*1.1)*0.5 + sin(p.y*2.6 - t*0.85 + p.x*0.7)*0.5 + sin((p.x+p.y)*3.4 + t*1.6)*0.3; }
      float fine(vec2 p, float t){ return sin(p.x*13.0 + sin(p.y*2.7 + t*1.2)*2.2 + t*2.2)*0.45 + sin(p.y*17.0 - t*2.7 + sin(p.x*2.3 + t*0.5)*1.8)*0.4 + sin((p.x*0.8 - p.y)*23.0 + t*3.4)*0.25; }
      float streak(vec2 p, vec2 lp, float t, float widK){
        float along = p.y - lp.y;
        if (along < -0.2) return 0.0;
        float wob = sin(p.y*2.4 + t*1.5 + lp.x)*0.09 + sin(p.y*5.3 - t*2.1)*0.035;
        float w = abs(p.x - lp.x + wob);
        return exp(-w*w*widK) * exp(-max(along,0.0)*0.14) * smoothstep(-0.2, 0.4, along + 0.2);
      }
      float rainHits(vec2 p, float t){
        vec2 g = p * 2.2;
        vec2 id = floor(g);
        vec2 f = fract(g) - 0.5;
        float h = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5453);
        float ph = fract(t * (0.9 + h*0.6) + h*7.0);
        vec2 c = (vec2(fract(h*13.7), fract(h*7.3)) - 0.5) * 0.5;
        float d = length(f - c);
        float ring = sin((d - ph*0.22) * 70.0) * smoothstep(0.06, 0.0, abs(d - ph*0.22)) * (1.0 - ph);
        return ring;
      }
      void main(){
        vec2 p = vW.xz;
        float t = uTime;
        float dcam = length(cameraPosition - vW);
        float w = wave(p, t);
        float f = fine(p, t) * (0.3 + 0.7 * smoothstep(34.0, 3.0, dcam));
        vec3 col = mix(vec3(0.010, 0.017, 0.038), vec3(0.028, 0.044, 0.085), 0.5 + 0.5 * w);
        // rain sparkling on the wet asphalt
        col += vec3(0.5, 0.62, 0.95) * rainHits(p, t) * 0.32 * smoothstep(26.0, 4.0, dcam);
        float crest = max(0.0, f * 0.5 + 0.5 + w * 0.25);
        col += vec3(0.30, 0.42, 0.78) * pow(crest, 7.0) * 0.36;
        col += vec3(0.55, 0.65, 0.95) * pow(max(0.0, f), 14.0) * 0.22;
        vec3 warm = vec3(1.0, 0.72, 0.40);
        float shim = 0.72 + 0.28 * sin(p.y * 8.0 + t * 4.2 + p.x * 3.0);
        col += warm * 1.5 * shim * streak(p, uLamps.xy, t, 4.2);
        col += warm * 1.5 * shim * streak(p, uLamps.zw, t, 4.2);
        col += warm * 1.3 * shim * streak(p, uLamps2.xy, t, 5.0);
        col += warm * 1.3 * shim * streak(p, uLamps2.zw, t, 5.0);
        col += warm * 1.2 * shim * streak(p, uLamps3.xy, t, 5.5);
        col += warm * 1.2 * shim * streak(p, uLamps3.zw, t, 5.5);
        // dial reflection down the centre line
        col += vec3(0.95, 0.8, 0.52) * shim * streak(p, vec2(0.0, -43.0), t, 0.7) * 0.55;
        col = mix(col, uFogColor, smoothstep(16.0, 95.0, dcam));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const wet = new THREE.Mesh(new THREE.PlaneGeometry(44, 96), wetMat);
  wet.rotation.x = -Math.PI / 2; wet.position.set(0, 0.035, -14);
  scene.add(wet);

  // ---------- rain (GPU streaks; parts around Veyr) ----------
  const RAIN_N = 2300, RAIN_H = 18;
  const rainGeo = new THREE.BufferGeometry();
  {
    let s = 12345;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const base = new Float32Array(RAIN_N * 2 * 3), aEnd = new Float32Array(RAIN_N * 2), aSpeed = new Float32Array(RAIN_N * 2), aLen = new Float32Array(RAIN_N * 2), aSeed = new Float32Array(RAIN_N * 2);
    for (let i = 0; i < RAIN_N; i++) {
      const x = -9 + rnd() * 18, y = rnd() * RAIN_H, z = -22 + rnd() * 36, sp = 13 + rnd() * 9, ln = 0.5 + rnd() * 0.55, sd = rnd();
      for (let kk = 0; kk < 2; kk++) {
        const j = i * 2 + kk;
        base[j * 3] = x; base[j * 3 + 1] = y; base[j * 3 + 2] = z;
        aEnd[j] = kk; aSpeed[j] = sp; aLen[j] = ln; aSeed[j] = sd;
      }
    }
    rainGeo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
    rainGeo.setAttribute('aBase', new THREE.BufferAttribute(base, 3));
    rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(aEnd, 1));
    rainGeo.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
    rainGeo.setAttribute('aLen', new THREE.BufferAttribute(aLen, 1));
    rainGeo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
  }
  const rainU = {
    uTime: { value: 0 }, uVeyr: { value: new THREE.Vector3(VE.x, 0, VE.z) }, uPart: { value: 0 },
    uOpacity: { value: 0.34 }, uColor: { value: new THREE.Color(0.62, 0.72, 0.96) },
  };
  const rainMat = new THREE.ShaderMaterial({
    uniforms: rainU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec3 uVeyr; uniform float uPart;
      attribute vec3 aBase; attribute float aEnd; attribute float aSpeed; attribute float aLen; attribute float aSeed;
      varying float vA;
      void main(){
        vec3 p = vec3(aBase.x, mod(aBase.y - uTime * aSpeed, 18.0) + 0.0, aBase.z);
        p.x += sin(uTime * 0.7 + p.z * 0.35 + aSeed * 6.28) * 0.28;
        p.y -= aEnd * aLen; p.x -= aEnd * 0.07;
        vA = 0.5 + 0.5 * aSeed;
        if (uPart > 0.001 && p.y < 3.4) {
          vec2 d = p.xz - uVeyr.xz; float dist = length(d);
          float Rr = 1.05 * uPart;
          float inside = smoothstep(Rr * 1.2, Rr * 0.8, dist);
          float hfade = smoothstep(3.4, 2.2, p.y);
          float push = inside * hfade;
          p.xz = uVeyr.xz + d / max(dist, 0.0001) * mix(dist, Rr, push);
          vA *= mix(1.0, 0.45, push);
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uOpacity; varying float vA; void main(){ gl_FragColor = vec4(uColor, uOpacity * vA); }`,
  });
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false;
  scene.add(rain);

  // ---------- Veyr (anime builder) ----------
  const veyr = CharacterBuilder.create({ ...VEYR_DEF, ...(episode.cast?.veyr ? { eyes: { ...VEYR_DEF.eyes, ...(episode.cast.veyr.eyes || {}) } } : {}) });
  scene.add(veyr.group);
  // character lighting rig (anime key + rim; key drives toon rim/spec direction)
  const key = new THREE.DirectionalLight('#fff0e2', 1.55);
  key.position.set(2.4, 3.4, VE.z + 3.6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -1.8; key.shadow.camera.right = 1.8; key.shadow.camera.top = 3.2; key.shadow.camera.bottom = -0.4;
  key.shadow.camera.near = 0.5; key.shadow.camera.far = 14; key.shadow.bias = -0.0005; key.shadow.normalBias = 0.02; key.shadow.radius = 4; key.shadow.blurSamples = 8;
  scene.add(key); scene.add(key.target); key.target.position.set(0, 1.1, VE.z);
  setAnimeKeyLight(2.4, 3.4, 3.6);
  const rim = new THREE.DirectionalLight('#8fb6ff', 1.35);
  rim.position.set(-2.6, 3.0, -3.2);
  scene.add(rim); scene.add(rim.target); rim.target.position.set(0.3, 1.3, VE.z);

  // ---------- animation timeline ----------
  const veyrLines = (timeline.lines || []).filter((l) => l.who === 'Veyr');
  const veyrPosAt = (t) => {
    const k = clamp01((t - CUES.walkStart) / Math.max(0.1, CUES.walkEnd - CUES.walkStart));
    return { x: lerp(WALK0.x, VE.x, k), z: lerp(WALK0.z, VE.z, k) };
  };
  const BLINKS = [3.75, 10.18, 10.86, 13.12, 15.3, 17.45];
  const blinkAt = (t) => { let b = 0; for (const tb of BLINKS) b = Math.max(b, clamp01(1 - Math.abs(t - tb) / 0.075)); return Math.min(1, b * 1.15); };
  function clipAt(t) {
    const W = [
      { t0: CUES.walkStart, t1: CUES.walkEnd, clip: 'walk', from: 'idle', fade: 0.22 },
      { t0: CUES.watchAt, t1: CUES.watchEnd, clip: 'watch', from: 'idle', fade: 0.35 },
      { t0: CUES.lookupAt, t1: DUR + 5, clip: 'lookup', from: 'idle', fade: 0.45 },
    ];
    const active = W.find((w) => t >= w.t0 && t < w.t1);
    if (active) return { clip: active.clip, blendFrom: active.from, blend: smooth((t - active.t0) / active.fade), watch: active.clip === 'watch' ? true : undefined };
    const ended = W.filter((w) => w.t1 <= t).sort((a, b) => b.t1 - a.t1)[0];
    if (ended && t - ended.t1 < 0.34 && ended.t1 < DUR - 1) return { clip: 'idle', blendFrom: ended.clip, blend: smooth((t - ended.t1) / 0.34), watch: false };
    return { clip: 'idle', watch: false };
  }
  function talkMouth(t, line) {
    const env = Math.min(1, Math.max(0, (t - line.start) / 0.06)) * Math.min(1, Math.max(0, (line.end - t) / 0.09));
    if (env <= 0) return 0;
    const a = 0.55 + 0.45 * Math.sin(t * 26.0) * Math.sin(t * 11.3 + 1.3);
    return clamp01(env * a);
  }

  const camPos = new THREE.Vector3();
  function setCam(px, py, pz, lx, ly, lz, fov, t, seed, shake = 0.028) {
    const nx = (Math.sin(t * 2.3 + seed) * 0.5 + Math.sin(t * 5.1 + seed * 2.1) * 0.3) * shake;
    const ny = (Math.sin(t * 2.9 + seed + 1.3) * 0.5 + Math.sin(t * 6.1 + seed) * 0.3) * shake;
    camera.position.set(px + nx, py + ny, pz + nx * 0.4);
    camera.lookAt(lx + nx * 0.4, ly + ny * 0.4, lz);
    if (Math.abs(camera.fov - fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  function update(t) {
    // ----- Veyr -----
    const cs = clipAt(t);
    const vis = t >= CUES.walkStart - 0.05 && t < CUES.fadeOut + 0.4;
    veyr.group.visible = vis;
    if (vis) {
      const walking = t >= CUES.walkStart && t < CUES.walkEnd;
      const p = veyrPosAt(Math.min(Math.max(t, CUES.walkStart), CUES.walkEnd));
      const yawK = smooth((t - CUES.lookupAt) / 0.7);
      const rootYaw = (-0.38 * yawK) * (180 / Math.PI);
      let mouthOpen = 0;
      for (const ln of veyrLines) mouthOpen = Math.max(mouthOpen, talkMouth(t, ln));
      const lookUp = t >= CUES.lookupAt - 0.25;
      const s = {
        ...cs,
        rootX: p.x, rootZ: p.z, rootY: 0, rootYaw,
        sway: walking ? 1.25 : 1.0,
        expression: lookUp ? 'alert' : 'calm',
        exprFrom: 'calm', exprBlend: lookUp ? smooth((t - CUES.lookupAt) / 0.5) : 0,
        blink: blinkAt(t),
        mouthOpen,
        gaze: t >= CUES.watchAt && t < CUES.watchEnd ? [0.1, -0.6] : lookUp ? [0.25, 0.6] : [0, 0],
      };
      if (cs.clip === 'watch') s.watch = t < (CUES.watchAt + 0.25) ? false : true;
      veyr.update(t, s);
    }
    // ----- rain & wet ground -----
    rainU.uTime.value = t;
    const vp = veyrPosAt(Math.min(Math.max(t, CUES.walkStart), CUES.walkEnd));
    rainU.uVeyr.value.set(vp.x, 0, vp.z);
    rainU.uPart.value = smooth((t - (CUES.walkStart + 1.0)) / 1.8);
    wetU.uTime.value = t;
    // ----- camera director -----
    const T = t;
    if (T < 3.0) {
      const p = smooth(T / 3.0);
      setCam(lerp(-1.7, -0.45, p), lerp(3.4, 2.25, p), lerp(10.2, 7.4, p), 0, lerp(2.6, 4.4, p), -24, lerp(40, 36, p), T, 1);
    } else if (T < 5.0) {
      const p = smooth((T - 3.0) / 2.0);
      setCam(lerp(1.45, 1.1, p), lerp(0.6, 0.78, p), lerp(5.4, 4.9, p), lerp(-0.5, -0.25, p), lerp(1.7, 2.0, p), -16, 34, T, 2);
    } else if (T < CUES.revealAt) {
      const p = smooth((T - 5.0) / 3.5);
      const vv = veyrPosAt(T);
      setCam(lerp(1.12, 0.86, p), lerp(0.96, 1.12, p), lerp(4.7, 4.05, p), vv.x * 0.55, 1.1, vv.z + 0.4, 32, T, 3);
    } else if (T < CUES.eyesAt) {
      const p = smooth((T - CUES.revealAt) / (CUES.eyesAt - CUES.revealAt));
      setCam(lerp(0.82, 0.62, p), lerp(1.44, 1.52, p), lerp(2.55, 1.9, p), VE.x, lerp(1.56, 1.63, p), VE.z, 30, T, 4, 0.02);
    } else if (T < CUES.watchAt) {
      const p = smooth((T - CUES.eyesAt) / (CUES.watchAt - CUES.eyesAt));
      setCam(lerp(0.54, 0.44, p), 1.702, lerp(1.42, 1.22, p), VE.x, 1.694, VE.z, lerp(24, 22, p), T, 5, 0.012);
    } else if (T < CUES.watchEnd) {
      const p = smooth((T - CUES.watchAt) / (CUES.watchEnd - CUES.watchAt));
      setCam(lerp(0.98, 0.84, p), lerp(1.42, 1.36, p), lerp(2.6, 2.25, p), VE.x + 0.07, 1.34, VE.z, 30, T, 6, 0.02);
    } else if (T < CUES.pushAt) {
      const p = smooth((T - CUES.lookupAt) / (CUES.pushAt - CUES.lookupAt));
      setCam(lerp(-0.6, -0.48, p), lerp(1.28, 1.36, p), lerp(2.15, 1.8, p), VE.x, lerp(1.86, 1.95, p), VE.z, 29, T, 7, 0.02);
    } else if (T < CUES.fadeOut) {
      const p = smooth((T - CUES.pushAt) / (CUES.fadeOut - CUES.pushAt));
      const e = p * p * (3 - 2 * p);
      setCam(lerp(1.25, 0.42, e), lerp(1.4, 2.9, e), lerp(2.9, -7.2, e), lerp(-0.3, 0, e), lerp(4.0, 15.6, e), lerp(-8, -44, e), lerp(34, 35, e), T, 8, 0.02);
    } else {
      setCam(0.42, 2.9, -7.2, 0, 15.6, -44, 35, T, 8, 0);
    }
    // ----- bloom -----
    if (bloomPass) { bloomPass.strength = lerp(0.56, 0.28, smooth((T - 17.5) / 2.0)) + 0.05 * smooth((T - CUES.fadeOut) / 0.5); bloomPass.radius = 0.55; bloomPass.threshold = 0.9; }
    // ----- DOM -----
    captions.update(t);
    const fade = smooth((t - CUES.fadeOut) / 0.4);
    fadeEl.style.opacity = String(fade);
    const ec = smooth((t - CUES.endCardAt) / 0.5);
    endEl.style.opacity = String(ec);
    tagEl.style.opacity = String(1 - smooth((t - (CUES.fadeOut - 0.15)) / 0.3));
    tagEl.textContent = episode.tag || timeline.tag || 'THE THIRTEENTH MINUTE';
    captionsEl.style.opacity = String(1 - fade);
  }

  return { name: 'anime_veyr_demo', update, cues: CUES, character: veyr, WALK_SPEED, CLIP_SPEED: CLIP_SPEEDS.walk };
}
