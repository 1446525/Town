// The town: streets, sidewalks, shops, houses, trees, lamp posts and the
// player character, all built from Three.js geometry.
//
// Everything is built from shared geometry and materials, and the trees and
// lamp posts are instanced, so the whole town costs very few draw calls.

import * as THREE from 'three';

export const BOUND = 32.5;   // how far the player can walk from the centre

const GROUND = 96;           // the grassy ground and the length of each street
const ROAD_HALF = 3.2;       // half the width of a street
const WALK_HALF = 5.2;       // the outer edge of the sidewalk

const SHOP_W = 4.4;
const SHOP_D = 3.6;
const HOUSE_W = 5.0;
const HOUSE_D = 4.2;

// Fronts face +Z before rotation, so a shop's door and approach point sit on
// the side facing the street.
const SHOP_DEFS = [
  { name: 'Bakery', x: -10, z: -8, rot: 0, awning: 0xd94f4f, say: 'You buy a warm bun from the Bakery — mmm.' },
  { name: 'Grocery', x: 10, z: -8, rot: 0, awning: 0x3f9e4d, say: 'You grab a cold juice at the Grocery.' },
  { name: 'Café', x: 10, z: 10, rot: Math.PI, awning: 0x2f6fb5, say: 'You sip a hot chocolate at the Café.' },
  { name: 'Bookshop', x: -10, z: 10, rot: Math.PI, awning: 0x7b5cc4, say: 'You flip through a comic at the Bookshop.' },
  { name: 'Store', x: -22, z: -8, rot: 0, awning: 0xf2a03d, say: 'You wander the Store and try on a silly hat.' }
];

const HOUSE_DEFS = [
  { name: 'Maple House', x: -20, z: -16, rot: 0, wall: 0xf3e4c3, roof: 0xb8422f, say: 'You knock at Maple House — a cat peers out of the window.' },
  { name: 'Birch House', x: -12, z: -22, rot: Math.PI, wall: 0xe9dcc2, roof: 0x3f6b9e, say: 'You knock at Birch House — someone is baking cookies inside.' },
  { name: 'Cedar House', x: 20, z: -16, rot: 0, wall: 0xf0d9c8, roof: 0x8a4a2f, say: 'You knock at Cedar House — a dog barks hello.' },
  { name: 'Elm House', x: 12, z: -22, rot: Math.PI, wall: 0xdfe6ef, roof: 0xa8452f, say: 'You knock at Elm House — a radio is playing jazz.' },
  { name: 'Pine House', x: -20, z: 18, rot: Math.PI, wall: 0xf3e4c3, roof: 0x2f7a5c, say: 'You knock at Pine House — a kid peeks out and giggles.' },
  { name: 'Oak House', x: -12, z: 24, rot: 0, wall: 0xf0d9c8, roof: 0x6d4a2f, say: 'You knock at Oak House — the kettle whistles inside.' },
  { name: 'Willow House', x: 20, z: 18, rot: Math.PI, wall: 0xdfe6ef, roof: 0x3f6b9e, say: 'You knock at Willow House — someone waves from upstairs.' },
  { name: 'Ash House', x: 12, z: 24, rot: 0, wall: 0xe9dcc2, roof: 0xb8422f, say: 'You knock at Ash House — a parrot squawks "hello!"' }
];

