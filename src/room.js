import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const mat = (color, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, flatShading: true, ...extra });

function box(w, h, d, color, x = 0, y = 0, z = 0, extra = {}) {
  const { material, ...matExtra } = extra;
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material || mat(color, matExtra));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function signTexture(text, bg, fg) {
  return canvas(512, 96, (g, w, h) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let size = 56;
    do {
      g.font = `bold ${size}px "Trebuchet MS", sans-serif`;
      size -= 2;
    } while (g.measureText(text).width > w - 44 && size > 18);
    g.fillText(text, w / 2, h / 2 + 3);
  });
}

function posterTexture(text, bg, art) {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#f3e6c8';
    g.fillRect(0, 0, w, h);
    art(g, w, h);
    g.fillStyle = bg;
    g.fillRect(0, h - 58, w, 58);
    g.fillStyle = '#ffffff';
    g.font = 'bold 26px "Trebuchet MS", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h - 27);
  });
}

function wovenTexture() {
  return canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#c49a5c';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#a97c40';
    g.lineWidth = 10;
    for (let x = -h; x < w + h; x += 26) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + h, h);
      g.stroke();
      g.beginPath();
      g.moveTo(x + h, 0);
      g.lineTo(x, h);
      g.stroke();
    }
    g.strokeStyle = '#b98c4e';
    g.lineWidth = 14;
    for (let y = 18; y < h; y += 64) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }
  });
}

