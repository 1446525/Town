// The town at play: wander the courier around the streets, the shops, the
// houses and the playground, and interact with whatever looks fun — with the
// keyboard, the on-screen controls, or an AI the player plugs their own API
// key into. Nothing is required; the AI is free to do what it likes.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { addButton, clearHUD } from '../hud.js';
import { registerIcons } from '../icons.js';
import { haptic } from '../haptics.js';
import { startAudio, stopAudio, footstep, whoosh, chime } from '../sound.js';
import {
  loadSettings, saveSettings, requestAction,
  fetchGroqModels, fetchOpenRouterModels, fetchNvidiaModels, fetchHordeModels,
  FALLBACK_GROQ_MODELS, FALLBACK_OPENROUTER_MODELS, FALLBACK_NVIDIA_MODELS, shortModelName
} from '../ai.js';
import { buildTown, createPlayer, BOUND } from '../town.js';

const PLAYER_RADIUS = 0.42;
const WALK_SPEED = 3.6;
const BACK_SPEED = 2.2;
const TURN_SPEED = 2.5;
const INTERACT_RANGE = 3.5;   // how close you must be to play with a thing
const STOP_AHEAD = 2.5;        // a forward step stops dead at a thing this near its line
const SENSOR_RANGE = 10;      // how far around the courier the AI's senses look

// The AI's letters are exact moves on the map: one F walks exactly 5 m, one
// B walks exactly 2 m and one L or R turns exactly a quarter turn, so its
// coordinates always match where it really ends up.
const AI_F_STEP = 5;
const AI_B_STEP = 2;
const AI_DURATION = {
  F: AI_F_STEP / WALK_SPEED,
  B: AI_B_STEP / BACK_SPEED,
  L: (Math.PI / 2) / TURN_SPEED,
  R: (Math.PI / 2) / TURN_SPEED
};

// At least this many seconds between two prompts: 10 requests a minute is
// the limit, so one every 6.5 seconds stays under it.
const AI_MIN_INTERVAL = 6.5;

// How long a whole day and night lasts: midday to dusk, into the night,
// to dawn and back to midday.
const DAY_LENGTH = 120;

// The sky's colours at each part of the day: midday, dusk, night, dawn and
// midday again. The sun, the street lamps and the windows follow them.
const SKY_KEYS = [
  { at: 0, top: 0x3f86d2, mid: 0x8ec5ee, low: 0xcfe8f7, horizon: 0xf2ece0 },
  { at: 0.25, top: 0x3a3a78, mid: 0xa5658c, low: 0xf19a6e, horizon: 0xfbd3a0 },
  { at: 0.5, top: 0x080e2a, mid: 0x101a40, low: 0x1c2752, horizon: 0x2c3566 },
  { at: 0.75, top: 0x3f4a8c, mid: 0xc08890, low: 0xf3b488, horizon: 0xfde0b0 },
  { at: 1, top: 0x3f86d2, mid: 0x8ec5ee, low: 0xcfe8f7, horizon: 0xf2ece0 }
];

// Scratch colours for the day and night cycle, reused every frame.
const _mixA = new THREE.Color();
const _mixB = new THREE.Color();
const _skyTop = new THREE.Color();
const _skyMid = new THREE.Color();
const _skyLow = new THREE.Color();
const _skyHorizon = new THREE.Color();

const KEY_CODES = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'KeyF', 'KeyB', 'KeyL', 'KeyR', 'KeyE', 'Space'
]);

const COARSE = typeof window !== 'undefined' &&
  window.matchMedia('(any-pointer: coarse)').matches;

const DIRECTIONS = [
  'ahead', 'ahead-left', 'left', 'behind-left',
  'behind', 'behind-right', 'right', 'ahead-right'
];

export class TownScene extends Scene {
  create() {
    this.alive = true;
    registerIcons([
      'settings', 'bot', 'hand', 'arrow-up', 'arrow-down',
      'rotate-ccw', 'rotate-cw', 'navigation'
    ]);

    this.root.background = new THREE.Color(0xc9e4f4);
    this.root.fog = new THREE.Fog(0xc9e4f4, 60, 140);

    // A sky-blue hemisphere fill and a warm sun: soft shade in the shadows
    // and bright faces where the sun catches them. The day and night cycle
    // dims and tints both as the sky moves into night.
    this.hemi = new THREE.HemisphereLight(0xd6ecff, 0x6a9a5e, 1.0);
    this.root.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2d8, 2.6);
    this.sun.position.set(18, 26, 12);
    this.root.add(this.sun);

    this.world = buildTown();
    this.root.add(this.world.root);
    this.clouds = this.world.clouds;
    this.fountain = this.world.fountain;
    this.villagers = this.world.villagers;
    this.sky = this.world.sky;
    this.windowGlass = this.world.glass;
    this.lampBulb = this.world.lampBulb;
    this.lampHalo = this.world.lampHalo;
    this.skyTime = 0;
    this.dayTime = 0;
    this.skyDrawn = -1;

    this.avatar = createPlayer();
    this.root.add(this.avatar.group);
    this.player = { x: 0, z: 6.5, heading: Math.PI };
    this.stepDistance = 0;
    startAudio();

