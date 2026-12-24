// Talking to an AI model with the player's own keys: Groq first, OpenRouter
// second, and AI Horde last, so when one is rate limited or fails another can
// take over the next move.
//
// The model is asked for command letters only — the same letters the keyboard
// uses — and the game turns them into moves. Keys stay in localStorage on the
// device and are sent only to the provider they belong to.

const SYSTEM_PROMPT = [
  'You play a 3D town game as a curious visitor, and you are completely free: there is NO goal, no score, no tasks and no right or wrong answer. Do whatever you want — wander, explore, follow the streets, visit a shop or a house, climb the playground, spin on the roundabout, jump on the swing, sit by the fountain — or just walk about in circles. Nobody is keeping score; have fun.',
  'Your WHOLE reply is only capital letters from F B L R E — no words, punctuation or explanation.',
  'FEEL FREE to visit whatever looks fun: the shops (Bakery, Grocery, Café, Bookshop, Store), the houses, and the playground with its swing, slide, roundabout, sandbox, fountain and benches. Put E when you are right at a thing to interact with it (within about 3 m).',
  'NEVER PRESS E AT THE SAME THING AGAIN: after you have put E at a shop, house or playground thing it shows as (visited) in the THINGS list, and E there just repeats the same message. So never send E two turns in a row, never reply with just E, and when the report says "already visited" do NOT reply E — turn and walk away to a THING that is not marked (visited). Look at the list, pick a new place and go there.',
  'In the picture: your courier is the figure in the yellow jacket, the coloured roofs are the shops and houses, and the fountain and swings are the playground on the left.',
  'You can plan as few or as many moves as you like in one reply (up to 45 letters — go on a long tour and string lots of turns, walks and E together in one word; do use long words when the trip is long, there is no need to send just a few).',
  'MOVES: You walk only north (-z), south (+z), east (+x) or west (-x). Each F is one step of about 5 m along the way you face. Each B is a step back of about 2 m. Each L turns left 90°, each R turns right 90° (twice turns you around). E interacts with whatever you are at.',
  'DON\'T BUMP INTO HITBOXES: a step that touches a hitbox (a box at x, z with half-width and half-depth), or the town edge at ±32.5, stops you dead for the rest of that letter — you just stand there. So before you walk a line, check the HITBOXES list for any box on it (include a margin of about 0.5 m around each box) and pick a line that misses them all: the two streets, where |x| < 3.2 or |z| < 3.2, are always clear, and so is the open middle of town. If a box is in the way, turn and go along a clear street past it first, then turn back. The CLEAR metres in the eight directions tell you what is open right now. A step also stops dead at a THING when your path passes within about 2.5 m of it — that is handy, not a bump.',
  'GETTING ABOUT: the report lists every THING with its x, z and kind, the HITBOXES and the CLEAR metres in all eight directions. If you want to reach one: face the axis toward it (west for a smaller x, east for a bigger x, north for a smaller z, south for a bigger z), walk about one F per 5 m on the clear streets, turn, walk the other axis until you stop dead at it, and put E. If you overshoot, step back with B. EXAMPLE: at x=0.0, z=6.5 facing north, to visit the Store at x=-22.0, z=-4.8: LFFFFRFFFE turns west, walks four Fs along the clear middle to x≈-20, turns north, F walks until it stops dead at the Store, then E interacts.',
  'Reminder: reply with capital letters F, B, L, R, E only, as one word of up to 45 — nothing else.'
].join('\n');

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_URL = 'https://api.groq.com/openai/v1/models';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
// NVIDIA's build.nvidia.com NIM API speaks the same OpenAI chat shape.
const NVIDIA_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const NVIDIA_MODELS_URL = 'https://integrate.api.nvidia.com/v1/models';
const HORDE_URL = 'https://oai.aihorde.net/v1/chat/completions';
const HORDE_MODELS_URL = 'https://oai.aihorde.net/v1/models';
// The key AI Horde hands out to anyone who has not registered.
const HORDE_ANONYMOUS_KEY = '0000000000';

// The picture alone costs about 2,048 tokens, plus the report and the
// instructions, and Groq's free tier allows 8,000 tokens a minute.
const TOKENS_PER_REQUEST = 3400;

// How many letters one reply may carry — a long tour of the town in one word.
const MAX_STEPS = 45;

const STORAGE_KEY = 'town.ai.settings';

