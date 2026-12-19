(() => {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const items = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reducedMotion.matches) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -25px 0px' });
    items.forEach(item => observer.observe(item));
  } else items.forEach(item => item.classList.add('visible'));

  const buttons = [...document.querySelectorAll('.download-button[data-abi]')];
  const status = document.getElementById('release-status');
  buttons.forEach(button => button.addEventListener('click', event => {
    if (button.getAttribute('aria-disabled') === 'true') {
      event.preventDefault();
      status.textContent = 'This build is not available in the current release.';
    }
  }));
  async function updateRelease() {
    try {
      const response = await fetch('latest-release.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('Manifest unavailable');
      const release = await response.json();
      if (release.status !== 'ready') throw new Error('Release unavailable');
      const expected = { arm64: 'Zen-Launcher-arm64-v8a.apk', armv7: 'Zen-Launcher-armeabi-v7a.apk', universal: 'Zen-Launcher-universal.apk' };
      const assets = release.assets || {};
      if (!assets.arm64) throw new Error('Invalid release manifest');
      for (const [abi, filename] of Object.entries(expected)) {
        const asset = assets[abi];
        if (!asset) continue;
        if (asset.filename !== filename || asset.url !== `./downloads/${filename}`) throw new Error('Invalid release manifest');
      }
      document.getElementById('release-version').textContent = release.tag_name || release.version || 'LATEST';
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
        if (size) size.textContent = asset.size_mb || 'APK';
      }
      status.textContent = 'Signed release · Direct download';
    } catch (_) {
      status.textContent = 'Downloads temporarily unavailable';
    }
  }
  updateRelease();
})();
