function setupHandControls(container, camera, onTrackingChange) {
  const toggle = document.getElementById('hand-toggle');
  const help = document.getElementById('hand-help');
  const status = document.getElementById('hand-status');
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  const cursor = document.createElement('span');
  cursor.className = 'hand-cursor';
  cursor.hidden = true;
  cursor.setAttribute('aria-hidden', 'true');
  container.append(cursor);

  const runtime = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
  const model = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
  let session;

  function announce(message) {
    status.hidden = !message;
    status.textContent = message;
  }

  function stop(message = '') {
    if (session) {
      cancelAnimationFrame(session.frame);
      session.stream?.getTracks().forEach((track) => track.stop());
      session.detector?.close();
      onTrackingChange(false);
    }
    session = undefined;
    video.srcObject = null;
    cursor.hidden = true;
    toggle.setAttribute('aria-pressed', 'false');
    toggle.textContent = 'Hand controls';
    help.hidden = true;
    announce(message);
  }

  function track(current, now) {
    if (session !== current) return;
    if (video.readyState >= 2 && video.currentTime !== current.videoTime && now - current.lastFrame >= 45) {
      current.videoTime = video.currentTime;
      current.lastFrame = now;
      try {
        const {landmarks} = current.detector.detectForVideo(video, now);
        const rect = container.getBoundingClientRect();
        const pointer = current.gestures(landmarks, rect, video.videoWidth / video.videoHeight, now);
        cursor.hidden = !pointer;
        if (pointer) {
          cursor.style.left = pointer.x + 'px';
          cursor.style.top = pointer.y + 'px';
          cursor.classList.toggle('pinching', pointer.pinching);
        }
      } catch (error) {
        console.warn('Hand tracking stopped:', error);
        stop('Hand tracking stopped. Try turning it on again.');
        return;
      }
    }
    current.frame = requestAnimationFrame((time) => track(current, time));
  }

  toggle.addEventListener('click', async () => {
    if (window.innerWidth < 768) return;
    if (session) {
      stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      announce('Webcam controls require a supported browser on HTTPS or localhost.');
      return;
    }

    const current = {gestures: createHandGestures(camera), lastFrame: -Infinity};
    session = current;
    toggle.setAttribute('aria-pressed', 'true');
    toggle.textContent = 'Turn hand controls off';
    announce('Waiting for camera access…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: 'user', width: {ideal: 640}, height: {ideal: 480}},
        audio: false
      });
      if (session !== current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      current.stream = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (session === current) stop('Camera disconnected.');
      });
      announce('Loading hand tracking…');
      const {FilesetResolver, HandLandmarker} = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs');
      if (session !== current) return;
      const files = await FilesetResolver.forVisionTasks(runtime + '/wasm');
      if (session !== current) return;
      const detector = await HandLandmarker.createFromOptions(files, {
        baseOptions: {modelAssetPath: model},
        runningMode: 'VIDEO',
        numHands: 2
      });
      if (session !== current) {
        detector.close();
        return;
      }
      current.detector = detector;
      video.srcObject = stream;
      await video.play();
      if (session !== current) return;
      onTrackingChange(true);
      help.hidden = false;
      announce('Camera on. Hand tracking runs in this browser.');
      current.frame = requestAnimationFrame((time) => track(current, time));
    } catch (error) {
      if (session !== current) return;
      console.warn('Unable to start hand controls:', error);
      stop(error.name === 'NotAllowedError'
        ? 'Camera access was declined or blocked.'
        : 'Could not start hand controls. Check your camera and connection, then try again.');
    }
  });

  window.addEventListener('pagehide', () => stop());
  window.addEventListener('resize', () => {
    if (window.innerWidth < 768) stop();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && session?.stream) stop('Camera paused when you left the tab.');
  });
}

function createOneEuroFilter() {
  let previous;
  let filtered;
  let velocity = 0;
  let lastTime;
  const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));

  return (sample, now) => {
    if (lastTime === undefined) {
      filtered = sample;
    } else {
      const dt = Math.max(0.001, (now - lastTime) / 1000);
      velocity += alpha(1, dt) * ((sample - previous) / dt - velocity);
      const cutoff = 1.4 + 7 * Math.abs(velocity);
      filtered += alpha(cutoff, dt) * (sample - filtered);
    }
    previous = sample;
    lastTime = now;
    return filtered;
  };
}