const DEFAULTS = {
  enabled: false,
  groqOn: true,
  openRouterOn: true,
  nvidiaOn: true,
  hordeOn: true,
  groqKey: '',
  groqModel: '',
  groqModelName: '',
  openRouterKey: '',
  openRouterModel: '',
  openRouterModelName: '',
  nvidiaKey: '',
  nvidiaModel: '',
  nvidiaModelName: '',
  hordeKey: '',
  hordeModel: ''
};

/// The settings saved on this device, or sensible defaults.
export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const saved = JSON.parse(raw);
    const settings = { ...DEFAULTS, ...(saved && typeof saved === 'object' ? saved : {}) };

    // Settings saved before the fallbacks existed kept one Groq key and model.
    if (saved && saved.groqKey === undefined && saved.provider === 'groq' && saved.apiKey) {
      settings.groqKey = saved.apiKey;
      settings.groqModel = saved.model || '';
      settings.groqModelName = saved.modelName || '';
    }
    return settings;
  } catch {
    return { ...DEFAULTS };
  }
}

/// Saves the settings on this device. Storage can be full or blocked, so a
/// failure here must never stop the game.
export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Nothing to do: the settings still work for this session.
  }
}

/// A short, friendly name for a model, for the nametag above the character.
export function shortModelName(name) {
  let text = String(name || '').trim();
  const slash = text.lastIndexOf('/');
  if (slash >= 0) text = text.slice(slash + 1);
  return text
    .replace(/\s*\(free\)\s*$/i, '')
    .replace(/^[^:]{1,24}:\s*/, '')
    .trim();
}

/// Whether a Groq model can look at a picture sent with the prompt.
export function isVisionModel(id) {
  return /qwen3\.8-27b|qwen3\.6-27b|llama-4-(scout|maverick)|llama-3\.2.*vision/i.test(String(id || ''));
}

// Groq's vision models. The live list is fetched with the player's key when
// the menu opens; this is the fallback for when it cannot be fetched.
export const FALLBACK_GROQ_MODELS = [
  { id: 'qwen/qwen3.8-27b', name: 'qwen/qwen3.8-27b' }
].map((model) => ({ ...model, short: shortModelName(model.id) }));

// Free OpenRouter models that can see a picture, known when the game was
// written. The live list is fetched from OpenRouter when the menu opens.
export const FALLBACK_OPENROUTER_MODELS = [
  { id: 'google/gemma-3-27b-it:free', name: 'google/gemma-3-27b-it:free' },
  { id: 'qwen/qwen2.5-vl-72b-instruct:free', name: 'qwen/qwen2.5-vl-72b-instruct:free' },
  { id: 'mistralai/mistral-small-3.2-24b-instruct:free', name: 'mistralai/mistral-small-3.2-24b-instruct:free' }
].map((model) => ({ ...model, short: shortModelName(model.id) }));

