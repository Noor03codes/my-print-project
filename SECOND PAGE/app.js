(function initApp() {
  if (typeof THREE === 'undefined') {
    console.error('Three.js failed to load.');
    return;
  }

  const container = document.getElementById('canvas-container');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);

  // Standard 24-bit depth buffer + dynamic near/far lock in camCtrl = zero mobile Z-fighting
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance'
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (THREE.SRGBColorSpace === undefined) renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.NoToneMapping;
  container.appendChild(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 0.72));
  const dirLight1 = new THREE.DirectionalLight(0xffffff, 0.24);
  dirLight1.position.set(2.5, 4.0, 5.5);
  scene.add(dirLight1);

  const dirLight2 = new THREE.DirectionalLight(0xffffff, 0.10);
  dirLight2.position.set(-3.5, -2.5, -3.5);
  scene.add(dirLight2);

  // Build Continuous 3x3 Map Fold
  const sheetW = 4.5;
  const sheetH = 3.0;
  const artworkPath = 'SECOND%20PAGE/';
  const frontTexture = createPrintSheet(artworkPath + 'PANEL', '#f8f8f6', renderer);
  const backTexture = createPrintSheet(artworkPath + 'BACKPANEL', '#f0efec', renderer);
  const mapFold = createContinuous3x3MapFold(sheetW, sheetH, frontTexture, backTexture);
  scene.add(mapFold.root);

  // Choreographed Camera, Bounded Pan & Panel-Focus Controller
  const camCtrl = createCameraController(camera, container, mapFold, sheetW, sheetH);
  const spinButton = document.getElementById('toggle-spin-btn');
  let spinEnabled = true;
  let handsActive = false;

  spinButton.addEventListener('click', () => {
    spinEnabled = !spinEnabled;
    const label = spinEnabled ? 'Pause Spin' : 'Resume Spin';
    spinButton.classList.toggle('is-paused', !spinEnabled);
    spinButton.setAttribute('aria-label', label);
    spinButton.title = label;
    camCtrl.setAutoRotate(spinEnabled && !handsActive);
  });

  setupHandControls(container, camCtrl, (active) => {
    handsActive = active;
    camCtrl.setAutoRotate(spinEnabled && !handsActive);
  });
  // UI & Scroll Controls
  const slider = document.getElementById('fold-slider');
  const resetViewBtn = document.getElementById('reset-view-btn');

  let targetProgress = 0;
  let currentProgress = 0;
  mapFold.setFoldProgress(1);

  const artistButtons = Array.from(document.querySelectorAll('[data-back]'));
  const artistToggle = document.getElementById('artist-toggle');
  const artistDrawer = document.getElementById('artist-drawer');
  artistToggle?.addEventListener('click', () => {
    const open = artistToggle.getAttribute('aria-expanded') !== 'true';
    artistToggle.setAttribute('aria-expanded', String(open));
    artistDrawer.inert = !open;
  });
  const exploredPanels = new Set();
  let artistsUnlocked = false;
  let activeTrigger;
  let pendingPanel;
  let guidedScroll;
  let keyboardFold;

  function unlockArtists() {
    if (artistsUnlocked) return;
    artistsUnlocked = true;
    for (const button of artistButtons) button.disabled = false;
  }

  function scrollToProgress(progress) {
    window.scrollTo({top: progress * (document.documentElement.scrollHeight - document.documentElement.clientHeight), behavior: 'instant'});
  }

  function clearTrigger() {
    if (!activeTrigger) return;
    activeTrigger.setAttribute(activeTrigger.dataset.front ? 'aria-pressed' : 'aria-expanded', 'false');
    activeTrigger = undefined;
  }

  for (const button of document.querySelectorAll('[data-front], [data-back]')) {
    button.addEventListener('click', () => {
      if (keyboardFold) {
        keyboardFold = undefined;
        setTargetProgress(targetProgress);
      }
      const front = Boolean(button.dataset.front);
      const close = !front && activeTrigger === button;
      clearTrigger();
      if (close) {
        pendingPanel = undefined;
        camCtrl.resetView();
        return;
      }

      activeTrigger = button;
      button.setAttribute(front ? 'aria-pressed' : 'aria-expanded', 'true');
      if (front) {
        exploredPanels.add(button.dataset.front);
        if (exploredPanels.size >= 2) unlockArtists();
      }
      if (button.dataset.front === '1' && currentProgress <= 0.01 && targetProgress <= 0.01) {
        pendingPanel = undefined;
        camCtrl.selectPanel(1, false);
        return;
      }
      pendingPanel = {number: Number(button.dataset.back || button.dataset.front), back: Boolean(button.dataset.back)};
      guidedScroll = 1;
      setTargetProgress(1);
      scrollToProgress(1);
    });
  }

  const arc = document.getElementById('monumental-title-path');
  let arcStarted = performance.now();
  let pointerInCorner = false;
  let atRest = true;
  window.addEventListener('pointermove', (event) => {
    const inCorner = event.clientX < window.innerWidth * 0.25 && event.clientY < window.innerHeight * 0.25;
    if (inCorner && !pointerInCorner) arcStarted = performance.now();
    pointerInCorner = inCorner;
  });

  const updateGlyph = mapFold.createCornerGlyph();
  const dragVelocity = new THREE.Vector2();
  const glyphTilt = new THREE.Vector2();
  let lastDrag;
  if (updateGlyph) {
    container.addEventListener('pointerdown', (event) => { lastDrag = event; });
    container.addEventListener('pointermove', (event) => {
      if (!lastDrag || event.pointerId !== lastDrag.pointerId) return;
      const elapsed = Math.max(8, event.timeStamp - lastDrag.timeStamp);
      dragVelocity.set((event.clientY - lastDrag.clientY) / elapsed, (event.clientX - lastDrag.clientX) / elapsed);
      dragVelocity.clampScalar(-1.5, 1.5);
      lastDrag = event;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      container.addEventListener(type, (event) => {
        if (lastDrag?.pointerId === event.pointerId) lastDrag = undefined;
      });
    }
  }

  function showProgress(progress) {
    slider.value = progress * 100;
    slider.style.setProperty('--progress', `${progress * 100}%`);
  }

  function setTargetProgress(progress) {
    targetProgress = progress;
    if (!keyboardFold) showProgress(progress);
  }

  function updateFromScroll() {
    const maxScroll = document.documentElement.scrollHeight - document.documentElement.clientHeight;
    if (maxScroll <= 0) return;
    const p = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    if (keyboardFold && Math.abs(p - targetProgress) <= 0.003) return;
    keyboardFold = undefined;
    if (Math.abs(p - (guidedScroll ?? -1)) > 0.003) {
      guidedScroll = undefined;
      pendingPanel = undefined;
      if (p > 0.60) unlockArtists();
      if (p < 0.6 && targetProgress >= 0.6) camCtrl.resetView();
    }
    setTargetProgress(p);
  }

  window.addEventListener('scroll', updateFromScroll, { passive: true });

  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Space' || event.defaultPrevented ||
        event.altKey || event.ctrlKey || event.metaKey ||
        (event.target !== slider && event.target.closest?.('button, input, select, textarea, summary, a, [contenteditable], [role="button"]'))) return;
    event.preventDefault();
    if (event.repeat) return;

    const maxScroll = document.documentElement.scrollHeight - document.documentElement.clientHeight;
    if (maxScroll <= 0) return;
    const pageStep = window.innerHeight * 0.875 / maxScroll;
    const next = THREE.MathUtils.clamp(targetProgress + (event.shiftKey ? -pageStep : pageStep), 0, 1);
    if (next === targetProgress) return;

    pendingPanel = undefined;
    if (next > 0.6) unlockArtists();
    if (next < 0.6 && targetProgress >= 0.6) camCtrl.resetView();
    guidedScroll = next;
    keyboardFold = { start: currentProgress, elapsed: 0 };
    setTargetProgress(next);
    scrollToProgress(next);
  });

  slider.addEventListener('input', (e) => {
    keyboardFold = undefined;
    const p = parseFloat(e.target.value) / 100;
    guidedScroll = undefined;
    pendingPanel = undefined;
    if (p > 0.60) unlockArtists();
    if (p < 0.6 && targetProgress >= 0.6) camCtrl.resetView();
    setTargetProgress(p);
    scrollToProgress(p);
  });

  if (resetViewBtn) {
    resetViewBtn.addEventListener('click', () => {
      pendingPanel = undefined;
      clearTrigger();
      camCtrl.resetView();
    });
  }

  function resizeViewport() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
  }
  new ResizeObserver(resizeViewport).observe(container);
  resizeViewport();

  // Render Loop
  let lastFrame = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);

    const delta = Math.min((now - lastFrame) / 1000, 0.05);
    lastFrame = now;
    const remaining = targetProgress - currentProgress;
    if (keyboardFold) {
      keyboardFold.elapsed += delta;
      const phase = reduceMotion.matches ? 1 : Math.min(1, keyboardFold.elapsed / 1.65);
      const eased = phase * phase * (3 - 2 * phase);
      currentProgress = THREE.MathUtils.lerp(keyboardFold.start, targetProgress, eased);
      showProgress(currentProgress);
      mapFold.setFoldProgress(1 - currentProgress);
      if (phase === 1) keyboardFold = undefined;
    } else if (remaining !== 0) {
      if (reduceMotion.matches || Math.abs(remaining) < 0.00015) {
        currentProgress = targetProgress;
      } else {
        const step = Math.min(Math.abs(remaining) * (1 - Math.exp(-5.5 * delta)), 0.7 * delta);
        currentProgress += Math.sign(remaining) * step;
      }
      mapFold.setFoldProgress(1 - currentProgress);
    }

    if (pendingPanel && currentProgress >= 0.96) {
      camCtrl.selectPanel(pendingPanel.number, pendingPanel.back);
      pendingPanel = undefined;
    }
    if (arc) {
      if (currentProgress <= 0.01 && !atRest) arcStarted = now;
      atRest = currentProgress <= 0.01;
      const progress = reduceMotion.matches ? 1 : Math.min(1, Math.max(0, (now - arcStarted) / 1850));
      if (progress < 1 || arc.getAttribute('startOffset') !== '14%') {
        arc.setAttribute('startOffset', `${14 * (1 - (1 - progress) ** 3)}%`);
      }
    }
    camCtrl.setFoldProgress(1 - currentProgress);
    camCtrl.update(delta, currentProgress !== targetProgress, reduceMotion.matches);

    if (updateGlyph) {
      glyphTilt.lerp(dragVelocity, 1 - Math.exp(-18 * delta));
      dragVelocity.multiplyScalar(Math.exp(-8 * delta));
      const tilt = reduceMotion.matches ? 0 : 0.18;
      updateGlyph(camera, container.clientHeight, glyphTilt.x * tilt, glyphTilt.y * tilt);
    }
    renderer.render(scene, camera);
  }

  updateFromScroll();
  requestAnimationFrame(animate);
})();
