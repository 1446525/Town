// The starting screen: a turning diorama of the town, the title, how to play
// and the button that starts the game.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { addButton, addText, clearHUD } from '../hud.js';
import { registerIcons } from '../icons.js';
import { TownScene } from './TownScene.js';

export class BootScene extends Scene {
  create() {
    registerIcons([
      'play', 'settings', 'bot', 'hand', 'arrow-up', 'arrow-down',
      'rotate-ccw', 'rotate-cw', 'navigation'
    ]);

    this.root.background = new THREE.Color(0x9fd0ef);
    this.root.add(new THREE.AmbientLight(0xffffff, 1.15));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(8, 14, 6);
    this.root.add(sun);

    this.diorama = new THREE.Group();
    this.root.add(this.diorama);

    const grass = new THREE.Mesh(
      new THREE.CylinderGeometry(5.4, 5.6, 0.5, 36),
      new THREE.MeshStandardMaterial({ color: 0x6fae62, roughness: 1 })
    );
    grass.position.y = -0.25;
    this.diorama.add(grass);

    const wallMats = [0xf3e4c3, 0xf0d9c8, 0xdfe6ef, 0xe9dcc2].map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 })
    );
    const roofMats = [0xb8422f, 0x3f6b9e, 0x2f7a5c, 0x8a4a2f].map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true })
    );
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x33507e, roughness: 0.7 });

    const houses = [
      [-2.4, 0.8, 1.9, 0],
      [2.0, -1.6, 2.2, 1],
      [0.4, 2.6, 1.5, 2],
      [2.6, 1.8, 1.3, 3]
    ];
    for (const [x, z, scale, index] of houses) {
      const house = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.6, 2.2), wallMats[index]);
      body.position.y = 1.3;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(1, 1, 4), roofMats[index]);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(2.05, 1.5, 1.9);
      roof.position.y = 3.35;
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.1, 0.1), doorMat);
      door.position.set(0, 0.55, 1.13);
      house.add(body, roof, door);
      house.position.set(x, 0, z);
      house.rotation.y = index * 0.7;
      house.scale.setScalar(scale);
      this.diorama.add(house);
    }

    const trunkGeo = new THREE.CylinderGeometry(0.12, 0.18, 1.1, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.95 });
    const canopyGeo = new THREE.IcosahedronGeometry(0.8, 0);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x3f8f4f, roughness: 0.85, flatShading: true });
    const trees = [
      [-3.6, -1.4, 1.1],
      [3.7, 0.4, 0.9],
      [-1.0, -3.2, 1.0],
      [1.2, -3.4, 0.8],
      [-4.0, 1.6, 0.8]
    ];
    for (const [x, z, scale] of trees) {
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 0.55;
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      canopy.position.y = 1.6;
      tree.add(trunk, canopy);
      tree.position.set(x, 0, z);
      tree.scale.setScalar(scale);
      this.diorama.add(tree);
    }

    this.title = addText('Town', {
      top: 'calc(env(safe-area-inset-top) + 46px)',
      left: '0',
      right: '0',
      textAlign: 'center',
      fontSize: '46px',
      fontWeight: '800',
      letterSpacing: '-0.02em',
      color: '#ffffff',
      textShadow: '0 2px 14px rgba(0, 0, 0, 0.35)'
    });

    this.subtitle = addText('Wander the shops, the houses and the playground.', {
      top: 'calc(env(safe-area-inset-top) + 108px)',
      left: '24px',
      right: '24px',
      textAlign: 'center',
      fontSize: '16px',
      fontWeight: '600',
      color: '#ffffff',
      textShadow: '0 1px 8px rgba(0, 0, 0, 0.45)'
    });

    this.help = addText(
      'F walk forward · B backwards · L turn left · R turn right · E play with things\n' +
      'Arrow keys and WASD work too. Nothing is required — wander and have fun. Or paste an AI key in settings and let it drive.',
      {
        bottom: 'calc(env(safe-area-inset-bottom) + 148px)',
        left: '20px',
        right: '20px',
        textAlign: 'center',
        fontSize: '13px',
        fontWeight: '500',
        lineHeight: '1.5',
        whiteSpace: 'pre-line',
        color: '#ffffff',
        textShadow: '0 1px 6px rgba(0, 0, 0, 0.5)'
      }
    );

    this.startButton = addButton({
      icon: 'play',
      label: 'Start',
      onPress: () => this.game.start(TownScene),
      style: {
        position: 'absolute',
        left: '50%',
        bottom: 'calc(env(safe-area-inset-bottom) + 44px)',
        width: '84px',
        height: '84px',
        marginLeft: '-42px',
        backgroundColor: 'rgba(14, 18, 26, 0.62)'
      }
    });
  }

  update(dt) {
    this.diorama.rotation.y += dt * 0.25;
  }

  resize(width, height) {
    const camera = this.game.camera;
    camera.position.set(0, 5.5, width < height ? 17 : 12);
    camera.lookAt(0, 1.2, 0);
  }

  dispose() {
    clearHUD();
  }
}