/// The live list of Groq vision models for this key, or the built-in list
/// when there is no key yet or Groq cannot be reached.
export async function fetchGroqModels(apiKey) {
  const key = (apiKey || '').trim();
  if (!key) return FALLBACK_GROQ_MODELS;
  try {
    const response = await fetch(GROQ_MODELS_URL, {
      headers: { authorization: `Bearer ${key}` }
    });
    if (!response.ok) return FALLBACK_GROQ_MODELS;
    const data = await response.json();
    const items = (data && data.data) || [];
    const vision = items
      // Only models that can look at a picture answer the snapshot.
      .filter((model) => model && model.id && isVisionModel(model.id))
      .map((model) => ({ id: model.id, name: model.id, short: shortModelName(model.id) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return vision.length > 0 ? vision : FALLBACK_GROQ_MODELS;
  } catch {
    return FALLBACK_GROQ_MODELS;
  }
}

/// Whether an NVIDIA NIM model can look at a picture sent with the prompt.
export function isNvidiaVisionModel(id) {
  return /vision|vl|multimodal|gemma-3|llama-4-(scout|maverick)|nemotron.*(vl|vision)|cosmos/i.test(String(id || ''));
}

// NVIDIA's vision models, known when the game was written. The live list is
// fetched with the player's key when the menu opens.
export const FALLBACK_NVIDIA_MODELS = [
  { id: 'meta/llama-3.2-90b-vision-instruct', name: 'meta/llama-3.2-90b-vision-instruct' },
  { id: 'meta/llama-3.2-11b-vision-instruct', name: 'meta/llama-3.2-11b-vision-instruct' },
  { id: 'microsoft/phi-4-multimodal-instruct', name: 'microsoft/phi-4-multimodal-instruct' },
  { id: 'google/gemma-3-27b-it', name: 'google/gemma-3-27b-it' },
  { id: 'qwen/qwen2.5-vl-72b-instruct', name: 'qwen/qwen2.5-vl-72b-instruct' }
].map((model) => ({ ...model, short: shortModelName(model.id) }));

/// The live list of NVIDIA NIM vision models for this key, or the built-in
/// list when there is no key yet or NVIDIA cannot be reached.
export async function fetchNvidiaModels(apiKey) {
  const key = (apiKey || '').trim();
  if (!key) return FALLBACK_NVIDIA_MODELS;
  try {
    const response = await fetch(NVIDIA_MODELS_URL, {
      headers: { authorization: `Bearer ${key}` }
    });
    if (!response.ok) return FALLBACK_NVIDIA_MODELS;
    const data = await response.json();
    const items = (data && data.data) || [];
    const vision = items
      // Only models that can look at a picture answer the snapshot.
      .filter((model) => model && model.id && isNvidiaVisionModel(model.id))
      .map((model) => ({ id: model.id, name: model.id, short: shortModelName(model.id) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return vision.length > 0 ? vision : FALLBACK_NVIDIA_MODELS;
  } catch {
    return FALLBACK_NVIDIA_MODELS;
  }
}

/// The live list of OpenRouter's free models that can see a picture, or the
/// built-in list when OpenRouter cannot be reached.
export async function fetchOpenRouterModels() {
  try {
    const response = await fetch(OPENROUTER_MODELS_URL);
    if (!response.ok) return FALLBACK_OPENROUTER_MODELS;
    const data = await response.json();
    const items = (data && data.data) || [];
    const free = items
      .filter((model) => {
        if (!model || !model.id) return false;
        const pricing = model.pricing || {};
        const prompt = Number(pricing.prompt);
        const completion = Number(pricing.completion);
        const freeToUse = Number.isFinite(prompt) && prompt === 0 &&
          Number.isFinite(completion) && completion === 0;
        const arch = model.architecture || {};
        const inputs = Array.isArray(arch.input_modalities) ? arch.input_modalities : [];
        const modality = Array.isArray(arch.modality) ? arch.modality : [arch.modality];
        const seesImages = inputs.concat(modality)
          .some((kind) => /image/i.test(String(kind)));
        return freeToUse && seesImages;
      })
      .map((model) => ({
        id: model.id,
        name: model.name || model.id,
        short: shortModelName(model.name || model.id)
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return free.length > 0 ? free : FALLBACK_OPENROUTER_MODELS;
  } catch {
    return FALLBACK_OPENROUTER_MODELS;
  }
}

/// The live list of AI Horde vision chat models. AI Horde works without a
/// key too, on the slower anonymous queue, but it cannot see a picture
/// without one, so only models with a vision worker online are listed.
export async function fetchHordeModels(apiKey) {
  const key = (apiKey || '').trim() || HORDE_ANONYMOUS_KEY;
  try {
    const response = await fetch(HORDE_MODELS_URL, {
      headers: { authorization: `Bearer ${key}` }
    });
    if (!response.ok) return [];
    const data = await response.json();
    const items = (data && data.data) || [];
    return items
      .filter((model) => {
        if (!model || !model.id) return false;
        const arch = model.architecture || {};
        const inputs = Array.isArray(arch.input_modalities) ? arch.input_modalities : [];
        return inputs.some((kind) => /image/i.test(String(kind)));
      })
      .map((model) => {
        const queued = Number((model.x_horde && model.x_horde.queued) || 0) || 0;
        const short = shortModelName(model.id);
        return {
          id: model.id,
          name: model.id,
          short,
          // The list is sorted by queue: the models with no wait come first.
          label: queued > 0 ? `${short} · queue ${Math.round(queued)}` : short,
          queued
        };
      })
      .sort((a, b) => (a.queued - b.queued) || a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

/// The command letters in the model's reply, in order — nothing else. A reply
/// that is only letters (like "FFL", "F F E" or "L,R") is taken as a sequence;
/// in a chattier reply, letters written on their own (or in a capital block
/// like "FFL") are taken, and a reply with none is ignored rather than guessed.
export function parseActions(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const upper = raw.toUpperCase();

  if (/^[FEBLR\s,;.>|/-]+$/.test(upper)) {
    return (upper.match(/[FEBLR]/g) || []).slice(0, MAX_STEPS);
  }

  const standalone = upper.match(/\b[FEBLR]\b/g);
  if (standalone && standalone.length > 0) return standalone.slice(0, MAX_STEPS);

  // A capital block such as "FFL" or "LFFRFFFE" standing on its own.
  const blocks = raw.match(/\b[FEBLR]{1,45}\b/g);
  if (blocks && blocks.length > 0) {
    return (blocks.join('').match(/[FEBLR]/g) || []).slice(0, MAX_STEPS);
  }

  return [];
}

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

/// The user message: the report, with the picture beside it when there is one.
function withPicture(state, image) {
  return image
    ? [
        { type: 'text', text: state },
        { type: 'image_url', image_url: { url: image } }
      ]
    : state;
}

/// The text of an OpenAI-style reply, or the last command letter named in
/// the reasoning of a model that hid its answer there.
function readReply(data) {
  const message = (data.choices && data.choices[0] && data.choices[0].message) || {};
  let text = message.content || '';
  if (!String(text).trim()) {
    const reasoning = String(message.reasoning || message.reasoning_content || '');
    const letters = reasoning.toUpperCase().match(/\b[FEBLR]\b/g);
    text = letters && letters.length > 0 ? letters[letters.length - 1] : '';
  }
  return text;
}

/// How long to wait before the next request if Groq's token window is nearly
/// spent, judging by the rate-limit headers on the reply.
function tokenWait(response) {
  const remaining = Number(response.headers.get('x-ratelimit-remaining-tokens'));
  const resetIn = parseReset(response.headers.get('x-ratelimit-reset-tokens'));
  if (Number.isFinite(remaining) && remaining < TOKENS_PER_REQUEST && resetIn > 0) {
    return resetIn + 0.5;
  }
  return 0;
}

/// A reset header like "7.66s" or "1m2.5s" as seconds.
function parseReset(value) {
  const text = String(value || '');
  const minutes = /([\d.]+)m/.exec(text);
  const seconds = /([\d.]+)s/.exec(text);
  let total = 0;
  if (minutes) total += Number(minutes[1]) * 60;
  if (seconds) total += Number(seconds[1]);
  if (!minutes && !seconds && text) total = Number(text) || 0;
  return Number.isFinite(total) ? total : 0;
}

/// One POST to a chat-completions endpoint. Returns the JSON reply and the
/// response itself, or throws a readable Error — with `retryAfter` set when
/// the provider answered 429.
async function postJSON(url, headers, body, signal, label) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body)
    });
  } catch (error) {
    if (error && error.name === 'AbortError') throw error;
    throw new Error(`Could not reach ${label}.`);
  }

  if (!response.ok) {
    let detail = '';
    let fromBody = 0;
    try {
      const text = await response.text();
      detail = text.slice(0, 160).replace(/\s+/g, ' ').trim();
      try {
        const parsed = JSON.parse(text);
        const meta = parsed && parsed.error && parsed.error.metadata;
        const seconds = Number(meta && (meta.retry_after_seconds || meta.retry_after));
        if (Number.isFinite(seconds) && seconds > 0) fromBody = seconds;
      } catch {
        // Not JSON; the plain text says enough.
      }
    } catch {
      // The error body is optional.
    }

    const error = new Error(`${label} answered ${response.status}. ${detail}`.trim());
    error.status = response.status;

    // Too many requests or too many tokens per minute: wait until the limit
    // frees up. The retry-after and reset headers say how long. A 503 that
    // says when to try again (no worker free, front at capacity) waits too.
    if (response.status === 429 || response.status === 503) {
      const retry = Number(response.headers.get('retry-after'));
      let seconds = Math.max(
        Number.isFinite(retry) && retry > 0 ? retry : 0,
        fromBody,
        parseReset(response.headers.get('x-ratelimit-reset-tokens')),
        parseReset(response.headers.get('x-ratelimit-reset-requests')),
        parseReset(response.headers.get('x-ratelimit-reset'))
      );
      if (response.status === 429) {
        if (!Number.isFinite(seconds) || seconds <= 0) seconds = 20;
        seconds = Math.min(seconds + 0.5, 90);
        error.retryAfter = seconds;
        error.message = `Rate limited by ${label} — waiting ${Math.ceil(seconds)} s`;
      } else if (Number.isFinite(seconds) && seconds > 0) {
        seconds = Math.min(seconds + 0.5, 120);
        error.retryAfter = seconds;
        error.message = `${label} is busy — waiting ${Math.ceil(seconds)} s`;
      }
    }
    throw error;
  }

  return { data: await response.json(), response };
}

async function askGroq(settings, state, image, signal) {
  const model = settings.groqModel.trim();
  const { data, response } = await postJSON(
    GROQ_URL,
    { authorization: `Bearer ${settings.groqKey.trim()}` },
    {
      model,
      max_tokens: 64,
      temperature: 0,
      // Qwen3 models can think first; ask for a direct answer so the
      // letters land in the reply itself.
      ...(/qwen3/i.test(model) ? { reasoning_effort: 'none' } : {}),
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: withPicture(state, image) }
      ]
    },
    signal,
    'Groq'
  );
  return { actions: parseActions(readReply(data)), wait: tokenWait(response), reply: readReply(data) };
}

async function askOpenRouter(settings, state, image, signal) {
  const model = settings.openRouterModel.trim();
  const { data } = await postJSON(
    OPENROUTER_URL,
    { authorization: `Bearer ${settings.openRouterKey.trim()}` },
    {
      model,
      max_tokens: 64,
      temperature: 0,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: withPicture(state, image) }
      ]
    },
    signal,
    'OpenRouter'
  );
  return { actions: parseActions(readReply(data)), wait: 0, reply: readReply(data) };
}

async function askNvidia(settings, state, image, signal) {
  const model = settings.nvidiaModel.trim();
  const { data } = await postJSON(
    NVIDIA_URL,
    { authorization: `Bearer ${settings.nvidiaKey.trim()}` },
    {
      model,
      max_tokens: 64,
      temperature: 0,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: withPicture(state, image) }
      ]
    },
    signal,
    'NVIDIA'
  );
  return { actions: parseActions(readReply(data)), wait: 0, reply: readReply(data) };
}

async function askHorde(settings, state, signal) {
  const key = (settings.hordeKey || '').trim() || HORDE_ANONYMOUS_KEY;
  // AI Horde answers slowly from a queue of volunteer workers, so it gets
  // the short text report only.
  const { data } = await postJSON(
    HORDE_URL,
    { authorization: `Bearer ${key}` },
    {
      model: settings.hordeModel.trim(),
      max_tokens: 64,
      temperature: 0,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: state }
      ]
    },
    signal,
    'AI Horde'
  );
  return { actions: parseActions(readReply(data)), wait: 0, reply: readReply(data) };
}