/// Builds the whole town. Returns the group to add to the scene, the
/// collision boxes, and the shops and houses with their approach points.
export function buildTown() {
  const root = new THREE.Group();
  const obstacles = [];

  const sky = addSky(root);

  // Painted canvas textures give the grass, the streets and the paving their
  // detail without any image files to load.
  const speckle = (ctx, w, h, count, colors, seed) => {
    let state = seed;
    const rand = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 4294967296;
    };
    for (let i = 0; i < count; i += 1) {
      ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
      const size = 1 + rand() * 3.5;
      ctx.fillRect(rand() * w, rand() * h, size, size);
    }
  };

  const canvasTex = (w, h, draw) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    draw(canvas.getContext('2d'), w, h);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  };

  const grassTex = canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#6fae62';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 900, ['#63a257', '#7cbb6e', '#68a95c', '#86c478'], 11);
    speckle(ctx, w, h, 70, ['#8fcb80', '#5c9a52'], 23);
  });
  grassTex.repeat.set(22, 22);

  const pavingTex = canvasTex(64, 64, (ctx, w, h) => {
    ctx.fillStyle = '#c5cbd3';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 80, ['#b8bec7', '#d1d7de'], 31);
    ctx.strokeStyle = '#9aa1ab';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w - 2, h - 2);
  });
  const pavingAlong = pavingTex;
  pavingAlong.repeat.set(48, 1);
  const pavingAcross = pavingTex.clone();
  pavingAcross.repeat.set(1, 21);
  pavingAcross.needsUpdate = true;

  const roadTex = (alongX) => canvasTex(128, 32, (ctx, w, h) => {
    ctx.fillStyle = '#3b414b';
    ctx.fillRect(0, 0, w, h);
    speckle(ctx, w, h, 180, ['#343a43', '#454c57', '#3f454f'], 41);
    ctx.fillStyle = '#dfe4ea';
    if (alongX) {
      ctx.fillRect(0, 2, w, 1.5);
      ctx.fillRect(0, h - 3.5, w, 1.5);
      ctx.fillStyle = '#f2c23d';
      ctx.fillRect(10, h / 2 - 1.5, 70, 3);
    } else {
      ctx.fillRect(2, 0, 1.5, h);
      ctx.fillRect(w - 3.5, 0, 1.5, h);
      ctx.fillStyle = '#f2c23d';
      ctx.fillRect(w / 2 - 1.5, 10, 3, 70);
    }
  });

  const roadXTex = roadTex(true);
  roadXTex.repeat.set(12, 1);
  const roadZTex = roadTex(false);
  roadZTex.repeat.set(1, 12);

  const grass = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 });
  const asphaltX = new THREE.MeshStandardMaterial({ map: roadXTex, roughness: 0.95 });
  const asphaltZ = new THREE.MeshStandardMaterial({ map: roadZTex, roughness: 0.95 });
  const paving = new THREE.MeshStandardMaterial({ map: pavingAlong, roughness: 0.9 });
  const pavingCut = new THREE.MeshStandardMaterial({ map: pavingAcross, roughness: 0.9 });
  const paint = new THREE.MeshStandardMaterial({ color: 0xe8ecf0, roughness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0xa8dcf0,
    emissive: 0x3d6076,
    emissiveIntensity: 1.0,
    roughness: 0.25
  });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x33507e, roughness: 0.7 });
  const slate = new THREE.MeshStandardMaterial({ color: 0x4a5568, roughness: 0.8 });

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND, GROUND), grass);
  ground.rotation.x = -Math.PI / 2;
  root.add(ground);

  const roadX = new THREE.Mesh(new THREE.BoxGeometry(GROUND, 0.06, ROAD_HALF * 2), asphaltX);
  roadX.position.y = 0.03;
  const roadZ = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF * 2, 0.06, GROUND), asphaltZ);
  roadZ.position.y = 0.03;
  root.add(roadX, roadZ);

  // Sidewalks along every street, cut short where they meet.
  const walkDepth = WALK_HALF - ROAD_HALF;
  const walkMid = ROAD_HALF + walkDepth / 2;
  const sideLength = GROUND / 2 - WALK_HALF;
  const sideMid = GROUND / 4 + WALK_HALF / 2;
  for (const side of [-1, 1]) {
    const along = new THREE.Mesh(new THREE.BoxGeometry(GROUND, 0.1, walkDepth), paving);
    along.position.set(0, 0.05, side * walkMid);
    root.add(along);
    for (const end of [-1, 1]) {
      const across = new THREE.Mesh(new THREE.BoxGeometry(walkDepth, 0.1, sideLength), pavingCut);
      across.position.set(side * walkMid, 0.05, end * sideMid);
      root.add(across);
    }
  }

  // Crosswalks on the four approaches to the middle of town.
  for (const side of [-1, 1]) {
    for (let i = -2; i <= 2; i += 1) {
      const stripes = new THREE.Mesh(new THREE.BoxGeometry(walkDepth - 0.2, 0.02, 0.5), paint);
      stripes.position.set(side * walkMid, 0.065, i * 1.1);
      const stripesZ = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.02, walkDepth - 0.2), paint);
      stripesZ.position.set(i * 1.1, 0.065, side * walkMid);
      root.add(stripes, stripesZ);
    }
  }

  const shops = [];
  for (const def of SHOP_DEFS) {
    const group = createShop(def, glass, doorMat, slate);
    group.position.set(def.x, 0, def.z);
    group.rotation.y = def.rot;
    root.add(group);
    obstacles.push({ x: def.x, z: def.z, hx: SHOP_W / 2, hz: SHOP_D / 2 });
    shops.push({
      name: def.name,
      x: def.x,
      z: def.z,
      ax: def.x + Math.sin(def.rot) * (SHOP_D / 2 + 1.4),
      az: def.z + Math.cos(def.rot) * (SHOP_D / 2 + 1.4),
      say: def.say
    });
  }

  const houses = [];
  for (const def of HOUSE_DEFS) {
    const group = createHouse(def, glass, doorMat);
    group.position.set(def.x, 0, def.z);
    group.rotation.y = def.rot;
    root.add(group);
    obstacles.push({ x: def.x, z: def.z, hx: HOUSE_W / 2, hz: HOUSE_D / 2 });
    houses.push({
      name: def.name,
      x: def.x,
      z: def.z,
      ax: def.x + Math.sin(def.rot) * (HOUSE_D / 2 + 1.4),
      az: def.z + Math.cos(def.rot) * (HOUSE_D / 2 + 1.4),
      say: def.say
    });
  }

  const park = addPark(root, obstacles);
  const parkSpots = park.spots;
  addTrees(root, obstacles, shops, houses);
  const lamps = addLamps(root, obstacles);
  const villagers = addTownsfolk(root);

  return {
    root, obstacles, shops, houses, parkSpots, villagers,
    clouds: sky.clouds, sky, glass,
    lampBulb: lamps.bulbMat, lampHalo: lamps.haloMat,
    fountain: park.fountain
  };
}

