import * as THREE from '../node_modules/three/build/three.module.js';

export function createDefaultFrontTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1800;
  canvas.height = 1200;
  const ctx = canvas.getContext('2d');

  const cols = 3;
  const rows = 3;
  const pw = canvas.width / cols;
  const ph = canvas.height / rows;

  ctx.fillStyle = '#f5f4f0';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * pw;
      const y = r * ph;

      ctx.strokeStyle = 'rgba(0,0,0,0.10)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, pw - 2, ph - 2);

      if (r === 0 && c === 0) {
        ctx.fillStyle = '#262729';
        ctx.fillRect(x, y, pw, ph);

        ctx.fillStyle = '#e8e6e1';
        ctx.font = 'bold 28px sans-serif';
        ctx.fillText('read', x + pw - 105, y + ph - 115);
        ctx.fillText('connect', x + pw - 145, y + ph - 78);
        ctx.fillText('pocket', x + pw - 125, y + ph - 40);

        ctx.font = '14px monospace';
        ctx.fillStyle = '#aaa';
        ctx.fillText('3x3 ARCHIVAL MAP FOLD EDITION', x + 36, y + 60);
      } else {
        ctx.fillStyle = '#dcdad3';
        const pad = 45;
        ctx.fillRect(x + pad, y + pad, pw - pad * 2, ph - pad * 2 - 40);

        ctx.fillStyle = '#4a4a4a';
        ctx.beginPath();
        ctx.arc(x + pw / 2, y + ph / 2 - 20, 65, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#222';
        ctx.font = '600 16px sans-serif';
        ctx.fillText(`FRONT PANEL ${r * 3 + c + 1}`, x + pad, y + ph - 32);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

export function createDefaultBackTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1800;
  canvas.height = 1200;
  const ctx = canvas.getContext('2d');

  const cols = 3;
  const rows = 3;
  const pw = canvas.width / cols;
  const ph = canvas.height / rows;

  ctx.fillStyle = '#e8e5dc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * pw;
      const y = r * ph;

      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, pw - 2, ph - 2);

      ctx.fillStyle = '#6e6c65';
      ctx.font = '500 16px monospace';
      ctx.fillText(`BACK SIDE • GRID [${r + 1}, ${c + 1}]`, x + 40, y + ph / 2);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

export function createKinematic3x3MapFold(panelW = 1.5, panelH = 1.0) {
  const root = new THREE.Group();

  // Physical paper thickness (separates front face & back face so they NEVER Z-fight)
  const paperThickness = 0.004;

  const frontMat = new THREE.MeshStandardMaterial({
    map: createDefaultFrontTexture(),
    roughness: 0.72,
    metalness: 0.02,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });

  const backMat = new THREE.MeshStandardMaterial({
    map: createDefaultBackTexture(),
    roughness: 0.80,
    metalness: 0.02,
    side: THREE.FrontSide, // Used on a 180°-rotated back plane at -paperThickness/2
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2
  });

  const creaseMat = new THREE.LineBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.16
  });

  // Creates one solid two-sided paper panel with physical thickness & exact UVs
  function makePanel(r, c, offsetX, offsetY) {
    const u0 = c / 3;
    const u1 = (c + 1) / 3;
    const v1 = 1 - r / 3;
    const v0 = 1 - (r + 1) / 3;

    // Front face (+Z)
    const frontGeo = new THREE.PlaneGeometry(panelW, panelH);
    const fUv = frontGeo.attributes.uv;
    fUv.setXY(0, u0, v1);
    fUv.setXY(1, u1, v1);
    fUv.setXY(2, u0, v0);
    fUv.setXY(3, u1, v0);
    fUv.needsUpdate = true;

    const frontMesh = new THREE.Mesh(frontGeo, frontMat);
    frontMesh.position.z = paperThickness * 0.5;

    // Back face (-Z, rotated 180° around Y so its normal faces -Z cleanly)
    const backGeo = new THREE.PlaneGeometry(panelW, panelH);
    const bUv = backGeo.attributes.uv;
    bUv.setXY(0, 1 - u0, v1);
    bUv.setXY(1, 1 - u1, v1);
    bUv.setXY(2, 1 - u0, v0);
    bUv.setXY(3, 1 - u1, v0);
    bUv.needsUpdate = true;

    const backMesh = new THREE.Mesh(backGeo, backMat);
    backMesh.rotation.y = Math.PI;
    backMesh.position.z = -paperThickness * 0.5;

    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(frontGeo), creaseMat);
    edges.position.z = paperThickness * 0.55;

    const panelGroup = new THREE.Group();
    panelGroup.position.set(offsetX, offsetY, 0);
    panelGroup.add(frontMesh);
    panelGroup.add(backMesh);
    panelGroup.add(edges);
    return panelGroup;
  }

  // =========================================================================
  // HIERARCHICAL HINGES — ALL AT Z = 0 WHEN FLAT (ZERO GAPS AT 0%)
  // =========================================================================
  const p11 = makePanel(1, 1, 0, 0);
  root.add(p11);

  // Center Column Top & Bottom Hinges
  const hingeTopMid = new THREE.Group();
  hingeTopMid.position.set(0, panelH / 2, 0);
  p11.add(hingeTopMid);
  hingeTopMid.add(makePanel(0, 1, 0, panelH / 2));

  const hingeBotMid = new THREE.Group();
  hingeBotMid.position.set(0, -panelH / 2, 0);
  p11.add(hingeBotMid);
  hingeBotMid.add(makePanel(2, 1, 0, -panelH / 2));

  // Left Column Hinge + Top/Bottom Hinges
  const hingeLeftCol = new THREE.Group();
  hingeLeftCol.position.set(-panelW / 2, 0, 0);
  p11.add(hingeLeftCol);

  const p10 = makePanel(1, 0, -panelW / 2, 0);
  hingeLeftCol.add(p10);

  const hingeTopLeft = new THREE.Group();
  hingeTopLeft.position.set(0, panelH / 2, 0);
  p10.add(hingeTopLeft);
  hingeTopLeft.add(makePanel(0, 0, 0, panelH / 2));

  const hingeBotLeft = new THREE.Group();
  hingeBotLeft.position.set(0, -panelH / 2, 0);
  p10.add(hingeBotLeft);
  hingeBotLeft.add(makePanel(2, 0, 0, -panelH / 2));

  // Right Column Hinge + Top/Bottom Hinges
  const hingeRightCol = new THREE.Group();
  hingeRightCol.position.set(panelW / 2, 0, 0);
  p11.add(hingeRightCol);

  const p12 = makePanel(1, 2, panelW / 2, 0);
  hingeRightCol.add(p12);

  const hingeTopRight = new THREE.Group();
  hingeTopRight.position.set(0, panelH / 2, 0);
  p12.add(hingeTopRight);
  hingeTopRight.add(makePanel(0, 2, 0, panelH / 2));

  const hingeBotRight = new THREE.Group();
  hingeBotRight.position.set(0, -panelH / 2, 0);
  p12.add(hingeBotRight);
  hingeBotRight.add(makePanel(2, 2, 0, -panelH / 2));

  // Lane spacing per folded layer when fully collapsed (100%)
  const g = 0.024;

  function setFoldProgress(progress) {
    const colT = THREE.MathUtils.smoothstep(progress, 0.0, 0.48);
    const rowT = THREE.MathUtils.smoothstep(progress, 0.52, 1.0);
    const maxAngle = Math.PI - 0.008;

    // 1. Rotate vertical hinges & smoothly expand Z-lanes ONLY as they fold
    // (At progress = 0, colT = 0 -> ALL z positions are 0 -> zero gaps!)
    hingeLeftCol.rotation.y = colT * maxAngle;
    hingeLeftCol.position.z = colT * (g * 2.0);

    hingeRightCol.rotation.y = colT * maxAngle;
    hingeRightCol.position.z = -colT * (g * 2.0);

    // 2. Rotate horizontal hinges & smoothly separate into 9 distinct Z-planes
    hingeTopMid.rotation.x = rowT * maxAngle;
    hingeTopMid.position.z = rowT * (g * 0.8);

    hingeBotMid.rotation.x = -rowT * maxAngle;
    hingeBotMid.position.z = -rowT * (g * 0.8);

    hingeTopLeft.rotation.x = -rowT * maxAngle;
    hingeTopLeft.position.z = -rowT * (g * 1.2);

    hingeBotLeft.rotation.x = rowT * maxAngle;
    hingeBotLeft.position.z = rowT * (g * 1.2);

    hingeTopRight.rotation.x = -rowT * maxAngle;
    hingeTopRight.position.z = -rowT * (g * 1.2);

    hingeBotRight.rotation.x = rowT * maxAngle;
    hingeBotRight.position.z = rowT * (g * 1.2);
  }

  return { root, frontMat, backMat, setFoldProgress };
}
