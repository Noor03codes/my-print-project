import * as THREE from 'three';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _n1 = new THREE.Vector3();
const _n2 = new THREE.Vector3();
const _eVec = new THREE.Vector3();
const _cross = new THREE.Vector3();
const _fW1 = new THREE.Vector3();
const _fW2 = new THREE.Vector3();
const _fH = new THREE.Vector3();

/**
 * Over-damped mass-spring solver with small dt and velocity clamping so it never explodes.
 */
export function stepOrigamiPhysics(meshData, foldPercent, subSteps = 80) {
  const { nodes, edges, creases } = meshData;
  const dt = 0.0022;        // Small time step prevents spring overshoot
  const damping = 0.92;     // Strong velocity damping for smooth, controlled motion
  const maxForce = 8.0;     // Strict force cap
  const maxVel = 1.5;       // Strict velocity cap

  for (let step = 0; step < subSteps; step++) {
    // 1. Reset forces
    for (let i = 0; i < nodes.length; i++) {
      nodes[i].force.set(0, 0, 0);
    }

    // 2. Axial Edge Springs (keeps panels rigid without over-stiff oscillation)
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const p1 = nodes[e.u].pos;
      const p2 = nodes[e.v].pos;
      _v1.subVectors(p2, p1);
      const len = _v1.length();
      if (len < 1e-5) continue;

      // Scaled stiffness for stable explicit integration
      const kAxial = e.stiffness * 18.0;
      const mag = kAxial * (len - e.restLen);
      _v1.multiplyScalar(mag / len);
      nodes[e.u].force.add(_v1);
      nodes[e.v].force.sub(_v1);
    }

    // 3. Crease Dihedral Hinge Torques
    for (let i = 0; i < creases.length; i++) {
      const cr = creases[i];
      const pH1 = nodes[cr.h1].pos;
      const pH2 = nodes[cr.h2].pos;
      const pW1 = nodes[cr.wing1].pos;
      const pW2 = nodes[cr.wing2].pos;

      _eVec.subVectors(pH2, pH1);
      const edgeLen = _eVec.length();
      if (edgeLen < 1e-5) continue;
      const eHat = _v1.copy(_eVec).divideScalar(edgeLen);

      _v2.subVectors(pW1, pH1);
      _n1.crossVectors(_eVec, _v2);
      const area2_1 = _n1.length();
      if (area2_1 < 1e-5) continue;
      _n1.divideScalar(area2_1);

      _v2.subVectors(pW2, pH1);
      _n2.crossVectors(_v2, _eVec);
      const area2_2 = _n2.length();
      if (area2_2 < 1e-5) continue;
      _n2.divideScalar(area2_2);

      _cross.crossVectors(_n1, _n2);
      const sinTheta = _cross.dot(eHat);
      const cosTheta = THREE.MathUtils.clamp(_n1.dot(_n2), -1, 1);
      let theta = Math.atan2(sinTheta, cosTheta);

      while (theta - cr.lastTheta > Math.PI) theta -= 2 * Math.PI;
      while (theta - cr.lastTheta < -Math.PI) theta += 2 * Math.PI;
      cr.lastTheta = theta;

      // Staggered fold curve so vertical pleats form slightly before horizontal folds
      let effectivePercent = foldPercent;
      if (cr.axisType === 'vertical') {
        effectivePercent = Math.min(1, foldPercent * 1.12);
      } else if (cr.axisType === 'horizontal') {
        effectivePercent = Math.max(0, (foldPercent - 0.06) / 0.94);
      }

      const targetTheta = cr.targetRad * effectivePercent;
      const angleError = THREE.MathUtils.clamp(targetTheta - theta, -0.5, 0.5);

      const alt1 = Math.max(area2_1 / edgeLen, 0.25);
      const alt2 = Math.max(area2_2 / edgeLen, 0.25);
      const kCrease = cr.stiffness * 2.4;
      const torque = kCrease * angleError;

      _fW1.copy(_n1).multiplyScalar(torque / alt1);
      _fW2.copy(_n2).multiplyScalar(torque / alt2);

      nodes[cr.wing1].force.add(_fW1);
      nodes[cr.wing2].force.add(_fW2);

      _fH.addVectors(_fW1, _fW2).multiplyScalar(-0.5);
      nodes[cr.h1].force.add(_fH);
      nodes[cr.h2].force.add(_fH);
    }

    // 4. Clamped Damped Integration
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (Number.isNaN(n.force.x) || Number.isNaN(n.force.y) || Number.isNaN(n.force.z)) {
        n.force.set(0, 0, 0);
        n.vel.set(0, 0, 0);
        continue;
      }
      n.force.clampLength(0, maxForce);
      n.vel.addScaledVector(n.force, dt);
      n.vel.multiplyScalar(damping);
      n.vel.clampLength(0, maxVel);
      n.pos.addScaledVector(n.vel, dt);
    }
  }

  // Keep centroid centered at world origin
  const center = new THREE.Vector3();
  for (let i = 0; i < nodes.length; i++) center.add(nodes[i].pos);
  center.divideScalar(nodes.length);
  if (!Number.isNaN(center.x)) {
    for (let i = 0; i < nodes.length; i++) nodes[i].pos.sub(center);
  }
}