/// A few villagers who wander up and down the sidewalks on routes of their
/// own. Returns them so the scene can walk them along.
function addTownsfolk(root) {
  const routes = [
    { start: [3.7, -18], end: [3.7, 18], coat: 0x6a8fd8, hair: 0x3b2a1e, skin: 0xf2c9a0 },
    { start: [-3.7, 16], end: [-3.7, -16], coat: 0xd87a6a, hair: 0x2b2118, skin: 0xe8b98f },
    { start: [22, 3.7], end: [-22, 3.7], coat: 0x7ab86a, hair: 0x6b4a2a, skin: 0xf2c9a0 },
    { start: [18, -3.7], end: [-18, -3.7], coat: 0xb98ad8, hair: 0x1f1a16, skin: 0xd9a67d }
  ];

  const villagers = [];
  for (const def of routes) {
    const model = createVillager(def);
    model.group.position.set(def.start[0], 0.1, def.start[1]);
    root.add(model.group);
    const dx = def.end[0] - def.start[0];
    const dz = def.end[1] - def.start[1];
    villagers.push({
      group: model.group,
      rig: model.rig,
      legs: model.legs,
      arms: model.arms,
      start: def.start,
      end: def.end,
      x: def.start[0],
      z: def.start[1],
      heading: Math.atan2(dx, dz),
      toEnd: true,
      phase: 0,
      speed: 1.1
    });
  }
  return villagers;
}

