function createCameraController(camera, stageEl, mapFold, sheetW = 4.5, sheetH = 3.0) {
  let foldProgress = 0;

  // Unclamped 360° spherical orbit angles
  let targetYaw = 0;
  let targetPitch = -0.22;
  let currentYaw = 0;
  let currentPitch = -0.22;

  const targetPan = new THREE.Vector3();
  const currentPan = new THREE.Vector3();
  let targetZoom = 0;
  let currentZoom = 0;
  let fitDistance = 1;
  let hasFit = false;
  let viewDistance = 1;
  let selectedPanel;
  let panelTravel;
  let turnaround;
  const minDistance = 0.65;

  let autoRotate = true;
  let idleDelay = 1.2;
  let spinAngle = 0;
  let spinSpeed = 0;

  const pointers = new Map();
  const downPos = new THREE.Vector2();
  const lastMid = new THREE.Vector2();
  let lastPinchDist = 0;
  let canTap = false;

  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2();
  const focus = new THREE.Vector3();
  const sheetSize = new THREE.Vector3();
  const sheetCenter = new THREE.Vector3();
  const measuredCenter = new THREE.Vector3();
  const panelCenter = new THREE.Vector3();
  const sphereCenter = new THREE.Vector3();
  const fitOffset = new THREE.Vector3();
  const localFocus = new THREE.Vector3();
  const screenAxis = new THREE.Vector3();

  stageEl.addEventListener('pointerdown', (e) => {
    if (e.button > 0 && e.button !== 2) return;
    canTap = pointers.size === 0 && e.button === 0 && !e.shiftKey;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    downPos.set(e.clientX, e.clientY);
    stageEl.setPointerCapture(e.pointerId);

    if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      lastMid.set((pts[0].x + pts[1].x) * 0.5, (pts[0].y + pts[1].y) * 0.5);
      lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  });

  stageEl.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 1) {
      if (e.buttons === 2 || e.shiftKey) {
        pan(dx, dy);
      } else {
        // Full 360° horizontal & vertical orbit
        orbit(dx, dy);
      }
    } else if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);

      pan(midX - lastMid.x, midY - lastMid.y);

      if (lastPinchDist > 0) {
        zoom((lastPinchDist - dist) * 0.006);
      }
      lastMid.set(midX, midY);
      lastPinchDist = dist;
    }
  });

  function orbit(dx, dy) {
    releasePanel();
    if (turnaround) {
      targetYaw = currentYaw;
      turnaround = undefined;
    }
    targetYaw -= dx * 0.008;
    targetPitch = THREE.MathUtils.clamp(targetPitch + dy * 0.007, -1.52, 1.52);
    idleDelay = 1.2;
  }

  function zoom(delta) {
    releasePanel();
    targetZoom = THREE.MathUtils.clamp(targetZoom + delta, minDistance - fitDistance, fitDistance * 0.6);
    idleDelay = 1.2;
  }

  function pan(dx, dy) {
    releasePanel();
    const scale = 2 * viewDistance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
      / Math.max(1, stageEl.clientHeight);
    targetPan.addScaledVector(screenAxis.setFromMatrixColumn(camera.matrixWorld, 0), -dx * scale);
    targetPan.addScaledVector(screenAxis.setFromMatrixColumn(camera.matrixWorld, 1), dy * scale);
    idleDelay = 1.2;
  }

  function releasePanel() {
    if (!selectedPanel) return;
    selectedPanel = undefined;
    panelTravel = undefined;
    targetPan.copy(currentPan);
    targetZoom = currentZoom;
  }

  function focusPanel(clientX, clientY) {
    const rect = stageEl.getBoundingClientRect();
    pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNDC, camera);
    const hits = raycaster.intersectObjects([mapFold.frontMesh, mapFold.backMesh], false);
    const hit = hits[0];
    if (!hit?.uv) return false;
    const col = Math.min(2, Math.floor(hit.uv.x * 3));
    const row = 2 - Math.min(2, Math.floor(hit.uv.y * 3));
    selectPanel(row + 3 * col + 1, hit.object === mapFold.backMesh, false);
    return true;
  }

  function selectPanel(number, back, align = true) {
    const mesh = back ? mapFold.backMesh : mapFold.frontMesh;
    const {uv, position} = mesh.geometry.attributes;
    const u = (Math.floor((number - 1) / 3) + 0.5) / 3;
    const v = 1 - ((number - 1) % 3 + 0.5) / 3;
    let closest = Infinity;
    let index = 0;
    for (let i = 0; i < uv.count; i++) {
      const distance = (uv.getX(i) - u) ** 2 + (uv.getY(i) - v) ** 2;
      if (distance >= closest) continue;
      closest = distance;
      index = i;
    }
    selectedPanel = {position, index};
    mapFold.root.localToWorld(panelCenter.fromBufferAttribute(position, index));
    const travelDistance = panelCenter.distanceTo(focus);
    const panelDistance = computeFitDistance(sheetW / 3, sheetH / 3, 0.04, 0, align ? -0.12 : targetPitch, 1.32);
    panelTravel = {
      pan: currentPan.clone(),
      distance: viewDistance,
      elapsed: 0,
      duration: THREE.MathUtils.clamp(0.58 + travelDistance * 0.46 + Math.abs(viewDistance - panelDistance) * 0.16, 0.65, 2.6)
    };
    if (align) {
      const objectYaw = mapFold.root.rotation.y;
      const turn = objectYaw + (back ? Math.PI : 0) - currentYaw;
      const sweep = Math.atan2(Math.sin(turn), Math.cos(turn));
      const switchesSide = (Math.cos(targetYaw - objectYaw) < 0) !== back;
      if (!turnaround || switchesSide) {
        targetYaw = currentYaw + sweep;
        turnaround = switchesSide && Math.abs(sweep) > 0.05
          ? {from: currentYaw, sweep, elapsed: 0}
          : undefined;
      }
      targetPitch = -0.12;
    }
    idleDelay = 1.2;
  }

  const releasePointer = (e) => {
    if (!pointers.has(e.pointerId)) return;
    if (canTap && e.type === 'pointerup' && Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) < 5) {
      focusPanel(e.clientX, e.clientY);
    }
    pointers.delete(e.pointerId);
    if (pointers.size < 2) lastPinchDist = 0;
    idleDelay = 1.2;
  };
  stageEl.addEventListener('pointerup', releasePointer);
  stageEl.addEventListener('pointercancel', releasePointer);
  stageEl.addEventListener('contextmenu', (e) => e.preventDefault());

  stageEl.addEventListener('wheel', (e) => {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stageEl.clientHeight : 1;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      zoom(e.deltaY * unit * 0.018);
    } else if (selectedPanel || currentZoom < -0.1 || targetZoom < -0.1) {
      e.preventDefault();
      pan(-e.deltaX * unit, -e.deltaY * unit);
    }
  }, { passive: false });

  function computeFitDistance(w, h, depth, yaw, pitch, margin, offset) {
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    const tanH = tanV * Math.max(0.01, camera.aspect);
    const sinYaw = Math.sin(yaw);
    const cosYaw = Math.cos(yaw);
    const sinPitch = Math.sin(pitch);
    const cosPitch = Math.cos(pitch);
    let distance = 0;
    for (const dx of [-w / 2, w / 2]) {
      for (const dy of [-h / 2, h / 2]) {
        for (const dz of [-depth / 2, depth / 2]) {
          const x = dx + (offset?.x ?? 0);
          const y = dy + (offset?.y ?? 0);
          const z = dz + (offset?.z ?? 0);
          const alongYaw = x * sinYaw + z * cosYaw;
          const right = x * cosYaw - z * sinYaw;
          const up = y * cosPitch - alongYaw * sinPitch;
          const toward = alongYaw * cosPitch + y * sinPitch;
          distance = Math.max(distance, toward + margin * Math.max(Math.abs(right) / tanH, Math.abs(up) / tanV));
        }
      }
    }
    return distance;
  }

  function update(delta, folding = false, reduceMotion = false) {
    const damping = reduceMotion || !hasFit ? 1 : 1 - Math.exp(-3.8 * delta);
    idleDelay = folding || pointers.size ? 1.2 : Math.max(0, idleDelay - delta);
    const resting = autoRotate && !selectedPanel && !turnaround && !reduceMotion && idleDelay === 0;
    spinSpeed = reduceMotion ? 0 : THREE.MathUtils.lerp(spinSpeed, resting ? 0.25 : 0, 1 - Math.exp(-2.8 * delta));
    const previousObjectYaw = mapFold.root.rotation.y;
    spinAngle += spinSpeed * delta;
    const closureYaw = THREE.MathUtils.smoothstep(foldProgress, 0.32, 1) * 0.22;
    mapFold.root.rotation.y = spinAngle + closureYaw;
    mapFold.root.updateMatrixWorld();
    const objectTurn = mapFold.root.rotation.y - previousObjectYaw;
    if (selectedPanel) {
      currentYaw += objectTurn;
      targetYaw += objectTurn;
      if (turnaround) turnaround.from += objectTurn;
    }

    let pullback = 1;
    if (turnaround && !reduceMotion) {
      turnaround.elapsed += delta;
      const t = Math.min(1, turnaround.elapsed / 1.5);
      const eased = t * t * t * (t * (t * 6 - 15) + 10);
      currentYaw = turnaround.from + turnaround.sweep * eased;
      pullback += 0.045 * Math.sin(Math.PI * t) ** 2;
      if (t === 1) turnaround = undefined;
    } else {
      currentYaw += (targetYaw - currentYaw) * damping;
      turnaround = undefined;
    }
    currentPitch += (targetPitch - currentPitch) * damping;

    const ease = foldProgress * foldProgress * (3 - 2 * foldProgress);
    const bounds = mapFold.centerGeo?.boundingBox;
    if (bounds) {
      bounds.getSize(sheetSize);
      mapFold.root.localToWorld(bounds.getCenter(measuredCenter));
    } else {
      sheetSize.set(sheetW, sheetH, 0);
    }
    const {x: activeW, y: activeH, z: depth} = sheetSize;
    const relativeYaw = currentYaw - mapFold.root.rotation.y;
    const baseDist = 0.92 * computeFitDistance(activeW, activeH, depth, relativeYaw, currentPitch, THREE.MathUtils.lerp(1.17, 1.29, ease));
    const fitDamping = damping < 1 ? 1 - Math.exp(-8 * delta) : 1;
    sheetCenter.lerp(measuredCenter, fitDamping);
    const previousFit = fitDistance;
    fitDistance += (baseDist - fitDistance) * fitDamping;
    if (selectedPanel && hasFit) currentZoom += previousFit - fitDistance;
    hasFit = true;

    if (selectedPanel) {
      const {position, index} = selectedPanel;
      mapFold.root.localToWorld(panelCenter.fromBufferAttribute(position, index));
      targetPan.copy(panelCenter).sub(sheetCenter);
      const panelDist = computeFitDistance(sheetW / 3, sheetH / 3, 0.04, 0, targetPitch, 1.32);
      targetZoom = Math.min(0, Math.max(minDistance, panelDist) - fitDistance);
    }

    const panLimit = THREE.MathUtils.lerp(0.45, 0.60, THREE.MathUtils.clamp(-targetZoom / fitDistance, 0, 1));
    const sin = Math.abs(Math.sin(mapFold.root.rotation.y));
    const cos = Math.abs(Math.cos(mapFold.root.rotation.y));
    const limitX = (activeW * cos + depth * sin) * panLimit;
    const limitY = activeH * panLimit;
    const limitZ = (activeW * sin + depth * cos) * panLimit;
    targetPan.set(
      THREE.MathUtils.clamp(targetPan.x, -limitX, limitX),
      THREE.MathUtils.clamp(targetPan.y, -limitY, limitY),
      THREE.MathUtils.clamp(targetPan.z, -limitZ, limitZ)
    );
    if (panelTravel && !reduceMotion) {
      panelTravel.elapsed += delta;
      const t = Math.min(1, panelTravel.elapsed / panelTravel.duration);
      const eased = t * t * t * (t * (t * 6 - 15) + 10);
      currentPan.lerpVectors(panelTravel.pan, targetPan, eased);
      currentZoom = THREE.MathUtils.lerp(panelTravel.distance, fitDistance + targetZoom, eased) - fitDistance;
      if (t === 1) panelTravel = undefined;
    } else {
      currentPan.lerp(targetPan, damping);
      currentZoom += (targetZoom - currentZoom) * damping;
      panelTravel = undefined;
    }

    focus.copy(sheetCenter).add(currentPan);
    let dist = Math.max(minDistance, fitDistance + currentZoom) * pullback;
    if (bounds && !selectedPanel && currentZoom >= -0.01 && currentPan.lengthSq() < 0.001) {
      mapFold.root.worldToLocal(localFocus.copy(focus));
      bounds.getCenter(fitOffset).sub(localFocus);
      // Keep fast unfolding inside the viewport while the damped overview catches up.
      dist = Math.max(dist, computeFitDistance(activeW, activeH, depth, relativeYaw, currentPitch, 1.08, fitOffset));
    }
    viewDistance = dist;

    const yaw = currentYaw;
    camera.position.set(
      focus.x + Math.sin(yaw) * Math.cos(currentPitch) * dist,
      focus.y + Math.sin(currentPitch) * dist,
      focus.z + Math.cos(yaw) * Math.cos(currentPitch) * dist
    );
    camera.lookAt(focus);

    if (mapFold.centerGeo && mapFold.centerGeo.boundingSphere) {
      const s = mapFold.centerGeo.boundingSphere;
      const dCenter = camera.position.distanceTo(mapFold.root.localToWorld(sphereCenter.copy(s.center)));
      const near = 0.05;
      const far = dCenter + s.radius * 1.6 + 2;
      if (Math.abs(camera.near - near) > 0.01 || Math.abs(camera.far - far) > 0.02) {
        camera.near = near;
        camera.far = far;
        camera.updateProjectionMatrix();
      }
    }
  }

  return {
    orbit,
    zoom,
    focusPanel,
    selectPanel,
    setFoldProgress: (p) => { foldProgress = Math.max(0, Math.min(1, p)); },
    setAutoRotate: (enabled) => { autoRotate = !!enabled; },
    resetView: () => {
      selectedPanel = undefined;
      panelTravel = undefined;
      turnaround = undefined;
      const angle = mapFold.root.rotation.y - currentYaw;
      targetYaw = currentYaw + Math.atan2(Math.sin(angle), Math.cos(angle));
      targetPitch = -0.22;
      targetPan.set(0, 0, 0);
      targetZoom = 0;
      idleDelay = 1.2;
    },
    update
  };
}
