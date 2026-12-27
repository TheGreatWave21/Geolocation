// 3D view: hidden-line overlay while adjusting, photo projected on the buildings after the lock.
// Our world (x east, y north, z up) becomes Three.js (x, z, -y).
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const TURQ = 0x2fe3d3, NEAR = 1, FAR = 2500, SOLID_WITHIN = 45;
const v3 = (x, y, z) => new THREE.Vector3(x, z, -y);

function aim(camera, pose) {
  camera.position.copy(v3(pose.x, pose.y, pose.h));
  camera.rotation.set(pose.pitch, -pose.yaw, pose.roll, 'YXZ');
}

const photoMaterial = () => new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: {
    photo: { value: null }, depth: { value: null }, toPhoto: { value: new THREE.Matrix4() },
    eye: { value: new THREE.Vector3() }, reach: { value: 0 }, map: { value: 0 },
  },
  vertexShader: `
    varying vec3 world; varying vec3 n;
    void main() { world = position; n = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
  fragmentShader: `
    uniform sampler2D photo, depth; uniform mat4 toPhoto; uniform vec3 eye; uniform float reach, map;
    varying vec3 world; varying vec3 n;
    float metres(float d) { return ${(2 * NEAR * FAR).toFixed(1)} / (${(FAR + NEAR).toFixed(1)} - (d * 2. - 1.) * ${(FAR - NEAR).toFixed(1)}); }
    void main() {
      float far = distance(world, cameraPosition);
      vec3 grey = vec3(n.y > .5 ? .07 : .10 + .09 * abs(n.x));
      if (world.y < .01) {                       // ground: a faint 10 m grid
        vec2 g = abs(fract(world.xz / 10.) - .5), w = fwidth(world.xz / 10.);
        grey = vec3(.045 + .07 * max(smoothstep(.5 - 1.5 * w.x, .5, g.x), smoothstep(.5 - 1.5 * w.y, .5, g.y)));
      }
      vec3 colour = grey * exp(-far / 420.) * map;
      vec4 p = toPhoto * vec4(world, 1.);
      vec3 q = p.xyz / p.w * .5 + .5;
      if (p.w > 0. && all(greaterThan(q.xy, vec2(0.))) && all(lessThan(q.xy, vec2(1.)))) {
        // The photo saw this point only if nothing stood in front of it.
        float seen = metres(texture2D(depth, q.xy).r), here = metres(q.z);
        if (here < seen + .3 + .012 * here && dot(n, eye - world) > 0. && distance(world, eye) < reach)
          colour = texture2D(photo, q.xy).rgb;
      }
      gl_FragColor = vec4(colour, 1.);
    }`,
});

const dotMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { eye: { value: new THREE.Vector3() }, size: { value: 3 } },
  vertexShader: `
    uniform vec3 eye; uniform float size; varying float a;
    void main() {
      float d = distance(position, eye);
      a = smoothstep(${SOLID_WITHIN}., ${SOLID_WITHIN + 8}., d) * (1. - .75 * smoothstep(80., 420., d));
      gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); gl_PointSize = size * (d < 150. ? 1. : .7);
    }`,
  fragmentShader: `varying float a; void main() { if (a < .02 || length(gl_PointCoord - .5) > .5) discard; gl_FragColor = vec4(${[0x2f, 0xe3, 0xd3].map((c) => (c / 255).toFixed(4))}, a); }`,
});

/** The edges worth drawing: roof line, base line and real corners (not points on a straight wall). */
function buildingEdges({ ring, h }) {
  const out = [], n = ring.length;
  ring.forEach((p, i) => {
    const a = ring[(i + n - 1) % n], b = ring[(i + 1) % n];
    out.push([p[0], p[1], h, b[0], b[1], h], [p[0], p[1], 0, b[0], b[1], 0]);
    const turn = Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]);
    if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.45) out.push([p[0], p[1], 0, p[0], p[1], h]);
  });
  return out;
}

export class View {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: false });
    this.renderer.setClearColor(0, 0);
    this.camera = new THREE.PerspectiveCamera(50, 1, NEAR, FAR);
    this.photoCamera = new THREE.PerspectiveCamera(50, 1, NEAR, FAR);
    this.scene = new THREE.Scene();
    this.hide = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 6 });
    this.paint = photoMaterial();
    Object.assign(this.paint, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
    this.dots = dotMaterial();
    this.solid = new LineMaterial({ color: TURQ, linewidth: 2.4 });
    this.beam = new LineMaterial({ color: TURQ, linewidth: 2 });
    this.thin = new THREE.LineBasicMaterial({ color: 0x6a6a6a, transparent: true });
    this.raycaster = new THREE.Raycaster();
    this.parts = new THREE.Group();
    this.scene.add(this.parts);
  }

  setRegion(region) {
    this.parts.traverse((o) => o.geometry?.dispose());
    this.parts.clear();
    const pos = [], nor = [], dots = [], thin = [];
    const tri = (a, b, c, n) => { for (const p of [a, b, c]) { pos.push(p[0], p[2], -p[1]); nor.push(n[0], n[2], -n[1]); } };
    this.buildings = region.buildings.map((b) => {
      const flat = b.ring.map(([x, y]) => new THREE.Vector2(x, y));
      const ring = THREE.ShapeUtils.isClockWise(flat) ? [...b.ring].reverse() : b.ring;
      const { h } = b;
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, n = [(q[1] - p[1]) / l, (p[0] - q[0]) / l, 0];
        tri([...p, 0], [...q, 0], [...q, h], n); tri([...p, 0], [...q, h], [...p, h], n);
      });
      const corners = ring.map(([x, y]) => new THREE.Vector2(x, y));
      for (const t of THREE.ShapeUtils.triangulateShape(corners, [])) tri(...t.map((i) => [...ring[i], h]), [0, 0, 1]);
      const edges = buildingEdges({ ring, h });
      for (const [x, y, z, X, Y, Z] of edges) {
        thin.push(x, z, -y, X, Z, -Y);
        const k = Math.max(1, Math.round(Math.hypot(X - x, Y - y, Z - z) / 0.6));
        for (let i = 0; i <= k; i++) dots.push(x + ((X - x) * i) / k, z + ((Z - z) * i) / k, -(y + ((Y - y) * i) / k));
      }
      return { ...b, ring, edges };
    });
    const geometry = (p, n) => {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      return n ? g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)) : g;
    };
    const s = region.radius + 900;
    this.houses = new THREE.Mesh(geometry(pos, nor), this.hide);
    this.ground = new THREE.Mesh(geometry([-s, 0, s, s, 0, s, s, 0, -s, -s, 0, s, s, 0, -s, -s, 0, -s], Array(6).fill([0, 1, 0]).flat()), this.hide);
    this.points = new THREE.Points(geometry(dots), this.dots);
    this.thinLines = new THREE.LineSegments(geometry(thin), this.thin);
    this.near = new LineSegments2(new LineSegmentsGeometry(), this.solid);
    this.near.frustumCulled = this.points.frustumCulled = false;
    this.beams = new LineSegments2(new LineSegmentsGeometry(), this.beam);
    this.beams.frustumCulled = false;
    this.parts.add(this.houses, this.ground, this.points, this.thinLines, this.near, this.beams);
    this.nearAt = null;
  }

  setPhoto(image, W, H) {
    this.W = W; this.H = H;
    this.paint.uniforms.photo.value?.dispose();
    const t = new THREE.Texture(image);
    t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; t.needsUpdate = true;
    this.paint.uniforms.photo.value = t;
    this.target?.dispose();
    const w = Math.min(4096, this.renderer.capabilities.maxTextureSize);
    this.target = new THREE.WebGLRenderTarget(W >= H ? w : Math.round((w * W) / H), W >= H ? Math.round((w * H) / W) : w);
    this.target.depthTexture = new THREE.DepthTexture(this.target.width, this.target.height, THREE.FloatType);
    this.paint.uniforms.depth.value = this.target.depthTexture;
  }

  resize(w, h) {
    this.w = w; this.h = h;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.dots.uniforms.size.value = 3 * ratio;
  }

  /** `f` is the focal length in screen pixels here, so the overlay matches the photo's size. */
  look(pose, f) {
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(this.h / 2 / f));
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
    aim(this.camera, pose);
    this.camera.updateMatrixWorld();
  }

  #solidEdges(pose) {
    if (this.nearAt && Math.hypot(pose.x - this.nearAt[0], pose.y - this.nearAt[1]) < 2) return;
    this.nearAt = [pose.x, pose.y];
    const p = [];
    for (const b of this.buildings)
      if (b.ring.some(([x, y]) => Math.hypot(x - pose.x, y - pose.y) < SOLID_WITHIN))
        for (const [x, y, z, X, Y, Z] of b.edges) p.push(x, z, -y, X, Z, -Y);
    this.near.visible = p.length > 0;
    if (p.length) { this.near.geometry.dispose(); this.near.geometry = new LineSegmentsGeometry().setPositions(p); }
  }

  #show(...visible) { for (const o of this.parts.children) o.visible = visible.includes(o); }

  drawOverlay(pose, f) {
    this.look(pose, f);
    this.houses.material = this.ground.material = this.hide;
    this.#show(this.houses, this.ground, this.points, this.near);
    this.#solidEdges(pose);
    this.dots.uniforms.eye.value.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }

  /** Remember what the photo camera could see. Called once at the moment of the lock. */
  freeze(pose) {
    const c = this.photoCamera;
    c.fov = THREE.MathUtils.radToDeg(2 * Math.atan(this.H / 2 / pose.f));
    c.aspect = this.W / this.H;
    c.updateProjectionMatrix();
    aim(c, pose);
    c.updateMatrixWorld();
    this.houses.material = this.ground.material = this.hide;
    this.#show(this.houses, this.ground);
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    this.renderer.render(this.scene, c);
    this.renderer.setRenderTarget(null);
    const u = this.paint.uniforms;
    u.toPhoto.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    u.eye.value.copy(c.position);
    const o = c.position.clone(), k = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => new THREE.Vector3(x, y, 0.5).unproject(c).sub(o).normalize().multiplyScalar(14).add(o));
    const lines = k.flatMap((p, i) => [...o.toArray(), ...p.toArray(), ...p.toArray(), ...k[(i + 1) % 4].toArray()]);
    this.beams.geometry.dispose();
    this.beams.geometry = new LineSegmentsGeometry().setPositions(lines);
  }

  drawWorld(pose, f, { reach, map, beams }) {
    this.look(pose, f);
    this.houses.material = this.ground.material = this.paint;
    this.#show(this.houses, this.ground, this.thinLines, ...(beams ? [this.beams] : []));
    this.thin.opacity = 0.7 * map;
    this.paint.uniforms.reach.value = reach;
    this.paint.uniforms.map.value = map;
    this.renderer.render(this.scene, this.camera);
  }

  toScreen(x, y, z) {
    const p = v3(x, y, z).project(this.camera), ahead = v3(x, y, z).applyMatrix4(this.camera.matrixWorldInverse).z < 0;
    return { x: ((p.x + 1) / 2) * this.w, y: ((1 - p.y) / 2) * this.h, ahead };
  }

  #visible(p) {
    const o = this.camera.position, d = p.clone().sub(o), l = d.length();
    this.raycaster.set(o, d.normalize());
    this.raycaster.far = l - 0.4;
    return this.raycaster.intersectObject(this.houses).length === 0;
  }

  /** Choose up to `count` named buildings that can really be seen inside `box`. */
  landmarks(pose, box, count = 5) {
    const inside = (s) => s.ahead && s.x > box.x + 20 && s.x < box.x + box.w - 20 && s.y > box.y + 10 && s.y < box.y + box.h - 90;
    const options = [], picked = [];
    for (const b of this.buildings) {
      const name = b.name || b.address;
      if (!name) continue;
      b.ring.forEach((p, i) => {
        const q = b.ring[(i + 1) % b.ring.length], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        if ((q[1] - p[1]) * (pose.x - m[0]) - (q[0] - p[0]) * (pose.y - m[1]) <= 0) return;   // wall faces away
        const distance = Math.hypot(m[0] - pose.x, m[1] - pose.y);
        if (distance > 700) return;
        for (const k of [0.6, 0.35]) {
          const at = [...m, b.h * k], s = this.toScreen(...at);
          if (inside(s)) { options.push({ name, at, s, distance, rank: distance * (b.name ? 1 : 4) }); break; }
        }
      });
    }
    options.sort((a, b) => a.rank - b.rank);
    let checks = 0;
    for (const o of options) {
      if (picked.length >= count || checks >= 60) break;
      if (picked.some((p) => p.name === o.name || Math.hypot(p.s.x - o.s.x, p.s.y - o.s.y) < 50)) continue;
      checks++;
      if (this.#visible(v3(...o.at))) picked.push(o);
    }
    return picked;
  }

  /** Building corner whose vertical edge on screen is closest to the mouse. */
  cornerAt(px, py, limit = 26) {
    let best = null, d = limit;
    for (const b of this.buildings) for (const [x, y] of b.ring) {
      const a = this.toScreen(x, y, 0), c = this.toScreen(x, y, b.h);
      if (!a.ahead || !c.ahead) continue;
      const t = Math.max(0, Math.min(1, ((py - a.y) * (c.y - a.y) + (px - a.x) * (c.x - a.x)) / ((c.y - a.y) ** 2 + (c.x - a.x) ** 2 || 1)));
      const q = Math.hypot(a.x + (c.x - a.x) * t - px, a.y + (c.y - a.y) * t - py);
      if (q < d && this.#visible(v3(x, y, b.h * 0.7))) { d = q; best = { x, y, bottom: a, top: c }; }
    }
    return best;
  }
}