/// One villager, built from primitives like the courier.
function createVillager(def) {
  const group = new THREE.Group();
  const rig = new THREE.Group();
  group.add(rig);

  const skin = new THREE.MeshStandardMaterial({ color: def.skin, roughness: 0.85 });
  const coat = new THREE.MeshStandardMaterial({ color: def.coat, roughness: 0.75 });
  const trousers = new THREE.MeshStandardMaterial({ color: 0x3c4454, roughness: 0.85 });
  const shoes = new THREE.MeshStandardMaterial({ color: 0x2b2622, roughness: 0.8 });
  const hair = new THREE.MeshStandardMaterial({ color: def.hair, roughness: 0.95 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.56, 0.28), coat);
  torso.position.y = 1.08;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), skin);
  head.position.y = 1.56;
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6),
    hair
  );
  hairCap.position.y = 1.57;
  rig.add(torso, head, hairCap);

  const legs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(0.12 * side, 0.8, 0);
    const shin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.68, 0.17), trousers);
    shin.position.y = -0.34;
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.11, 0.28), shoes);
    shoe.position.set(0, -0.72, 0.04);
    leg.add(shin, shoe);
    rig.add(leg);
    legs.push(leg);
  }

  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0.3 * side, 1.32, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.5, 0.13), coat);
    sleeve.position.y = -0.25;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), skin);
    hand.position.y = -0.52;
    arm.add(sleeve, hand);
    rig.add(arm);
    arms.push(arm);
  }

  return { group, rig, legs, arms };
}

function createShop(def, glass, doorMat, slate) {
  const group = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xf2e8d5, roughness: 0.85 });
  const awningMat = new THREE.MeshStandardMaterial({ color: def.awning, roughness: 0.7 });
  const height = 3.0;

  const body = new THREE.Mesh(new THREE.BoxGeometry(SHOP_W, height, SHOP_D), wallMat);
  body.position.y = height / 2;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(SHOP_W + 0.3, 0.3, SHOP_D + 0.3), slate);
  roof.position.y = height + 0.15;
  const sign = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.62, 0.14), slate);
  sign.position.set(0.5, height + 0.55, SHOP_D / 2 + 0.02);
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(2.7, 0.56),
    new THREE.MeshBasicMaterial({ map: signTexture(def.name, def.awning) })
  );
  label.position.set(0.5, height + 0.55, SHOP_D / 2 + 0.1);
  const awning = new THREE.Mesh(new THREE.BoxGeometry(SHOP_W - 0.3, 0.14, 1.3), awningMat);
  awning.position.set(0, 2.5, SHOP_D / 2 + 0.55);
  awning.rotation.x = 0.24;
  const pane = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.25, 0.12), glass);
  pane.position.set(0.75, 1.55, SHOP_D / 2 + 0.02);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.9, 0.12), doorMat);
  door.position.set(-1.35, 0.95, SHOP_D / 2 + 0.03);

  group.add(body, roof, sign, label, awning, pane, door);
  return group;
}

