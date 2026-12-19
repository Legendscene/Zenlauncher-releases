(() => {
  'use strict';

  const OWNER = 'Legendscene';
  const REPO = 'Zenlauncher-releases';
  const BRANCH = 'main';
  const ADS_PATH = 'launcher/ads.json';
  const ADS_URL = `https://github.com/${OWNER}/${REPO}/blob/${BRANCH}/${ADS_PATH}`;
  const RAW_BASE = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/`;
  const API = 'https://api.github.com';
  const SESSION_KEY = 'zen_admin_pat';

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
    token: '',
    previewOnly: false,
    sha: null,
    ads: [],
    rotation: 9,
    selected: 0,
    dirty: false,
    saving: false,
    message: { text: '', kind: '' },
  };

  const $ = id => document.getElementById(id);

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

  function b64encodeBytes(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function b64encodeText(text) {
    return b64encodeBytes(new TextEncoder().encode(text));
  }

  function b64decodeText(encoded) {
    const binary = atob(String(encoded || '').replace(/\s/g, ''));
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  function encodePath(path) {
    return path.split('/').map(encodeURIComponent).join('/');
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
      id: String(r.id || `card-${index + 1}`),
      enabled: r.enabled !== false,
      placement,
      accent,
      label: String(r.label || ''),
      title: String(r.title || ''),
      body: String(r.body || ''),
      cta: String(r.cta || 'Learn more'),
      url: String(r.url || ''),
      image: String(r.image || ''),
    };
  }

  function normalizeConfig(data) {
    const root = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    const list = Array.isArray(root.ads) ? root.ads.slice(0, 16) : [];
    const ads = list.map(normalizeAd);
    // Resolve accidental duplicate IDs on load so editing never starts invalid.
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

  async function api(path, options = {}) {
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {}),
    };
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const response = await fetch(`${API}${path}`, { ...options, headers });
    if (!response.ok) {
      let detail = '';
      try {
        const body = await response.json();
        detail = body.message || '';
      } catch { /* not JSON */ }
      let message = detail || `GitHub answered ${response.status}`;
      if (response.status === 401) message = 'That token was refused (401). Check it is valid and not expired.';
      if (response.status === 403) message = `GitHub refused the request (403): ${detail || 'check Contents read/write permission'}`;
      if (response.status === 404) message = 'The ads file or repository was not found (404).';
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    if (response.status === 204) return null;
    return response.json();
  }

  async function loadFromGithub(token) {
    const encoded = encodePath(ADS_PATH);
    let file = null;
    try {
      file = await api(`/repos/${OWNER}/${REPO}/contents/${encoded}?ref=${encodeURIComponent(BRANCH)}`);
    } catch (error) {
      if (error.status !== 404) throw error;
    }
    let config;
    let sha = null;
    if (file) {
      if (Array.isArray(file)) throw new Error('Expected a file at launcher/ads.json, found a folder.');
      const text = b64decodeText(file.content);
      let parsed;
      try { parsed = JSON.parse(text); }
      catch { throw new Error('launcher/ads.json is not valid JSON. Fix it on GitHub first.'); }
      if (!parsed || !Array.isArray(parsed.ads)) {
        throw new Error('launcher/ads.json has no "ads" array. Fix it on GitHub first.');
      }
      config = normalizeConfig(parsed);
      sha = file.sha;
    } else {
      config = normalizeConfig(SAMPLE);
      sha = null;
    }
    state.token = token;
    state.previewOnly = false;
    state.sha = sha;
    state.ads = config.ads;
    state.rotation = config.rotation_seconds;
    state.selected = 0;
    state.dirty = !file;
    state.saving = false;
    state.message = file
      ? { text: '', kind: '' }
      : { text: 'No ads.json on main yet — publishing will create it.', kind: '' };
    try { sessionStorage.setItem(SESSION_KEY, token); } catch { /* storage disabled */ }
    showEditor();
  }

  function showLogin() {
    $('login-screen').hidden = false;
    $('editor').hidden = true;
    updateConnectionPill();
  }

  function showEditor() {
    $('login-screen').hidden = true;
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
    } else if (state.token) {
      pill.classList.add('live');
      label.textContent = 'Connected to GitHub';
    } else {
      label.textContent = 'Not connected';
    }
  }

  function markDirty() {
    state.dirty = true;
    if (!state.previewOnly) state.message = { text: 'Unsaved changes', kind: '' };
    updatePreview();
    updateToolbar();
  }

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
    const focusSelectedTitle = false;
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

      // Body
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

      // Image controls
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
      const fileInput = h('input', {
        type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true,
        onChange: async event => {
          const file = event.target.files && event.target.files[0];
          event.target.value = '';
          if (!file) return;
          uploadButton.disabled = true;
          const oldText = uploadButton.textContent;
          uploadButton.textContent = 'Uploading…';
          try {
            const url = await uploadImage(ad, file);
            ad.image = url;
            imageInput.value = url;
            paintThumb(url);
            markDirty();
            state.message = { text: 'Image uploaded to website/ads — publish to save the card.', kind: 'ok' };
          } catch (error) {
            state.message = { text: error.message || 'Image upload failed.', kind: 'error' };
          } finally {
            uploadButton.disabled = false;
            uploadButton.textContent = oldText;
            updateToolbar();
          }
        },
      });
      const uploadButton = h('button', {
        type: 'button', class: 'btn btn-secondary btn-sm',
        disabled: state.previewOnly,
        title: state.previewOnly ? 'Connect to GitHub to upload images' : 'Resize and upload to website/ads',
        onClick: () => fileInput.click(),
      }, 'Upload image');
      const clearButton = h('button', {
        type: 'button', class: 'btn btn-ghost btn-sm',
        onClick: () => { ad.image = ''; imageInput.value = ''; paintThumb(''); markDirty(); },
      }, 'Clear');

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
          h('label', {}, 'Image (optional)'),
          h('div', { class: 'image-row' },
            thumb,
            h('div', { class: 'image-controls' },
              imageInput,
              h('div', { class: 'image-buttons' }, uploadButton, clearButton, fileInput),
              h('span', { class: 'field-hint' }, 'Uploads are resized to 1200px and stored under website/ads/. Leave empty for the glass icon tile.'),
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
    if (!source || state.ads.length >= 16) return;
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
    if (state.ads.length >= 16) {
      state.message = { text: 'A maximum of 16 cards keeps the launcher light.', kind: 'error' };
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
    save.disabled = state.previewOnly || !state.token || state.saving || errors.length > 0;
    save.textContent = state.saving ? 'Publishing…' : 'Publish changes';
    $('logout-btn').textContent = state.previewOnly ? 'Exit preview' : 'Disconnect';
    $('editor-subtitle').textContent = state.previewOnly
      ? 'Preview mode — connect a GitHub token to load and publish the live ads.json.'
      : `Connected to ${OWNER}/${REPO} · ${ADS_PATH}`;

    const rotationInput = $('rotation-input');
    if (!rotationInput.matches(':focus')) rotationInput.value = String(state.rotation);

    let message = state.message;
    if (state.previewOnly) message = { text: 'Preview only — changes are not published.', kind: '' };
    else if (!message.text && state.ads.length && !enabled) message = { text: 'All cards are off: the launcher will show no ads.', kind: '' };
    const status = $('save-status');
    status.textContent = message.text || '';
    status.className = `toolbar-message ${message.kind || ''}`.trim();
  }

  function serialize() {
    return `${JSON.stringify({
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
    }, null, 2)}\n`;
  }

  async function publish() {
    if (state.saving || state.previewOnly || !state.token) return;
    const errors = validate();
    if (errors.length) {
      state.message = { text: 'Fix the highlighted issues before publishing.', kind: 'error' };
      updateToolbar();
      return;
    }
    const rotation = Number($('rotation-input').value);
    state.rotation = rotation;
    state.saving = true;
    state.message = { text: 'Publishing to GitHub…', kind: '' };
    updateToolbar();
    try {
      const body = {
        message: `Update launcher ads (${state.ads.filter(a => a.enabled).length} active)`,
        content: b64encodeText(serialize()),
        branch: BRANCH,
      };
      if (state.sha) body.sha = state.sha;
      const response = await api(`/repos/${OWNER}/${REPO}/contents/${encodePath(ADS_PATH)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      state.sha = response && response.content ? response.content.sha : state.sha;
      state.dirty = false;
      state.message = { text: 'Published. The launcher picks this up on its next start.', kind: 'ok' };
    } catch (error) {
      if (error.status === 409) {
        state.message = { text: 'Someone changed ads.json meanwhile. Press Reload, then apply your changes again.', kind: 'error' };
      } else {
        state.message = { text: error.message || 'Publish failed.', kind: 'error' };
      }
    } finally {
      state.saving = false;
      updateToolbar();
    }
  }

  function loadBitmap(file) {
    if ('createImageBitmap' in window) {
      return createImageBitmap(file).catch(() => loadImageElement(file));
    }
    return loadImageElement(file);
  }

  function loadImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image file.')); };
      img.src = url;
    });
  }

  function canvasBlob(canvas, type, quality) {
    return new Promise(resolve => canvas.toBlob(resolve, type, quality));
  }

  async function uploadImage(ad, file) {
    if (!state.token || state.previewOnly) throw new Error('Connect to GitHub before uploading images.');
    if (!file.type.startsWith('image/')) throw new Error('Choose a PNG, JPEG, WebP or GIF image.');
    if (file.size > 12 * 1024 * 1024) throw new Error('That image is over 12 MB. Choose a smaller one.');
    const bitmap = await loadBitmap(file);
    const width = bitmap.width || bitmap.naturalWidth;
    const height = bitmap.height || bitmap.naturalHeight;
    if (!width || !height) throw new Error('That image has no readable size.');
    const scale = Math.min(1, 1200 / width, 1200 / height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    let blob = await canvasBlob(canvas, 'image/webp', 0.86);
    let ext = 'webp';
    let contentType = 'image/webp';
    if (!blob) {
      blob = await canvasBlob(canvas, 'image/png');
      ext = 'png';
      contentType = 'image/png';
    }
    if (!blob) throw new Error('Could not prepare that image.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const filename = `${slugify(ad.id || ad.title, 'ad')}-${Date.now()}.${ext}`;
    const path = `website/ads/${filename}`;
    await api(`/repos/${OWNER}/${REPO}/contents/${encodePath(path)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `Upload ad image ${filename}`,
        content: b64encodeBytes(bytes),
        branch: BRANCH,
      }),
    });
    return `${RAW_BASE}${path}`;
  }

  // ---------- wire up ----------
  $('login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const input = $('token-input');
    const status = $('login-status');
    const token = input.value.trim();
    if (!token) {
      status.textContent = 'Paste a GitHub token first.';
      status.className = 'form-status error';
      return;
    }
    const button = $('connect-btn');
    button.disabled = true;
    button.textContent = 'Connecting…';
    status.textContent = 'Reading launcher/ads.json from GitHub…';
    status.className = 'form-status';
    try {
      await loadFromGithub(token);
      status.textContent = '';
      input.value = '';
    } catch (error) {
      status.textContent = error.message || 'Could not connect.';
      status.className = 'form-status error';
    } finally {
      button.disabled = false;
      button.textContent = 'Connect & load ads';
    }
  });

  $('preview-btn').addEventListener('click', () => {
    state.token = '';
    state.previewOnly = true;
    state.sha = null;
    state.ads = normalizeConfig(SAMPLE).ads;
    state.rotation = 9;
    state.selected = 0;
    state.dirty = false;
    state.message = { text: '', kind: '' };
    showEditor();
  });

  $('logout-btn').addEventListener('click', () => {
    if (state.dirty && !state.previewOnly && !confirm('Discard unpublished changes?')) return;
    try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
    state.token = '';
    state.previewOnly = false;
    state.sha = null;
    state.dirty = false;
    state.ads = [];
    state.message = { text: '', kind: '' };
    showLogin();
  });

  $('reload-btn').addEventListener('click', async () => {
    if (state.previewOnly) {
      state.ads = normalizeConfig(SAMPLE).ads;
      state.rotation = 9;
      state.selected = 0;
      state.dirty = false;
      state.message = { text: '', kind: '' };
      $('rotation-input').value = '9';
      renderAll();
      return;
    }
    if (state.dirty && !confirm('Reload from GitHub and discard unpublished changes?')) return;
    if (!state.token) return;
    state.message = { text: 'Reloading…', kind: '' };
    updateToolbar();
    try {
      await loadFromGithub(state.token);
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

  window.addEventListener('beforeunload', event => {
    if (state.dirty && !state.previewOnly) {
      event.preventDefault();
      event.returnValue = '';
    }
  });

  // Keep the ads.json link handy in the editor vs login state and restore a session token.
  (async () => {
    let stored = '';
    try { stored = sessionStorage.getItem(SESSION_KEY) || ''; } catch { /* ignore */ }
    if (stored) {
      $('login-status').textContent = 'Restoring your session…';
      try {
        await loadFromGithub(stored);
        $('login-status').textContent = '';
      } catch (error) {
        try { sessionStorage.removeItem(SESSION_KEY); } catch { /* ignore */ }
        $('login-status').textContent = error.message || 'Stored session could not be restored.';
        $('login-status').className = 'form-status error';
        showLogin();
      }
    } else {
      showLogin();
    }
  })();
})();