function screenTexture() {
  return canvas(512, 320, (g, w, h) => {
    g.fillStyle = '#1b2433';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#243044';
    g.fillRect(0, 0, w, 26);
    const icons = ['#8a5cf6', '#3fbf7f', '#8a5cf6', '#f5b93b'];
    icons.forEach((c, i) => {
      const x = 40 + (i % 2) * 220;
      const y = 70 + Math.floor(i / 2) * 110;
      g.fillStyle = '#2e3b52';
      g.fillRect(x, y, 180, 86);
      g.fillStyle = c;
      g.beginPath();
      g.arc(x + 34, y + 43, 20, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#5d6b84';
      g.fillRect(x + 66, y + 36, 90, 8);
      g.fillRect(x + 66, y + 52, 60, 8);
    });
    g.fillStyle = '#2e3b52';
    g.fillRect(w - 200, h - 30, 200, 30);
    g.fillStyle = '#e05b4a';
    g.fillRect(w - 60, h - 22, 40, 14);
  });
}

// join the still furniture into one mesh per colour: fewer draw calls, same pixels
function mergeStatic(root, dynamic) {
  root.updateMatrixWorld(true);
  const skip = new Set();
  for (const dyn of dynamic) dyn.traverse((o) => skip.add(o));

  const groups = new Map();
  root.traverse((o) => {
            if (!o.isMesh || skip.has(o) || !o.material.isMeshStandardMaterial || o.material.map) return;
    const m = o.material;
    const key = `${m.color.getHexString()}|${m.side}|${m.roughness}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { mat: m, items: [], cast: false, receive: false }));
    g.items.push({ mesh: o, geo: o.geometry.clone().applyMatrix4(o.matrixWorld) });
    g.cast = g.cast || o.castShadow;
    g.receive = g.receive || o.receiveShadow;
  });

  for (const { mat, items, cast, receive } of groups.values()) {
    if (items.length < 2) {
      items.forEach((it) => it.geo.dispose());
      continue;
    }
    const merged = mergeGeometries(
      items.map((it) => it.geo),
      false
    );
    items.forEach((it) => it.geo.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    root.add(mesh);
    items.forEach((it) => it.mesh.parent.remove(it.mesh));
  }
}

// Room themes. Only colours change; geometry, fan, bin and desk stay
// put, so the wind streak band stays anchored to the fan head.
// OFFICE is the original warm look. BEACH is the room after 5 dots fill.
export const ROOM_THEMES = [
  {
    name: 'OFFICE',
    floor: 0xc9a878,
    wall: 0xe9dfc8,
    leftWall: 0xd9cbb0,
    rightWall: 0xd0c1a8,
    rug: 0x4f9b86,
    label: 'OFFICE',
  },
  {
    name: 'BEACH',
    floor: 0xe5cf9e,
    wall: 0xcfe9e4,
    leftWall: 0xbfe0d8,
    rightWall: 0xafd8cf,
    rug: 0x3aa79b,
    label: 'BEACH',
  },
];

// meshes whose colour belongs to the room theme, restyled by setRoomTheme
const themeMats = [];
function themeMat(role, color) {
  const m = mat(color);
  themeMats.push({ role, mat: m });
  return m;
}

// Switch the room to theme `index` (0 = OFFICE, 1 = BEACH, ...).
// Only colours of registered materials change.
export function setRoomTheme(index) {
  const t = ROOM_THEMES[Math.max(0, Math.min(index, ROOM_THEMES.length - 1))];
  if (!t) return ROOM_THEMES[0];
  for (const { role, mat: m } of themeMats) {
    if (role === 'floor') m.color.setHex(t.floor);
    else if (role === 'wall') m.color.setHex(t.wall);
    else if (role === 'leftWall') m.color.setHex(t.leftWall);
    else if (role === 'rightWall') m.color.setHex(t.rightWall);
    else if (role === 'rug') m.color.setHex(t.rug);
  }
  return t;
}

export function buildRoom(scene) {
  const root = new THREE.Group();
  scene.add(root);

  const T0 = ROOM_THEMES[0];
  const FLOOR = T0.floor;
  const WALL = T0.wall;

  // floor
  const floor = box(18, 0.2, 18, FLOOR, 0, -0.1, 0, { material: themeMat('floor', FLOOR) });
  floor.castShadow = false;
  root.add(floor);

  // walls
  const back = box(16, 5, 0.3, WALL, 0, 2.5, -5.4, { material: themeMat('wall', WALL) });
  back.castShadow = false;
  root.add(back);
  const left = box(0.3, 5, 13, 0xd9cbb0, -6.4, 2.5, 0, { material: themeMat('leftWall', 0xd9cbb0) });
  left.castShadow = false;
  root.add(left);
  const right = box(0.3, 5, 13, 0xd0c1a8, 6.4, 2.5, 0, { material: themeMat('rightWall', 0xd0c1a8) });
  right.castShadow = false;
  root.add(right);

  // window
  const win = new THREE.Group();
  win.position.set(0, 2.9, -5.24);
  win.scale.set(1.15, 1.15, 1);
  root.add(win);
  const paneMat = new THREE.MeshStandardMaterial({ color: 0xbfe3ec, roughness: 0.6, metalness: 0 });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 1.5), paneMat);
  sky.position.z = 0.02;
  win.add(sky);
  // city
  const city = new THREE.MeshStandardMaterial({ color: 0xbcd8e2, roughness: 1 });
  const cityDark = new THREE.MeshStandardMaterial({ color: 0x9dc0cd, roughness: 1 });
  let cx = -1.4;
  for (let i = 0; i < 7; i++) {
    const bw = 0.26 + (i % 3) * 0.14;
    const bh = 0.5 + ((i * 37) % 9) * 0.1;
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.06), i % 2 ? city : cityDark);
    b.position.set(cx + bw / 2, -0.75 + bh / 2, -0.05);
    win.add(b);
    cx += bw + 0.16;
  }
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x8fc470, roughness: 1, flatShading: true });
  [-1.2, -0.2, 0.9].forEach((x, i) => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.26 + i * 0.05, 6, 5), bushMat);
    b.position.set(x, -0.72, -0.02);
    b.scale.y = 0.7;
    win.add(b);
  });
  // frame
  win.add(box(3.5, 0.16, 0.18, 0xf7f3ea, 0, 0.83, 0.08));
  win.add(box(3.5, 0.22, 0.28, 0xf7f3ea, 0, -0.85, 0.1));
  win.add(box(0.16, 1.8, 0.18, 0xf7f3ea, -1.7, 0, 0.08));
  win.add(box(0.16, 1.8, 0.18, 0xf7f3ea, 1.7, 0, 0.08));
  win.add(box(0.1, 1.6, 0.14, 0xf7f3ea, 0, 0, 0.06));
  win.add(box(3.1, 0.08, 0.14, 0xf7f3ea, 0, 0.15, 0.06));

  // banner
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(2.7, 0.44),
    new THREE.MeshBasicMaterial({ map: signTexture('LIVE LAUGH LEVERAGE', '#d9664f', '#f7ecd8') })
  );
  banner.position.set(0, 1.33, -5.22);
  root.add(banner);

  // posters
  const p1 = new THREE.Mesh(
    new THREE.PlaneGeometry(0.5, 0.56),
    new THREE.MeshBasicMaterial({
      map: posterTexture('HANG IN THERE', '#8a6a4a', (g) => {
        g.fillStyle = '#e3d7bb';
        g.fillRect(20, 20, 216, 158);
        g.fillStyle = '#8a6a4a';
        g.fillRect(96, 60, 64, 90);
        g.beginPath();
        g.arc(128, 62, 32, 0, Math.PI * 2);
        g.fill();
      }),
    })
  );
  p1.position.set(-2.45, 2.95, -5.2);
  root.add(p1);

  const p2 = new THREE.Mesh(
    new THREE.PlaneGeometry(0.6, 0.5),
    new THREE.MeshBasicMaterial({
      map: posterTexture('SYNERGY', '#2b4b6b', (g) => {
        g.fillStyle = '#e8dcbb';
        g.fillRect(20, 18, 216, 162);
        g.fillStyle = '#2b4b6b';
        g.beginPath();
        g.moveTo(40, 160);
        g.lineTo(110, 60);
        g.lineTo(170, 160);
        g.fill();
        g.fillStyle = '#f0c14b';
        g.beginPath();
        g.arc(184, 66, 20, 0, Math.PI * 2);
        g.fill();
      }),
    })
  );
  p2.position.set(2.35, 2.85, -5.2);
  root.add(p2);

  // bookshelf
  const shelf = new THREE.Group();
  shelf.position.set(-4.05, 0, -4.65);
  root.add(shelf);
  const wood = 0x8a5f37;
  shelf.add(box(1.85, 2.2, 0.1, wood, 0, 1.1, -0.2));
  shelf.add(box(0.1, 2.2, 0.45, wood, -0.92, 1.1, 0));
  shelf.add(box(0.1, 2.2, 0.45, wood, 0.92, 1.1, 0));
  const bookColors = [0xe05b4a, 0x2b8b8b, 0xf7f3ea, 0x6ec1a6, 0xd9a05b, 0x4f6f8f];
  for (let s = 0; s < 4; s++) {
    const y = 0.35 + s * 0.53;
    shelf.add(box(1.85, 0.07, 0.45, 0x774f2c, 0, y, 0));
    let x = -0.8;
    for (let i = 0; i < 6; i++) {
      const w = 0.12 + ((i * 7 + s * 3) % 5) * 0.02;
      const h = 0.3 + ((i * 11 + s * 5) % 4) * 0.04;
      if (x > 0.72) break;
      const b = box(w, h, 0.34, bookColors[(i + s * 2) % bookColors.length], x + w / 2, y + h / 2 + 0.04, 0.02);
      b.rotation.z = i === 4 ? 0.12 : 0;
      shelf.add(b);
      x += w + 0.035;
    }
  }

  // plants
  const plant = (x, z, scale) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.15, 0.42, 8),
      new THREE.MeshStandardMaterial({ color: 0xece3d0, roughness: 1, flatShading: true })
    );
    pot.position.y = 0.21;
    pot.castShadow = true;
    g.add(pot);
    for (let i = 0; i < 7; i++) {
      const leaf = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, 0.62, 4),
        new THREE.MeshStandardMaterial({ color: 0x5f9e4f, roughness: 1, flatShading: true })
      );
      const a = (i / 7) * Math.PI * 2;
      leaf.position.set(Math.cos(a) * 0.11, 0.68, Math.sin(a) * 0.11);
      leaf.rotation.z = Math.cos(a) * 0.32;
      leaf.rotation.x = -Math.sin(a) * 0.32;
      leaf.castShadow = true;
      g.add(leaf);
    }
    root.add(g);
    return g;
  };
  plant(-1.7, -4.55, 0.85);
  plant(2.6, -4.5, 0.75);

  // rug
  const rug = box(4.8, 0.04, 3.4, 0x4f9b86, 0, 0.03, 0.05, { material: themeMat('rug', 0x4f9b86) });
  rug.castShadow = false;
  root.add(rug);

  // bin (woven basket)
  const bin = new THREE.Group();
  bin.position.set(0, 0, 0.2);
  root.add(bin);

  const woven = wovenTexture();
  const cupPts = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const r = 0.32 + 0.19 * Math.pow(t, 0.75);
    cupPts.push(new THREE.Vector2(r, t * 0.93));
  }
  const inner = new THREE.Mesh(
    new THREE.LatheGeometry(cupPts.slice().reverse().map((p) => new THREE.Vector2(p.x - 0.02, p.y)), 24),
    new THREE.MeshStandardMaterial({ color: 0x5b4028, roughness: 1, side: THREE.BackSide, flatShading: true })
  );
  bin.add(inner);

  const cup = new THREE.Mesh(
    new THREE.LatheGeometry(cupPts, 24),
    new THREE.MeshStandardMaterial({ map: woven, color: 0xffffff, roughness: 1, flatShading: true })
  );
  cup.castShadow = true;
  cup.receiveShadow = true;
  cup.material.side = THREE.DoubleSide;
  bin.add(cup);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.505, 0.05, 8, 24),
    new THREE.MeshStandardMaterial({ color: 0x2f2b26, roughness: 0.9, flatShading: true })
  );
  rim.position.y = 0.93;
  rim.rotation.x = Math.PI / 2;
  rim.castShadow = true;
  bin.add(rim);

  // oscillating desk fan: weighted base, stem, control knob, ring cage.
  // Only the cage+blades group is returned (as `fanRotor`) so the caller can
  // spin the blades and sway the head; nothing here is merged away.
  const fan = new THREE.Group();
  fan.position.set(1.7, 0, -2.3);
  fan.rotation.y = -0.65;
  root.add(fan);
  const fanGreen = 0x2f7f74;
  const fanDark = 0x20635b;
  // base: short wide cylinder + dome, like the real thing
  const fanBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.07, 14), mat(fanGreen));
  fanBase.position.y = 0.035;
  fanBase.castShadow = true;
  fan.add(fanBase);
  const fanDome = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), mat(fanDark));
  fanDome.scale.y = 0.45;
  fanDome.position.y = 0.07;
  fanDome.castShadow = true;
  fan.add(fanDome);
  // three speed buttons on the front of the dome
  for (let i = 0; i < 3; i++) {
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 8), mat(0xf7f3ea));
    btn.rotation.x = Math.PI / 2;
    btn.position.set(-0.07 + i * 0.07, 0.09, 0.16);
    fan.add(btn);
  }
  // stem: long enough that the top of the cage is twice the basket height.
  // Basket: rim centre 0.93 + tube 0.05 = 0.98 tall, so the target is 1.96.
  // Cage top = cageY + rim radius 0.36 + tube 0.02, hence cageY = 1.58.
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.42, 8), mat(fanGreen));
  stem.position.y = 0.81;
  stem.castShadow = true;
  fan.add(stem);
  // head: motor housing behind the blades, cage rings + spokes in front.
  // `fanRotor` is the spinning part; the white cage frame around it stays still.
  const cage = new THREE.Group();
  cage.position.set(0, 1.58, 0);
  cage.rotation.y = 0;
  fan.add(cage);
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.24, 10), mat(fanDark));
  motor.rotation.x = Math.PI / 2;
  motor.position.z = -0.16;
  motor.castShadow = true;
  cage.add(motor);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10), mat(fanDark));
  hub.rotation.x = Math.PI / 2;
  hub.position.z = 0.03;
  cage.add(hub);
  const fanRotor = new THREE.Group();
  fanRotor.position.z = 0;
  cage.add(fanRotor);
  const wireMat = mat(0xf7f3ea, { roughness: 0.6 });
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, -0.05);
  bladeShape.quadraticCurveTo(0.16, 0.02, 0.2, 0.16);
  bladeShape.quadraticCurveTo(0.22, 0.26, 0.12, 0.3);
  bladeShape.quadraticCurveTo(0.02, 0.3, -0.02, 0.18);
  bladeShape.quadraticCurveTo(-0.05, 0.06, 0, -0.05);
  const bladeGeo = new THREE.ShapeGeometry(bladeShape);
  const bladeMat = mat(0xa8d8d0, { side: THREE.DoubleSide });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    // holder aims the blade outward; pitch is applied inside it, around the
    // blade's own long axis. Pitching the mesh directly (rotation.y with
    // rotation.z set) sweeps the tip through the cage front/back planes.
    const holder = new THREE.Group();
    holder.position.set(Math.cos(a) * 0.035, Math.sin(a) * 0.035, 0);
    holder.rotation.z = a - Math.PI / 2;
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.scale.setScalar(0.8); // tip radius ~0.30, rim inner edge is 0.34
    blade.rotation.y = 0.38;
    blade.castShadow = true;
    holder.add(blade);
    fanRotor.add(holder);
  }
  // cage: outer rim + 3 concentric rings + 10 spokes, all wire white
  const fanRim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.02, 6, 28), wireMat);
  fanRim.position.z = 0.08;
  cage.add(fanRim);
  const backRim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.015, 6, 28), wireMat);
  backRim.position.z = -0.08;
  cage.add(backRim);
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12 + i * 0.09, 0.011, 5, 26), wireMat);
    ring.position.z = 0.08;
    cage.add(ring);
  }
  for (let i = 0; i < 10; i++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.72, 0.012), wireMat);
    spoke.rotation.z = (i / 10) * Math.PI * 2;
    spoke.position.z = 0.08;
    cage.add(spoke);
  }

  // desk
  const deskTop = box(9.5, 0.16, 2.9, 0xedcfa6, 0, 1.06, 4.15);
  root.add(deskTop);
  root.add(box(9.5, 1.0, 2.9, 0xc59a6c, 0, 0.55, 4.15));

  // laptop
  const laptop = new THREE.Group();
  laptop.position.set(-0.8, 1.14, 3.95);
  laptop.rotation.y = 0.16;
  root.add(laptop);
  laptop.add(box(0.92, 0.035, 0.62, 0xcfcfcd, 0, 0.02, 0));
  // keyboard deck: dark inset + rows of raised keys. The old flat grey slab
  // read as a plain panel from the camera, so keys are real small boxes:
  // 5 rows, letters staggered, space bar wide in the bottom row.
  laptop.add(box(0.8, 0.008, 0.34, 0x3a3a3c, 0, 0.041, -0.06));
  const keyGeo = new THREE.BoxGeometry(0.048, 0.012, 0.048);
  const keyMat = mat(0xe9e9e6);
  const keyXs = (count, stagger) => {
    const xs = [];
    const span = count * 0.056;
    for (let k = 0; k < count; k++) xs.push(-span / 2 + 0.028 + k * 0.056 + stagger);
    return xs;
  };
  const keyRows = [
    { z: -0.19, stagger: 0.012, count: 13 },
    { z: -0.13, stagger: 0.03, count: 12 },
    { z: -0.07, stagger: 0.042, count: 12 },
    { z: -0.01, stagger: 0.055, count: 11 },
  ];
  for (const row of keyRows) {
    for (const x of keyXs(row.count, row.stagger)) {
      const key = new THREE.Mesh(keyGeo, keyMat);
      key.position.set(x, 0.048, row.z);
      laptop.add(key);
    }
  }
  // bottom row: modifiers + wide space bar (one long key, not many small ones)
  laptop.add(box(0.09, 0.012, 0.048, 0xe9e9e6, -0.33, 0.048, 0.05));
  laptop.add(box(0.09, 0.012, 0.048, 0xe9e9e6, -0.225, 0.048, 0.05));
  laptop.add(box(0.36, 0.012, 0.048, 0xe9e9e6, 0.02, 0.048, 0.05));
  laptop.add(box(0.09, 0.012, 0.048, 0xe9e9e6, 0.265, 0.048, 0.05));
  laptop.add(box(0.09, 0.012, 0.048, 0xe9e9e6, 0.36, 0.048, 0.05));
  // trackpad below the keys
  laptop.add(box(0.3, 0.006, 0.18, 0xbdbdbb, 0, 0.04, 0.2));
  const lid = new THREE.Group();
  lid.position.set(0, 0.04, -0.3);
  lid.rotation.x = -0.32;
  laptop.add(lid);
  lid.add(box(0.92, 0.6, 0.035, 0xd8d8d6, 0, 0.3, 0));
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.84, 0.52),
    new THREE.MeshBasicMaterial({ map: screenTexture() })
  );
  screen.position.set(0, 0.3, 0.02);
  lid.add(screen);

  // mug
  const mug = new THREE.Group();
  mug.position.set(-2.35, 1.14, 4.15);
  mug.scale.setScalar(0.82);
  root.add(mug);
  const mugBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.13, 0.26, 12),
    new THREE.MeshStandardMaterial({ color: 0xf7f3ea, roughness: 0.9, flatShading: true })
  );
  mugBody.position.y = 0.13;
  mugBody.castShadow = true;
  mug.add(mugBody);
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.12, 12), new THREE.MeshStandardMaterial({ color: 0x4a2f1c, roughness: 1 }));
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = 0.24;
  mug.add(coffee);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.022, 6, 12), mugBody.material);
  handle.position.set(0.16, 0.14, 0);
  handle.rotation.y = Math.PI / 2;
  mug.add(handle);

  // paper stack + note
  const stack = new THREE.Group();
  stack.position.set(1.7, 1.14, 4.62);
  root.add(stack);
  for (let i = 0; i < 5; i++) {
    const p = box(0.72, 0.012, 0.52, i % 2 ? 0xfbfbf8 : 0xf1efe7, (i % 2) * 0.012, i * 0.013, 0);
    p.rotation.y = (i % 2) * 0.04;
    stack.add(p);
  }
  const note = box(0.26, 0.004, 0.2, 0xf5c94b, 0.05, 0.07, 0.02);
  note.rotation.y = 0.3;
  stack.add(note);

  // desk lamp (green)
  const lamp = new THREE.Group();
  lamp.position.set(2.8, 1.14, 3.75);
  lamp.scale.setScalar(0.86);
  root.add(lamp);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x5d8a5a, roughness: 0.8, flatShading: true });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.06, 10), lampMat);
  base.position.y = 0.03;
  base.castShadow = true;
  lamp.add(base);
  const armA = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.05), lampMat);
  armA.position.set(0, 0.34, 0);
  armA.rotation.z = 0.18;
  lamp.add(armA);
  const armB = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.05), lampMat);
  armB.position.set(-0.24, 0.7, 0.02);
  armB.rotation.z = -0.7;
  lamp.add(armB);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.3, 8, 1, true), new THREE.MeshStandardMaterial({ color: 0x7dab74, roughness: 0.9, side: THREE.DoubleSide, flatShading: true }));
  shade.position.set(-0.46, 0.82, 0.02);
  shade.rotation.z = 0.75;
  shade.castShadow = true;
  lamp.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
  bulb.position.set(-0.5, 0.75, 0.02);
  lamp.add(bulb);

  // pencil cup
  const pencils = new THREE.Group();
  pencils.position.set(2.2, 1.14, 3.4);
  root.add(pencils);
  const cupM = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.09, 0.26, 8),
    new THREE.MeshStandardMaterial({ color: 0x4f8f5f, roughness: 0.9, flatShading: true })
  );
  cupM.position.y = 0.13;
  cupM.castShadow = true;
  pencils.add(cupM);
  [0xe08b3a, 0x4a7fc1, 0xd95f52].forEach((c, i) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.42, 5), new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true }));
    p.position.set(Math.cos(i * 2) * 0.04, 0.32, Math.sin(i * 2) * 0.04);
    p.rotation.z = (i - 1) * 0.16;
    pencils.add(p);
  });

  mergeStatic(root, [bin, fan]);

  return {
    root,
    bin,
    // animated fan: whole `fan` group slides to the side the wind blows from;
    // `fanRotor` (blades) spins inside the static white cage. The entire fan
    // (base, stem, head) is excluded from the static merge so every part
    // moves together with `fan.position`.
    fan,
    fanRotor,
    fanCage: cage,
    binRimY: 0.93,
    binOuterR: 0.51,
    binInnerR: 0.44,
    binFloorY: 0.03,
    cupRadius: (y) => 0.32 + 0.19 * Math.pow(Math.min(Math.max(y / 0.93, 0), 1), 0.75),
  };
}