/// A shop signboard with the shop's name painted on it.
function signTexture(name, accent) {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1c2027';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = `#${new THREE.Color(accent).getHexString()}`;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px -apple-system, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, canvas.width / 2, canvas.height / 2 + 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/// The sky: a painted dome overhead with a soft sun and a few clouds that
/// drift by. Returns the handles the day and night cycle needs — paint the
/// sky again, the sun and clouds to dim, and the clouds' group to drift.
function addSky(root) {
  const gradient = document.createElement('canvas');
  gradient.width = 16;
  gradient.height = 256;
  const ctx = gradient.getContext('2d');
  const paint = (top, middle, low, horizon) => {
    const fill = ctx.createLinearGradient(0, 0, 0, gradient.height);
    fill.addColorStop(0, top.getStyle());
    fill.addColorStop(0.5, middle.getStyle());
    fill.addColorStop(0.82, low.getStyle());
    fill.addColorStop(1, horizon.getStyle());
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, gradient.width, gradient.height);
  };
  paint(
    new THREE.Color(0x3f86d2),
    new THREE.Color(0x8ec5ee),
    new THREE.Color(0xcfe8f7),
    new THREE.Color(0xf2ece0)
  );
  const skyTex = new THREE.CanvasTexture(gradient);
  skyTex.colorSpace = THREE.SRGBColorSpace;

  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(180, 32, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false })
  );
  root.add(sky);

  const sunMat = new THREE.MeshBasicMaterial({ color: 0xfff8d8, fog: false, transparent: true });
  const sun = new THREE.Mesh(new THREE.CircleGeometry(11, 24), sunMat);
  sun.position.set(90, 120, 50);
  sun.lookAt(0, 0, 0);
  root.add(sun);

  const clouds = new THREE.Group();
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const cloudGeo = new THREE.IcosahedronGeometry(1, 1);
  const puffs = [
    [-40, 52, -70, 9], [-30, 54, -72, 7], [-48, 53, -68, 6],
    [30, 60, -80, 10], [40, 62, -82, 8], [22, 59, -78, 6],
    [-70, 46, 20, 8], [-62, 48, 24, 6],
    [64, 50, 30, 8], [56, 52, 34, 6]
  ];
  for (const [x, y, z, size] of puffs) {
    const puff = new THREE.Mesh(cloudGeo, cloudMat);
    puff.position.set(x, y, z);
    puff.scale.set(size, size * 0.42, size * 0.8);
    clouds.add(puff);
  }
  root.add(clouds);
  return { clouds, paint, skyTex, sunMat, cloudMat };
}

function createHouse(def, glass, doorMat) {
  const group = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ color: def.wall, roughness: 0.9 });
  const roofMat = new THREE.MeshStandardMaterial({ color: def.roof, roughness: 0.8, flatShading: true });
  const height = 3.4;

  const body = new THREE.Mesh(new THREE.BoxGeometry(HOUSE_W, height, HOUSE_D), wallMat);
  body.position.y = height / 2;

  // A four-sided cone, turned a quarter, is a square-based pyramid roof.
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), roofMat);
  roof.rotation.y = Math.PI / 4;
  roof.scale.set((HOUSE_W / 2 + 0.35) / 0.7071, 1.9, (HOUSE_D / 2 + 0.35) / 0.7071);
  roof.position.y = height + 0.95;

  const chimney = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 1.3, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x8d4a3a, roughness: 0.9 })
  );
  chimney.position.set(1.4, height + 1.5, -1.0);

  const door = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.85, 0.12), doorMat);
  door.position.set(0, 0.93, HOUSE_D / 2 + 0.03);

  const step = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.16, 0.8),
    new THREE.MeshStandardMaterial({ color: 0xb9bfc7, roughness: 0.9 })
  );
  step.position.set(0, 0.08, HOUSE_D / 2 + 0.45);

  group.add(body, roof, chimney, door, step);

  for (const x of [-1.55, 1.55]) {
    for (const y of [1.55, 2.65]) {
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.1), glass);
      pane.position.set(x, y, HOUSE_D / 2 + 0.02);
      group.add(pane);
    }
  }
  return group;
}

