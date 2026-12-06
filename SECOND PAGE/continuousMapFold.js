function createContinuous3x3MapFold(sheetW, sheetH, frontTexture, backTexture) {
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const segX = isMobile ? 90 : 120;
  const segY = isMobile ? 72 : 96;

  const uCoords = buildCreaseConcentratedAxis(segX, [1 / 3, 2 / 3]);
  const vCoords = buildCreaseConcentratedAxis(segY, [1 / 3, 2 / 3]);

  const cols = segX + 1;
  const rows = segY + 1;
  const numVerts = cols * rows;

  const frontIndices = [];
  const backIndices = [];
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * cols + ix;
      const b = a + 1;
      const c = (iy + 1) * cols + ix;
      const d = c + 1;
      frontIndices.push(a, b, d, a, d, c);
      backIndices.push(a, d, b, a, c, d);
    }
  }

  function makeGeo(indices) {
    const g = new THREE.BufferGeometry();
    g.setIndex(indices);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(numVerts * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(numVerts * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(numVerts * 2), 2));
    return g;
  }

  const centerGeo = makeGeo(frontIndices);
  const frontGeo = makeGeo(frontIndices);
  const backGeo = makeGeo(backIndices);

  const fUV = frontGeo.attributes.uv.array;
  const bUV = backGeo.attributes.uv.array;
  for (let iy = 0; iy < rows; iy++) {
    for (let ix = 0; ix < cols; ix++) {
      const idx2 = (iy * cols + ix) * 2;
      fUV[idx2] = uCoords[ix];
      fUV[idx2 + 1] = vCoords[iy];
      bUV[idx2] = 1 - uCoords[ix];
      bUV[idx2 + 1] = vCoords[iy];
    }
  }

  // Watertight Perimeter Edge Ribbon
  const perimeterLoop = [];
  for (let ix = 0; ix < cols; ix++) perimeterLoop.push(ix);
  for (let iy = 1; iy < rows; iy++) perimeterLoop.push(iy * cols + (cols - 1));
  for (let ix = cols - 2; ix >= 0; ix--) perimeterLoop.push((rows - 1) * cols + ix);
  for (let iy = rows - 2; iy > 0; iy--) perimeterLoop.push(iy * cols);

  const edgePos = new Float32Array(perimeterLoop.length * 2 * 3);
  const edgeUVs = new Float32Array(perimeterLoop.length * 2 * 2);
  for (let i = 0; i < perimeterLoop.length; i++) {
    const source = perimeterLoop[i] * 2;
    edgeUVs.set([fUV[source], fUV[source + 1], fUV[source], fUV[source + 1]], i * 4);
  }
  const edgeIndices = [];
  for (let i = 0; i < perimeterLoop.length; i++) {
    const f0 = i * 2;
    const f1 = ((i + 1) % perimeterLoop.length) * 2;
    edgeIndices.push(f0, f0 + 1, f1 + 1, f0, f1 + 1, f1);
  }
  const edgeGeo = new THREE.BufferGeometry();
  edgeGeo.setIndex(edgeIndices);
  edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgePos, 3));
  edgeGeo.setAttribute('uv', new THREE.BufferAttribute(edgeUVs, 2));

  const frontMat = new THREE.MeshBasicMaterial({ map: frontTexture, vertexColors: true });
  const backMat = new THREE.MeshBasicMaterial({ map: backTexture, vertexColors: true });
  const frontColor = new Float32Array(numVerts * 3);
  const backColor = new Float32Array(numVerts * 3);
  frontGeo.setAttribute('color', new THREE.BufferAttribute(frontColor, 3));
  backGeo.setAttribute('color', new THREE.BufferAttribute(backColor, 3));

  const edgeMat = new THREE.MeshStandardMaterial({
    color: 0x806b68,
    roughness: 1,
    side: THREE.DoubleSide
  });

  const root = new THREE.Group();
  const frontMesh = new THREE.Mesh(frontGeo, frontMat);
  const backMesh = new THREE.Mesh(backGeo, backMat);
  const edgeMesh = new THREE.Mesh(edgeGeo, edgeMat);
  root.add(frontMesh, backMesh, edgeMesh);

  const halfThickness = 0.0019;
  const layerPitch = 0.010;
  const columnRadius = layerPitch / 2;
  const closedColumnAngle = THREE.MathUtils.degToRad(179.65);
  const closedRowAngle = THREE.MathUtils.degToRad(171);

  const xScores = scorePositions(sheetW);
  const yScores = scorePositions(sheetH);
  function scorePositions(size) {
    return [-size / 6, size / 6];
  }
  function paperCoordinate(uv, size, scores) {
    const boundaries = [-size / 2, ...scores, size / 2];
    const panel = Math.min(2, Math.floor(uv * 3));
    return THREE.MathUtils.lerp(boundaries[panel], boundaries[panel + 1], uv * 3 - panel);
  }
  const flatX = uCoords.map((u) => paperCoordinate(u, sheetW, xScores));
  const flatY = vCoords.map((v) => paperCoordinate(1 - v, sheetH, yScores));
  const scoreBand = (coord, scores, width) =>
    1 - smoothstepRange(0, width, Math.min(Math.abs(coord - scores[0]), Math.abs(coord - scores[1])));
  const columnBand = flatX.map((coord) => scoreBand(coord, xScores, 0.027));
  const rowBand = flatY.map((coord) => scoreBand(coord, yScores, 0.050));
  const columnCamber = uCoords.map((u, ix) =>
    Math.abs(Math.sin(3 * Math.PI * u)) * smoothstepRange(0.65, 0.95, 1 - columnBand[ix]));
  const rowCamber = vCoords.map((v, iy) =>
    Math.abs(Math.sin(3 * Math.PI * v)) * smoothstepRange(0.65, 0.95, 1 - rowBand[iy]));
  const frontCornerX = uCoords.map((u) => smoothstepRange(0, 1 / 3, 1 / 3 - u));
  const backCornerX = uCoords.map((u) => smoothstepRange(2 / 3, 1, u));
  const frontCornerY = vCoords.map((v) => smoothstepRange(2 / 3, 1, v));
  const backCornerY = vCoords.map((v) => smoothstepRange(0, 1 / 3, 1 / 3 - v));

  const ySpine = new Float32Array(rows);
  const zSpine = new Float32Array(rows);
  const nySpine = new Float32Array(rows);
  const nzSpine = new Float32Array(rows);

  const xSec = new Float32Array(cols);
  const zSec = new Float32Array(cols);
  const clamp01 = (value) => Math.max(0, Math.min(1, value));
  function stage(progress, start, end) {
    const t = clamp01((progress - start) / (end - start));
    return t * t * t * (t * (6 * t - 15) + 10);
  }

  function accordion(scores, firstAngle, secondAngle, radius) {
    const [first, second] = scores;
    const origin = evalCylindricalHinge(second, first, 1, firstAngle, radius);
    const cos = Math.cos(firstAngle);
    const sin = Math.sin(firstAngle);
    return (coord) => {
      const outer = evalCylindricalHinge(coord, second, 1, secondAngle, radius);
      if (outer.angle === 0) {
        const inner = evalCylindricalHinge(coord, first, 1, firstAngle, radius);
        return {position: inner.pos, depth: -inner.lift, angle: -inner.angle};
      }
      const offset = outer.pos - second;
      return {
        position: origin.pos + offset * cos + outer.lift * sin,
        depth: -origin.lift - offset * sin + outer.lift * cos,
        angle: outer.angle - firstAngle
      };
    };
  }

  function setFoldProgress(progress) {
    const u = 1 - clamp01(progress);
    const relief = THREE.MathUtils.degToRad(9);
    const angle = (start, end, closed, open) => THREE.MathUtils.lerp(closed, open, stage(u, start, end));
    const leadPleat = THREE.MathUtils.degToRad(177.6);
    const earlyPleat = THREE.MathUtils.degToRad(150);
    // Start the column turn with the rows and widen it as the last row clears.
    const firstColumnAngle = closedColumnAngle
      - (closedColumnAngle - leadPleat) * stage(u, 0.05, 0.34)
      - (leadPleat - earlyPleat) * stage(u, 0.33, 0.40)
      - (earlyPleat - relief) * stage(u, 0.45, 0.69);
    const foldColumns = accordion(
      xScores,
      firstColumnAngle,
      angle(0.69, 1, closedColumnAngle, relief),
      columnRadius
    );
    let minColumnDepth = 0;
    let maxColumnDepth = 0;

    for (let ix = 0; ix < cols; ix++) {
      const res = foldColumns(flatX[ix]);
      xSec[ix] = res.position;
      zSec[ix] = res.depth;
      minColumnDepth = Math.min(minColumnDepth, res.depth);
      maxColumnDepth = Math.max(maxColumnDepth, res.depth);
    }

    // The inside of either row bend has to clear the wrapped column stack.
    const stackCenter = (minColumnDepth + maxColumnDepth) / 2;
    // A pressed crease relaxes before the row swings clear of the stack.
    const rowClearance = THREE.MathUtils.lerp(0.0022, 0.0036, stage(u, 0, 0.08));
    const rowRadius = Math.max(columnRadius, (maxColumnDepth - minColumnDepth) / 2 + halfThickness + rowClearance);
    const foldRows = accordion(
      yScores,
      angle(0, 0.20, closedRowAngle, 0),
      angle(0.18, 0.38, closedRowAngle, 0),
      rowRadius
    );
    for (let iy = 0; iy < rows; iy++) {
      const res = foldRows(flatY[iy]);
      ySpine[iy] = -res.position;
      zSpine[iy] = res.depth;
      nySpine[iy] = Math.sin(res.angle);
      nzSpine[iy] = Math.cos(res.angle);
    }

    const cPos = centerGeo.attributes.position.array;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    // Lift only the free corners of front 1 and back 3 after the layers clear.
    const foldedRelief = 1 - stage(u, 0, 0.20);
    const cornerLift = 0.003 * foldedRelief + 0.078 * stage(u, 0.90, 1);
    const camberDepth = 0.0025 * foldedRelief;
    // Retain an alternating ridge and valley once the row hinges have opened.
    const creaseRelief = 0.006 * stage(u, 0.38, 0.49);

    for (let iy = 0; iy < rows; iy++) {
      const middleRow = flatY[iy] > yScores[0] && flatY[iy] < yScores[1];
      const rowBow = (flatY[iy] > yScores[1] ? -1 : 1) * camberDepth * rowCamber[iy];
      const rowCrease = (flatY[iy] < 0 ? 1 : -1) * rowBand[iy] * creaseRelief;
      for (let ix = 0; ix < cols; ix++) {
        const zLocal = zSec[ix] - stackCenter;
        const i3 = (iy * cols + ix) * 3;
        cPos[i3] = xSec[ix];
        cPos[i3 + 1] = ySpine[iy] + zLocal * nySpine[iy];
        const lift = cornerLift * (frontCornerX[ix] * frontCornerY[iy] - backCornerX[ix] * backCornerY[iy]);
        // Keep the shared surface of front 8 and back 2 on its original plane.
        const camber = middleRow && flatX[ix] > xScores[1] ? 0 : rowBow * columnCamber[ix];
        cPos[i3 + 2] = zSpine[iy] + zLocal * nzSpine[iy] + lift + camber + rowCrease;
        minY = Math.min(minY, cPos[i3 + 1]);
        maxY = Math.max(maxY, cPos[i3 + 1]);
        minZ = Math.min(minZ, cPos[i3 + 2]);
        maxZ = Math.max(maxZ, cPos[i3 + 2]);
      }
    }

    const centerX = (Math.min(...xSec) + Math.max(...xSec)) / 2;
    const centerY = (minY + maxY) / 2;
    const centerZ = (minZ + maxZ) / 2;
    for (let i = 0; i < cPos.length; i += 3) {
      cPos[i] -= centerX;
      cPos[i + 1] -= centerY;
      cPos[i + 2] -= centerZ;
    }

    centerGeo.attributes.position.needsUpdate = true;
    centerGeo.computeVertexNormals();
    centerGeo.computeBoundingBox();
    centerGeo.computeBoundingSphere();

    const cNorm = centerGeo.attributes.normal.array;
    const fPos = frontGeo.attributes.position.array;
    const fNorm = frontGeo.attributes.normal.array;
    const bPos = backGeo.attributes.position.array;
    const bNorm = backGeo.attributes.normal.array;
    const creaseContrast = THREE.MathUtils.lerp(0.20, 0.07, stage(u, 0.06, 0.34));

    for (let i = 0; i < cPos.length; i += 3) {
      const nx = cNorm[i];
      const ny = cNorm[i + 1];
      const nz = cNorm[i + 2];
      const vertex = i / 3;
      const band = Math.max(columnBand[vertex % cols], rowBand[Math.floor(vertex / cols)]);
      const light = nx * 0.36 + ny * 0.80 + nz * 0.48;
      const contrast = band * creaseContrast * 0.5;
      frontColor[i] = frontColor[i + 1] = frontColor[i + 2] = 1 - contrast * (1 - light);
      backColor[i] = backColor[i + 1] = backColor[i + 2] = 1 - contrast * (1 + light);

      fPos[i] = cPos[i] + nx * halfThickness;
      fPos[i + 1] = cPos[i + 1] + ny * halfThickness;
      fPos[i + 2] = cPos[i + 2] + nz * halfThickness;

      bPos[i] = cPos[i] - nx * halfThickness;
      bPos[i + 1] = cPos[i + 1] - ny * halfThickness;
      bPos[i + 2] = cPos[i + 2] - nz * halfThickness;

      fNorm[i] = nx; fNorm[i + 1] = ny; fNorm[i + 2] = nz;
      bNorm[i] = -nx; bNorm[i + 1] = -ny; bNorm[i + 2] = -nz;
    }

    for (let i = 0; i < perimeterLoop.length; i++) {
      const v3 = perimeterLoop[i] * 3;
      const e6 = i * 6;
      edgePos[e6] = fPos[v3]; edgePos[e6 + 1] = fPos[v3 + 1]; edgePos[e6 + 2] = fPos[v3 + 2];
      edgePos[e6 + 3] = bPos[v3]; edgePos[e6 + 4] = bPos[v3 + 1]; edgePos[e6 + 5] = bPos[v3 + 2];
    }

    frontGeo.attributes.position.needsUpdate = true;
    frontGeo.attributes.normal.needsUpdate = true;
    frontGeo.attributes.color.needsUpdate = true;
    backGeo.attributes.position.needsUpdate = true;
    backGeo.attributes.color.needsUpdate = true;
    backGeo.attributes.normal.needsUpdate = true;
    edgeGeo.attributes.position.needsUpdate = true;
    edgeGeo.computeVertexNormals();

    for (const geometry of [frontGeo, backGeo, edgeGeo]) {
      if (geometry.boundingSphere) {
        geometry.boundingSphere.copy(centerGeo.boundingSphere);
        geometry.boundingSphere.radius += halfThickness;
      }
    }
  }

  function createCornerGlyph() {
    const anchor = new THREE.Group();
    const glyph = new THREE.Group();
    anchor.name = 'Corner movement glyph';
    anchor.add(glyph);
    root.add(anchor);
    const material = new THREE.LineBasicMaterial({color: 0x111111, linewidth: 1, depthWrite: false});
    if (THREE.SRGBColorSpace === undefined) material.color.convertSRGBToLinear();
    function line(points) {
      const geometry = new THREE.BufferGeometry().setFromPoints(points.map(([x, y]) => new THREE.Vector3(x, y, 0)));
      glyph.add(new THREE.Line(geometry, material));
    }
    line(Array.from({length: 49}, (_, i) => {
      const theta = i * Math.PI / 24;
      return [0.32 * Math.cos(theta), 0.32 * Math.sin(theta)];
    }));
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      line([[x * 0.26, y * 0.26], [x * 0.42, y * 0.42]]);
    }

    const corner = cols - 1;
    const positions = frontGeo.attributes.position;
    const point = new THREE.Vector3();
    const worldPoint = new THREE.Vector3();
    const xAxis = new THREE.Vector3();
    const yAxis = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const basis = new THREE.Matrix4();
    return (camera, viewportHeight, tiltX, tiltY) => {
      point.fromBufferAttribute(positions, corner);
      xAxis.fromBufferAttribute(positions, corner - 1).sub(point).negate().normalize();
      yAxis.fromBufferAttribute(positions, corner + cols).sub(point).normalize();
      normal.crossVectors(xAxis, yAxis).normalize();
      yAxis.crossVectors(normal, xAxis);
      basis.makeBasis(xAxis, yAxis, normal);
      const unit = 18 * 2 * Math.tan(camera.fov * Math.PI / 360)
        * camera.position.distanceTo(root.localToWorld(worldPoint.copy(point))) / Math.max(1, viewportHeight);
      anchor.position.copy(point).addScaledVector(xAxis, 0.18).addScaledVector(yAxis, -0.18);
      anchor.quaternion.setFromRotationMatrix(basis);
      anchor.scale.setScalar(unit);
      glyph.rotation.set(tiltX, tiltY, 0);
    };
  }

  setFoldProgress(0);
  return { root, frontMat, backMat, edgeMat, centerGeo, frontMesh, backMesh, createCornerGlyph, setFoldProgress };
}
