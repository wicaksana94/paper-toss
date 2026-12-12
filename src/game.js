import * as THREE from 'three';
import { sound } from './sound.js';

const G = 9.81;
const START = new THREE.Vector3(0, 1.25, 3.7);
const R = 0.15;
// air drag of a light, crumpled paper ball: a = -AIR * |v| * v
const AIR = 0.05;
// launch angle above the horizontal
const ELEV = Math.PI / 6;
const WIND_ACC = 5;
// length of the motion streak behind the ball
const TRAIL_N = 26;
// preview ribbon matches the trail: same half-width (0.15 each side ->
// 0.30 total at the ball) and same white. A 1px Line cannot be widened.
const PREVIEW_HALF = 0.15;
// the preview shows as moving dashes, not a solid ribbon: dashes march
// from the ball toward the basket so the throw direction reads at a glance.
// The dash pattern uses screen pixels, not world metres. The path runs
// away from the camera, so a fixed world dash looks huge near the ball
// and tiny at the basket. updatePreview stores the projected screen
// distance in uv.x, so every dash is the same size on screen.
const PREVIEW_LINE_HALF = 0.06;
const PREVIEW_DASH_PX = 18;
const PREVIEW_GAP_PX = 12;
const PREVIEW_DASH_SPEED = 90; // screen pixels per second along the path
const PREVIEW_OPACITY = 0.85;
// most wind streaks drawn at full strength; phones get fewer so the wind
// stays calm there. One number, picked once from the screen size: the
// geometry, the spot list and the per-frame cap all use this same value.
const WIND_MAX = Math.min(window.innerWidth, window.innerHeight) < 500 ? 60 : 90;
// wind streaks stay within this many screen pixels above/below the fan.
// Spot centres use a slightly smaller range so the whole triangle
// (a few px thick) still fits inside the band.
const WIND_BAND_PX = 50;
const WIND_CENTER_PX = 42;
// Solve the streak's world Y against the same reference the band test
// uses: the fan head group's world position at its current (moving) X.
// This keeps the band true even while the fan slides between sides.
// The head (cage), not the whole fan group: the group sits on the floor,
// so anchoring to it put the streaks below the fan head.
// Rooms: OFFICE and BEACH only. The menu picks the room for the whole
// run; `level` keeps counting up for bin distance and wind strength,
// and 5 dots fill and repeat as a small progress marker.
const ROOM_NAMES = ['OFFICE', 'BEACH'];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function makeBall() {
  const geo = new THREE.IcosahedronGeometry(R, 1);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const seen = new Map();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!seen.has(key)) {
      const j = 0.86 + Math.random() * 0.28;
      seen.set(key, j);
    }
    v.multiplyScalar(seen.get(key));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0xfdfcf7, roughness: 0.95, metalness: 0, flatShading: true })
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export class PaperToss {
    constructor({ scene, camera, bin, fan, binRimY, binOuterR, binInnerR, binFloorY, cupRadius, onRoomChange }) {
    this.scene = scene;
    this.camera = camera;
    this.binObj = bin;
    this.fanHeadObj = fan || null;
    this.rimY = binRimY;
    this.outerR = binOuterR;
    this.innerR = binInnerR;
    this.binFloorY = binFloorY;
    this.cupRadius = cupRadius;
    this.inBasket = false;
    this.scoredTime = 0;
    this.roundDone = false;
    this.binWobble = 0;
    this.wobblePhase = 0;

    this.ball = makeBall();
    this.ball.position.copy(START);
    scene.add(this.ball);

    this.vel = new THREE.Vector3();
    this.prev = new THREE.Vector3();
    this.tmpVel = new THREE.Vector3();
    this.tmpPos = new THREE.Vector3();
    // starts on the main menu: no dragging until startPlay()
    this.phase = 'menu';
    this.level = 0;
    this.score = 0;
    this.coins = 0;
    this.lives = 3;
    this.best = Number(localStorage.getItem('papertoss-best') || 0);
    this.wind = 0;
    this.onRoomChange = onRoomChange || null;
    // the menu is the start screen, every launch waits for a room tap;
    // the picked room is always saved, so a reopen shows it selected in
    // the menu but never skips the menu.
    const savedRoom = Number(localStorage.getItem('papertoss-room') || -1);
    this.roomIndex = savedRoom >= 0 && savedRoom < ROOM_NAMES.length ? savedRoom : 0;
    this.flyTime = 0;
    this.restTime = 0;
    this.dragging = false;
    this.dragStart = { x: 0, y: 0 };
    this.power = 0;
    this.lateral = 0;
    this.thrown = false;

    this.ui = {
      windVal: document.getElementById('windVal'),
      windArrow: document.getElementById('windArrow'),
      scoreVal: document.getElementById('scoreVal'),
      coinVal: document.getElementById('coinVal'),
      bestVal: document.getElementById('bestVal'),
      lifeVal: document.getElementById('lifeVal'),
      dots: document.getElementById('dots'),
      levelName: document.querySelector('.level-name'),
      hint: document.getElementById('hint'),
      toast: document.getElementById('toast'),
      power: document.querySelector('.power'),
      powerFill: document.getElementById('powerFill'),
      overPanel: document.getElementById('overPanel'),
      finalScore: document.getElementById('finalScore'),
      finalBest: document.getElementById('finalBest'),
      helpPanel: document.getElementById('helpPanel'),
    };

    this.ui.dots.innerHTML = '<i></i>'.repeat(5);

    this.initPreview();
    this.initWind();
    this.bindInput();
    this.placeBin();
    this.randomWind();
    this.renderUI();
  }

  // ---------------- setup ----------------
  startPlay() {
    if (this.phase !== 'menu') return;
    this.phase = 'aim';
    this.renderUI();
  }

  setRoom(index) {
    this.roomIndex = Math.max(0, Math.min(index, ROOM_NAMES.length - 1));
    localStorage.setItem('papertoss-room', String(this.roomIndex));
    if (this.onRoomChange) this.onRoomChange(this.roomIndex);
    this.renderUI();
  }

  placeBin() {
    const spread = Math.min(0.3 + this.level * 0.24, 1.5);
    const x = (Math.random() * 2 - 1) * spread;
    const z = Math.max(-2.6, -0.6 - this.level * 0.3) + (Math.random() - 0.5) * 0.35;
    this.binObj.position.set(x, 0, z);
  }

  randomWind() {
    const strength = 0.06 + Math.min(this.level * 0.045, 0.4);
    const w = (Math.random() * 2 - 1) * strength;
    this.wind = Math.round(w * 100) / 100;
  }

  resetBall() {
    this.hideAt = Infinity;
    this.ball.visible = true;
    this.ball.position.copy(START);
    this.ball.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this.vel.set(0, 0, 0);
    this.phase = 'aim';
    this.flyTime = 0;
    this.restTime = 0;
    this.power = 0;
    this.inBasket = false;
    this.scoredTime = 0;
    this.roundDone = false;
    this.binWobble = 0;
    this.binObj.rotation.set(0, 0, 0);
    this.binObj.scale.set(1, 1, 1);
    this.showPower(false);
    this.hidePreview();
    this.resetTrail();
  }

  // ---------------- flight path preview ----------------
  initPreview() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(200 * 6), 3));
    // uv.x = distance along the path, filled per frame in updatePreview.
    // The shader turns that into the moving dash pattern.
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(200 * 4), 2));
    const pathIndex = [];
    for (let i = 0; i < 200 - 1; i++) {
      const a = i * 2;
      pathIndex.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(pathIndex);
    this.pathLine = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { uPhase: { value: 0 }, uMinDist: { value: 0 }, uMaxDist: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uPhase;
          uniform float uMinDist;
          uniform float uMaxDist;
          varying vec2 vUv;
          void main() {
            float period = ${PREVIEW_DASH_PX + PREVIEW_GAP_PX}.0;
            float duty = ${PREVIEW_DASH_PX}.0 / period;
            float f = fract((vUv.x - uPhase) / period);
            float edge = 0.12;
            float a = smoothstep(0.0, edge, f) * (1.0 - smoothstep(duty - edge, duty, f));
            float lat = 1.0 - abs(vUv.y * 2.0 - 1.0);
            a *= smoothstep(0.0, 0.5, lat);
            float fade = smoothstep(uMinDist, uMinDist + 24.0, vUv.x) * (1.0 - smoothstep(uMaxDist - 24.0, uMaxDist, vUv.x));
            gl_FragColor = vec4(1.0, 1.0, 1.0, a * fade * ${PREVIEW_OPACITY});
          }
        `,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.previewPhase = 0;
    this.pathLine.renderOrder = 0;
    this.pathLine.frustumCulled = false;
    this.pathLine.visible = false;
    this.scene.add(this.pathLine);

    this.landRing = new THREE.Mesh(
      new THREE.RingGeometry(0.1, 0.18, 20),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.landRing.renderOrder = 0;
    this.landRing.rotation.x = -Math.PI / 2;
    this.landRing.visible = false;
    this.scene.add(this.landRing);

    // thin light ribbon behind the ball, like the streak in the reference
    this.trailPts = Array.from({ length: TRAIL_N }, () => new THREE.Vector3());
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 6), 3));
    const index = [];
    for (let i = 0; i < TRAIL_N - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    trailGeo.setIndex(index);
    this.trail = new THREE.Mesh(
      trailGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf7f2e4,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.trail.frustumCulled = false;
    this.trail.visible = false;
    this.scene.add(this.trail);
    this.trailActive = false;
    this._t1 = new THREE.Vector3();
    this._t2 = new THREE.Vector3();
    this._t3 = new THREE.Vector3();
  }

  // wind streaks as thin triangles, not 1px lines: a 1px white line on the
  // pale wall is nearly invisible on phones. Each streak is one triangle
  // (blunt head, pointed tail) drifting with the wind direction. 60
  // triangles = 60 vertices per frame update, one draw call: negligible
  // even on a weak phone GPU.
  initWind() {
    this._windTmp = new THREE.Vector3();
    this._fanTmp = new THREE.Vector3();
    this.windSpots = [];
    for (let i = 0; i < WIND_MAX; i++) {
      const y = 0.95 + Math.random() * 2.3;
      this.windSpots.push({
        x: -5.2 + Math.random() * 10.4,
        y,
        ry: y,
        z: -3.8 + Math.random() * 5.4,
        dy: (Math.random() * 2 - 1) * WIND_CENTER_PX,
        jitter: 0.6 + Math.random() * 0.8,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(WIND_MAX * 9), 3));
    const index = [];
    for (let i = 0; i < WIND_MAX; i++) index.push(i * 3, i * 3 + 1, i * 3 + 2);
    geo.setIndex(index);
    this.windLines = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.windLines.frustumCulled = false;
    this.scene.add(this.windLines);
  }

  // screen Y in pixels for a world point
  screenY(x, y, z) {
    const v = this._windTmp.set(x, y, z).project(this.camera);
    return (1 - (v.y * 0.5 + 0.5)) * window.innerHeight;
  }

  updateWind(dt) {
    const strength = Math.abs(this.wind);
    // plain proportional count: no threshold or minimum cases to tune.
    // zero wind rounds to zero streaks on its own.
    const count = Math.min(WIND_MAX, Math.round(strength * 220));
    this.windLines.visible = count > 0;
    this.windLines.geometry.setDrawRange(0, count * 3);
    if (!count) return;

    const dir = this.wind > 0 ? 1 : -1;
    const speed = 0.7 + strength * 4.5;
    const len = 0.2 + strength * 0.65;
    const half = 0.02;
    // fan head centre on screen: every streak keeps its centre within
    // WIND_BAND_PX of this line by solving its world Y each frame.
    this.camera.updateMatrixWorld();
    if (this.fanHeadObj) this.fanHeadObj.getWorldPosition(this._fanTmp);
    else this._fanTmp.set(1.7, 1.58, -2.3);
    const fanSy = this.screenY(this._fanTmp.x, this._fanTmp.y, this._fanTmp.z);
    const arr = this.windLines.geometry.attributes.position.array;
    for (let i = 0; i < count; i++) {
      const s = this.windSpots[i];
      s.x += dir * speed * dt;
      if (s.x > 5.4) s.x = -5.4;
      else if (s.x < -5.4) s.x = 5.4;
    // solve world Y so the streak sits at fanSy + s.dy on screen.
    // Two Newton steps from last frame's Y converge well: screen Y
    // moves almost linearly over the small Y range involved. If the
    // target is unreachable at this depth, the streak snaps to the
    // band edge instead of getting stuck outside it.
    const want = fanSy + s.dy;
    let ry = s.ry;
    for (let k = 0; k < 2; k++) {
      const sy = this.screenY(s.x, ry, s.z);
      const err = want - sy;
      if (Math.abs(err) < 0.5) break;
      const ds = (this.screenY(s.x, ry + 0.25, s.z) - sy) / 0.25;
      if (Math.abs(ds) < 1e-3) break;
      ry = Math.max(0, ry + err / ds);
    }
    const got = this.screenY(s.x, ry, s.z);
    if (Math.abs(got - fanSy) > WIND_BAND_PX) {
      // unreachable target: clamp ry to whichever band edge is closer
      // on screen, solved by bisection between the last frame's Y and
      // the nearest floor/ceiling.
      const target = clamp(want, fanSy - WIND_BAND_PX, fanSy + WIND_BAND_PX);
      let lo = Math.min(ry, s.ry), hi = Math.max(ry, s.ry);
      // ensure the bracket spans the target; expand hi once if needed
      if ((this.screenY(s.x, lo, s.z) - target) * (this.screenY(s.x, hi, s.z) - target) > 0) hi = lo + 4;
      for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) / 2;
        const sm = this.screenY(s.x, mid, s.z);
        if ((sm - target) * (this.screenY(s.x, lo, s.z) - target) <= 0) hi = mid;
        else lo = mid;
      }
      ry = (lo + hi) / 2;
    }
    s.ry = ry;
      const tail = s.x - dir * len * s.jitter;
      const o = i * 9;
      // head top, head bottom, tail point
      arr[o] = s.x; arr[o + 1] = ry + half; arr[o + 2] = s.z;
      arr[o + 3] = s.x; arr[o + 4] = ry - half; arr[o + 5] = s.z;
      arr[o + 6] = tail; arr[o + 7] = ry; arr[o + 8] = s.z;
    }
    this.windLines.geometry.attributes.position.needsUpdate = true;
  }

  updateTrail() {
    if (!this.trailActive) return;
    const pts = this.trailPts;
    for (let i = pts.length - 1; i > 0; i--) pts[i].copy(pts[i - 1]);
    pts[0].copy(this.ball.position);

    const arr = this.trail.geometry.attributes.position.array;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      this._t1.subVectors(pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]);
      this._t2.subVectors(this.camera.position, p);
      this._t3.crossVectors(this._t1, this._t2);
      const len = this._t3.length();
      if (len < 1e-5) this._t3.set(1, 0, 0);
      else this._t3.divideScalar(len);
      const w = PREVIEW_HALF * (1 - i / (pts.length - 1)) ** 1.8;
      arr[i * 6] = p.x + this._t3.x * w;
      arr[i * 6 + 1] = p.y + this._t3.y * w;
      arr[i * 6 + 2] = p.z + this._t3.z * w;
      arr[i * 6 + 3] = p.x - this._t3.x * w;
      arr[i * 6 + 4] = p.y - this._t3.y * w;
      arr[i * 6 + 5] = p.z - this._t3.z * w;
    }
    this.trail.geometry.attributes.position.needsUpdate = true;
  }

  resetTrail() {
    this.trailActive = false;
    this.trail.visible = false;
    this.trailPts.forEach((p) => p.copy(this.ball.position));
  }

  aimVelocity(target = new THREE.Vector3()) {
    const speed = 5.2 + this.power * 4.4;
    return target.set(this.lateral * speed * 0.22, speed * Math.sin(ELEV), -speed * Math.cos(ELEV));
  }

  updatePreview() {
    const on = this.dragging && this.power > 0.02;
    this.pathLine.visible = on;
    this.landRing.visible = on;
    if (!on) return;

    const p = this.tmpPos.copy(this.ball.position);
    const v = this.aimVelocity(this.tmpVel);
    const h = 1 / 120;
    const arr = this.pathLine.geometry.attributes.position.array;
    const pts = [p.clone()];
    let n = 1;
    while (n < 200) {
      const sp = v.length();
      if (sp > 1e-4) v.multiplyScalar(Math.max(0, 1 - AIR * sp * h));
      v.y -= G * h;
      v.x += this.wind * WIND_ACC * h;
      p.addScaledVector(v, h);
      pts.push(p.clone());
      n++;
      if (p.y < R + 0.01) break;
    }
    // widen the center path into a ribbon the same width as the ball trail
    // (half-width PREVIEW_HALF each side, facing the camera), like updateTrail.
    // screen-space distance along the path, for uniform on-screen dashes
    const sv = new THREE.Vector3();
    this.camera.updateMatrixWorld();
    const screenDists = [];
    let screenDist = 0;
    let prevSx = null;
    let prevSy = null;
    for (const pt of pts) {
      sv.copy(pt).project(this.camera);
      const sx = (sv.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (1 - (sv.y * 0.5 + 0.5)) * window.innerHeight;
      if (prevSx !== null) screenDist += Math.hypot(sx - prevSx, sy - prevSy);
      screenDists.push(screenDist);
      prevSx = sx;
      prevSy = sy;
    }
    const uvArr = this.pathLine.geometry.attributes.uv.array;
    for (let i = 0; i < pts.length; i++) {
      const pt = pts[i];
      this._t1.subVectors(pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]);
      this._t2.subVectors(this.camera.position, pt);
      this._t3.crossVectors(this._t1, this._t2);
      const len = this._t3.length();
      if (len < 1e-5) this._t3.set(1, 0, 0);
      else this._t3.divideScalar(len);
      arr[i * 6] = pt.x + this._t3.x * PREVIEW_LINE_HALF;
      arr[i * 6 + 1] = pt.y + this._t3.y * PREVIEW_LINE_HALF;
      arr[i * 6 + 2] = pt.z + this._t3.z * PREVIEW_LINE_HALF;
      arr[i * 6 + 3] = pt.x - this._t3.x * PREVIEW_LINE_HALF;
      arr[i * 6 + 4] = pt.y - this._t3.y * PREVIEW_LINE_HALF;
      arr[i * 6 + 5] = pt.z - this._t3.z * PREVIEW_LINE_HALF;
      uvArr[i * 4] = screenDists[i];
      uvArr[i * 4 + 1] = 0;
      uvArr[i * 4 + 2] = screenDists[i];
      uvArr[i * 4 + 3] = 1;
    }
    this.pathLine.geometry.attributes.uv.needsUpdate = true;
    this.pathLine.geometry.setDrawRange(0, Math.max(0, (pts.length - 1) * 6));
    this.pathLine.geometry.attributes.position.needsUpdate = true;
    this.pathLine.material.uniforms.uMinDist.value = 0;
    this.pathLine.material.uniforms.uMaxDist.value = screenDist;

    this.landRing.position.set(p.x, 0.03, p.z);
  }

  hidePreview() {
    this.pathLine.visible = false;
    this.landRing.visible = false;
  }

  // ---------------- input ----------------
  bindInput() {
    const blocked = (t) => t && t.closest && t.closest('button, a, .panel, .over, .menu');

    window.addEventListener('pointerdown', (e) => {
      sound.unlock();
      if (blocked(e.target)) return;
      if (this.phase !== 'aim' || !e.isPrimary) return;
      this.dragging = true;
      this.moved = false;
      this.dragStart.x = e.clientX;
      this.dragStart.y = e.clientY;
      this.power = 0;
      this.lateral = 0;
      this.showPower(true);
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.dragStart.x;
      const dy = this.dragStart.y - e.clientY;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.moved = true;
      this.lateral = clamp(dx / 240, -1, 1);
      this.power = clamp(dy / 220, 0, 1);
      this.ui.powerFill.style.width = `${Math.round(this.power * 100)}%`;
      this.updatePreview();
    });

    const release = (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.showPower(false);
      if (this.moved && this.power > 0.07) this.throwBall();
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', () => {
      this.dragging = false;
      this.showPower(false);
    });
  }

  showPower(on) {
    this.ui.power.classList.toggle('on', on);
    if (!on) this.ui.powerFill.style.width = '0%';
  }

  throwBall() {
    this.hidePreview();
    this.vel.copy(this.aimVelocity());
    // predict once at launch (runs the real stepBall), so the ball never
    // flickers on or off mid-flight
    this.hideAt = this.predictHideAt();
    this.phase = 'fly';
    this.trailActive = true;
    this.trail.visible = true;
    this.trailPts.forEach((p) => p.copy(this.ball.position));
    this.flyTime = 0;
    this.restTime = 0;
    this.thrown = true;
    this.ui.hint.classList.add('hide');
    sound.throwBall();
  }

  // ---------------- physics ----------------
  update(dt) {
    this.updateBin(dt);
    this.updateWind(dt);
    // march the preview dashes forward while the player is aiming
    if (this.pathLine.visible) {
      this.previewPhase = (this.previewPhase + dt * PREVIEW_DASH_SPEED) % (PREVIEW_DASH_PX + PREVIEW_GAP_PX);
      this.pathLine.material.uniforms.uPhase.value = this.previewPhase;
    }

    // the ball keeps falling and settles inside the basket
    if (this.phase === 'scored') {
      this.flyTime += dt;
      this.updateBallVisibility();
      this.scoredTime += dt;
      const steps = 4;
      const h = Math.min(dt, 0.05) / steps;
      for (let i = 0; i < steps; i++) this.substep(h);
      const speed = this.vel.length();
      const low = this.ball.position.y < this.binFloorY + R + 0.05;
      if (speed < 0.25 && low) this.restTime += dt;
      else this.restTime = 0;
      if ((this.restTime > 0.22 && this.scoredTime > 0.5) || this.scoredTime > 2) this.finishRound();
      return;
    }

    if (this.phase !== 'fly') return;
    this.flyTime += dt;
    const steps = 3;
    const h = Math.min(dt, 0.05) / steps;
    for (let i = 0; i < steps && this.phase === 'fly'; i++) this.substep(h);
    this.updateBallVisibility();
    this.updateTrail();

    if (this.phase !== 'fly') return;

    const speed = this.vel.length();
    if (this.ball.position.y <= R + 0.03 && speed < 0.55) this.restTime += dt;
    else this.restTime = 0;

    if (this.restTime > 0.3) this.onMiss();
    else if (this.flyTime > 7) this.onMiss();
  }

  // the mesh only follows visibility; physics, trail, wind and the wobbling
  // basket keep running as before. The ball hides 0.025 s before it first
  // touches the basket bottom.
  updateBallVisibility() {
    this.ball.visible = this.flyTime < this.hideAt;
  }

  // flyTime when the ball should disappear: 0.025 s before it first touches the
  // basket bottom on the current throw, Infinity if it never lands in the
  // basket. Runs stepBall itself, so the prediction cannot drift from the
  // real physics the way a copied simulation could.
  predictHideAt() {
    const s = { p: this.ball.position.clone(), v: this.vel.clone(), inside: this.inBasket };
    const h = 1 / 120;
    let t = 0;
    while (t < 7) {
      const ev = this.stepBall(s, h);
      t += h;
      if (ev & 8) return Math.max(0, t - 0.025);
    }
    return Infinity;
  }

  // one physics step on a plain {p, v, inside} state. Returns event flags:
  // 1 entered the basket, 2 brushed its inner wall, 4 hit its bottom hard,
  // 8 touched its bottom, 16 clipped the rim, 32 bounced on the floor,
  // 64 hit a wall, 128 bounced hard on the floor. Flags only drive sound
  // and wobble in substep; predictHideAt ignores everything except 8.
  stepBall(s, h) {
    const pos = s.p;
    const vel = s.v;
    let ev = 0;

    if (s.inside) {
      const sp = vel.length();
      if (sp > 1e-4) vel.multiplyScalar(Math.max(0, 1 - AIR * 2.5 * sp * h));
      vel.y -= G * h;
      pos.addScaledVector(vel, h);

      const b = this.binObj.position;
      const dx = pos.x - b.x;
      const dz = pos.z - b.z;
      const d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
      const lim = Math.max(0.02, this.cupRadius(pos.y) - R * 0.75);
      if (d > lim) {
        const nx = dx / d;
        const nz = dz / d;
        pos.x = b.x + nx * lim;
        pos.z = b.z + nz * lim;
        const vn = vel.x * nx + vel.z * nz;
        if (vn > 0) {
          vel.x -= 1.3 * vn * nx;
          vel.z -= 1.3 * vn * nz;
        }
        ev |= 2;
      }

      if (pos.y < this.binFloorY + R) {
        pos.y = this.binFloorY + R;
        if (vel.y < -0.5) ev |= 4;
        ev |= 8;
        vel.y = Math.abs(vel.y) * 0.22;
        vel.x *= 0.55;
        vel.z *= 0.55;
      }
      return ev;
    }

    const prevX = pos.x;
    const prevY = pos.y;
    const prevZ = pos.z;

    // air drag (quadratic), then gravity and wind
    const sp = vel.length();
    if (sp > 1e-4) vel.multiplyScalar(Math.max(0, 1 - AIR * sp * h));
    vel.y -= G * h;
    vel.x += this.wind * WIND_ACC * h;
    pos.addScaledVector(vel, h);

    const b = this.binObj.position;
    const dx = pos.x - b.x;
    const dz = pos.z - b.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 1e-6;

    // rim plane crossing
    if (prevY > this.rimY && pos.y <= this.rimY && vel.y < 0) {
      const t = (prevY - this.rimY) / Math.max(prevY - pos.y, 1e-6);
      const cx = prevX + (pos.x - prevX) * t - b.x;
      const cz = prevZ + (pos.z - prevZ) * t - b.z;
      const cd = Math.sqrt(cx * cx + cz * cz);
      if (cd < this.innerR * 0.95) {
        s.inside = true;
        return 1;
      }
      if (cd < this.outerR + 0.05) {
        // clipped the rim
        vel.y = Math.abs(vel.y) * 0.35;
        vel.x = (cd ? cx / cd : 0) * 1.1;
        vel.z = (cd ? cz / cd : 0) * 1.1;
        pos.y = this.rimY + 0.02;
        return 16;
      }
    }

    // hit the inside wall of the basket
    if (pos.y < this.rimY - 0.04 && pos.y > 0.05 && d > this.innerR - 0.05 && d < this.outerR + 0.06) {
      const nx = dx / d;
      const nz = dz / d;
      pos.x = b.x + nx * (this.outerR + 0.03);
      pos.z = b.z + nz * (this.outerR + 0.03);
      vel.x = nx * Math.abs(vel.x) * 0.45;
      vel.z = nz * Math.abs(vel.z) * 0.45;
      ev |= 64;
    }

    // floor
    if (pos.y - R < 0) {
      pos.y = R;
      if (vel.y < 0) {
        ev |= vel.y < -1.2 ? 128 : 32;
        vel.y = -vel.y * 0.42;
      }
      vel.x *= 0.7;
      vel.z *= 0.7;
    }

    // room walls
    if (pos.x < -6.2 + R) {
      pos.x = -6.2 + R;
      vel.x = Math.abs(vel.x) * 0.4;
      ev |= 64;
    }
    if (pos.x > 6.2 - R) {
      pos.x = 6.2 - R;
      vel.x = -Math.abs(vel.x) * 0.4;
      ev |= 64;
    }
    if (pos.z < -5.2 + R) {
      pos.z = -5.2 + R;
      vel.z = Math.abs(vel.z) * 0.4;
      ev |= 64;
    }
    return ev;
  }

  substep(h) {
    const s = { p: this.ball.position, v: this.vel, inside: this.inBasket };
    const ev = this.stepBall(s, h);
    this.inBasket = s.inside;
    if (ev & 1) this.onScore();
    if (ev & 2) { this.wobble(0.015); sound.wall(); }
    if (ev & 4) { this.wobble(0.045); sound.bounce(true); }
    if (ev & 16) sound.rim();
    if (ev & 32) sound.bounce(false);
    if (ev & 64) sound.wall();
    if (ev & 128) sound.bounce(true);
  }

  wobble(amount) {
    this.binWobble = Math.min(0.07, this.binWobble + amount);
  }

  updateBin(dt) {
    if (this.binWobble > 0.0008) {
      this.wobblePhase += dt * 30;
      const a = this.binWobble;
      this.binObj.rotation.x = Math.sin(this.wobblePhase) * a;
      this.binObj.rotation.z = Math.sin(this.wobblePhase * 0.8 + 1) * a * 0.9;
      this.binObj.scale.set(1 + a * 0.5, 1 - Math.abs(Math.sin(this.wobblePhase)) * a * 0.6, 1 + a * 0.5);
      this.binWobble *= Math.exp(-5 * dt);
    } else if (this.binWobble !== 0) {
      this.binWobble = 0;
      this.binObj.rotation.set(0, 0, 0);
      this.binObj.scale.set(1, 1, 1);
    }
  }

  spin(dt) {
    if (this.phase !== 'fly' && this.phase !== 'scored') return;
    const s = this.vel.length() * dt * 1.6;
    this.ball.rotation.x += s;
    this.ball.rotation.z += s * 0.6;
  }

  // ---------------- rounds ----------------
  onScore() {
    if (this.phase !== 'fly') return;
    this.phase = 'scored';
    this.inBasket = true;
    this.scoredTime = 0;
    this.restTime = 0;
    this.roundDone = false;
    this.resetTrail();
    this.wobble(0.05);
    this.score += 1;
    this.coins += 3;
    if (this.score > this.best) {
      this.best = this.score;
      localStorage.setItem('papertoss-best', String(this.best));
    }
    this.level = Math.min(this.level + 1, 24);
    // the room never changes mid-match: the menu pick is the room for the
    // whole run, and the saved choice only feeds the menu highlight.
    this.toast('+3');
    sound.score();
    this.renderUI();
  }

  finishRound() {
    if (this.roundDone) return;
    this.roundDone = true;
    setTimeout(() => {
      this.placeBin();
      this.randomWind();
      this.resetBall();
      this.renderUI();
    }, 320);
  }

  onMiss() {
    if (this.phase !== 'fly') return;
    this.phase = 'missed';
    this.resetTrail();
    sound.miss();
    this.lives -= 1;
    this.renderUI();
    setTimeout(() => {
      if (this.lives <= 0) this.gameOver();
      else {
        this.placeBin();
        this.randomWind();
        this.resetBall();
        this.renderUI();
      }
    }, 700);
  }

  gameOver() {
    this.phase = 'over';
    sound.gameOver();
    this.ui.finalScore.textContent = this.score;
    this.ui.finalBest.textContent = this.best;
    this.ui.overPanel.classList.remove('hidden');
  }

  restart() {
    sound.click();
    this.ui.overPanel.classList.add('hidden');
    this.level = 0;
    if (this.onRoomChange) this.onRoomChange(this.roomIndex);
    this.score = 0;
    this.coins = 0;
    this.lives = 3;
    this.thrown = false;
    this.ui.hint.classList.remove('hide');
    this.placeBin();
    this.randomWind();
    this.resetBall();
    this.renderUI();
  }

  // back to the main menu with a fresh run staged behind it: same reset
  // as restart(), but phase stays 'menu' (resetBall sets 'aim', so it is
  // overridden after). The room theme and saved pick are kept, so the
  // player can tap the other room right away.
  toMenu() {
    this.ui.overPanel.classList.add('hidden');
    this.level = 0;
    if (this.onRoomChange) this.onRoomChange(this.roomIndex);
    this.score = 0;
    this.coins = 0;
    this.lives = 3;
    this.thrown = false;
    this.ui.hint.classList.remove('hide');
    this.placeBin();
    this.randomWind();
    this.resetBall();
    this.phase = 'menu';
    this.renderUI();
  }

  // ---------------- ui ----------------
  toast(text) {
    const el = this.ui.toast;
    el.textContent = text;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), 900);
  }

  renderUI() {
    const u = this.ui;
    u.windVal.textContent = Math.abs(this.wind).toFixed(2);
    u.windArrow.style.transform = `rotate(${this.wind > 0 ? 180 : 0}deg)`;
    u.windArrow.style.opacity = String(0.55 + Math.min(Math.abs(this.wind) * 4, 0.45));
    u.scoreVal.textContent = this.score;
    u.coinVal.textContent = this.coins;
    u.bestVal.textContent = this.best;
    u.lifeVal.textContent = this.lives;
    const filled = this.level % 5;
    for (let i = 0; i < u.dots.children.length; i++) {
      u.dots.children[i].classList.toggle('on', i < filled);
    }
    if (u.levelName) u.levelName.textContent = ROOM_NAMES[this.roomIndex];
  }
}
