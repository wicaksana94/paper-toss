import * as THREE from 'three';
import { buildRoom, setRoomTheme, ROOM_THEMES } from './room.js';
import { PaperToss } from './game.js';
import { sound } from './sound.js';

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
// phones render fewer pixels per inch: same look, much less GPU fill work
const pixelCap = () => Math.min(window.devicePixelRatio, Math.min(window.innerWidth, window.innerHeight) < 500 ? 1.5 : 2);
renderer.setPixelRatio(pixelCap());
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe9dfc8);
scene.fog = new THREE.Fog(0xe9dfc8, 14, 26);

const BASE_FOV = 46;
const camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.1, 60);
camera.position.set(0, 2.95, 7.65);
camera.lookAt(0, 1.15, 0.4);

function fitView() {
  // portrait phones look closer, so the basket and paper fill the middle
  const portrait = window.innerHeight > window.innerWidth;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.fov = BASE_FOV;
  camera.position.set(0, portrait ? 2.55 : 2.95, portrait ? 7.2 : 7.65);
  camera.lookAt(0, portrait ? 1.35 : 1.15, portrait ? 0.6 : 0.4);
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(pixelCap());
  renderer.setSize(window.innerWidth, window.innerHeight);
}
fitView();

// lights
scene.add(new THREE.HemisphereLight(0xffffff, 0xe3c79b, 0.85));
const sun = new THREE.DirectionalLight(0xfff4df, 2.1);
sun.position.set(4.5, 8, 5.5);
sun.castShadow = true;
const shadowSize = Math.min(window.innerWidth, window.innerHeight) < 500 ? 512 : 1024;
sun.shadow.mapSize.set(shadowSize, shadowSize);
sun.shadow.camera.left = -8;
sun.shadow.camera.right = 8;
sun.shadow.camera.top = 8;
sun.shadow.camera.bottom = -8;
sun.shadow.camera.near = 0.5;
sun.shadow.camera.far = 30;
sun.shadow.bias = -0.0008;
sun.shadow.radius = 3;
scene.add(sun);
scene.add(sun.target);
sun.target.position.set(0, 1, 0);
const fill = new THREE.DirectionalLight(0xfff6e8, 0.55);
fill.position.set(-3, 3, 8);
scene.add(fill);

const room = buildRoom(scene);
const applyRoomTheme = (index) => {
  const t = setRoomTheme(index);
  const c = new THREE.Color(t.wall);
  scene.background.copy(c);
  if (scene.fog) scene.fog.color.copy(c);
  return t;
};
applyRoomTheme(0);

const game = new PaperToss({
  scene,
  camera,
  bin: room.bin,
  // wind streaks anchor to the fan head (cage), not the fan group at the
  // floor, so they stay around the blades now that the head is high up.
  fan: room.fanCage,
  binRimY: room.binRimY,
  binOuterR: room.binOuterR,
  binInnerR: room.binInnerR,
  binFloorY: room.binFloorY,
  cupRadius: room.cupRadius,
  onRoomChange: (index) => applyRoomTheme(index),
});

// main menu: tapping a room locks that room and starts the match in it
document.getElementById('menuBest').textContent = game.best;
const roomBtns = [...document.querySelectorAll('.room-btn')];
const syncRoomBtns = () => roomBtns.forEach((b) => b.classList.toggle('off', Number(b.dataset.room) !== game.roomIndex));
roomBtns.forEach((b) => b.addEventListener('click', () => {
  sound.unlock();
  sound.click();
  game.setRoom(Number(b.dataset.room));
  syncRoomBtns();
  document.getElementById('ui').classList.remove('menu-open');
  game.startPlay();
}));
syncRoomBtns();
applyRoomTheme(game.roomIndex);

// ui buttons
document.getElementById('playAgain').addEventListener('click', () => game.restart());
// game over -> main menu: fresh run staged behind the menu, best refreshed
// so the pill shows the latest score, then pick a room to play again.
document.getElementById('menuBtn').addEventListener('click', () => {
  sound.click();
  game.toMenu();
  document.getElementById('menuBest').textContent = game.best;
  syncRoomBtns();
  document.getElementById('ui').classList.add('menu-open');
});
document.getElementById('gearBtn').addEventListener('click', () => {
  sound.click();
  document.getElementById('helpPanel').classList.toggle('hidden');
});
document.getElementById('closeHelp').addEventListener('click', () => {
  sound.click();
  document.getElementById('helpPanel').classList.add('hidden');
});

// sound toggle: icon and stored choice stay in sync
const soundBtn = document.getElementById('soundBtn');
const soundOnIcon = document.getElementById('soundOnIcon');
const soundOffIcon = document.getElementById('soundOffIcon');
function syncSoundIcon() {
  soundOnIcon.classList.toggle('hidden', sound.muted);
  soundOffIcon.classList.toggle('hidden', !sound.muted);
}
syncSoundIcon();
soundBtn.addEventListener('click', () => {
  sound.toggleMute();
  syncSoundIcon();
  if (!sound.muted) sound.click();
});

window.addEventListener('resize', fitView);

const clock = new THREE.Clock();
// The fan stands on the side the wind comes from: positive wind blows left->right,
// so its source (and the fan) is on the left; negative wind flips it to the right.
// It eases across (about 0.6 s) instead of jumping, and stays put when calm.
const FAN_X = 1.7;
let fanSide = 1; // +1 = right (source of negative wind), -1 = left
function tick() {
  const dt = Math.min(clock.getDelta(), 0.05);
  game.update(dt);
  game.spin(dt);
  const w = game.wind;
  if (w !== 0) fanSide = w > 0 ? -1 : 1;
  sound.setWind(Math.abs(w));
  const targetX = fanSide * FAN_X;
  room.fan.position.x += (targetX - room.fan.position.x) * Math.min(1, dt * 4);
  room.fan.rotation.y = -0.65 * fanSide;
  // blades spin; the white cage frame stays still (no sway)
  room.fanRotor.rotation.z -= dt * 22;
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();
