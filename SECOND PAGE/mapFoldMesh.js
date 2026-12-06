import * as THREE from 'three';

/**
 * Generates the default 9-panel editorial texture matching the 3x3 brochure layout.
 */
export function createDefaultBrochureTexture() {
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

      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 2, y + 2, pw - 4, ph - 4);

      if (r === 0 && c === 0) {
        // Top-Left Cover Panel
        ctx.fillStyle = '#262729';
        ctx.fillRect(x, y, pw, ph);

        ctx.fillStyle = '#e8e6e1';
        ctx.font = 'bold 26px sans-serif';
        ctx.fillText('read', x + pw - 95, y + ph - 110);
        ctx.fillText('connect', x + pw - 135, y + ph - 75);
        ctx.fillText('pocket', x + pw - 115, y + ph - 40);

        ctx.font = '14px monospace';
        ctx.fillStyle = '#aaa';
        ctx.fillText('3x3 ARCHIVAL MAP FOLD EDITION', x + 36, y + 60);
      } else {
        // Inner Editorial Artwork Panels
        ctx.fillStyle = '#dcdad3';
        const pad = 45;
        ctx.fillRect(x + pad, y + pad, pw - pad * 2, ph - pad * 2 - 40);

        ctx.fillStyle = '#4a4a4a';
        ctx.beginPath();
        ctx.arc(x + pw / 2, y + ph / 2 - 20, 65, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#222';
        ctx.font = '600 16px sans-serif';
        ctx.fillText(`PANEL ${r * 3 + c + 1} — EXHIBIT ARCHIVE`, x + pad, y + ph - 32);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

/**
 * Builds the 3x3 Map Fold vertices, symmetric diagonals, and M/V crease definitions.
 */
export function build3x3MapFoldMesh(panelW = 1.5, panelH = 1.0) {
  const rows = 3;
  const cols = 3;
  const nodes = [];
  const edges = [];
  const creases = [];
  const faces = [];

  const totalW = cols * panelW;
  const totalH = rows * panelH;
  const vIdx = (r, c) => r * (cols + 1) + c;

  // 1. Create 16 grid vertices with UV mapping
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const x = c * panelW - totalW / 2;
      const y = totalH / 2 - r * panelH;
      nodes.push({
        pos: new THREE.Vector3(x, y, 0),
        origPos: new THREE.Vector3(x, y, 0),
        vel: new THREE.Vector3(0, 0, 0),
        force: new THREE.Vector3(0, 0, 0),
        uv: [c / cols, 1 - r / rows]
      });
    }
  }

  // 2. Triangulate 9 panels with alternating diagonals to prevent asymmetric twisting
  const panelTriangles = [];
  for (let r = 0; r < rows; r++) {
    panelTriangles[r] = [];
    for (let c = 0; c < cols; c++) {
      const tl = vIdx(r, c);
      const tr = vIdx(r, c + 1);
      const br = vIdx(r + 1, c + 1);
      const bl = vIdx(r + 1, c);

      let t1, t2, diag;
      if ((r + c) % 2 === 0) {
        t1 = [tl, bl, br];
        t2 = [tl, br, tr];
        diag = [tl, br];
      } else {
        t1 = [tl, bl, tr];
        t2 = [tr, bl, br];
        diag = [tr, bl];
      }

      const idx1 = faces.length;
      faces.push(t1);
      const idx2 = faces.length;
      faces.push(t2);
      panelTriangles[r][c] = { t1: idx1, t2: idx2, tl, tr, br, bl, diag };
    }
  }

  const edgeSet = new Set();
  function addAxialEdge(u, v, stiffness = 0.85) {
    const key = u < v ? `${u}_${v}` : `${v}_${u}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    const restLen = nodes[u].origPos.distanceTo(nodes[v].origPos);
    edges.push({ u, v, restLen, stiffness });
  }

  function addCrease(h1, h2, f1, f2, targetDeg, stiffness, axisType) {
    const wing1 = faces[f1].find(v => v !== h1 && v !== h2);
    const wing2 = faces[f2].find(v => v !== h1 && v !== h2);

    creases.push({
      h1,
      h2,
      wing1,
      wing2,
      f1,
      f2,
      targetRad: THREE.MathUtils.degToRad(targetDeg),
      stiffness,
      axisType,
      lastTheta: 0
    });
  }

  // Clamped to 175° (instead of 180°) to preserve physical paper clearance
  const MAX_FOLD_DEG = 175;

  // 3. Panel Borders & Invisible Facet Hinges
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = panelTriangles[r][c];
      addAxialEdge(p.tl, p.tr);
      addAxialEdge(p.tr, p.br);
      addAxialEdge(p.br, p.bl);
      addAxialEdge(p.bl, p.tl);
      addAxialEdge(p.diag[0], p.diag[1]);
      addCrease(p.diag[0], p.diag[1], p.t1, p.t2, 0, 0.25, 'facet');
    }
  }

  // 4. Horizontal Creases (Row 1: V-M-V, Row 2: M-V-M)
  for (let r = 1; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const topPanel = panelTriangles[r - 1][c];
      const botPanel = panelTriangles[r][c];
      const h1 = topPanel.bl;
      const h2 = topPanel.br;

      const f1 =
        faces[topPanel.t1].includes(h1) && faces[topPanel.t1].includes(h2)
          ? topPanel.t1
          : topPanel.t2;
      const f2 =
        faces[botPanel.t1].includes(h1) && faces[botPanel.t1].includes(h2)
          ? botPanel.t1
          : botPanel.t2;

      const isValley = (r + c) % 2 === 1;
      const angle = isValley ? MAX_FOLD_DEG : -MAX_FOLD_DEG;
      addCrease(h1, h2, f1, f2, angle, 0.62, 'horizontal');
    }
  }

  // 5. Vertical Creases (Col 1: Valley, Col 2: Mountain)
  for (let r = 0; r < rows; r++) {
    for (let c = 1; c < cols; c++) {
      const leftPanel = panelTriangles[r][c - 1];
      const rightPanel = panelTriangles[r][c];
      const h1 = leftPanel.tr;
      const h2 = leftPanel.br;

      const f1 =
        faces[leftPanel.t1].includes(h1) && faces[leftPanel.t1].includes(h2)
          ? leftPanel.t1
          : leftPanel.t2;
      const f2 =
        faces[rightPanel.t1].includes(h1) && faces[rightPanel.t1].includes(h2)
          ? rightPanel.t1
          : rightPanel.t2;

      const isValley = c === 1;
      const angle = isValley ? MAX_FOLD_DEG : -MAX_FOLD_DEG;
      addCrease(h1, h2, f1, f2, angle, 0.88, 'vertical');
    }
  }

  return { nodes, edges, creases, faces };
}
