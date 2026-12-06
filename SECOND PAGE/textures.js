function configurePrintTexture(tex, renderer) {
  tex.colorSpace = THREE.SRGBColorSpace;
  if (THREE.SRGBColorSpace === undefined) tex.encoding = THREE.sRGBEncoding;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function createPrintSheet(prefix, fallback, renderer) {
  const compact = window.innerWidth < 768 || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const canvas = document.createElement('canvas');
  canvas.width = compact ? 2700 : 4500;
  canvas.height = compact ? 1800 : 3000;
  if (!renderer.capabilities.isWebGL2) {
    canvas.width = THREE.MathUtils.floorPowerOfTwo(canvas.width);
    canvas.height = THREE.MathUtils.floorPowerOfTwo(canvas.height);
  }
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = fallback;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const tex = configurePrintTexture(new THREE.CanvasTexture(canvas), renderer);
  const cells = [];
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      const panelNum = r + c * 3 + 1;
      cells.push(new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const x = Math.round(c * canvas.width / 3);
          const y = Math.round(r * canvas.height / 3);
          const width = Math.round((c + 1) * canvas.width / 3) - x;
          const height = Math.round((r + 1) * canvas.height / 3) - y;
          ctx.drawImage(img, x, y, width, height);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = './' + prefix + '-' + panelNum + '.svg';
      }));
    }
  }
  Promise.all(cells).then(() => { tex.needsUpdate = true; });
  return tex;
}