function addTrees(root, obstacles, shops, houses) {
  const approachPoints = [...shops, ...houses].map((p) => ({ x: p.ax, z: p.az }));

  // A fixed seed keeps the town the same on every run.
  let seed = 12345;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const placed = [];
  let attempts = 0;
  while (placed.length < 26 && attempts < 500) {
    attempts += 1;
    const x = (rand() - 0.5) * 62;
    const z = (rand() - 0.5) * 62;
    // Trees stand out in the four corners, so the middle of town stays open
    // to walk about in.
    if (Math.abs(x) < 14 || Math.abs(z) < 14) continue;

    let ok = true;
    for (const o of obstacles) {
      if (Math.abs(x - o.x) < o.hx + 1.8 && Math.abs(z - o.z) < o.hz + 1.8) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (const p of approachPoints) {
      if (Math.hypot(x - p.x, z - p.z) < 2.6) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (const p of placed) {
      if (Math.hypot(x - p.x, z - p.z) < 4.2) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    placed.push({ x, z, scale: 0.8 + rand() * 0.5, tint: rand() });
    obstacles.push({ x, z, hx: 0.35, hz: 0.35 });
  }

  const count = placed.length;
  if (count === 0) return;

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.5, 6);
  trunkGeo.translate(0, 0.75, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.95 });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);

  const canopyGeo = new THREE.IcosahedronGeometry(1, 0);
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    flatShading: true
  });
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, count);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  placed.forEach((tree, index) => {
    dummy.rotation.set(0, tree.tint * Math.PI * 2, 0);
    dummy.position.set(tree.x, 0, tree.z);
    dummy.scale.setScalar(tree.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(index, dummy.matrix);

    dummy.position.set(tree.x, 2.4 * tree.scale, tree.z);
    dummy.scale.set(1.45 * tree.scale, 1.3 * tree.scale, 1.45 * tree.scale);
    dummy.updateMatrix();
    canopies.setMatrixAt(index, dummy.matrix);

    color.setHSL(0.29 + tree.tint * 0.06, 0.52, 0.33 + tree.tint * 0.09);
    canopies.setColorAt(index, color);
  });

  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  root.add(trunks, canopies);
}