/// Asks for the next letters from a picture of the game (a data URL, or null)
/// and the town report. Groq is asked first, then OpenRouter, then NVIDIA,
/// then AI Horde; a provider that is cooling down after a rate limit is
/// skipped, and a provider that fails hands the turn on to the next one.
///
/// `cool` maps each provider to the game time it may be tried again, and
/// `now` is the game clock. Returns { actions, wait, provider }.
/// Throws an Error with a readable message when no provider answered.
export async function requestAction(settings, state, image, cool, now, signal) {
  const order = ['groq', 'openrouter', 'nvidia', 'horde'];
  const errors = [];
  let soonest = 0;

  for (const id of order) {
    if (!readyProvider(id, settings)) continue;

    const until = Number((cool && cool[id]) || 0);
    if (until > now) {
      const wait = until - now;
      soonest = soonest === 0 ? wait : Math.min(soonest, wait);
      continue;
    }

    try {
      const result = id === 'groq'
        ? await askGroq(settings, state, image, signal)
        : id === 'openrouter'
          ? await askOpenRouter(settings, state, image, signal)
          : id === 'nvidia'
            ? await askNvidia(settings, state, image, signal)
            : await askHorde(settings, state, signal);
      return { ...result, provider: id };
    } catch (error) {
      errors.push(error);
      if (error && error.retryAfter && cool) {
        // Leave this provider alone until its limit resets, and try the
        // next one for this turn.
        cool[id] = now + error.retryAfter;
      }
    }
  }

  if (errors.length === 0) {
    // Every provider set up is cooling down: wait for the first to free up.
    const wait = Math.max(1, Math.ceil(soonest || 10));
    const error = new Error(`Rate limited — waiting ${wait} s`);
    error.retryAfter = wait;
    throw error;
  }
  const limited = errors.find((error) => error && error.retryAfter);
  throw limited || errors[0];
}
