function smoothstepRange(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function buildCreaseConcentratedAxis(segments, creases = [1 / 3, 2 / 3]) {
  const coords = new Float32Array(segments + 1);
  const boundaries = [0, ...creases, 1];
  for (let panel = 0; panel < boundaries.length - 1; panel++) {
    const start = boundaries[panel];
    const end = boundaries[panel + 1];
    const first = Math.round(start * segments);
    const count = Math.round(end * segments) - first;
    for (let i = 0; i < count; i++) {
      const t = (1 - Math.cos(Math.PI * i / count)) / 2;
      coords[first + i] = start + (end - start) * t;
    }
  }
  coords[segments] = 1.0;
  return coords;
}

/**
 * Center the bend allowance on the score so folded panel tips stay registered.
 */
function evalCylindricalHinge(coord, c0, dir, theta, radius) {
  const arcLen = theta * radius;
  const tangent = c0 - dir * arcLen / 2;
  const dist = (coord - tangent) * dir;
  if (dist <= 0 || theta <= 1e-5) {
    return { pos: coord, lift: 0, bend: 0, angle: 0 };
  }

  if (dist < arcLen) {
    const u = dist / arcLen;
    const phi = u * theta;
    return {
      pos: tangent + dir * Math.sin(phi) * radius,
      lift: (1 - Math.cos(phi)) * radius,
      bend: Math.sin((phi / theta) * Math.PI),
      angle: phi
    };
  }

  const rem = dist - arcLen;
  return {
    pos: tangent + dir * (Math.sin(theta) * radius + Math.cos(theta) * rem),
    lift: (1 - Math.cos(theta)) * radius + Math.sin(theta) * rem,
    bend: 0,
    angle: theta
  };
}
