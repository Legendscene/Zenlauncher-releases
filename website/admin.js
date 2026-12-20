(() => {
  'use strict';

  const OWNER = 'Legendscene';
  const REPO = 'Zenlauncher-releases';
  const BRANCH = 'main';
  const ADS_PATH = 'launcher/ads.json';
  const ADMIN_PATH = 'launcher/admin.json';
  const RAW_BASE = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/`;
  const SUPABASE_URL = 'https://tocoleotjsftrhqvtopo.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_gCS__jFjqv-t-Uupyb3BhA_Qeed05RT';
  const SESSION_KEY = 'zen_admin_session_v1';
  const PKCE_KEY = 'zen_admin_google_pkce_v1';
  const LINK_KEY = 'zen_admin_google_links_v1';
  const LINK_DB = 'zen_admin_google_links';
  const LINK_STORE = 'keys';
  const PBKDF2_ITERATIONS = 310000;
  const MAX_ADS = 16;
  const MAX_META_B64 = 5200;

  const ACCENTS = {
    emerald: { label: 'Emerald', hex: '#65e8be' },
    diamond: { label: 'Diamond', hex: '#6fd6ff' },
    gold: { label: 'Gold', hex: '#f5cc66' },
    redstone: { label: 'Redstone', hex: '#ff7b72' },
    amethyst: { label: 'Amethyst', hex: '#c6a4ff' },
    sky: { label: 'Sky', hex: '#67c7ff' },
    copper: { label: 'Copper', hex: '#f0a27b' },
    slime: { label: 'Slime', hex: '#a4e869' },
  };

  const SAMPLE = {
    version: 1,
    rotation_seconds: 9,
    ads: [
      {
        id: 'zen-community',
        enabled: true,
        placement: 'both',
        accent: 'emerald',
        label: 'COMMUNITY',
        title: 'Join the Zen community',
        body: 'Share builds, find servers and get help from other players.',
        cta: 'Open Discord',
        url: 'https://discord.gg/knGfA3jt7k',
        image: '',
      },
      {
        id: 'zen-android',
        enabled: true,
        placement: 'both',
        accent: 'diamond',
        label: 'ZEN ON MOBILE',
        title: 'Zen Launcher on Android',
        body: 'Play Minecraft Java on your phone with the controls that fit your hands.',
        cta: 'See Android build',
        url: 'https://legendscene.github.io/Zenlauncher-releases/#downloads',
        image: '',
      },
    ],
  };

  const state = {
    previewOnly: false,
    online: false,
    method: '',
    googleEmail: '',
    service: null,
    session: null,
    config: null,
    payload: null,
    ads: [],
    rotation: 9,
    selected: 0,
    dirty: false,
    saving: false,
    message: { text: '', kind: '' },
    whitelistDraft: [],
    whitelistDirty: false,
    pendingRevision: '',
    pendingGoogleEmail: '',
    syncTimer: null,
  };

  const $ = id => document.getElementById(id);
  const te = new TextEncoder();
  const td = new TextDecoder();
  const subtle = window.crypto && window.crypto.subtle;

  function h(tag, props, ...children) {
    const node = document.createElement(tag);
    const p = props || {};
    for (const [key, value] of Object.entries(p)) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key in node && key !== 'list' && key !== 'form') {
        try { node[key] = value; } catch { node.setAttribute(key, String(value)); }
      } else {
        node.setAttribute(key, value === true ? '' : String(value));
      }
    }
    append(node, children);
    return node;
  }

  function append(node, children) {
    for (const child of children) {
      if (child == null || child === false) continue;
      if (Array.isArray(child)) append(node, child);
      else node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
  }

  function randomBytes(n) {
    const bytes = new Uint8Array(n);
    crypto.getRandomValues(bytes);
    return bytes;
  }

  function randomToken(n = 16) {
    return Array.from(randomBytes(n), b => b.toString(16).padStart(2, '0')).join('');
  }

  function b64encodeBytes(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function b64decodeBytes(encoded) {
    const binary = atob(String(encoded || '').replace(/\s/g, ''));
    return Uint8Array.from(binary, c => c.charCodeAt(0));
  }

  function b64encodeText(text) {
    return b64encodeBytes(te.encode(text));
  }

  function b64decodeText(encoded) {
    return td.decode(b64decodeBytes(encoded));
  }

  function b64url(bytes) {
    return b64encodeBytes(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function slugify(value, fallback = 'card') {
    const out = String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return out || fallback;
  }

  function uniqueId(base) {
    const root = slugify(base, 'card');
    const used = new Set(state.ads.map(a => String(a.id || '').toLowerCase()));
    if (!used.has(root)) return root;
    let n = 2;
    while (used.has(`${root}-${n}`)) n += 1;
    return `${root}-${n}`;
  }

  function validHttpUrl(value) {
    try {
      const u = new URL(String(value || '').trim());
      return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname;
    } catch {
      return false;
    }
  }

  function accentOf(name) {
    return ACCENTS[name] || ACCENTS.emerald;
  }

  function normalizeAd(raw, index) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const placement = ['both', 'sidebar', 'servers'].includes(r.placement) ? r.placement : 'both';
    const accent = Object.prototype.hasOwnProperty.call(ACCENTS, r.accent) ? r.accent : 'emerald';
    return {
      id: String(r.id || `card-${index + 1}`).slice(0, 64),
      enabled: r.enabled !== false,
      placement,
      accent,
      label: String(r.label || '').slice(0, 24),
      title: String(r.title || '').slice(0, 80),
      body: String(r.body || '').slice(0, 220),
      cta: String(r.cta || 'Learn more').slice(0, 32),
      url: String(r.url || '').slice(0, 500),
      image: String(r.image || '').slice(0, 500),
    };
  }

  function normalizeConfig(data) {
    const root = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    const list = Array.isArray(root.ads) ? root.ads.slice(0, MAX_ADS) : [];
    const ads = list.map(normalizeAd);
    const seen = new Set();
    for (const ad of ads) {
      let id = slugify(ad.id, 'card');
      let n = 2;
      while (seen.has(id)) { id = `${slugify(ad.id, 'card')}-${n}`; n += 1; }
      ad.id = id;
      seen.add(id);
    }
    const rotation = Number.isFinite(Number(root.rotation_seconds))
      ? Math.min(120, Math.max(4, Math.round(Number(root.rotation_seconds))))
      : 9;
    return { version: 1, rotation_seconds: rotation, ads };
  }

  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function uid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return randomToken(16);
  }

  // ---------- crypto ----------
  async function deriveKey(secret, saltBytes, iterations) {
    const baseKey = await subtle.importKey(
      'raw',
      te.encode(String(secret).normalize('NFKC')),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    return subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  }

  async function wrapWithSecret(secret, value) {
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await deriveKey(secret, salt, PBKDF2_ITERATIONS);
    const plain = te.encode(JSON.stringify(value));
    const cipher = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
    return {
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      salt: b64encodeBytes(salt),
      iv: b64encodeBytes(iv),
      data: b64encodeBytes(cipher),
    };
  }

  async function unwrapWithSecret(secret, wrapper) {
    if (!wrapper || typeof wrapper !== 'object' || !wrapper.salt || !wrapper.iv || !wrapper.data) {
      throw new Error('Missing encrypted key.');
    }
    const iterations = Math.max(100000, Math.min(1000000, Number(wrapper.iterations) || PBKDF2_ITERATIONS));
    const key = await deriveKey(secret, b64decodeBytes(wrapper.salt), iterations);
    const plain = await subtle.decrypt(
      { name: 'AES-GCM', iv: b64decodeBytes(wrapper.iv) },
      key,
      b64decodeBytes(wrapper.data),
    );
    return JSON.parse(td.decode(plain));
  }

  async function gzipB64(text) {
    if (typeof CompressionStream === 'function') {
      try {
        const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
        const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
        return `gz:${b64encodeBytes(compressed)}`;
      } catch { /* fall back to raw */ }
    }
    return `raw:${b64encodeText(text)}`;
  }

  async function gunzipB64(value) {
    const text = String(value || '');
    if (text.startsWith('raw:')) return b64decodeText(text.slice(4));
    if (text.startsWith('gz:')) {
      const bytes = b64decodeBytes(text.slice(3));
      if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot open the synced config.');
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).text();
    }
    throw new Error('Unknown config encoding.');
  }

  function passwordProblem(password) {
    if (String(password || '').length < 12) return 'Use at least 12 characters.';
    if (!/[a-z]/.test(password)) return 'Add a lowercase letter.';
    if (!/[A-Z]/.test(password)) return 'Add an uppercase letter.';
    if (!/[0-9]/.test(password)) return 'Add a number.';
    if (!/[^A-Za-z0-9]/.test(password)) return 'Add a symbol.';
    return '';
  }

  function generateRecoveryCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = randomBytes(16);
    const chars = Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
    return `ZEN-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
  }

  function normalizeRecoveryCode(value) {
    const raw = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const body = raw.startsWith('ZEN') ? raw.slice(3) : raw;
    if (body.length !== 16) return String(value || '').trim().toUpperCase();
    return `ZEN-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}-${body.slice(12, 16)}`;
  }

  function validEmail(value) {
    const email = String(value || '').trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
  }

  // ---------- public config & payload ----------
  async function fetchRaw(path, asText = false) {
    const url = `${RAW_BASE}${path}?t=${Date.now()}`;
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) {
      const error = new Error(response.status === 404 ? 'The Ad Studio config has not been published yet.' : `GitHub answered ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return asText ? response.text() : response.json();
  }

  async function fetchFresh(path) {
    const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${path}?ref=${BRANCH}&t=${Date.now()}`;
    const response = await fetch(url, {
      headers: { Accept: 'application/vnd.github.raw+json' },
      cache: 'no-store',
    });
    if (!response.ok) {
      const error = new Error(response.status === 404 ? 'The Ad Studio config has not been published yet.' : `GitHub answered ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  async function fetchPublicConfig() {
    let config;
    try {
      config = await fetchFresh(ADMIN_PATH);
    } catch {
      config = await fetchRaw(ADMIN_PATH);
    }
    if (!config || config.version !== 1 || !config.auth || !Array.isArray(config.whitelist)) {
      throw new Error('The Ad Studio config is malformed. Re-run the admin sync workflow.');
    }
    return config;
  }

  async function loadPublicConfig() {
    const config = await fetchPublicConfig();
    state.config = config;
    return config;
  }

  async function loadPublicAds() {
    try {
      return normalizeConfig(await fetchFresh(ADS_PATH));
    } catch {
      try {
        return normalizeConfig(await fetchRaw(ADS_PATH));
      } catch {
        return normalizeConfig(SAMPLE);
      }
    }
  }

  function decodePayloadFromUser(user) {
    const meta = user && user.user_metadata && user.user_metadata.zen_admin;
    if (!meta) throw new Error('No Ad Studio config is stored for this admin account yet.');
    const blob = typeof meta === 'string' ? meta : meta.data;
    if (!blob) throw new Error('The Ad Studio config is empty.');
    return blob;
  }

  async function payloadFromUser(user) {
    const blob = decodePayloadFromUser(user);
    const text = await gunzipB64(blob);
    let payload;
    try { payload = JSON.parse(text); }
    catch { throw new Error('The Ad Studio config could not be read.'); }
    if (!payload || payload.version !== 1 || !payload.ads || !Array.isArray(payload.ads.ads) ||
        !payload.auth || typeof payload.auth.username !== 'string' || !Array.isArray(payload.whitelist)) {
      throw new Error('The Ad Studio config is malformed.');
    }
    payload.whitelist = payload.whitelist.map(e => String(e || '').trim().toLowerCase()).filter(Boolean);
    payload.ads = normalizeConfig(payload.ads);
    return payload;
  }

  async function encodePayload(payload) {
    const text = JSON.stringify(payload);
    const blob = await gzipB64(text);
    if (blob.length > MAX_META_B64) {
      throw new Error('This config is too large to sync. Shorten long URLs or remove a card, then try again.');
    }
    return blob;
  }

  // ---------- Supabase ----------
  async function sbFetch(path, options = {}) {
    const headers = {
      apikey: SUPABASE_KEY,
      Accept: 'application/json',
      ...(options.body != null ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    };
    if (options.access) headers.Authorization = `Bearer ${options.access}`;
    else if (!options.noAuth) headers.Authorization = `Bearer ${SUPABASE_KEY}`;
    const response = await fetch(`${SUPABASE_URL}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body != null ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
    });
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!response.ok) {
      const error = new Error(
        (data && (data.msg || data.error_description || data.message || data.error)) ||
        `Supabase answered ${response.status}`,
      );
      error.status = response.status;
      error.code = data && data.error_code;
      throw error;
    }
    return data;
  }

  function applySession(data) {
    if (!data || !data.access_token) throw new Error('Supabase did not return a session.');
    state.session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || '',
    };
    return data;
  }

  async function sbSignIn(email, password) {
    const data = await sbFetch('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email, password },
      noAuth: true,
    });
    applySession(data);
    return data.user || await sbGetUser();
  }

  async function sbRefresh() {
    if (!state.session || !state.session.refresh_token) throw new Error('Your session has expired. Sign in again.');
    const data = await sbFetch('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: state.session.refresh_token },
      noAuth: true,
    });
    applySession(data);
    return data;
  }

  async function sbAuthed(path, options = {}) {
    if (!state.session || !state.session.access_token) throw new Error('Sign in again to continue.');
    try {
      return await sbFetch(path, { ...options, access: state.session.access_token });
    } catch (error) {
      if (error.status !== 401 || !state.session.refresh_token) throw error;
      await sbRefresh();
      return sbFetch(path, { ...options, access: state.session.access_token });
    }
  }

  async function sbGetUser() {
    return sbAuthed('/auth/v1/user');
  }

  async function sbUpdateUser(data) {
    return sbAuthed('/auth/v1/user', { method: 'PUT', body: { data } });
  }

  async function sbExchangePkce(code, verifier) {
    const data = await sbFetch('/auth/v1/token?grant_type=pkce', {
      method: 'POST',
      body: { auth_code: code, code_verifier: verifier },
      noAuth: true,
    });
    applySession(data);
    return data.user || await sbGetUser();
  }

  async function savePayload(payload) {
    const saved = cloneJson(payload);
    saved.updated_at = new Date().toISOString();
    saved.revision = uid();
    const blob = await encodePayload(saved);
    await sbUpdateUser({ zen_admin: { version: 1, encoding: 'auto', data: blob } });
    return saved;
  }

  async function persistState(patch = {}) {
    const base = state.payload;
    if (!base) throw new Error('No Ad Studio config is loaded.');
    const payload = {
      version: 1,
      updated_at: base.updated_at || '',
      revision: base.revision || '',
      ads: cloneJson(patch.adsConfig || base.ads),
      whitelist: cloneJson(patch.whitelist || base.whitelist),
      auth: cloneJson(patch.auth || base.auth),
    };
    const saved = await savePayload(payload);
    state.payload = saved;
    return saved;
  }

  // ---------- device link (Google) ----------
  function linkMap() {
    try { return JSON.parse(localStorage.getItem(LINK_KEY) || '{}'); }
    catch { return {}; }
  }

  function setLinkMap(map) {
    try { localStorage.setItem(LINK_KEY, JSON.stringify(map)); } catch { /* storage disabled */ }
  }

  function openLinkDb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB unavailable')); return; }
      const req = indexedDB.open(LINK_DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(LINK_STORE)) req.result.createObjectStore(LINK_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB unavailable'));
    });
  }

  async function idbKey(mode, email, key) {
    const db = await openLinkDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LINK_STORE, mode);
      const store = tx.objectStore(LINK_STORE);
      const req = mode === 'readwrite' ? store.put(key, email) : store.get(email);
      let result;
      req.onsuccess = () => { result = req.result; };
      tx.oncomplete = () => { try { db.close(); } catch { /* ignore */ } resolve(result); };
      tx.onerror = () => { try { db.close(); } catch { /* ignore */ } reject(tx.error); };
      tx.onabort = () => reject(tx.error || new Error('IndexedDB failed'));
    });
  }

  async function linkGoogle(email, service) {
    try {
      const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      const iv = randomBytes(12);
      const cipher = new Uint8Array(await subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        te.encode(JSON.stringify(service)),
      ));
      await idbKey('readwrite', email, key);
      const map = linkMap();
      map[email] = { iv: b64encodeBytes(iv), data: b64encodeBytes(cipher) };
      setLinkMap(map);
      return true;
    } catch {
      return false;
    }
  }

  async function getLinkedService(email) {
    const map = linkMap();
    const entry = map[email];
    if (!entry) return null;
    try {
      const key = await idbKey('readonly', email);
      if (!key) throw new Error('No device key');
      const plain = await subtle.decrypt(
        { name: 'AES-GCM', iv: b64decodeBytes(entry.iv) },
        key,
        b64decodeBytes(entry.data),
      );
      const service = JSON.parse(td.decode(plain));
      if (!service || !service.email || !service.password) throw new Error('Bad link');
      return service;
    } catch {
      delete map[email];
      setLinkMap(map);
      return null;
    }
  }

  // ---------- session ----------
  function saveSession() {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        service: state.service,
        method: state.method,
        googleEmail: state.googleEmail,
      }));
    } catch { /* storage disabled */ }
  }

  function readSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.service || !parsed.service.email || !parsed.service.password) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function clearSession() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
  }

  // ---------- UI state ----------
  function isOnline() {
    return state.online && !!state.payload && !!state.service;
  }

  function showLogin() {
    try { window.scrollTo(0, 0); } catch { /* ignore */ }
    $('login-screen').hidden = false;
    $('editor').hidden = true;
  }

  function showLoginPanel() {
    $('login-panel').hidden = false;
    $('activation-form').hidden = true;
    $('recovery-form').hidden = true;
  }

  function showActivation(email) {
    state.pendingGoogleEmail = email;
    $('login-screen').hidden = false;
    $('editor').hidden = true;
    $('login-panel').hidden = true;
    $('recovery-form').hidden = true;
    $('activation-form').hidden = false;
    $('activation-email').textContent = email;
    $('activation-password').value = '';
    const status = $('activation-status');
    status.textContent = '';
    status.className = 'form-status';
    $('activation-password').focus();
  }

  function showRecovery() {
    $('login-screen').hidden = false;
    $('editor').hidden = true;
    $('login-panel').hidden = true;
    $('activation-form').hidden = true;
    $('recovery-form').hidden = false;
    const status = $('recovery-status');
    status.textContent = '';
    status.className = 'form-status';
    $('recovery-code-input').focus();
  }

  function showEditor() {
    $('login-screen').hidden = true;
    $('login-panel').hidden = false;
    $('activation-form').hidden = true;
    $('recovery-form').hidden = true;
    $('editor').hidden = false;
    $('rotation-input').value = String(state.rotation);
    renderAll();
    updateConnectionPill();
  }

  function updateConnectionPill() {
    const pill = $('connection-pill');
    const label = $('connection-text');
    pill.classList.remove('live', 'preview');
    if (state.previewOnly) {
      pill.classList.add('preview');
      label.textContent = 'Preview mode';
    } else if (isOnline()) {
      if (state.pendingRevision) {
        pill.classList.add('preview');
        label.textContent = 'Syncing to launcher…';
      } else {
        pill.classList.add('live');
        label.textContent = state.method === 'google' ? 'Signed in with Google' : 'Signed in';
      }
    } else {
      label.textContent = 'Not connected';
    }
  }

  function setLoginStatus(text, kind = '') {
    const status = $('login-status');
    status.textContent = text || '';
    status.className = `form-status${kind ? ` ${kind}` : ''}`;
  }

  function setFormStatus(id, text, kind = '') {
    const el = $(id);
    el.textContent = text || '';
    el.className = `form-status${kind ? ` ${kind}` : ''}`;
  }

  function applyPayload(payload) {
    state.payload = payload;
    const config = normalizeConfig(payload.ads);
    state.ads = config.ads;
    state.rotation = config.rotation_seconds;
    state.selected = 0;
    state.dirty = false;
    state.whitelistDraft = [...payload.whitelist];
    state.whitelistDirty = false;
    $('rotation-input').value = String(state.rotation);
  }

  function friendlyAuthError(error) {
    if (!error) return 'Sign in failed.';
    if (error.status === 400 || error.status === 401 || /invalid login credentials/i.test(error.message || '')) {
      return 'Incorrect username or password.';
    }
    return error.message || 'Sign in failed.';
  }

  function markDirty() {
    state.dirty = true;
    if (!state.previewOnly) state.message = { text: 'Unsaved changes', kind: '' };
    updatePreview();
    updateToolbar();
  }

  // ---------- sync watcher ----------
  function stopSyncWatcher() {
    if (state.syncTimer) {
      clearInterval(state.syncTimer);
      state.syncTimer = null;
    }
  }

  function startSyncWatcher(revision) {
    stopSyncWatcher();
    state.pendingRevision = revision || '';
    if (!state.pendingRevision) {
      updateConnectionPill();
      updateToolbar();
      return;
    }
    updateConnectionPill();
    const check = async () => {
      try {
        const config = await fetchRaw(ADMIN_PATH);
        if (config && config.revision === state.pendingRevision) {
          state.config = config;
          state.pendingRevision = '';
          stopSyncWatcher();
          state.message = { text: 'Live: launcher/ads.json and the admin config are synced.', kind: 'ok' };
          updateConnectionPill();
          updateToolbar();
        }
      } catch { /* keep waiting */ }
    };
    state.syncTimer = setInterval(check, 15000);
    check();
  }

  async function syncStatusAfterLoad() {
    const payload = state.payload;
    if (!payload) return;
    try {
      const config = await fetchPublicConfig();
      if (config && config.revision && config.revision !== payload.revision) {
        state.pendingRevision = payload.revision;
        state.message = { text: 'Waiting for GitHub sync — changes usually go live within 5 minutes.', kind: '' };
        startSyncWatcher(payload.revision);
        updateConnectionPill();
        updateToolbar();
      }
    } catch { /* public config unavailable; leave editor usable */ }
  }

  // ---------- editor rendering ----------
  function currentAd() {
    if (!state.ads.length) return null;
    const index = Math.min(Math.max(0, state.selected), state.ads.length - 1);
    state.selected = index;
    return state.ads[index];
  }

  function renderAll() {
    renderList();
    updatePreview();
    updateToolbar();
  }

  function cardIconButton(label, title, onClick, extraClass = '') {
    return h('button', {
      type: 'button',
      class: `btn btn-ghost btn-icon ${extraClass}`.trim(),
      title,
      'aria-label': title,
      onClick: event => {
        event.stopPropagation();
        onClick(event);
      },
    }, label);
  }

  function renderList() {
    const list = $('ad-list');
    list.replaceChildren();
    $('ad-empty').hidden = state.ads.length > 0;
    if (!state.ads.length) return;
    state.ads.forEach((ad, index) => {
      const selected = index === state.selected;
      const card = h('article', { class: `ad-card${selected ? ' selected' : ''}${ad.enabled ? '' : ' disabled'}` });

      const summarySub = h('small', {}, `${ad.placement} · ${accentOf(ad.accent).label} · ${ad.enabled ? 'On' : 'Off'}`);
      const summaryTitle = h('strong', {}, ad.title.trim() || '(untitled card)');
      const head = h('div', {
        class: 'ad-card-head',
        onClick: () => {
          if (state.selected === index) return;
          state.selected = index;
          renderList();
          updatePreview();
        },
      },
      h('span', { class: 'ad-index' }, String(index + 1)),
      h('div', { class: 'ad-card-title' }, summaryTitle, summarySub),
      h('div', { class: 'ad-card-actions' },
        cardIconButton('↑', 'Move up', () => moveAd(index, -1)),
        cardIconButton('↓', 'Move down', () => moveAd(index, 1)),
        h('label', {
          class: 'switch-wrap',
          title: 'Enabled',
          onClick: event => event.stopPropagation(),
        },
          h('input', {
            type: 'checkbox',
            checked: ad.enabled,
            'aria-label': 'Enabled',
            onChange: event => {
              ad.enabled = event.target.checked;
              card.classList.toggle('disabled', !ad.enabled);
              summarySub.textContent = `${ad.placement} · ${accentOf(ad.accent).label} · ${ad.enabled ? 'On' : 'Off'}`;
              markDirty();
              updateSwitcher();
            },
          }),
          h('span', { class: 'switch-ui', 'aria-hidden': 'true' }),
        ),
        cardIconButton('⧉', 'Duplicate card', () => duplicateAd(index)),
        cardIconButton('✕', 'Delete card', () => deleteAd(index), 'danger'),
      ));

      const body = h('div', { class: 'ad-body' });
      const labelCount = h('span', { class: 'char-count' }, `${ad.label.length}/24`);
      const bodyCount = h('span', { class: 'char-count' }, `${ad.body.length}/220`);
      const titleCount = h('span', { class: 'char-count' }, `${ad.title.length}/80`);
      const labelInput = h('input', {
        type: 'text', value: ad.label, maxlength: 24, placeholder: 'COMMUNITY',
        onInput: event => { ad.label = event.target.value; labelCount.textContent = `${ad.label.length}/24`; markDirty(); },
      });
      const titleInput = h('input', {
        type: 'text', value: ad.title, maxlength: 80, placeholder: 'Join the Zen community',
        onInput: event => {
          ad.title = event.target.value;
          titleCount.textContent = `${ad.title.length}/80`;
          summaryTitle.textContent = ad.title.trim() || '(untitled card)';
          markDirty();
        },
      });
      const bodyInput = h('textarea', {
        maxlength: 220, placeholder: 'A short, clear reason to click.',
        value: ad.body,
        onInput: event => { ad.body = event.target.value; bodyCount.textContent = `${ad.body.length}/220`; markDirty(); },
      });
      const ctaInput = h('input', {
        type: 'text', value: ad.cta, maxlength: 32, placeholder: 'Learn more',
        onInput: event => { ad.cta = event.target.value; markDirty(); },
      });
      const urlInput = h('input', {
        type: 'url', value: ad.url, maxlength: 500, placeholder: 'https://...', spellcheck: false,
        onInput: event => { ad.url = event.target.value; markDirty(); },
      });
      const idInput = h('input', {
        type: 'text', value: ad.id, maxlength: 64, placeholder: 'my-card', spellcheck: false,
        onInput: event => {
          ad.id = event.target.value;
          summarySub.textContent = `${ad.placement} · ${accentOf(ad.accent).label} · ${ad.enabled ? 'On' : 'Off'}`;
          markDirty();
        },
      });

      const placementSelect = h('select', {
        onChange: event => {
          ad.placement = event.target.value;
          summarySub.textContent = `${ad.placement} · ${accentOf(ad.accent).label} · ${ad.enabled ? 'On' : 'Off'}`;
          markDirty();
          updateSwitcher();
        },
      },
        h('option', { value: 'both', selected: ad.placement === 'both' }, 'Sidebar + Servers'),
        h('option', { value: 'sidebar', selected: ad.placement === 'sidebar' }, 'Sidebar card'),
        h('option', { value: 'servers', selected: ad.placement === 'servers' }, 'Servers banner'),
      );

      const swatch = h('span', { class: 'accent-swatch' });
      swatch.style.setProperty('--sw', accentOf(ad.accent).hex);
      swatch.style.background = accentOf(ad.accent).hex;
      const accentSelect = h('select', {
        onChange: event => {
          ad.accent = event.target.value;
          swatch.style.background = accentOf(ad.accent).hex;
          swatch.style.setProperty('--sw', accentOf(ad.accent).hex);
          summarySub.textContent = `${ad.placement} · ${accentOf(ad.accent).label} · ${ad.enabled ? 'On' : 'Off'}`;
          markDirty();
        },
      }, ...Object.entries(ACCENTS).map(([key, info]) =>
        h('option', { value: key, selected: ad.accent === key }, info.label)));

      const thumb = h('div', { class: 'image-thumb' });
      function paintThumb(url) {
        thumb.replaceChildren();
        if (validHttpUrl(url)) {
          const img = h('img', { src: url.trim(), alt: '' });
          img.addEventListener('error', () => {
            thumb.replaceChildren(document.createTextNode('✦'));
          });
          thumb.append(img);
        } else {
          thumb.append(document.createTextNode('✦'));
        }
      }
      paintThumb(ad.image);
      const imageInput = h('input', {
        type: 'url', value: ad.image, maxlength: 500, placeholder: 'https://.../image.webp', spellcheck: false,
        onInput: event => {
          ad.image = event.target.value;
          paintThumb(ad.image);
          markDirty();
        },
      });

      append(body, [
        h('div', { class: 'field-row' },
          h('div', { class: 'field' },
            h('label', {}, 'Title ', titleCount),
            titleInput,
          ),
          h('div', { class: 'field' },
            h('label', {}, 'Label (small pill) ', labelCount),
            labelInput,
          ),
        ),
        h('div', { class: 'field' },
          h('label', {}, 'Body text ', bodyCount),
          bodyInput,
        ),
        h('div', { class: 'field-row three' },
          h('div', { class: 'field' },
            h('label', {}, 'Button text'),
            ctaInput,
          ),
          h('div', { class: 'field' },
            h('label', {}, 'Placement'),
            placementSelect,
          ),
          h('div', { class: 'field' },
            h('label', {}, 'Accent'),
            h('div', { class: 'accent-row' }, swatch, accentSelect),
          ),
        ),
        h('div', { class: 'field' },
          h('label', {}, 'Destination URL'),
          urlInput,
          h('span', { class: 'field-hint' }, 'Only http and https links are accepted. Opens in the player\'s browser.'),
        ),
        h('div', { class: 'field' },
          h('label', {}, 'Image URL (optional)'),
          h('div', { class: 'image-row' },
            thumb,
            h('div', { class: 'image-controls' },
              imageInput,
              h('span', { class: 'field-hint' }, 'Paste a direct https:// image URL. Leave empty for the glass icon tile.'),
            ),
          ),
        ),
        h('div', { class: 'field' },
          h('label', {}, 'Card ID (unique)'),
          idInput,
          h('span', { class: 'field-hint' }, `Use lowercase letters, numbers and hyphens. Full raw file: ${RAW_BASE}${ADS_PATH}`),
        ),
      ]);

      card.append(head, body);
      list.append(card);
    });
  }

  function moveAd(index, delta) {
    const to = index + delta;
    if (to < 0 || to >= state.ads.length) return;
    const [ad] = state.ads.splice(index, 1);
    state.ads.splice(to, 0, ad);
    if (state.selected === index) state.selected = to;
    else if (state.selected === to) state.selected = index;
    markDirty();
    renderList();
  }

  function duplicateAd(index) {
    const source = state.ads[index];
    if (!source || state.ads.length >= MAX_ADS) return;
    const copy = { ...source, id: uniqueId(`${source.id}-copy`), title: `${source.title} (copy)`.slice(0, 80) };
    state.ads.splice(index + 1, 0, copy);
    state.selected = index + 1;
    markDirty();
    renderList();
  }

  function deleteAd(index) {
    if (state.ads.length > 1 && !confirm('Delete this sponsor card? This only changes the editor until you publish.')) return;
    state.ads.splice(index, 1);
    state.selected = Math.max(0, Math.min(state.selected, state.ads.length - 1));
    markDirty();
    renderList();
  }

  function addAd() {
    if (state.ads.length >= MAX_ADS) {
      state.message = { text: `A maximum of ${MAX_ADS} cards keeps the launcher light.`, kind: 'error' };
      updateToolbar();
      return;
    }
    const ad = {
      id: uniqueId('new-card'),
      enabled: true,
      placement: 'both',
      accent: 'emerald',
      label: 'SPOTLIGHT',
      title: 'New sponsor card',
      body: 'Tell players what makes this worth a click.',
      cta: 'Learn more',
      url: 'https://example.com',
      image: '',
    };
    state.ads.push(ad);
    state.selected = state.ads.length - 1;
    markDirty();
    renderList();
    const input = document.querySelector('.ad-card.selected input[type="text"]');
    if (input) input.focus();
  }

  function renderZenAd(ad, variant, currentIndex, activeCount) {
    const accent = accentOf(ad.accent);
    const card = h('div', { class: `zen-ad ${variant}` });
    card.style.setProperty('--accent', accent.hex);

    const labelText = (ad.label.trim() || 'SPONSORED').toUpperCase();
    const head = h('div', { class: 'zen-ad-head' },
      h('span', { class: 'zen-ad-pill' }, h('i'), labelText),
      ad.label.trim() ? h('span', { class: 'zen-ad-sponsored' }, 'Sponsored') : null,
    );
    const title = h('div', { class: 'zen-ad-title' }, ad.title.trim() || 'Untitled card');
    const body = ad.body.trim() ? h('p', { class: 'zen-ad-body' }, ad.body.trim()) : null;
    const cta = h('a', {
      class: 'zen-ad-cta',
      href: validHttpUrl(ad.url) ? ad.url.trim() : '#',
      target: '_blank',
      rel: 'noopener noreferrer',
      onClick: event => { if (!validHttpUrl(ad.url)) event.preventDefault(); },
    }, ad.cta.trim() || 'Learn more');

    function dots() {
      if (activeCount <= 1) return null;
      return h('div', { class: 'zen-ad-dots' },
        ...Array.from({ length: activeCount }, (_, i) =>
          h('span', { class: i === currentIndex ? 'on' : '' })));
    }

    function picture() {
      if (validHttpUrl(ad.image)) {
        const img = h('img', { class: 'zen-ad-image', src: ad.image.trim(), alt: '' });
        img.addEventListener('error', () => {
          img.replaceWith(h('div', { class: 'zen-ad-icontile' }, '✦'));
        });
        return img;
      }
      return null;
    }

    if (variant === 'sidebar') {
      append(card, [
        head,
        picture(),
        h('div', { class: 'zen-ad-copy' }, title, body),
        dots(),
        cta,
      ]);
    } else {
      append(card, [
        picture() || h('div', { class: 'zen-ad-icontile' }, '✦'),
        h('div', { class: 'zen-ad-copy' }, head, title, body),
        h('div', { class: 'zen-ad-tail' }, cta, dots()),
      ]);
    }
    return card;
  }

  function updateSwitcher() {
    const holder = $('preview-switcher');
    holder.replaceChildren();
    if (!state.ads.length) return;
    state.ads.forEach((ad, index) => {
      const pill = h('button', {
        type: 'button',
        class: `preview-pill${index === state.selected ? ' active' : ''}${ad.enabled ? '' : ' off'}`,
        title: ad.title || ad.id,
        onClick: () => {
          state.selected = index;
          renderList();
          updatePreview();
        },
      }, `${index + 1}. ${ad.title.trim() || '(untitled)'}`);
      holder.append(pill);
    });
  }

  function slotPreview(ad, variant, slot, holder) {
    holder.replaceChildren();
    if (!ad) {
      holder.append(h('div', { class: 'zen-ad-empty' }, 'No card selected. Add a card to preview it here.'));
      return;
    }
    if (!ad.enabled) {
      holder.append(h('div', { class: 'zen-ad-empty' }, 'This card is turned off, so it will not be shown.'));
      return;
    }
    if (ad.placement !== 'both' && ad.placement !== slot) {
      const where = slot === 'sidebar' ? 'sidebar' : 'Servers page';
      holder.append(h('div', { class: 'zen-ad-empty' }, `This card is placed on the ${ad.placement === 'sidebar' ? 'sidebar only' : 'Servers page only'}, not the ${where}.`));
      return;
    }
    const active = state.ads.filter(a => a.enabled && (a.placement === 'both' || a.placement === slot));
    const activeIndex = Math.max(0, active.indexOf(ad));
    holder.append(renderZenAd(ad, variant, activeIndex, active.length));
  }

  function updatePreview() {
    updateSwitcher();
    const ad = currentAd();
    const chip = $('preview-placement');
    if (!ad) chip.textContent = 'No card yet';
    else if (ad.placement === 'both') chip.textContent = 'Sidebar + Servers';
    else if (ad.placement === 'sidebar') chip.textContent = 'Sidebar only';
    else chip.textContent = 'Servers page only';
    slotPreview(ad, 'sidebar', 'sidebar', $('preview-sidebar'));
    slotPreview(ad, 'banner', 'servers', $('preview-banner'));
  }

  function validate() {
    const errors = [];
    const rotation = Number($('rotation-input').value);
    if (!Number.isInteger(rotation) || rotation < 4 || rotation > 120) {
      errors.push('Auto-rotate must be a whole number from 4 to 120 seconds.');
    }
    const ids = new Set();
    state.ads.forEach((ad, index) => {
      const name = ad.title.trim() ? `Card ${index + 1} (“${ad.title.trim().slice(0, 32)}”)` : `Card ${index + 1}`;
      const id = ad.id.trim();
      if (!id) errors.push(`${name}: ID is required.`);
      else if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) errors.push(`${name}: ID must use lowercase letters, numbers and hyphens.`);
      else if (ids.has(id)) errors.push(`${name}: duplicate ID “${id}”.`);
      else ids.add(id);
      if (!ad.title.trim()) errors.push(`${name}: title is required.`);
      if (!validHttpUrl(ad.url)) errors.push(`${name}: destination URL must start with http:// or https://.`);
      if (ad.image.trim() && !validHttpUrl(ad.image)) errors.push(`${name}: image URL must start with http:// or https://.`);
      if (ad.label.length > 24) errors.push(`${name}: label is longer than 24 characters.`);
      if (ad.title.length > 80) errors.push(`${name}: title is longer than 80 characters.`);
      if (ad.body.length > 220) errors.push(`${name}: body is longer than 220 characters.`);
      if (ad.cta.length > 32) errors.push(`${name}: button text is longer than 32 characters.`);
    });
    return errors;
  }

  function updateToolbar() {
    const enabled = state.ads.filter(a => a.enabled).length;
    const sidebar = state.ads.filter(a => a.enabled && (a.placement === 'both' || a.placement === 'sidebar')).length;
    const servers = state.ads.filter(a => a.enabled && (a.placement === 'both' || a.placement === 'servers')).length;
    const stats = $('toolbar-stats');
    stats.replaceChildren(
      h('span', { class: 'stat-chip' }, h('b', {}, String(state.ads.length)), 'cards'),
      h('span', { class: 'stat-chip' }, h('b', {}, String(enabled)), 'active'),
      h('span', { class: 'stat-chip' }, h('b', {}, String(sidebar)), 'sidebar'),
      h('span', { class: 'stat-chip' }, h('b', {}, String(servers)), 'servers'),
    );

    const errors = validate();
    const box = $('validation');
    box.replaceChildren();
    if (errors.length) {
      box.hidden = false;
      box.append(
        h('strong', {}, `${errors.length} thing${errors.length === 1 ? '' : 's'} to fix before publishing`),
        h('ul', {}, ...errors.map(e => h('li', {}, e))),
      );
    } else {
      box.hidden = true;
    }

    const save = $('save-btn');
    save.disabled = state.previewOnly || !isOnline() || state.saving || errors.length > 0;
    save.textContent = state.saving ? 'Publishing…' : 'Publish changes';
    $('logout-btn').textContent = state.previewOnly ? 'Exit preview' : 'Sign out';
    const subtitle = $('editor-subtitle');
    if (state.previewOnly) {
      subtitle.textContent = 'Preview mode — sign in to load and publish the live ads.json.';
    } else if (isOnline()) {
      const who = state.method === 'google' && state.googleEmail
        ? `${state.payload.auth.username} · Google ${state.googleEmail}`
        : state.payload.auth.username;
      subtitle.textContent = `Signed in as ${who} · publishing to ${OWNER}/${REPO} · ${ADS_PATH}`;
    } else {
      subtitle.textContent = `Connected to ${OWNER}/${REPO} · ${ADS_PATH}`;
    }

    const rotationInput = $('rotation-input');
    if (!rotationInput.matches(':focus')) rotationInput.value = String(state.rotation);

    let message = state.message;
    if (state.previewOnly) message = { text: 'Preview only — changes are not published.', kind: '' };
    else if (!message.text && state.ads.length && !enabled) message = { text: 'All cards are off: the launcher will show no ads.', kind: '' };
    const status = $('save-status');
    status.textContent = message.text || '';
    status.className = `toolbar-message ${message.kind || ''}`.trim();
    updateConnectionPill();
  }

  function adsConfigFromEditor() {
    return {
      version: 1,
      rotation_seconds: state.rotation,
      ads: state.ads.map(ad => ({
        id: ad.id.trim(),
        enabled: !!ad.enabled,
        placement: ad.placement,
        accent: ad.accent,
        label: ad.label.trim(),
        title: ad.title.trim(),
        body: ad.body.trim(),
        cta: ad.cta.trim() || 'Learn more',
        url: ad.url.trim(),
        image: ad.image.trim(),
      })),
    };
  }

  async function publish() {
    if (state.saving || state.previewOnly || !isOnline()) return;
    const errors = validate();
    if (errors.length) {
      state.message = { text: 'Fix the highlighted issues before publishing.', kind: 'error' };
      updateToolbar();
      return;
    }
    state.rotation = Number($('rotation-input').value);
    state.saving = true;
    state.message = { text: 'Saving to your Ad Studio account…', kind: '' };
    updateToolbar();
    try {
      const saved = await persistState({ adsConfig: adsConfigFromEditor() });
      state.dirty = false;
      state.config = state.config
        ? { ...state.config, updated_at: saved.updated_at, revision: saved.revision, auth: saved.auth, whitelist: saved.whitelist }
        : state.config;
      state.message = { text: 'Published. GitHub sync usually runs within 5 minutes.', kind: 'ok' };
      startSyncWatcher(saved.revision);
    } catch (error) {
      state.message = { text: error.message || 'Publish failed.', kind: 'error' };
    } finally {
      state.saving = false;
      updateToolbar();
    }
  }

  // ---------- access modal ----------
  function renderWhitelist() {
    const list = $('whitelist-list');
    list.replaceChildren();
    if (!state.whitelistDraft.length) {
      list.append(h('p', { class: 'whitelist-empty' }, 'No Google accounts are whitelisted yet. Google sign-in stays locked.'));
      return;
    }
    state.whitelistDraft.forEach((email, index) => {
      list.append(h('div', { class: 'whitelist-row' },
        h('span', { class: 'whitelist-email' }, email),
        h('button', {
          type: 'button',
          class: 'btn btn-ghost btn-icon danger',
          title: `Remove ${email}`,
          'aria-label': `Remove ${email}`,
          onClick: () => {
            state.whitelistDraft.splice(index, 1);
            state.whitelistDirty = true;
            renderWhitelist();
            setFormStatus('whitelist-status', 'Unsaved — press Save whitelist to sync.', '');
          },
        }, '✕'),
      ));
    });
  }

  function openAccess(recoveryCode = '') {
    if (!isOnline()) return;
    state.whitelistDraft = [...state.payload.whitelist];
    state.whitelistDirty = false;
    renderWhitelist();
    $('access-subtitle').textContent = `Signed in as ${state.payload.auth.username}${state.method === 'google' && state.googleEmail ? ` via ${state.googleEmail}` : ''}`;
    $('account-username').value = state.payload.auth.username;
    $('account-password').value = '';
    $('account-password2').value = '';
    $('whitelist-input').value = '';
    setFormStatus('whitelist-status', '');
    setFormStatus('account-status', '');
    $('force-note').hidden = !state.payload.auth.force_password_change;
    $('recovery-box').hidden = !recoveryCode;
    $('recovery-code').textContent = recoveryCode || '';
    $('copy-recovery-btn').textContent = 'Copy';
    $('access-modal').hidden = false;
    document.body.classList.add('modal-open');
    setTimeout(() => $('whitelist-input').focus(), 30);
  }

  function closeAccess() {
    if (state.whitelistDirty && !confirm('Discard unsaved whitelist changes?')) return;
    state.whitelistDirty = false;
    $('access-modal').hidden = true;
    document.body.classList.remove('modal-open');
  }

  async function saveWhitelist() {
    if (!isOnline()) return;
    const button = $('save-whitelist-btn');
    button.disabled = true;
    setFormStatus('whitelist-status', 'Saving whitelist…');
    try {
      const saved = await persistState({ whitelist: [...state.whitelistDraft] });
      state.whitelistDirty = false;
      state.config = state.config
        ? { ...state.config, updated_at: saved.updated_at, revision: saved.revision, auth: saved.auth, whitelist: saved.whitelist }
        : state.config;
      setFormStatus('whitelist-status', 'Saved. Google sign-in updates when the GitHub sync finishes.', 'ok');
      startSyncWatcher(saved.revision);
    } catch (error) {
      setFormStatus('whitelist-status', error.message || 'Could not save the whitelist.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  async function updateLogin(event) {
    event.preventDefault();
    if (!isOnline()) return;
    const username = $('account-username').value.trim();
    const password = $('account-password').value;
    const password2 = $('account-password2').value;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,23}$/.test(username)) {
      setFormStatus('account-status', 'Username must be 3–24 characters: letters, numbers, dot, underscore or hyphen.', 'error');
      return;
    }
    const problem = passwordProblem(password);
    if (problem) { setFormStatus('account-status', problem, 'error'); return; }
    if (password !== password2) { setFormStatus('account-status', 'The new passwords do not match.', 'error'); return; }
    if (!state.service) { setFormStatus('account-status', 'Sign in again before changing the password.', 'error'); return; }
    const button = $('save-password-btn');
    button.disabled = true;
    setFormStatus('account-status', 'Updating login…');
    try {
      const recoveryCode = generateRecoveryCode();
      const wrappedPassword = await wrapWithSecret(password, state.service);
      const wrappedRecovery = await wrapWithSecret(recoveryCode, state.service);
      const auth = {
        ...state.payload.auth,
        username,
        password: wrappedPassword,
        recovery: wrappedRecovery,
        force_password_change: false,
      };
      const saved = await persistState({ auth });
      state.config = state.config
        ? { ...state.config, updated_at: saved.updated_at, revision: saved.revision, auth: saved.auth, whitelist: saved.whitelist }
        : state.config;
      $('account-password').value = '';
      $('account-password2').value = '';
      $('recovery-code').textContent = recoveryCode;
      $('recovery-box').hidden = false;
      $('force-note').hidden = true;
      setFormStatus('account-status', 'Login updated. Save your new recovery code.', 'ok');
      startSyncWatcher(saved.revision);
      updateToolbar();
    } catch (error) {
      setFormStatus('account-status', error.message || 'Could not update the login.', 'error');
    } finally {
      button.disabled = false;
    }
  }

  // ---------- auth flows ----------
  async function continueWithService(service, options = {}) {
    if (!service || !service.email || !service.password) throw new Error('The encrypted admin key is incomplete.');
    const user = await sbSignIn(service.email, service.password);
    const payload = await payloadFromUser(user);
    state.service = { email: service.email, password: service.password };
    state.method = options.method || 'password';
    state.googleEmail = options.googleEmail || '';
    state.online = true;
    state.previewOnly = false;
    state.dirty = false;
    state.message = { text: '', kind: '' };
    stopSyncWatcher();
    state.pendingRevision = '';
    applyPayload(payload);
    saveSession();
    showEditor();
    updateConnectionPill();
    await syncStatusAfterLoad();
  }

  async function restoreSession() {
    const stored = readSession();
    if (!stored) return false;
    setLoginStatus('Restoring your session…');
    try {
      await continueWithService(stored.service, { method: stored.method, googleEmail: stored.googleEmail });
      setLoginStatus('');
      return true;
    } catch (error) {
      clearSession();
      setLoginStatus('Your tab session expired. Sign in again.', 'error');
      showLogin();
      return false;
    }
  }

  async function loginWithPassword(event) {
    event.preventDefault();
    const username = $('username-input').value.trim();
    const password = $('password-input').value;
    const button = $('login-btn');
    if (!username || !password) {
      setLoginStatus('Enter your admin username and password.', 'error');
      return;
    }
    button.disabled = true;
    button.textContent = 'Signing in…';
    setLoginStatus('Checking your admin key…');
    try {
      const config = await loadPublicConfig();
      if (String(config.auth.username || '').toLowerCase() !== username.toLowerCase()) {
        throw new Error('Incorrect username or password.');
      }
      let service;
      try {
        service = await unwrapWithSecret(password, config.auth.password);
      } catch {
        throw new Error('Incorrect username or password.');
      }
      await continueWithService(service, { method: 'password' });
      $('password-input').value = '';
      setLoginStatus('');
    } catch (error) {
      setLoginStatus(friendlyAuthError(error), 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Sign in';
    }
  }

  function cleanOAuthUrl() {
    try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
  }

  async function beginGoogleLogin() {
    if (!subtle) {
      setLoginStatus('This browser needs Web Crypto to sign in with Google.', 'error');
      return;
    }
    const verifier = b64url(randomBytes(48));
    const challenge = b64url(new Uint8Array(await subtle.digest('SHA-256', te.encode(verifier))));
    const redirectTo = `${location.origin}${location.pathname}`;
    try {
      sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, redirectTo, at: Date.now() }));
    } catch { /* storage disabled */ }
    const url = `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=s256`;
    location.href = url;
  }

  async function handleGoogleReturn() {
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    const oauthError = params.get('error_description') || params.get('error');
    if (!code && !oauthError) return false;
    cleanOAuthUrl();
    showLogin();
    showLoginPanel();
    if (oauthError) {
      setLoginStatus(`Google sign-in was cancelled or failed: ${oauthError}`, 'error');
      return true;
    }
    let pkce = null;
    try { pkce = JSON.parse(sessionStorage.getItem(PKCE_KEY) || 'null'); } catch { pkce = null; }
    try { sessionStorage.removeItem(PKCE_KEY); } catch { /* ignore */ }
    if (!pkce || !pkce.verifier || Date.now() - Number(pkce.at || 0) > 15 * 60 * 1000) {
      setLoginStatus('Google sign-in took too long. Press Continue with Google again.', 'error');
      return true;
    }
    const button = $('google-btn');
    button.disabled = true;
    setLoginStatus('Verifying your Google account…');
    try {
      const user = await sbExchangePkce(code, pkce.verifier);
      const email = String((user && user.email) || '').trim().toLowerCase();
      if (!email) throw new Error('Google did not return an email address.');
      const config = await loadPublicConfig();
      const whitelist = (config.whitelist || []).map(e => String(e || '').trim().toLowerCase());
      if (!whitelist.includes(email)) {
        state.session = null;
        setLoginStatus(`${email} is not on the Ad Studio Google whitelist yet.`, 'error');
        return true;
      }
      const linked = await getLinkedService(email);
      if (linked) {
        try {
          await continueWithService(linked, { method: 'google', googleEmail: email });
          setLoginStatus('');
          return true;
        } catch { /* linked key failed; ask for the admin password to re-link */ }
      }
      showActivation(email);
      return true;
    } catch (error) {
      setLoginStatus(error.message || 'Google sign-in failed.', 'error');
      return true;
    } finally {
      button.disabled = false;
    }
  }

  async function activateGoogle(event) {
    event.preventDefault();
    const email = state.pendingGoogleEmail;
    const password = $('activation-password').value;
    const button = $('activation-submit');
    if (!email) { setLoginStatus('Start Google sign-in again.', 'error'); return; }
    if (!password) { setFormStatus('activation-status', 'Enter the admin password.', 'error'); return; }
    button.disabled = true;
    button.textContent = 'Linking…';
    setFormStatus('activation-status', 'Checking the admin password…');
    try {
      const config = await loadPublicConfig();
      let service;
      try {
        service = await unwrapWithSecret(password, config.auth.password);
      } catch {
        throw new Error('That admin password is incorrect.');
      }
      await continueWithService(service, { method: 'google', googleEmail: email });
      const linked = await linkGoogle(email, service);
      state.pendingGoogleEmail = '';
      $('activation-password').value = '';
      if (!linked) {
        state.message = { text: 'Google is linked for this tab only — this browser blocked secure device storage.', kind: '' };
        updateToolbar();
      } else {
        state.message = { text: 'Google sign-in linked on this device.', kind: 'ok' };
        updateToolbar();
      }
      setFormStatus('activation-status', '');
    } catch (error) {
      setFormStatus('activation-status', error.message || 'Could not link Google sign-in.', 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Link Google & continue';
    }
  }

  async function recoverAccount(event) {
    event.preventDefault();
    const code = normalizeRecoveryCode($('recovery-code-input').value);
    const password = $('recovery-password').value;
    const password2 = $('recovery-password2').value;
    const button = $('recovery-submit');
    if (!code) { setFormStatus('recovery-status', 'Enter your recovery code.', 'error'); return; }
    const problem = passwordProblem(password);
    if (problem) { setFormStatus('recovery-status', problem, 'error'); return; }
    if (password !== password2) { setFormStatus('recovery-status', 'The new passwords do not match.', 'error'); return; }
    button.disabled = true;
    button.textContent = 'Recovering…';
    setFormStatus('recovery-status', 'Opening your admin vault…');
    try {
      const config = await loadPublicConfig();
      let service;
      try {
        service = await unwrapWithSecret(code, config.auth.recovery);
      } catch {
        throw new Error('That recovery code does not match this admin account.');
      }
      if (!service || !service.email || !service.password) throw new Error('The recovery key is incomplete.');
      const user = await sbSignIn(service.email, service.password);
      const payload = await payloadFromUser(user);
      const newRecovery = generateRecoveryCode();
      const wrappedPassword = await wrapWithSecret(password, service);
      const wrappedRecovery = await wrapWithSecret(newRecovery, service);
      const auth = {
        ...payload.auth,
        password: wrappedPassword,
        recovery: wrappedRecovery,
        force_password_change: false,
      };
      state.session = state.session || null;
      state.payload = payload;
      // persistState needs the signed-in session; sbSignIn just set it.
      const saved = await persistState({ auth });
      state.service = { email: service.email, password: service.password };
      state.method = 'recovery';
      state.googleEmail = '';
      state.online = true;
      state.previewOnly = false;
      state.dirty = false;
      state.message = { text: 'Password recovered. Save the new recovery code shown in Admins & access.', kind: 'ok' };
      stopSyncWatcher();
      state.pendingRevision = '';
      applyPayload(saved);
      saveSession();
      $('recovery-code-input').value = '';
      $('recovery-password').value = '';
      $('recovery-password2').value = '';
      setFormStatus('recovery-status', '');
      showEditor();
      startSyncWatcher(saved.revision);
      openAccess(newRecovery);
      updateToolbar();
    } catch (error) {
      setFormStatus('recovery-status', error.message || 'Could not recover the account.', 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Recover account';
    }
  }

  function startPreview() {
    state.previewOnly = true;
    state.online = false;
    state.dirty = false;
    state.message = { text: '', kind: '' };
    const fallback = normalizeConfig(SAMPLE);
    state.ads = fallback.ads;
    state.rotation = fallback.rotation_seconds;
    state.selected = 0;
    showEditor();
    loadPublicAds().then(config => {
      if (!state.previewOnly) return;
      state.ads = config.ads;
      state.rotation = config.rotation_seconds;
      state.rotation = config.rotation_seconds;
      state.selected = 0;
      $('rotation-input').value = String(state.rotation);
      renderAll();
    });
  }

  function signOut() {
    stopSyncWatcher();
    state.pendingRevision = '';
    clearSession();
    state.online = false;
    state.previewOnly = false;
    state.service = null;
    state.session = null;
    state.payload = null;
    state.config = null;
    state.method = '';
    state.googleEmail = '';
    state.pendingGoogleEmail = '';
    state.ads = [];
    state.dirty = false;
    state.message = { text: '', kind: '' };
    state.whitelistDraft = [];
    state.whitelistDirty = false;
    $('access-modal').hidden = true;
    document.body.classList.remove('modal-open');
    showLogin();
    showLoginPanel();
    updateConnectionPill();
    loadPublicConfig().catch(() => {});
  }

  // ---------- wire up ----------
  function bindEvents() {
    $('login-form').addEventListener('submit', loginWithPassword);
    $('google-btn').addEventListener('click', () => {
      beginGoogleLogin().catch(error => setLoginStatus(error.message || 'Could not start Google sign-in.', 'error'));
    });
    $('activation-form').addEventListener('submit', activateGoogle);
    $('activation-cancel').addEventListener('click', () => {
      state.pendingGoogleEmail = '';
      showLogin();
      showLoginPanel();
      setFormStatus('activation-status', '');
    });
    $('recover-btn').addEventListener('click', showRecovery);
    $('recovery-cancel').addEventListener('click', () => {
      $('recovery-form').reset();
      setFormStatus('recovery-status', '');
      showLogin();
      showLoginPanel();
    });
    $('recovery-form').addEventListener('submit', recoverAccount);
    $('preview-btn').addEventListener('click', startPreview);

    $('logout-btn').addEventListener('click', () => {
      if (state.dirty && !state.previewOnly && !confirm('Discard unpublished changes?')) return;
      signOut();
    });

    $('reload-btn').addEventListener('click', async () => {
      if (state.previewOnly) {
        const config = await loadPublicAds();
        state.ads = config.ads;
        state.rotation = config.rotation_seconds;
        state.selected = 0;
        state.dirty = false;
        state.message = { text: '', kind: '' };
        $('rotation-input').value = String(state.rotation);
        renderAll();
        return;
      }
      if (!isOnline()) return;
      if (state.dirty && !confirm('Reload from your Ad Studio account and discard unpublished changes?')) return;
      state.message = { text: 'Reloading…', kind: '' };
      updateToolbar();
      try {
        await continueWithService(state.service, { method: state.method, googleEmail: state.googleEmail });
      } catch (error) {
        state.message = { text: error.message || 'Reload failed.', kind: 'error' };
        updateToolbar();
      }
    });

    $('save-btn').addEventListener('click', publish);
    $('add-ad-btn').addEventListener('click', addAd);
    $('empty-add-btn').addEventListener('click', addAd);
    $('rotation-input').addEventListener('input', event => {
      const value = Number(event.target.value);
      state.rotation = Number.isFinite(value) ? Math.round(value) : state.rotation;
      markDirty();
    });

    $('access-btn').addEventListener('click', () => openAccess());
    $('access-close').addEventListener('click', closeAccess);
    $('access-modal').addEventListener('click', event => {
      if (event.target === $('access-modal')) closeAccess();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !$('access-modal').hidden) closeAccess();
    });
    $('whitelist-form').addEventListener('submit', event => {
      event.preventDefault();
      const input = $('whitelist-input');
      const email = String(input.value || '').trim().toLowerCase();
      if (!validEmail(email)) {
        setFormStatus('whitelist-status', 'Enter a valid email address, like name@gmail.com.', 'error');
        return;
      }
      if (state.whitelistDraft.includes(email)) {
        setFormStatus('whitelist-status', 'That email is already on the whitelist.', 'error');
        return;
      }
      if (state.whitelistDraft.length >= 50) {
        setFormStatus('whitelist-status', 'The whitelist can hold up to 50 accounts.', 'error');
        return;
      }
      state.whitelistDraft.push(email);
      state.whitelistDirty = true;
      input.value = '';
      renderWhitelist();
      setFormStatus('whitelist-status', 'Unsaved — press Save whitelist to sync.', '');
    });
    $('save-whitelist-btn').addEventListener('click', saveWhitelist);
    $('password-form').addEventListener('submit', updateLogin);
    $('copy-recovery-btn').addEventListener('click', async () => {
      const code = $('recovery-code').textContent;
      if (!code) return;
      const button = $('copy-recovery-btn');
      try {
        await navigator.clipboard.writeText(code);
        button.textContent = 'Copied';
      } catch {
        button.textContent = 'Select & copy';
      }
      setTimeout(() => { button.textContent = 'Copy'; }, 1800);
    });

    window.addEventListener('beforeunload', event => {
      if (state.dirty && !state.previewOnly) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
  }

  async function init() {
    bindEvents();
    showLogin();
    showLoginPanel();
    loadPublicConfig().catch(() => {});
    const handledGoogle = await handleGoogleReturn();
    if (handledGoogle) return;
    if (await restoreSession()) return;
    showLogin();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
