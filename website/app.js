(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // Profile preview only. Account rank is verified by Zen Pro.
  const cards = $$('.rank-card');
  function previewRank(selected) {
    for (const card of cards) {
      const active = card === selected;
      card.setAttribute('aria-pressed', String(active));
      $('.style-state', card).textContent = active ? '✦ ZenPharaoh ✦  ·  Selected' : 'Preview style';
    }
    try { localStorage.setItem('zen.rankPreview', $('h3', selected).textContent); } catch {}
  }
  let lastRank = 'LEGEND';
  try { lastRank = localStorage.getItem('zen.rankPreview') || lastRank; } catch {}
  for (const card of cards) {
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    const state = document.createElement('span');
    state.className = 'style-state';
    card.append(state);
    card.addEventListener('click', () => previewRank(card));
    card.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        previewRank(card);
      }
    });
  }
  if (cards.length) previewRank(cards.find(card => $('h3', card).textContent === lastRank) || cards[0]);

  /* Year */
  const year = $('#year');
  if (year) year.textContent = String(new Date().getFullYear());

  /* Reveal on scroll */
  const revealItems = $$('.reveal');
  if ('IntersectionObserver' in window && !reducedMotion.matches) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
    revealItems.forEach(item => observer.observe(item));
  } else {
    revealItems.forEach(item => item.classList.add('visible'));
  }

  /* Header, scroll progress and mobile navigation */
  const header = $('#site-header');
  const progress = $('.scroll-progress span');
  const menuToggle = $('#menu-toggle');
  const navLinks = $('#nav-links');
  let ticking = false;

  function onScrollFrame() {
    ticking = false;
    if (header) header.classList.toggle('scrolled', window.scrollY > 16);
    if (progress) {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      progress.style.transform = `scaleX(${ratio})`;
    }
  }
  function requestScrollFrame() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(onScrollFrame);
  }
  window.addEventListener('scroll', requestScrollFrame, { passive: true });
  window.addEventListener('resize', requestScrollFrame);
  onScrollFrame();

  function setMenu(open) {
    if (!menuToggle || !navLinks) return;
    navLinks.classList.toggle('open', open);
    menuToggle.setAttribute('aria-expanded', String(open));
    menuToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  if (menuToggle && navLinks) {
    menuToggle.addEventListener('click', () => setMenu(!navLinks.classList.contains('open')));
    navLinks.addEventListener('click', event => {
      if (event.target.closest('a')) setMenu(false);
    });
    document.addEventListener('click', event => {
      if (!navLinks.classList.contains('open')) return;
      if (event.target.closest('.nav-shell')) return;
      setMenu(false);
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && navLinks.classList.contains('open')) {
        setMenu(false);
        menuToggle.focus();
      }
    });
  }

  /* Showcase viewer */
  const shotTabs = $$('.shot-tab');
  const shots = $$('.viewer-images .shot');
  const showcaseLabel = $('#showcase-label');
  const showcase = $('#showcase');
  let currentShot = 0;
  let autoTimer = null;
  let userPicked = false;

  function selectShot(index, focusTab = false) {
    if (!shotTabs.length || !shots.length) return;
    currentShot = (index + shotTabs.length) % shotTabs.length;
    const key = shotTabs[currentShot].dataset.shot;
    shotTabs.forEach((tab, i) => {
      const active = i === currentShot;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    shots.forEach(shot => shot.classList.toggle('active', shot.dataset.shot === key));
    if (showcaseLabel) showcaseLabel.textContent = shotTabs[currentShot].dataset.label || '';
    if (focusTab) shotTabs[currentShot].focus();
  }

  if (shotTabs.length && shots.length) {
    shotTabs.forEach((tab, index) => {
      tab.addEventListener('click', () => {
        userPicked = true;
        stopAuto();
        selectShot(index);
      });
      tab.addEventListener('keydown', event => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        userPicked = true;
        stopAuto();
        if (event.key === 'ArrowRight') selectShot(currentShot + 1, true);
        else if (event.key === 'ArrowLeft') selectShot(currentShot - 1, true);
        else if (event.key === 'Home') selectShot(0, true);
        else selectShot(shotTabs.length - 1, true);
      });
    });
    selectShot(0);

    function stopAuto() {
      if (autoTimer) clearInterval(autoTimer);
      autoTimer = null;
    }
    function startAuto() {
      if (reducedMotion.matches || userPicked || document.hidden || autoTimer) return;
      autoTimer = setInterval(() => {
        if (showcase && showcase.matches(':hover')) return;
        selectShot(currentShot + 1);
      }, 5200);
    }
    if ('IntersectionObserver' in window) {
      const showcaseObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (entry.isIntersecting) startAuto();
          else stopAuto();
        });
      }, { threshold: 0.28 });
      showcaseObserver.observe(showcase || shotTabs[0]);
    }
    if (showcase) {
      showcase.addEventListener('mouseenter', stopAuto);
      showcase.addEventListener('mouseleave', startAuto);
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopAuto();
      else startAuto();
    });
  }

  /* Release manifest + download gating */
  const buttons = $$('.download-button[data-abi]');
  const status = $('#release-status');
  const releaseVersion = $('#release-version');
  const versionBadges = $$('[data-release-version]');

  buttons.forEach(button => button.addEventListener('click', event => {
    if (button.getAttribute('aria-disabled') === 'true') {
      event.preventDefault();
      if (status) status.textContent = 'This build is not available in the current release.';
    }
  }));

  async function updateRelease() {
    try {
      const response = await fetch('latest-release.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('Manifest unavailable');
      const release = await response.json();
      if (release.status !== 'ready') throw new Error('Release unavailable');
      const expected = {
        arm64: 'Zen-Launcher-arm64-v8a.apk',
        armv7: 'Zen-Launcher-armeabi-v7a.apk',
        universal: 'Zen-Launcher-universal.apk'
      };
      const assets = release.assets || {};
      if (!assets.arm64) throw new Error('Invalid release manifest');
      for (const [abi, filename] of Object.entries(expected)) {
        const asset = assets[abi];
        if (!asset) continue;
        if (asset.filename !== filename || asset.url !== `./downloads/${filename}`) {
          throw new Error('Invalid release manifest');
        }
      }
      const label = release.tag_name || release.version || 'LATEST';
      if (releaseVersion) releaseVersion.textContent = label;
      versionBadges.forEach(badge => { badge.textContent = label; });
      for (const button of buttons) {
        const abi = button.dataset.abi;
        const asset = assets[abi];
        const size = document.querySelector(`[data-size="${abi}"]`);
        if (!asset) {
          button.removeAttribute('href');
          button.removeAttribute('download');
          button.setAttribute('aria-disabled', 'true');
          button.title = 'Not included in this release';
          if (size) size.textContent = 'Unavailable';
          continue;
        }
        button.href = asset.url;
        button.download = asset.filename;
        button.removeAttribute('aria-disabled');
        button.title = `Download ${asset.filename}`;
        if (size) size.textContent = asset.size_mb || 'APK';
      }
      if (status) status.textContent = 'Signed release · Direct download';
    } catch (_) {
      if (status) status.textContent = 'Downloads temporarily unavailable';
      if (releaseVersion) releaseVersion.textContent = 'LATEST';
    }
  }
  updateRelease();
})();