function createHandGestures(camera) {
  const deadzone = 0.018;
  const presenceMs = 180;
  const mapAxis = (value) => Math.min(1, Math.max(0, (value - 0.13) / 0.74));
  const distance = (a, b, aspect = 1) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  const palmCenter = (hand) => ({
    x: (hand[0].x + hand[5].x + hand[17].x) / 3,
    y: (hand[0].y + hand[5].y + hand[17].y) / 3
  });
  let state;

  return (hands, rect, videoAspect, now) => {
    if (!hands.length) {
      state = undefined;
      return;
    }

    const palms = hands.map(palmCenter).sort((a, b) => a.x - b.x);
    if (!state || state.filters.length !== palms.length || now - state.lastTime > 200) {
      state = {
        filters: palms.map(() => ({x: createOneEuroFilter(), y: createOneEuroFilter()})),
        tipX: createOneEuroFilter(),
        tipY: createOneEuroFilter(),
        pinchGap: createOneEuroFilter(),
        steadySince: now,
        steadyPalms: palms
      };
    }
    state.lastTime = now;
    const smoothPalms = palms.map((palm, i) => ({
      x: state.filters[i].x(palm.x, now),
      y: state.filters[i].y(palm.y, now)
    }));

    if (!state.ready) {
      if (palms.some((palm, i) => distance(palm, state.steadyPalms[i]) > deadzone)) {
        state.steadyPalms = palms;
        state.steadySince = now;
      }
      state.ready = now - state.steadySince >= presenceMs;
    }

    if (hands.length === 2) {
      if (!state.ready) return;
      const spread = distance(smoothPalms[0], smoothPalms[1], videoAspect);
      state.anchor ??= spread;
      const dx = spread - state.anchor;
      state.anchor += dx * 0.18;
      if (Math.abs(dx) > deadzone) {
        camera.zoom(-Math.sign(dx) * (Math.abs(dx) - deadzone) * 3);
      }
      return;
    }

    const hand = hands[0];
    const tip = hand[8];
    const palm = smoothPalms[0];
    const palmSize = distance(hand[0], hand[9], videoAspect);
    const filteredGap = state.pinchGap(distance(hand[4], tip, videoAspect), now);
    const gap = filteredGap / Math.max(0.001, palmSize);
    const pointer = {
      x: mapAxis(1 - state.tipX(tip.x, now)) * rect.width,
      y: mapAxis(state.tipY(tip.y, now)) * rect.height,
      pinching: false
    };
    if (!state.ready) return pointer;

    const pinching = gap < (state.pinch ? 0.43 : 0.28);
    if (!state.canPinch) {
      state.canPinch = !pinching;
      return pointer;
    }

    if (pinching && !state.pinch) {
      state.pinch = {anchor: {...palm}, origin: palm, aim: state.openAim ?? pointer, time: now, dragged: false};
    } else if (state.pinch) {
      const pinch = state.pinch;
      const dx = palm.x - pinch.anchor.x;
      const dy = palm.y - pinch.anchor.y;
      const motion = Math.hypot(dx, dy);
      pinch.anchor.x += dx * 0.18;
      pinch.anchor.y += dy * 0.18;
      pinch.dragged ||= distance(palm, pinch.origin) > deadzone;

      if (pinching && motion > deadzone) {
        const gain = (motion - deadzone) / motion;
        camera.orbit(-dx * rect.width * gain, dy * rect.height * gain);
      } else if (!pinching && !pinch.dragged && now - pinch.time >= 40 && now - pinch.time < 500) {
        camera.focusPanel(rect.left + pinch.aim.x, rect.top + pinch.aim.y);
      }
      if (!pinching) state.pinch = undefined;
    }

    if (state.pinch) return {...state.pinch.aim, pinching: true};
    state.openAim = pointer;
    return pointer;
  };
}