    // A soft blob shadow instead of a real shadow map.
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.6, 20),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.13;
    this.root.add(this.shadow);

    // Everything there is to visit: the shops, the houses, and the things in
    // the playground, each with its own line. The AI is free to wander.
    this.things = [];
    for (const shop of this.world.shops) {
      this.things.push({
        name: shop.name,
        kind: 'shop',
        x: shop.ax,
        z: shop.az,
        say: shop.say
      });
    }
    for (const house of this.world.houses) {
      this.things.push({
        name: house.name,
        kind: 'house',
        x: house.ax,
        z: house.az,
        say: house.say
      });
    }
    for (const spot of this.world.parkSpots) {
      this.things.push({
        name: spot.name,
        kind: 'play',
        x: spot.x,
        z: spot.z,
        say: spot.say
      });
    }
    this.visited = new Set();
    this.visitCount = 0;

    this._forward = new THREE.Vector3();
    this._camGoal = new THREE.Vector3();
    this._lookGoal = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._tagPoint = new THREE.Vector3();

    this.keys = new Set();
    this.touch = { forward: false, back: false, left: false, right: false };
    this.time = 0;
    this.settingsOpen = false;
    this.interactCooldown = 0;
    this.toastTime = 0;
    this.lastPrompt = '';
    this.lastDistance = -1;
    this.lastClock = '';
    this.lastCoords = '';
    this.lastTag = '';
    this.lastAIStatus = '';
    this.lastBadge = '';

    const settings = loadSettings();
    const ready = Boolean(
      (settings.groqOn !== false && settings.groqKey && settings.groqModel) ||
      (settings.openRouterOn !== false && settings.openRouterKey && settings.openRouterModel) ||
      (settings.nvidiaOn !== false && settings.nvidiaKey && settings.nvidiaModel) ||
      (settings.hordeOn !== false && settings.hordeModel)
    );
    this.ai = {
      settings,
      enabled: settings.enabled && ready,
      provider: '',
      cool: { groq: 0, openrouter: 0, nvidia: 0, horde: 0 },
      command: null,
      queue: [],
      stepAt: 0,
      lastReply: '',
      lastTime: 0,
      nextAt: 0,
      busy: false,
      error: '',
      seq: 0,
      abort: null,
      timer: null,
      lastStart: -100,
      minInterval: AI_MIN_INTERVAL,
      waitUntil: 0
    };

    this.groqModels = FALLBACK_GROQ_MODELS;
    this.openRouterModels = FALLBACK_OPENROUTER_MODELS;
    this.nvidiaModels = FALLBACK_NVIDIA_MODELS;
    this.hordeModels = [];
    this.groqLoading = false;
    this.groqKeyLoaded = '';
    this.openRouterLoading = false;
    this.openRouterLoaded = false;
    this.nvidiaLoading = false;
    this.nvidiaKeyLoaded = '';
    this.hordeLoading = false;
    this.hordeKeyLoaded = null;

    this.buildHUD();
    this.buildSettings();
    this.bindKeys();
    this.loadGroqModels();
    this.loadOpenRouterModels();
    this.loadNvidiaModels();
    this.loadHordeModels();

    this.avatar.group.position.set(this.player.x, 0, this.player.z);
    this.avatar.group.rotation.y = this.player.heading;
    this.shadow.position.set(this.player.x, 0.13, this.player.z);
    this.updateCamera(0, true);
    this.updateDayNight(0);
    this.refreshOrderHUD();
    this.updateAIStatus();
    this.updatePrompt();
  }

  // ---------------------------------------------------------------- HUD

  buildHUD() {
    const layer = hud();

    this.statEl = document.createElement('div');
    this.statEl.className = 'town-stat';
    this.statLine = document.createElement('div');
    this.clockLine = document.createElement('small');
    // The courier's own coordinates, so the player can steer by the map.
    this.coordsLine = document.createElement('small');
    this.statEl.append(this.statLine, this.clockLine, this.coordsLine);
    layer.appendChild(this.statEl);

    this.aiEl = document.createElement('div');
    this.aiEl.className = 'town-ai';
    this.aiEl.style.display = 'none';
    layer.appendChild(this.aiEl);

    this.promptEl = document.createElement('div');
    this.promptEl.className = 'town-prompt';
    this.promptEl.style.bottom = COARSE
      ? 'calc(env(safe-area-inset-bottom) + 226px)'
      : 'calc(env(safe-area-inset-bottom) + 36px)';
    layer.appendChild(this.promptEl);

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'town-toast';
    layer.appendChild(this.toastEl);

    // The nametag over the character's head, placed every frame by
    // projecting the character into the picture.
    this.nameTagEl = document.createElement('div');
    this.nameTagEl.className = 'town-tag';
    layer.appendChild(this.nameTagEl);

    // The small badge with the last command the AI sent and how fast it
    // answered, so you can follow along while it drives.
    this.aiBadgeEl = document.createElement('div');
    this.aiBadgeEl.className = 'town-ai-badge';
    layer.appendChild(this.aiBadgeEl);

    const utility = (icon, label, right, onPress) => addButton({
      icon,
      label,
      onPress,
      style: {
        position: 'absolute',
        top: 'calc(env(safe-area-inset-top) + 14px)',
        right: `calc(env(safe-area-inset-right) + ${right}px)`,
        width: '52px',
        height: '52px',
        backgroundColor: 'rgba(14, 18, 26, 0.62)'
      }
    });

    utility('settings', 'Settings', 14, () => {
      if (this.settingsOpen) this.closeSettings();
      else this.openSettings();
    });
    utility('bot', 'Toggle AI control', 74, () => this.toggleAI());

    if (COARSE) this.buildTouchControls();
  }

  buildTouchControls() {
    const hold = (key) => ({
      onPress: () => { this.touch[key] = true; },
      onRelease: () => { this.touch[key] = false; }
    });
    const control = (icon, label, left, bottom, handlers, size = 68) => addButton({
      icon,
      label,
      style: {
        position: 'absolute',
        left: `${left}px`,
        bottom: `calc(env(safe-area-inset-bottom) + ${bottom}px)`,
        width: `${size}px`,
        height: `${size}px`,
        backgroundColor: 'rgba(14, 18, 26, 0.55)'
      },
      ...handlers
    });

    control('arrow-up', 'Walk forward', 96, 128, hold('forward'));
    control('arrow-down', 'Walk backwards', 96, 52, hold('back'));
    control('rotate-ccw', 'Turn left', 20, 90, hold('left'));
    control('rotate-cw', 'Turn right', 172, 90, hold('right'));

    addButton({
      icon: 'hand',
      label: 'Interact',
      onPress: () => this.tryInteract(),
      style: {
        position: 'absolute',
        right: 'calc(env(safe-area-inset-right) + 24px)',
        bottom: 'calc(env(safe-area-inset-bottom) + 96px)',
        width: '84px',
        height: '84px',
        backgroundColor: 'rgba(14, 18, 26, 0.6)'
      }
    });
  }

  buildSettings() {
    const overlay = document.createElement('div');
    overlay.className = 'town-settings';
    overlay.style.display = 'none';
    overlay.style.pointerEvents = 'auto';

    const sheet = document.createElement('div');
    sheet.className = 'town-sheet';

    const title = document.createElement('h2');
    title.textContent = 'Connect an AI';

    const help = document.createElement('p');
    help.textContent =
      'Groq is asked first, then OpenRouter, then NVIDIA, then AI Horde, so when one runs into a rate limit the next one takes over. ' +
      'Untick any you do not want. NVIDIA keys start with nvapi- and come from build.nvidia.com. AI Horde works without a key on its anonymous queue. ' +
      'Each turn sends a small picture of the town with a short report, and prompts go out about every 6.5 seconds. ' +
      'Keys stay on this device and are sent only to their own provider.';

    const switchFor = (text) => {
      const input = document.createElement('input');
      input.type = 'checkbox';
      const label = document.createElement('label');
      label.className = 'toggle';
      const span = document.createElement('span');
      span.textContent = text;
      label.append(input, span);
      return { input, label };
    };

    const keyInput = (placeholder) => {
      const input = document.createElement('input');
      input.type = 'password';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.placeholder = placeholder;
      return input;
    };

    this.fieldGroqKey = keyInput('gsk_...');
    this.fieldGroqModel = document.createElement('select');
    const groqSwitch = switchFor('Use Groq');
    this.fieldGroqOn = groqSwitch.input;

    this.fieldOpenRouterKey = keyInput('sk-or-v1-...');
    this.fieldOpenRouterModel = document.createElement('select');
    const openRouterSwitch = switchFor('Use OpenRouter');
    this.fieldOpenRouterOn = openRouterSwitch.input;

    this.fieldNvidiaKey = keyInput('nvapi-...');
    this.fieldNvidiaModel = document.createElement('select');
    const nvidiaSwitch = switchFor('Use NVIDIA');
    this.fieldNvidiaOn = nvidiaSwitch.input;

    this.fieldHordeKey = keyInput('Optional — empty uses the anonymous queue');
    this.fieldHordeModel = document.createElement('select');
    const hordeSwitch = switchFor('Use AI Horde');
    this.fieldHordeOn = hordeSwitch.input;

    this.fieldEnabled = document.createElement('input');
    this.fieldEnabled.type = 'checkbox';
    const toggle = document.createElement('label');
    toggle.className = 'toggle';
    const toggleText = document.createElement('span');
    toggleText.textContent = 'Let the AI control the character';
    toggle.append(this.fieldEnabled, toggleText);

    const row = document.createElement('div');
    row.className = 'row';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close';
    const test = document.createElement('button');
    test.type = 'button';
    test.textContent = 'Test';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'primary';
    save.textContent = 'Save';
    row.append(close, test, save);

    this.fieldStatus = document.createElement('p');
    this.fieldStatus.style.marginTop = '10px';
    this.fieldStatus.style.minHeight = '16px';
    this.fieldStatus.style.color = '#cfd6e2';

    close.addEventListener('click', () => this.closeSettings());
    save.addEventListener('click', () => this.saveAISettings());
    test.addEventListener('click', () => this.testAI());
    // Typing a key in reloads the model list for that key.
    this.fieldGroqKey.addEventListener('change', () => this.loadGroqModels());
    this.fieldNvidiaKey.addEventListener('change', () => this.loadNvidiaModels());
    this.fieldHordeKey.addEventListener('change', () => this.loadHordeModels());
    overlay.addEventListener('pointerdown', (event) => {
      if (event.target === overlay) this.closeSettings();
    });

    sheet.append(
      title,
      help,
      field('Groq API key', this.fieldGroqKey),
      field('Groq vision model', this.fieldGroqModel),
      groqSwitch.label,
      field('OpenRouter API key', this.fieldOpenRouterKey),
      field('OpenRouter free vision model', this.fieldOpenRouterModel),
      openRouterSwitch.label,
      field('NVIDIA API key', this.fieldNvidiaKey),
      field('NVIDIA vision model', this.fieldNvidiaModel),
      nvidiaSwitch.label,
      field('AI Horde API key (optional)', this.fieldHordeKey),
      field('AI Horde model', this.fieldHordeModel),
      hordeSwitch.label,
      toggle,
      row,
      this.fieldStatus
    );
    overlay.appendChild(sheet);
    hud().appendChild(overlay);

    this.settingsEl = overlay;
    this.fillAllModelSelects();
  }

  /// Fills a model dropdown, keeping the chosen model when it is in the list
  /// and picking the first model otherwise.
  fillModelSelect(select, models, preferred) {
    if (!select) return;
    select.replaceChildren();
    for (const model of models) {
      const option = document.createElement('option');
      option.value = model.id;
      option.textContent = model.label || model.name;
      select.appendChild(option);
    }
    const wanted = preferred || '';
    if (models.some((model) => model.id === wanted)) select.value = wanted;
    else if (models.length > 0) select.value = models[0].id;
  }

  fillAllModelSelects() {
    const settings = this.ai.settings;
    this.fillModelSelect(this.fieldGroqModel, this.groqModels, settings.groqModel);
    this.fillModelSelect(this.fieldOpenRouterModel, this.openRouterModels, settings.openRouterModel);
    this.fillModelSelect(this.fieldNvidiaModel, this.nvidiaModels, settings.nvidiaModel);
    this.fillModelSelect(this.fieldHordeModel, this.hordeModels, settings.hordeModel);
  }

  /// Fetches the live list of Groq vision models for the key in the menu (or
  /// the saved key). The built-in list shows until it arrives, or if Groq
  /// cannot be reached. Models Groq has retired are dropped from the choice,
  /// since a retired model answers 404.
  loadGroqModels() {
    const key = (this.settingsOpen ? this.fieldGroqKey.value : this.ai.settings.groqKey || '').trim();
    if (!key) return;
    if (this.groqLoading || key === this.groqKeyLoaded) return;
    this.groqLoading = true;
    this.groqKeyLoaded = key;
    fetchGroqModels(key)
      .then((models) => {
        if (!this.alive || !Array.isArray(models) || models.length === 0) return;
        this.groqModels = models;
        if (this.settingsOpen) {
          const current = this.fieldGroqModel.value;
          const valid = models.some((model) => model.id === current);
          this.fillModelSelect(this.fieldGroqModel, models, valid ? current : models[0].id);
        } else {
          const saved = this.ai.settings;
          if (!models.some((model) => model.id === saved.groqModel)) {
            saved.groqModel = models[0].id;
            saved.groqModelName = models[0].short;
            saveSettings(saved);
          }
          this.fillModelSelect(this.fieldGroqModel, models, saved.groqModel);
        }
      })
      .catch(() => {
        // The built-in list stands.
      })
      .finally(() => {
        this.groqLoading = false;
      });
  }

  /// Fetches the live list of NVIDIA NIM vision models for the key in the
  /// menu (or the saved key). The built-in list shows until it arrives, or if
  /// NVIDIA cannot be reached.
  loadNvidiaModels() {
    const key = (this.settingsOpen ? this.fieldNvidiaKey.value : this.ai.settings.nvidiaKey || '').trim();
    if (!key) return;
    if (this.nvidiaLoading || key === this.nvidiaKeyLoaded) return;
    this.nvidiaLoading = true;
    this.nvidiaKeyLoaded = key;
    fetchNvidiaModels(key)
      .then((models) => {
        if (!this.alive || !Array.isArray(models) || models.length === 0) return;
        this.nvidiaModels = models;
        if (this.settingsOpen) {
          const current = this.fieldNvidiaModel.value;
          const valid = models.some((model) => model.id === current);
          this.fillModelSelect(this.fieldNvidiaModel, models, valid ? current : models[0].id);
        } else {
          const saved = this.ai.settings;
          if (!models.some((model) => model.id === saved.nvidiaModel)) {
            saved.nvidiaModel = models[0].id;
            saved.nvidiaModelName = models[0].short;
            saveSettings(saved);
          }
          this.fillModelSelect(this.fieldNvidiaModel, models, saved.nvidiaModel);
        }
      })
      .catch(() => {
        // The built-in list stands.
      })
      .finally(() => {
        this.nvidiaLoading = false;
      });
  }

  /// Fetches OpenRouter's free vision models. No key is needed to see the
  /// list; the key is only sent when OpenRouter is asked for a move.
  loadOpenRouterModels() {
    if (this.openRouterLoaded || this.openRouterLoading) return;
    this.openRouterLoading = true;
    fetchOpenRouterModels()
      .then((models) => {
        this.openRouterLoaded = true;
        if (!this.alive || !Array.isArray(models) || models.length === 0) return;
        this.openRouterModels = models;
        if (this.settingsOpen) {
          const current = this.fieldOpenRouterModel.value;
          const valid = models.some((model) => model.id === current);
          this.fillModelSelect(this.fieldOpenRouterModel, models, valid ? current : models[0].id);
        } else {
          this.fillModelSelect(this.fieldOpenRouterModel, models, this.ai.settings.openRouterModel);
        }
      })
      .catch(() => {
        // The built-in list stands.
      })
      .finally(() => {
        this.openRouterLoading = false;
      });
  }

  /// Fetches AI Horde's chat models. AI Horde lists them for the anonymous
  /// key just as well, so the fallback works without any key at all.
  loadHordeModels() {
    const key = (this.settingsOpen ? this.fieldHordeKey.value : this.ai.settings.hordeKey || '').trim();
    if (this.hordeLoading || key === this.hordeKeyLoaded) return;
    this.hordeLoading = true;
    this.hordeKeyLoaded = key;
    fetchHordeModels(key)
      .then((models) => {
        if (!this.alive || !Array.isArray(models)) return;
        this.hordeModels = models;
        if (models.length === 0) {
          this.fillModelSelect(this.fieldHordeModel, [], '');
          if (this.settingsOpen) {
            this.fieldStatus.textContent = 'AI Horde listed no models right now.';
          }
          return;
        }
        if (this.settingsOpen) {
          const current = this.fieldHordeModel.value;
          const valid = models.some((model) => model.id === current);
          this.fillModelSelect(this.fieldHordeModel, models, valid ? current : models[0].id);
        } else {
          const saved = this.ai.settings;
          if (!models.some((model) => model.id === saved.hordeModel)) saved.hordeModel = models[0].id;
          this.fillModelSelect(this.fieldHordeModel, models, saved.hordeModel);
        }
      })
      .catch(() => {
        // Nothing listed.
      })
      .finally(() => {
        this.hordeLoading = false;
      });
  }

  openSettings() {
    this.settingsOpen = true;
    this.keys.clear();
    for (const key of Object.keys(this.touch)) this.touch[key] = false;
    const settings = this.ai.settings;
    this.fieldGroqKey.value = settings.groqKey || '';
    this.fieldOpenRouterKey.value = settings.openRouterKey || '';
    this.fieldNvidiaKey.value = settings.nvidiaKey || '';
    this.fieldHordeKey.value = settings.hordeKey || '';
    this.fillAllModelSelects();
    this.fieldGroqOn.checked = settings.groqOn !== false;
    this.fieldOpenRouterOn.checked = settings.openRouterOn !== false;
    this.fieldNvidiaOn.checked = settings.nvidiaOn !== false;
    this.fieldHordeOn.checked = settings.hordeOn !== false;
    this.fieldEnabled.checked = Boolean(settings.enabled);
    this.fieldStatus.textContent = '';
    this.settingsEl.style.display = 'flex';
    this.loadGroqModels();
    this.loadOpenRouterModels();
    this.loadNvidiaModels();
    this.loadHordeModels();
  }

  /// Reads the menu's fields into a settings object.
  readSettingsFromMenu() {
    const groqModel = this.fieldGroqModel.value || '';
    const openRouterModel = this.fieldOpenRouterModel.value || '';
    const nvidiaModel = this.fieldNvidiaModel.value || '';
    const hordeModel = this.fieldHordeModel.value || '';
    return {
      enabled: this.fieldEnabled.checked,
      groqOn: this.fieldGroqOn.checked,
      openRouterOn: this.fieldOpenRouterOn.checked,
      nvidiaOn: this.fieldNvidiaOn.checked,
      hordeOn: this.fieldHordeOn.checked,
      groqKey: this.fieldGroqKey.value.trim(),
      groqModel,
      groqModelName: shortNameIn(this.groqModels, groqModel),
      openRouterKey: this.fieldOpenRouterKey.value.trim(),
      openRouterModel,
      openRouterModelName: shortNameIn(this.openRouterModels, openRouterModel),
      nvidiaKey: this.fieldNvidiaKey.value.trim(),
      nvidiaModel,
      nvidiaModelName: shortNameIn(this.nvidiaModels, nvidiaModel),
      hordeKey: this.fieldHordeKey.value.trim(),
      hordeModel
    };
  }

  /// Sends the current observation with the fields as they are, without
  /// saving, and says what the AI answered — so the player can check a key
  /// works before letting it drive.
  testAI() {
    const settings = { ...this.readSettingsFromMenu(), enabled: true };
    const anyOn = settings.groqOn || settings.openRouterOn || settings.nvidiaOn || settings.hordeOn;
    if (!anyOn) {
      this.fieldStatus.textContent = 'Turn at least one AI provider back on (Groq, OpenRouter, NVIDIA or AI Horde).';
      return;
    }
    if (!readyProvider('groq', settings) &&
        !readyProvider('openrouter', settings) &&
        !readyProvider('nvidia', settings) &&
        !readyProvider('horde', settings)) {
      this.fieldStatus.textContent = 'Add a key and model for one of the AI providers you keep on.';
      return;
    }

    this.testSeq = (this.testSeq || 0) + 1;
    const seq = this.testSeq;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    this.fieldStatus.textContent = 'Asking the AI what it would do…';

    requestAction(settings, this.describeState(), this.captureView(), {}, this.time, controller.signal)
      .then((result) => {
        clearTimeout(timer);
        if (!this.alive || seq !== this.testSeq) return;
        const list = result && Array.isArray(result.actions) ? result.actions : [];
        const name = PROVIDER_NAMES[result.provider] || 'The AI';
        this.fieldStatus.textContent = list.length > 0
          ? `Connected via ${name}. It looked at the town and replied "${list.join('')}".`
          : `Connected via ${name}, but the reply was not one of F, B, L, R, E.`;
      })
      .catch((error) => {
        clearTimeout(timer);
        if (!this.alive || seq !== this.testSeq) return;
        this.fieldStatus.textContent = error && error.name === 'AbortError'
          ? 'The AI did not answer in time.'
          : (error && error.message) || 'Could not reach the AI.';
      });
  }

  closeSettings() {
    this.settingsOpen = false;
    this.settingsEl.style.display = 'none';
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  saveAISettings() {
    const settings = this.readSettingsFromMenu();
    saveSettings(settings);
    this.ai.settings = settings;

    const anyOn = settings.groqOn || settings.openRouterOn || settings.nvidiaOn || settings.hordeOn;
    const anyReady = readyProvider('groq', settings) ||
      readyProvider('openrouter', settings) ||
      readyProvider('nvidia', settings) ||
      readyProvider('horde', settings);
    const missing = settings.enabled && !anyReady;
    this.ai.enabled = settings.enabled && anyReady;
    this.ai.error = missing
      ? (anyOn ? 'Add a key and model for one of the AI providers you keep on.' : 'Turn at least one AI provider back on.')
      : '';
    this.ai.command = null;
    this.ai.queue.length = 0;
    this.ai.stepAt = 0;
    this.ai.lastReply = '';
    this.ai.seq += 1;
    if (this.ai.abort) this.ai.abort.abort();
    this.ai.busy = false;
    this.ai.lastStart = -100;
    this.ai.waitUntil = 0;
    // Ask the AI for its first move straight away.
    this.ai.nextAt = this.time;

    this.closeSettings();
    this.updateAIStatus();
    this.showToast(this.ai.enabled ? `${this.aiLabel()} is driving` : (missing ? 'Add an AI key' : 'Manual control'));
  }

  /// The AI's own name, for the nametag above the character.
  aiLabel() {
    const settings = this.ai.settings;
    if (this.ai.provider === 'openrouter') {
      return settings.openRouterModelName || shortModelName(settings.openRouterModel) || 'AI';
    }
    if (this.ai.provider === 'nvidia') {
      return settings.nvidiaModelName || shortModelName(settings.nvidiaModel) || 'AI';
    }
    if (this.ai.provider === 'horde') {
      return shortModelName(settings.hordeModel) || 'AI';
    }
    if (this.ai.provider === 'groq') {
      return settings.groqModelName || shortModelName(settings.groqModel) || 'AI';
    }
    return settings.groqModelName || settings.openRouterModelName ||
      settings.nvidiaModelName || shortModelName(settings.hordeModel) || 'AI';
  }

  toggleAI() {
    if (this.ai.enabled) {
      this.ai.enabled = false;
      this.ai.command = null;
      this.ai.queue.length = 0;
      this.ai.error = '';
      this.updateAIStatus();
      this.showToast('Manual control');
      return;
    }
    const settings = this.ai.settings;
    if (!readyProvider('groq', settings) &&
        !readyProvider('openrouter', settings) &&
        !readyProvider('nvidia', settings) &&
        !readyProvider('horde', settings)) {
      this.openSettings();
      return;
    }
    this.ai.enabled = true;
    this.ai.error = '';
    this.ai.command = null;
    this.ai.queue.length = 0;
    this.ai.stepAt = 0;
    this.ai.lastReply = '';
    this.ai.lastStart = -100;
    this.ai.waitUntil = 0;
    // Ask the AI for its first move straight away.
    this.ai.nextAt = this.time;
    this.updateAIStatus();
    this.showToast(`${this.aiLabel()} is driving`);
  }

  updateAIStatus() {
    if (!this.ai.enabled && !this.ai.error) {
      this.aiEl.style.display = 'none';
      return;
    }
    this.aiEl.style.display = 'block';
    let text;
    let background;
    if (this.ai.error) {
      text = `AI: ${this.ai.error}`;
      background = 'rgba(120, 26, 26, 0.78)';
    } else {
      const via = this.ai.provider ? ` via ${PROVIDER_NAMES[this.ai.provider] || this.ai.provider}` : '';
      const waiting = this.ai.busy
        ? ` · asking… ${Math.max(0, Math.round(this.time - this.ai.lastStart))}s`
        : '';
      const last = !this.ai.busy && this.ai.lastReply ? ` · last ${this.ai.lastReply}` : '';
      text = `AI${via} is driving${waiting}${last}`;
      background = 'rgba(14, 18, 26, 0.62)';
    }
    if (text !== this.lastAIStatus) {
      this.lastAIStatus = text;
      this.aiEl.textContent = text;
      this.aiEl.style.background = background;
    }
  }

  refreshOrderHUD() {
    this.statLine.textContent = `Visited ${this.visitCount}`;
  }

  showToast(text) {
    this.toastEl.textContent = text;
    this.toastEl.style.opacity = '1';
    this.toastTime = 2.6;
  }

  // -------------------------------------------------------------- input

  bindKeys() {
    this.onKeyDown = (event) => {
      if (event.code === 'Escape') {
        event.preventDefault();
        if (this.settingsOpen) this.closeSettings();
        else this.openSettings();
        return;
      }

      const target = event.target;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (this.settingsOpen) return;

      if (KEY_CODES.has(event.code)) event.preventDefault();
      if (event.repeat) return;

      this.keys.add(event.code);
      if (event.code === 'KeyE' || event.code === 'Space') this.tryInteract();
    };

    this.onKeyUp = (event) => { this.keys.delete(event.code); };
    this.onBlur = () => {
      this.keys.clear();
      for (const key of Object.keys(this.touch)) this.touch[key] = false;
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  readInput() {
    if (this.ai.enabled) {
      const command = this.ai.command;
      const active = Boolean(command) && this.time < command.until;
      return {
        forward: active && command.action === 'F',
        back: active && command.action === 'B',
        left: active && command.action === 'L',
        right: active && command.action === 'R'
      };
    }
    const held = this.keys;
    return {
      forward: held.has('KeyF') || held.has('ArrowUp') || held.has('KeyW') || this.touch.forward,
      back: held.has('KeyB') || held.has('ArrowDown') || held.has('KeyS') || this.touch.back,
      left: held.has('KeyL') || held.has('ArrowLeft') || held.has('KeyA') || this.touch.left,
      right: held.has('KeyR') || held.has('ArrowRight') || held.has('KeyD') || this.touch.right
    };
  }

  // ----------------------------------------------------------- the town

  /// The closest thing to visit: any shop, house or playground spot.
  nearestThing() {
    let best = null;
    for (const thing of this.things) {
      const distance = Math.hypot(thing.x - this.player.x, thing.z - this.player.z);
      if (!best || distance < best.distance) best = { thing, distance };
    }
    return best;
  }

  collides(x, z, radius) {
    if (Math.abs(x) > BOUND || Math.abs(z) > BOUND) return true;
    for (const box of this.world.obstacles) {
      if (Math.abs(x - box.x) < box.hx + radius && Math.abs(z - box.z) < box.hz + radius) {
        return true;
      }
    }
    return false;
  }

  step(dx, dz) {
    // Each axis on its own, so running into a corner slides along it instead
    // of stopping dead.
    const nextX = this.player.x + dx;
    if (!this.collides(nextX, this.player.z, PLAYER_RADIUS)) this.player.x = nextX;
    const nextZ = this.player.z + dz;
    if (!this.collides(this.player.x, nextZ, PLAYER_RADIUS)) this.player.z = nextZ;
  }

  movePlayer(dt) {
    const input = this.readInput();
    // An AI letter lasts exactly its own time: stop the last frame's move at
    // the letter's end instead of overshooting it, or the steps drift off the
    // map's coordinates.
    let step = dt;
    if (this.ai.enabled && this.ai.command) {
      step = Math.min(dt, Math.max(0, this.ai.command.until - this.time));
    }
    const turn = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    const move = (input.forward ? 1 : 0) - (input.back ? 1 : 0);

    if (turn !== 0) {
      this.player.heading = normalizeAngle(this.player.heading + turn * TURN_SPEED * step);
    }

    let speed = 0;
    if (move !== 0) {
      speed = move > 0 ? WALK_SPEED : -BACK_SPEED;
      let travel = speed * step;
      let landed = false;
      // The AI walks in one big step; it stops dead at a thing instead of
      // striding straight past it.
      if (this.ai.enabled && move > 0) {
        const stopped = this.stopAtThing(travel);
        travel = stopped.travel;
        landed = stopped.landed;
      }
      this.step(
        Math.sin(this.player.heading) * travel,
        Math.cos(this.player.heading) * travel
      );
      if (landed && this.ai.command) {
        // The step has landed on a thing: end this letter and let the next
        // one (an E, or a turn) happen right away.
        this.ai.command = null;
        this.ai.stepAt = this.time + 0.1;
      }
    }

    // A footstep on the pavement for every metre walked.
    if (speed !== 0) {
      this.stepDistance += Math.abs(speed) * dt;
      if (this.stepDistance >= 1) {
        this.stepDistance = 0;
        footstep();
      }
    } else {
      this.stepDistance = 0;
    }

    this.avatar.group.position.set(this.player.x, 0, this.player.z);
    this.avatar.group.rotation.y = this.player.heading;
    this.avatar.animate(dt, speed);
    this.shadow.position.set(this.player.x, 0.13, this.player.z);
  }

  /// Shortens a forward step so the courier stops dead at a thing when the
  /// path ahead passes within reach of it. Says whether it landed on one.
  stopAtThing(travel) {
    const fx = Math.sin(this.player.heading);
    const fz = Math.cos(this.player.heading);
    let best = travel;
    for (const thing of this.things) {
      const dx = thing.x - this.player.x;
      const dz = thing.z - this.player.z;
      const ahead = dx * fx + dz * fz;
      if (ahead <= 0 || ahead >= best) continue;
      const side = Math.abs(dx * fz - dz * fx);
      if (side > STOP_AHEAD) continue;
      best = ahead;
    }
    if (best < travel) return { travel: best, landed: true };
    return { travel, landed: false };
  }

  tryInteract() {
    if (this.settingsOpen || this.interactCooldown > 0) return;
    this.interactCooldown = 0.45;

    const near = this.nearestThing();
    if (!near || near.distance > INTERACT_RANGE) return;

    const thing = near.thing;
    if (!this.visited.has(thing)) {
      this.visited.add(thing);
      this.visitCount += 1;
      haptic(thing.kind === 'play' ? 'charge' : 'tick');
      // The swing whooshes, and the fountain rings a cheerful chime.
      if (thing.name === 'Swing') whoosh();
      else if (thing.name === 'Fountain') chime();
      this.showToast(thing.say);
      this.refreshOrderHUD();
    } else {
      // Already been here: say so, so the AI moves on to somewhere new.
      haptic('tick');
      this.showToast(`Still at the ${thing.name} — nothing new here, try somewhere else!`);
    }

    // The word carries on: the AI may head for the next thing straight away.
    this.ai.command = null;
    this.scheduleAI(0.35);
    this.updatePrompt();
  }

  // --------------------------------------------------------------- the AI

  /// A small overhead snapshot of the game for the AI to look at, as a JPEG
  /// data URL — down-scaled so the picture costs few tokens.
  captureView() {
    const source = this.game.renderer.domElement;
    if (!source || source.width === 0 || source.height === 0) return null;
    try {
      let width = 384;
      let height = Math.round(width * source.height / source.width);
      if (height > 512) {
        height = 512;
        width = Math.round(height * source.width / source.height);
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(64, width);
      canvas.height = Math.max(64, height);
      const context = canvas.getContext('2d');
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.65);
    } catch {
      // Without a picture the text report still goes through.
      return null;
    }
  }

  /// What the AI is told about the town before every one of its turns: where
  /// the courier stands, what is near, the hitboxes to avoid and every thing
  /// there is to visit. Kept short — it is sent with every request, and
  /// every request counts against the provider's token limit.
  describeState() {
    const near = this.nearestThing();
    const lines = [];
    lines.push(
      `YOU: x=${this.player.x.toFixed(1)}, z=${this.player.z.toFixed(1)}, ` +
      `facing ${facingName(this.player.heading)} ` +
      '(north is -z, south is +z, east is +x, west is -x)'
    );

    if (near && near.distance <= INTERACT_RANGE) {
      const seen = this.visited.has(near.thing);
      lines.push(seen
        ? `AT ${near.thing.name} (${near.thing.kind}) — already visited: E here only repeats the same message, so walk on to a THING that is not marked (visited)`
        : `AT ${near.thing.name} (${near.thing.kind}) — not visited yet, put E to interact now`);
    } else if (near) {
      const dx = near.thing.x - this.player.x;
      const dz = near.thing.z - this.player.z;
      const relative = normalizeAngle(Math.atan2(dx, dz) - this.player.heading);
      lines.push(`CLOSEST: ${near.thing.name} (${near.thing.kind}) is ${directionFor(relative)}, ${near.distance.toFixed(1)} m away`);
    }

    const sensors = [
      ['ahead', 0],
      ['ahead-left', Math.PI / 4],
      ['left', Math.PI / 2],
      ['behind-left', Math.PI * 3 / 4],
      ['behind', Math.PI],
      ['behind-right', -Math.PI * 3 / 4],
      ['right', -Math.PI / 2],
      ['ahead-right', -Math.PI / 4]
    ];
    const readings = sensors.map(([name, offset]) => {
      const free = this.clearDistance(offset);
      return `${name} ${free >= SENSOR_RANGE ? `${SENSOR_RANGE}+` : free.toFixed(1)}`;
    });
    lines.push(`CLEAR (metres you can walk before something blocks you): ${readings.join(', ')}`);

    // The hitboxes the AI has to keep out of, so it can plan its own route.
    const boxes = this.world.obstacles.map((box) =>
      `${box.x.toFixed(1)},${box.z.toFixed(1)},${box.hx.toFixed(1)},${box.hz.toFixed(1)}`);
    lines.push(`HITBOXES (x, z, half-width, half-depth — don't walk into one: a step that touches a box stops you dead for the rest of that letter. The streets where |x| < 3.2 or |z| < 3.2 are always clear; the town edge is at ±32.5): ${boxes.join(' | ')}`);

    const marks = this.things.map((thing) =>
      `${thing.name} ${thing.kind} ${thing.x.toFixed(1)},${thing.z.toFixed(1)}${this.visited.has(thing) ? ' (visited)' : ''}`);
    lines.push(`THINGS (name kind x,z — walk to one and put E; (visited) means you have been there): ${marks.join(' | ')}`);

    lines.push(`Visited ${this.visitCount} of ${this.things.length}. You are free to do whatever you want — go and see somewhere new. Reply with letters only.`);
    return lines.join('\n');
  }

  /// How far the courier can walk in a direction before something stops it.
  clearDistance(offset) {
    const angle = this.player.heading + offset;
    const fx = Math.sin(angle);
    const fz = Math.cos(angle);
    for (let ahead = 0.5; ahead <= SENSOR_RANGE; ahead += 0.25) {
      if (this.collides(this.player.x + fx * ahead, this.player.z + fz * ahead, PLAYER_RADIUS)) {
        return Math.max(0, ahead - 0.25);
      }
    }
    return SENSOR_RANGE;
  }

  /// When the next prompt may go out: at least `minDelay` from now, never
  /// closer than the pacing interval to the last prompt, and not before the
  /// rate-limit window Groq reported has reset.
  scheduleAI(minDelay = 0.3) {
    const spacing = (this.ai.lastStart + this.ai.minInterval) - this.time;
    this.ai.nextAt = Math.max(
      this.time + minDelay,
      this.time + spacing,
      this.ai.waitUntil
    );
  }

  updateAI() {
    if (!this.ai.enabled) return;

    // A letter that has run its full time is done; clear it so the next
    // letter in the word can start.
    if (this.ai.command && this.time >= this.ai.command.until) this.ai.command = null;

    // Play the letters the AI sent, one after another.
    if (!this.ai.command && this.ai.queue.length > 0 && this.time >= this.ai.stepAt) {
      const action = this.ai.queue.shift();
      if (action === 'E') {
        this.tryInteract();
        this.ai.stepAt = this.time + 0.25;
      } else if (AI_DURATION[action]) {
        this.ai.command = { action, until: this.time + AI_DURATION[action] };
        this.ai.stepAt = this.ai.command.until + 0.05;
      }
    }

    // Let the AI's whole word play out (it plans the trip in one go), then
    // prompt for the next move — never sooner than the 6.5 second beat.
    if (this.ai.busy) return;
    if (this.ai.queue.length > 1) return;
    if (this.time < this.ai.nextAt) return;

    this.ai.busy = true;
    this.ai.lastStart = this.time;
    const askedAt = performance.now();
    const seq = ++this.ai.seq;
    const controller = new AbortController();
    this.ai.abort = controller;
        // AI Horde answers from a shared queue and can take a while, so the
        // wait is longer when it is part of the fallback chain.
    const patience = readyProvider('horde', this.ai.settings) ? 180000 : 20000;
    this.ai.timer = setTimeout(() => controller.abort(), patience);

    requestAction(
      this.ai.settings,
      this.describeState(),
      this.captureView(),
      this.ai.cool,
      this.time,
      controller.signal
    )
      .then((result) => {
        if (!this.alive || seq !== this.ai.seq) return;
        clearTimeout(this.ai.timer);
        this.ai.error = '';
        this.ai.provider = result.provider || this.ai.provider;
        // How long the answer took, for the badge.
        this.ai.lastTime = Math.max(0, (performance.now() - askedAt) / 1000);
        // A clean answer lets the pacing tighten back towards the minimum.
        this.ai.minInterval = Math.max(AI_MIN_INTERVAL, this.ai.minInterval - 0.1);
        const list = result && Array.isArray(result.actions) ? result.actions : [];
        // If the provider says its token window is nearly spent, wait for
        // it to reset before prompting again.
        this.ai.waitUntil = result && result.wait > 0 ? this.time + result.wait : 0;
        this.ai.lastReply = list.length > 0
          ? list.join('')
          : (String(result && result.reply ? result.reply : '').replace(/\s+/g, ' ').trim().slice(0, 28) || '(nothing)');
        // Each reply answers a fresh prompt, so it replaces whatever of the
        // last set of letters has not been played yet.
        if (list.length > 0) this.ai.queue = list;
        if (this.ai.waitUntil > 0) {
          this.ai.nextAt = Math.max(this.time + 0.3, this.ai.waitUntil);
        } else {
          this.scheduleAI(0.05);
        }
        this.updateAIStatus();
      })
      .catch((error) => {
        if (!this.alive || seq !== this.ai.seq) return;
        clearTimeout(this.ai.timer);
        this.ai.command = null;
        this.ai.waitUntil = 0;
        if (error && error.retryAfter) {
          // Every provider is cooling down: wait for the first to free up,
          // and space the prompts out more from now on.
          this.ai.minInterval = Math.min(15, this.ai.minInterval + 1);
          this.ai.error = error.message;
          this.ai.nextAt = this.time + error.retryAfter;
        } else if (error && error.name === 'AbortError') {
          this.ai.error = 'The AI took too long to answer.';
          this.scheduleAI(0.3);
        } else {
          this.ai.error = (error && error.message) || 'The AI could not be reached.';
          // A model may have been retired since the list was fetched, so
          // fetch the live lists again for the next try.
          this.groqKeyLoaded = '';
          this.nvidiaKeyLoaded = '';
          this.hordeKeyLoaded = null;
          this.loadGroqModels();
          this.loadNvidiaModels();
          this.loadHordeModels();
          this.scheduleAI(0.3);
        }
        this.updateAIStatus();
      })
      .finally(() => {
        if (seq === this.ai.seq) this.ai.busy = false;
      });
  }

  // ----------------------------------------------------------- the frame

  update(dt) {
    if (this.settingsOpen) return;

    if (this.interactCooldown > 0) {
      this.interactCooldown = Math.max(0, this.interactCooldown - dt);
    }
    if (this.toastTime > 0) {
      this.toastTime -= dt;
      if (this.toastTime <= 0) this.toastEl.style.opacity = '0';
    }

    this.time += dt;
    this.movePlayer(dt);
    this.updateAI();
    this.updatePrompt();
    this.updateClock();
    this.updateCoords();
    this.updateAIStatus();
    this.updateAIBadge();
    this.updateSky(dt);
    this.updateDayNight(dt);
    this.updateVillagers(dt);
    this.updateCamera(dt);
    this.updateNameTag();
  }

  /// The day and night cycle: the sky moves slowly from bright midday into
  /// dusk and night, then dawn and back to midday, while the sun dims and
  /// the street lamps and windows glow once it gets dark.
  updateDayNight(dt) {
    this.dayTime = (this.dayTime + dt / DAY_LENGTH) % 1;
    const t = this.dayTime;

    // How bright it is: 1 at midday, 0 at midnight.
    const daylight = (Math.cos(t * Math.PI * 2) + 1) / 2;
    const night = 1 - daylight;

    // Mix the sky's colours between the two key times around now.
    let index = 0;
    while (index < SKY_KEYS.length - 2 && t >= SKY_KEYS[index + 1].at) index += 1;
    const from = SKY_KEYS[index];
    const to = SKY_KEYS[index + 1];
    const span = Math.max(0.0001, to.at - from.at);
    const k = Math.min(1, Math.max(0, (t - from.at) / span));
    _skyTop.copy(_mixA.setHex(from.top)).lerp(_mixB.setHex(to.top), k);
    _skyMid.copy(_mixA.setHex(from.mid)).lerp(_mixB.setHex(to.mid), k);
    _skyLow.copy(_mixA.setHex(from.low)).lerp(_mixB.setHex(to.low), k);
    _skyHorizon.copy(_mixA.setHex(from.horizon)).lerp(_mixB.setHex(to.horizon), k);

    // Repaint the sky whenever it has moved on a little (about every half
    // second), and once at the start.
    if (this.skyDrawn < 0 || t < this.skyDrawn || Math.abs(t - this.skyDrawn) > 0.004) {
      this.skyDrawn = t;
      this.sky.paint(_skyTop, _skyMid, _skyLow, _skyHorizon);
      this.sky.skyTex.needsUpdate = true;
      this.root.background.copy(_skyHorizon);
      this.root.fog.color.copy(_skyHorizon);
    }

    // The lights follow the daylight.
    this.hemi.intensity = 0.28 + 0.8 * daylight;
    this.hemi.color.copy(_mixA.setHex(0x33457e)).lerp(_mixB.setHex(0xd6ecff), daylight);
    this.hemi.groundColor.copy(_mixA.setHex(0x1a2440)).lerp(_mixB.setHex(0x6a9a5e), daylight);
    this.sun.intensity = 0.15 + 2.45 * daylight;
    this.sun.color.copy(_mixA.setHex(0xa9bdf0)).lerp(_mixB.setHex(0xfff2d8), daylight);

    // The sun disc fades out at night and warms to orange near the horizon.
    this.sky.sunMat.opacity = Math.min(1, Math.max(0, daylight * 1.6 - 0.35));
    const high = Math.abs(daylight - 0.5) * 2;
    this.sky.sunMat.color.copy(_mixA.setHex(0xffb36b)).lerp(_mixB.setHex(0xfff8d8), high);
    this.sky.cloudMat.color.copy(_mixA.setHex(0x2a3358)).lerp(_mixB.setHex(0xffffff), daylight);

    // Street lamps and windows glow once it gets dark.
    this.lampBulb.color.copy(_mixA.setHex(0xcfc8b6)).lerp(_mixB.setHex(0xfff1b0), night);
    this.lampHalo.opacity = night * 0.5;
    this.windowGlass.emissiveIntensity = 0.15 + 1.45 * night;
    this.windowGlass.emissive.copy(_mixA.setHex(0x3d6076)).lerp(_mixB.setHex(0xffb257), night);
    this.windowGlass.color.copy(_mixA.setHex(0xa8dcf0)).lerp(_mixB.setHex(0xffd28a), night);
  }

  /// The villagers stroll up and down their sidewalks, stopping when the
  /// courier walks right into them, and turn to face the courier as they
  /// wait for them to pass.
  updateVillagers(dt) {
    for (const villager of this.villagers) {
      const target = villager.toEnd ? villager.end : villager.start;
      const dx = target[0] - villager.x;
      const dz = target[1] - villager.z;
      const distance = Math.hypot(dx, dz);
      const toCourier = Math.hypot(
        villager.x - this.player.x,
        villager.z - this.player.z
      );
      const stopped = toCourier < 1.5;

      if (!stopped) {
        if (distance <= 0.15) {
          villager.toEnd = !villager.toEnd;
        } else {
          const step = Math.min(distance, villager.speed * dt);
          villager.x += (dx / distance) * step;
          villager.z += (dz / distance) * step;
          villager.heading = Math.atan2(dx, dz);
          villager.phase += dt * 6.5;
        }
      }

      const swing = stopped ? 0 : Math.sin(villager.phase) * 0.55;
      villager.legs[0].rotation.x = swing;
      villager.legs[1].rotation.x = -swing;
      villager.arms[0].rotation.x = -swing * 0.8;
      villager.arms[1].rotation.x = swing * 0.8;
      villager.rig.position.y = stopped ? 0 : Math.abs(Math.sin(villager.phase)) * 0.04;

      villager.group.position.set(villager.x, 0.1, villager.z);
      villager.group.rotation.y = stopped
        ? Math.atan2(this.player.x - villager.x, this.player.z - villager.z)
        : villager.heading;
    }
  }

  /// The clouds drift slowly, and the fountain's water bobs in its basin.
  updateSky(dt) {
    this.skyTime += dt;
    if (this.clouds) this.clouds.position.x = Math.sin(this.skyTime * 0.02) * 22;
    if (this.fountain) {
      const bob = Math.sin(this.skyTime * 2.2);
      this.fountain.position.y = 1.6 + bob * 0.12;
      this.fountain.scale.y = 1 + bob * 0.15;
    }
  }

  /// The small badge: the last command the AI sent and how many seconds it
  /// took to answer, shown while the AI is driving.
  updateAIBadge() {
    if (!this.ai.enabled || !this.ai.lastReply) {
      if (this.lastBadge !== '') {
        this.lastBadge = '';
        this.aiBadgeEl.style.opacity = '0';
      }
      return;
    }
    const seconds = this.ai.lastTime > 0 ? ` · ${this.ai.lastTime.toFixed(1)}s` : '';
    const text = `AI chose ${this.ai.lastReply}${seconds}`;
    if (text !== this.lastBadge) {
      this.lastBadge = text;
      this.aiBadgeEl.textContent = text;
    }
    this.aiBadgeEl.style.opacity = '1';
  }

  updateClock() {
    const text = formatTime(this.time);
    if (text !== this.lastClock) {
      this.lastClock = text;
      this.clockLine.textContent = text;
    }
  }

  /// Shows the courier's own coordinates on the panel: x runs east (+x) from
  /// the crossroads, z runs south (+z), and the town is 65 m across. While
  /// the AI is driving it also shows what the AI has left to play and which
  /// letter is playing now.
  updateCoords() {
    let text = `x ${this.player.x.toFixed(1)} · z ${this.player.z.toFixed(1)}`;
    if (this.ai.enabled) {
      const waiting = this.ai.queue.length;
      const playing = this.ai.command ? ` ${this.ai.command.action}` : '';
      text += ` · AI moves ${waiting}${playing}`;
    }
    if (text !== this.lastCoords) {
      this.lastCoords = text;
      this.coordsLine.textContent = text;
    }
  }

  updatePrompt() {
    const near = this.nearestThing();
    let text = '';
    if (near && near.distance <= INTERACT_RANGE) {
      text = COARSE
        ? `Tap the hand — ${near.thing.name}`
        : `Press E — ${near.thing.name}`;
    }
    if (text !== this.lastPrompt) {
      this.lastPrompt = text;
      this.promptEl.textContent = text;
      this.promptEl.style.opacity = text ? '1' : '0';
    }
  }

  /// Puts the nametag over the character's head: the AI's name while the AI
  /// is driving, or the courier's own while playing by hand.
  updateNameTag() {
    const label = this.ai.enabled ? this.aiLabel() : 'Courier';
    if (label !== this.lastTag) {
      this.lastTag = label;
      this.nameTagEl.textContent = label;
    }

    this._tagPoint.set(this.player.x, 2.28, this.player.z);
    this._tagPoint.project(this.game.camera);

    const width = this.game.stage.clientWidth;
    const height = this.game.stage.clientHeight;
    const x = (this._tagPoint.x * 0.5 + 0.5) * width;
    const y = (-this._tagPoint.y * 0.5 + 0.5) * height;
    const onScreen = this._tagPoint.z < 1 &&
      x > -60 && x < width + 60 && y > -60 && y < height + 60;

    this.nameTagEl.style.opacity = onScreen ? '1' : '0';
    this.nameTagEl.style.transform =
      `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  updateCamera(dt, instant = false) {
    const forward = this._forward.set(
      Math.sin(this.player.heading),
      0,
      Math.cos(this.player.heading)
    );
    const px = this.player.x;
    const pz = this.player.z;

    this._camGoal.set(px - forward.x * 6.2, 4.6, pz - forward.z * 6.2);
    this._lookGoal.set(px + forward.x * 1.6, 1.35, pz + forward.z * 1.6);

    if (instant) {
      this.game.camera.position.copy(this._camGoal);
      this._look.copy(this._lookGoal);
    } else {
      this.game.camera.position.lerp(this._camGoal, 1 - Math.exp(-dt * 4.5));
      this._look.lerp(this._lookGoal, 1 - Math.exp(-dt * 7));
    }
    this.game.camera.lookAt(this._look);
  }

  resize(width, height) {
    // A tall phone panel is narrow: widen the view so both sides of the street
    // stay in the picture.
    const camera = this.game.camera;
    camera.fov = width < height ? 74 : 60;
    camera.updateProjectionMatrix();
  }

  dispose() {
    this.alive = false;
    this.ai.seq += 1;
    this.testSeq = (this.testSeq || 0) + 1;
    if (this.ai.abort) this.ai.abort.abort();
    if (this.ai.timer) clearTimeout(this.ai.timer);

    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    stopAudio();
    clearHUD();
  }
}

const hud = () => document.getElementById('hud');

const PROVIDER_NAMES = { groq: 'Groq', openrouter: 'OpenRouter', nvidia: 'NVIDIA', horde: 'AI Horde' };

/// Is this provider switched on and set up to answer? Any of the four can
/// be turned off in the menu; AI Horde needs no key, just a model.
function readyProvider(id, settings) {
  if (id === 'groq') {
    return settings.groqOn !== false &&
      Boolean((settings.groqKey || '').trim() && (settings.groqModel || '').trim());
  }
  if (id === 'openrouter') {
    return settings.openRouterOn !== false &&
      Boolean((settings.openRouterKey || '').trim() && (settings.openRouterModel || '').trim());
  }
  if (id === 'nvidia') {
    return settings.nvidiaOn !== false &&
      Boolean((settings.nvidiaKey || '').trim() && (settings.nvidiaModel || '').trim());
  }
  return settings.hordeOn !== false && Boolean((settings.hordeModel || '').trim());
}

/// The short name of a model in a list, for the nametag.
function shortNameIn(models, id) {
  const found = models.find((model) => model.id === id);
  return found ? found.short : shortModelName(id || '');
}

function field(labelText, element) {
  const wrap = document.createElement('div');
  const label = document.createElement('label');
  label.textContent = labelText;
  wrap.append(label, element);
  return wrap;
}

function formatTime(seconds) {
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function normalizeAngle(angle) {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

/// The direction to something, relative to the way the courier faces.
function directionFor(relative) {
  const sector = Math.round((relative * 180 / Math.PI) / 45);
  return DIRECTIONS[((sector % 8) + 8) % 8];
}

/// North is -z, south is +z, east is +x, west is -x: which way the courier
/// faces, in one word.
function facingName(heading) {
  const names = ['north', 'east', 'south', 'west'];
  const bearing = Math.atan2(Math.sin(heading), -Math.cos(heading));
  const index = Math.round(bearing / (Math.PI / 2));
  return names[((index % 4) + 4) % 4];
}