/// The playground and little park on the west side of the horizontal street:
/// a fountain, a swing set, a slide, a roundabout, a sandbox and two
/// benches. Returns the spots a visitor can play at.
function addPark(root, obstacles) {
  const spots = [];
  const wood = new THREE.MeshStandardMaterial({ color: 0xb07a4a, roughness: 0.85 });
  const red = new THREE.MeshStandardMaterial({ color: 0xd9534f, roughness: 0.6 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf2c23d, roughness: 0.6 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x4a86c8, roughness: 0.6 });
  const stone = new THREE.MeshStandardMaterial({ color: 0xb9bfc7, roughness: 0.9 });
  const water = new THREE.MeshStandardMaterial({ color: 0x6fc2e8, roughness: 0.2, metalness: 0.1 });
  const sand = new THREE.MeshStandardMaterial({ color: 0xe8d5a8, roughness: 1 });

  const group = new THREE.Group();
  root.add(group);
  const place = (mesh, x, y, z, rotY = 0) => {
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    group.add(mesh);
    return mesh;
  };
  const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  const cyl = (r1, r2, h, mat, seg = 10) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);

  // The fountain in the middle of the park.
  place(cyl(1.7, 1.9, 0.5, stone, 16), -25, 0.25, 9);
  place(cyl(1.45, 1.45, 0.1, water, 16), -25, 0.52, 9);
  place(cyl(0.22, 0.3, 1.5, stone, 8), -25, 0.75, 9);
  const fountain = place(new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), water), -25, 1.6, 9);
  obstacles.push({ x: -25, z: 9, hx: 1.9, hz: 1.9 });
  spots.push({ name: 'Fountain', x: -25, z: 6.5, say: 'You dip your hand in the fountain — cool water.' });

  // The swing set.
  for (const side of [-1.5, 1.5]) place(cyl(0.08, 0.08, 2.6, blue, 6), -28.5 + side, 1.3, 5.6);
  place(box(3.4, 0.12, 0.12, blue), -28.5, 2.6, 5.6);
  for (const side of [-0.75, 0.75]) {
    place(box(0.04, 1.9, 0.04, stone), -28.5 + side, 1.55, 5.6);
    place(box(0.5, 0.08, 0.24, red), -28.5 + side, 0.6, 5.6);
  }
  obstacles.push({ x: -28.5, z: 5.6, hx: 1.8, hz: 0.5 });
  spots.push({ name: 'Swing', x: -28.5, z: 7.0, say: 'You swing high on the swing — wheee!' });

  // The slide: a little tower, a ladder and the ramp down.
  place(box(1.2, 0.2, 1.2, wood), -21.5, 2.0, 6.2);
  place(box(0.9, 2.0, 0.9, yellow), -21.5, 1.0, 6.6);
  const ramp = place(box(0.9, 0.14, 3.4, red), -21.5, 1.05, 4.4);
  ramp.rotation.x = -0.55;
  obstacles.push({ x: -21.5, z: 5.6, hx: 0.9, hz: 1.0 });
  spots.push({ name: 'Slide', x: -21.5, z: 7.2, say: 'You zip down the slide — wheee!' });

  // The roundabout.
  place(cyl(1.4, 1.4, 0.25, red, 16), -22, 0.28, 11.5);
  place(cyl(0.1, 0.1, 1.1, yellow, 8), -22, 0.95, 11.5);
  for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    place(box(2.2, 0.08, 0.08, yellow), -22, 1.3, 11.5, angle);
  }
  obstacles.push({ x: -22, z: 11.5, hx: 1.4, hz: 1.4 });
  spots.push({ name: 'Roundabout', x: -22, z: 9.6, say: 'You spin round and round on the roundabout.' });

  // The sandbox.
  for (const [dx, dz, w, d] of [
    [0, 1.3, 2.8, 0.25],
    [0, -1.3, 2.8, 0.25],
    [1.3, 0, 0.25, 2.4],
    [-1.3, 0, 0.25, 2.4]
  ]) {
    place(box(w, 0.35, d, blue), -28 + dx, 0.18, 11.8 + dz);
  }
  place(box(2.4, 0.3, 2.4, sand), -28, 0.15, 11.8);
  obstacles.push({ x: -28, z: 11.8, hx: 1.55, hz: 1.55 });
  spots.push({ name: 'Sandbox', x: -28, z: 9.8, say: 'You build a sand castle in the sandbox.' });

  // Two benches to sit on.
  for (const x of [-29.9, -20.2]) {
    place(box(0.8, 0.1, 1.8, wood), x, 0.45, 8.5);
    place(box(0.12, 0.55, 1.8, wood), x + (x < -25 ? -0.38 : 0.38), 0.75, 8.5);
    for (const dz of [-0.75, 0.75]) place(box(0.7, 0.45, 0.12, stone), x, 0.22, 8.5 + dz);
    obstacles.push({ x, z: 8.5, hx: 0.5, hz: 1.0 });
  }
  spots.push({ name: 'Bench', x: -28.3, z: 8.5, say: 'You sit on the bench by the fountain and watch the clouds.' });
  spots.push({ name: 'Bench', x: -21.4, z: 8.5, say: 'You sit on the bench by the roundabout and listen to the birds.' });

  // Flowers along the edge of the park, just for the colour.
  const blossom = [0xf783ac, 0xf6c34d, 0xffffff, 0xd98ef0];
  for (let i = 0; i < 8; i += 1) {
    const x = -29 + (i % 4) * 2.9 + (i > 3 ? 0.4 : 0);
    const z = i > 3 ? 13.9 : 3.9;
    place(cyl(0.03, 0.03, 0.35, new THREE.MeshStandardMaterial({ color: 0x3f8f4f, roughness: 0.9 }), 5), x, 0.18, z);
    place(new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 8, 6),
      new THREE.MeshStandardMaterial({ color: blossom[i % blossom.length], roughness: 0.7 })
    ), x, 0.42, z);
  }

  return { spots, fountain };
}

function addLamps(root, obstacles) {
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.11, 4.2, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b303a, roughness: 0.6, metalness: 0.3 });
  const bulbGeo = new THREE.SphereGeometry(0.22, 10, 8);
  // Off-white by day; the night cycle turns it warm yellow and lights the
  // glow around it.
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xcfc8b6 });
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xffe9a8,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false
  });

  const spots = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      spots.push([sx * 4.4, sz * 12], [sx * 12, sz * 4.4]);
      spots.push([sx * 4.4, sz * 24], [sx * 24, sz * 4.4]);
    }
  }

  const halos = new THREE.InstancedMesh(new THREE.SphereGeometry(0.75, 10, 8), haloMat, spots.length);
  const dummy = new THREE.Object3D();
  spots.forEach(([x, z], index) => {
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.set(x, 2.1, z);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(x, 4.3, z);
    root.add(pole, bulb);
    dummy.position.set(x, 4.3, z);
    dummy.updateMatrix();
    halos.setMatrixAt(index, dummy.matrix);
    obstacles.push({ x, z, hx: 0.22, hz: 0.22 });
  });
  halos.instanceMatrix.needsUpdate = true;
  root.add(halos);

  return { bulbMat, haloMat };
}

/// The player character, built from primitives. Its front is +Z, so the
/// group's rotation.y is the heading the game turns.
export function createPlayer() {
  const group = new THREE.Group();
  const rig = new THREE.Group();
  group.add(rig);

  const skin = new THREE.MeshStandardMaterial({ color: 0xf0c49c, roughness: 0.85 });
  const coat = new THREE.MeshStandardMaterial({ color: 0xf6c22c, roughness: 0.65 });
  const jeans = new THREE.MeshStandardMaterial({ color: 0x35507a, roughness: 0.85 });
  const shoe = new THREE.MeshStandardMaterial({ color: 0xb8422f, roughness: 0.75 });
  const hair = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.95 });
  const pack = new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.8 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xd94f4f, roughness: 0.7 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.3), coat);
  torso.position.y = 1.12;

  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.2, 0.27), jeans);
  hips.position.y = 0.76;

  const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 0.18), pack);
  backpack.position.set(0, 1.14, -0.23);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), skin);
  head.position.y = 1.62;

  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.215, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    hair
  );
  hairCap.position.y = 1.62;

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.1, 16), capMat);
  cap.position.y = 1.77;
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.2), capMat);
  brim.position.set(0, 1.74, 0.2);

  rig.add(torso, hips, backpack, head, hairCap, cap, brim);

  const legs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(0.14 * side, 0.82, 0);
    const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.72, 0.19), jeans);
    thigh.position.y = -0.35;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.12, 0.32), shoe);
    foot.position.set(0, -0.76, 0.05);
    leg.add(thigh, foot);
    rig.add(leg);
    legs.push(leg);
  }

  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(0.31 * side, 1.36, 0);
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.52, 0.14), coat);
    sleeve.position.y = -0.26;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), skin);
    hand.position.y = -0.55;
    arm.add(sleeve, hand);
    rig.add(arm);
    arms.push(arm);
  }

  let phase = 0;

  return {
    group,
    /// Swings the limbs while walking and settles them when standing still.
    animate(dt, speed) {
      const amount = Math.min(Math.abs(speed) / 3.4, 1);
      if (amount > 0.04) {
        phase += dt * (7 + amount * 3);
        const swing = Math.sin(phase) * 0.62 * amount;
        legs[0].rotation.x = swing;
        legs[1].rotation.x = -swing;
        arms[0].rotation.x = -swing * 0.85;
        arms[1].rotation.x = swing * 0.85;
        rig.position.y = Math.abs(Math.sin(phase)) * 0.05 * amount;
        rig.rotation.x = -0.06 * amount * Math.sign(speed);
      } else {
        const settle = Math.exp(-dt * 12);
        phase = 0;
        for (const limb of [...legs, ...arms]) limb.rotation.x *= settle;
        rig.position.y *= settle;
        rig.rotation.x *= settle;
      }
    }
  };
}
