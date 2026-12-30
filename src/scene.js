import * as THREE from 'three';
import { RoundedBoxGeometry } from '../vendor/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from '../vendor/addons/environments/RoomEnvironment.js';
import { EffectComposer } from '../vendor/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../vendor/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../vendor/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../vendor/addons/postprocessing/OutputPass.js';
import { CLEAR_MS } from './engine.js';
import { COLORS } from './palette.js';

const FOV = 38;
const MAX_CELLS = 5 * 5 * 16;
const MAX_PARTICLES = 700;
const QUARTER = Math.PI / 2;
const HOME = { azimuth: 0.42, elevation: 0.72 };
const TOP_ELEVATION = 1.5;

const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const GREY = new THREE.Color('#33424a');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const approach = (rate, dt) => 1 - Math.exp(-rate * dt);

/** Hintergrund: Halbtonraster in Druckwinkelung, das bei Räumungen aufleuchtet. */
function createBackdrop() {
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      pulse: { value: 0 },
      danger: { value: 0 },
      resolution: { value: new THREE.Vector2(1, 1) },
      pitch: { value: 20 },
    },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float time, pulse, danger, pitch;
      uniform vec2 resolution;
      void main() {
        vec2 uv = (gl_FragCoord.xy - 0.5 * resolution) / resolution.y;
        float a = 0.3927;
        vec2 p = mat2(cos(a), -sin(a), sin(a), cos(a)) * gl_FragCoord.xy / pitch;
        vec2 cell = fract(p) - 0.5;
        vec2 q = (floor(p) + 0.5) * pitch / resolution.y;
        float wave = sin(q.x * 5.0 + time * 0.22) + sin(q.y * 6.0 - time * 0.17) + sin((q.x + q.y) * 3.5 + time * 0.11);
        float r = length(uv);
        float size = 0.10 + 0.055 * wave + 0.16 * smoothstep(0.25, 1.1, r);
        size += pulse * 0.28 * exp(-pow((r - (1.0 - pulse) * 1.3) * 5.0, 2.0));
        float dot_ = 1.0 - smoothstep(size - 0.05, size + 0.05, length(cell));
        vec3 base = mix(vec3(0.012, 0.040, 0.055), vec3(0.003, 0.010, 0.016), smoothstep(0.0, 1.0, r));
        vec3 ink = mix(vec3(0.010, 0.085, 0.110), vec3(0.20, 0.015, 0.03), danger);
        ink += pulse * vec3(0.05, 0.30, 0.36);
        gl_FragColor = vec4(mix(base, ink, dot_ * 0.75), 1.0);
      }`,
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

function gridLines(cols, rows) {
  const pts = [];
  for (let i = 0; i <= cols; i++) pts.push(i - cols / 2, -rows / 2, 0, i - cols / 2, rows / 2, 0);
  for (let j = 0; j <= rows; j++) pts.push(-cols / 2, j - rows / 2, 0, cols / 2, j - rows / 2, 0);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geometry;
}

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;

    const key = new THREE.DirectionalLight('#ffffff', 1.5);
    key.position.set(5, 18, 8);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#58d8ff', 0.8);
    rim.position.set(-8, 6, -6);
    this.scene.add(rim);

    this.backdrop = createBackdrop();
    this.scene.add(this.backdrop);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.32, 0.55, 1.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.azimuth = HOME.azimuth;
    this.elevation = HOME.elevation;
    this.goal = { ...HOME };
    this.zoom = 1;
    this.quadrant = 0;
    this.orbiting = false;
    this.insets = { top: 0, bottom: 0, left: 0 };
    this.size = { w: 1, h: 1 };

    this.time = 0;
    this.shake = 0;
    this.dip = 0;
    this.pulse = 0;
    this.danger = 0;
    this.grey = 0;
    this.layerColors = false;
    this.layerOffset = new Float32Array(32);
    this.flashes = [];

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.createBlocks();
    this.createParticles();
    this.resize();
  }

  createBlocks() {
    const box = new RoundedBoxGeometry(0.95, 0.95, 0.95, 3, 0.09);

    const lockedMaterial = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.05 });
    // Eigenleuchten in Instanzfarbe, damit Steine auch in der Tiefe des Schachts lesbar bleiben.
    lockedMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance += vColor.rgb * 0.14;',
      );
    };
    this.locked = new THREE.InstancedMesh(box, lockedMaterial, MAX_CELLS);
    this.locked.setColorAt(0, GREY);
    this.locked.frustumCulled = false;
    this.locked.count = 0;
    this.root.add(this.locked);

    this.activeMaterial = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.05 });
    this.active = new THREE.Group();
    for (let i = 0; i < 4; i++) this.active.add(new THREE.Mesh(box, this.activeMaterial));
    this.root.add(this.active);

    this.ghostFill = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.16, depthWrite: false });
    this.ghostEdge = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.95 });
    const ghostBox = new THREE.BoxGeometry(0.96, 0.96, 0.96);
    const ghostEdges = new THREE.EdgesGeometry(ghostBox);
    this.ghost = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const cell = new THREE.Mesh(ghostBox, this.ghostFill);
      cell.add(new THREE.LineSegments(ghostEdges, this.ghostEdge));
      this.ghost.add(cell);
    }
    this.root.add(this.ghost);

    this.trailMaterial = new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.trails = new THREE.Group();
    const trailBox = new THREE.BoxGeometry(0.7, 1, 0.7);
    for (let i = 0; i < 4; i++) this.trails.add(new THREE.Mesh(trailBox, this.trailMaterial));
    this.root.add(this.trails);
  }

  createParticles() {
    this.particleMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
      MAX_PARTICLES,
    );
    this.particleMesh.setColorAt(0, GREY);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.count = 0;
    this.particles = [];
    this.root.add(this.particleMesh);
  }

  setGame(game) {
    this.game = game;
    this.grey = 0;
    this.flashes = [];
    this.layerOffset.fill(0);
    if (this.well) {
      this.root.remove(this.well);
      this.well.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    }
    this.buildWell(game);
    this.onSpawn();
  }

  buildWell({ w, d, h }) {
    this.well = new THREE.Group();
    const line = (opacity) => new THREE.LineBasicMaterial({ color: '#4fb8cf', transparent: true, opacity });

    const floor = new THREE.Group();
    floor.rotation.x = -QUARTER;
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ color: '#0a2c38', transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
    );
    plate.position.z = -0.02;
    floor.add(plate, new THREE.LineSegments(gridLines(w, d), line(0.6)));
    this.well.add(floor);

    // Wände: nur die von der Kamera abgewandten werden gezeichnet, inklusive Projektion des Steins.
    this.walls = [];
    const wallDefs = [
      { axis: 'z', sign: -1, cols: w, rot: 0 },
      { axis: 'z', sign: 1, cols: w, rot: Math.PI },
      { axis: 'x', sign: -1, cols: d, rot: QUARTER },
      { axis: 'x', sign: 1, cols: d, rot: -QUARTER },
    ];
    for (const def of wallDefs) {
      const group = new THREE.Group();
      const offset = def.sign * (def.axis === 'z' ? d : w) / 2;
      group.position.set(def.axis === 'x' ? offset : 0, h / 2, def.axis === 'z' ? offset : 0);
      group.rotation.y = def.rot;
      const pane = new THREE.Mesh(
        new THREE.PlaneGeometry(def.cols, h),
        new THREE.MeshBasicMaterial({ color: '#0d3d4d', transparent: true, opacity: 0.28, depthWrite: false }),
      );
      pane.position.z = -0.02;
      const marks = [];
      const markMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.34, depthWrite: false });
      for (let i = 0; i < 4; i++) {
        const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.94), markMaterial);
        marks.push(mark);
        this.well.add(mark);
        mark.rotation.y = def.rot;
      }
      group.add(pane, new THREE.LineSegments(gridLines(def.cols, h), line(0.2)));
      this.well.add(group);
      this.walls.push({ ...def, offset, group, marks, markMaterial });
    }

    const frame = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d)),
      line(0.55),
    );
    frame.position.y = h / 2;
    this.well.add(frame);

    this.rim = new THREE.Mesh(
      new THREE.ExtrudeGeometry(this.rimShape(w, d), { depth: 0.07, bevelEnabled: false }),
      new THREE.MeshBasicMaterial({ color: '#2bbfe0' }),
    );
    this.rim.rotation.x = -QUARTER;
    this.rim.position.y = h;
    this.well.add(this.rim);

    // Bodenpfeil zeigt, wohin die Pfeiltaste nach oben schiebt.
    const arrow = new THREE.Shape();
    arrow.moveTo(0, 0.6);
    for (const [x, y] of [[0.42, 0.05], [0.15, 0.05], [0.15, -0.6], [-0.15, -0.6], [-0.15, 0.05], [-0.42, 0.05]]) arrow.lineTo(x, y);
    this.arrow = new THREE.Group();
    const head = new THREE.Mesh(
      new THREE.ShapeGeometry(arrow),
      new THREE.MeshBasicMaterial({ color: '#ffd21f', side: THREE.DoubleSide }),
    );
    head.rotation.x = -QUARTER;
    head.position.z = Math.max(w, d) / 2 + 0.85;
    this.arrow.add(head);
    this.well.add(this.arrow);
    this.root.add(this.well);
  }

  rimShape(w, d) {
    const t = 0.07;
    const shape = new THREE.Shape();
    const rect = (path, x, y) => {
      path.moveTo(-x, -y);
      path.lineTo(x, -y);
      path.lineTo(x, y);
      path.lineTo(-x, y);
      path.closePath();
    };
    rect(shape, w / 2 + t, d / 2 + t);
    const hole = new THREE.Path();
    rect(hole, w / 2, d / 2);
    shape.holes.push(hole);
    return shape;
  }

  // ---------------------------------------------------------------- Kamera

  resize() {
    const w = this.canvas.clientWidth || innerWidth;
    const h = this.canvas.clientHeight || innerHeight;
    const ratio = Math.min(devicePixelRatio, 2);
    this.size = { w, h };
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.backdrop.material.uniforms.resolution.value.set(w * ratio, h * ratio);
    this.backdrop.material.uniforms.pitch.value = 20 * ratio;
  }

  drag(dx, dy) {
    this.goal.azimuth -= dx * 0.008;
    this.goal.elevation = THREE.MathUtils.clamp(this.goal.elevation + dy * 0.006, 0.1, TOP_ELEVATION);
  }

  wheel(delta) {
    this.zoom = THREE.MathUtils.clamp(this.zoom * Math.exp(delta * 0.001), 0.55, 1.6);
  }

  turn(dir) {
    this.goal.azimuth += dir * QUARTER;
  }

  toggleTop() {
    if (this.goal.elevation > 1.3) this.goal = { ...this.beforeTop ?? HOME };
    else {
      this.beforeTop = { ...this.goal };
      this.goal.elevation = TOP_ELEVATION;
      // In der Draufsicht am Raster ausrichten.
      this.goal.azimuth = this.quadrant * QUARTER;
    }
  }

  resetCamera() {
    const turns = Math.round((this.azimuth - HOME.azimuth) / (4 * QUARTER));
    this.goal = { azimuth: HOME.azimuth + turns * 4 * QUARTER, elevation: HOME.elevation };
    this.beforeTop = undefined;
    this.zoom = 1;
  }

  /** Auf das Raster gerundete Blickrichtungen: rechts und zum Betrachter hin. */
  get directions() {
    const a = this.quadrant * QUARTER;
    const s = Math.round(Math.sin(a));
    const c = Math.round(Math.cos(a));
    return { right: { x: c, z: -s }, toward: { x: s, z: c } };
  }

  /** Kleinste Distanz, bei der der ganze Schacht unabhängig vom Azimut im Bild liegt. */
  fitDistance(usable) {
    const { w, d, h } = this.game;
    const r = Math.hypot(w, d) / 2 + 0.35;
    const tanV = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const tanH = tanV * this.camera.aspect * (1 - this.insets.left / this.size.w);
    const s = Math.sin(this.elevation);
    const c = Math.cos(this.elevation);
    let distance = 0;
    for (let i = 0; i < 16; i++) {
      const px = r * Math.sin(i * Math.PI / 8);
      const pz = r * Math.cos(i * Math.PI / 8);
      for (const py of [-h / 2, h / 2]) {
        const depth = py * s + pz * c;
        const up = Math.abs(py * c - pz * s);
        distance = Math.max(distance, depth + up / (tanV * usable), depth + Math.abs(px) / tanH);
      }
    }
    return distance * 1.04;
  }

  updateCamera(dt) {
    if (this.orbiting) this.goal.azimuth += dt * 0.16;
    const k = approach(11, dt);
    this.azimuth += (this.goal.azimuth - this.azimuth) * k;
    this.elevation += (this.goal.elevation - this.elevation) * k;

    // Hysterese, damit die Steuerung nahe der Diagonale nicht hin und her springt.
    if (Math.abs(this.goal.azimuth - this.quadrant * QUARTER) > QUARTER * 0.58) {
      this.quadrant = Math.round(this.goal.azimuth / QUARTER);
    }

    const { w, h } = this.size;
    const usable = (h - this.insets.top - this.insets.bottom) / h;
    const distance = this.fitDistance(usable) * this.zoom;
    const cy = this.game.h / 2;
    const ce = Math.cos(this.elevation);
    this.camera.position.set(
      Math.sin(this.azimuth) * ce * distance,
      cy + Math.sin(this.elevation) * distance,
      Math.cos(this.azimuth) * ce * distance,
    );
    this.camera.lookAt(0, cy, 0);
    if (this.shake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
    }
    this.shake *= Math.exp(-9 * dt);
    this.camera.setViewOffset(w, h, -this.insets.left / 2, (this.insets.bottom - this.insets.top) / 2, w, h);
  }

  // ---------------------------------------------------------------- Ereignisse

  cellPosition(x, y, z, out = new THREE.Vector3()) {
    return out.set(x - (this.game.w - 1) / 2, y + 0.5, z - (this.game.d - 1) / 2);
  }

  pivotPosition(out) {
    const { pos, pivot } = this.game.piece;
    return this.cellPosition(pos[0] + pivot[0] / 2, pos[1] + pivot[1] / 2, pos[2] + pivot[2] / 2, out);
  }

  onSpawn() {
    const color = COLORS[this.game.piece.type];
    this.activeMaterial.color.set(color);
    this.activeMaterial.emissive.set(color);
    this.activeMaterial.emissiveIntensity = 0.24;
    this.ghostFill.color.set(color);
    this.ghostEdge.color.set(color);
    for (const wall of this.walls) wall.markMaterial.color.set(color);
    this.pivotPosition(this.active.position);
    this.active.position.y += 0.8;
    this.active.quaternion.identity();
    this.active.scale.setScalar(0.4);
  }

  onRotate({ axis, dir }) {
    const inverse = new THREE.Quaternion().setFromAxisAngle(AXES[axis], -dir * QUARTER);
    this.active.quaternion.multiply(inverse);
  }

  onHardDrop({ distance }) {
    if (!reducedMotion) {
      this.shake = Math.min(0.28, 0.05 + distance * 0.02);
      this.dip = Math.min(0.35, 0.08 + distance * 0.025);
    }
    this.trailMaterial.color.set(COLORS[this.game.piece.type]);
    this.trailMaterial.opacity = distance > 0 ? 0.5 : 0;
    this.game.worldCells().forEach(([x, y, z], i) => {
      const mesh = this.trails.children[i];
      this.cellPosition(x, y + distance / 2, z, mesh.position);
      mesh.scale.y = Math.max(0.01, distance);
    });
  }

  onLock({ cells, type }) {
    this.flashes.push({ cells: new Set(cells.map(([x, y, z]) => this.game.index(x, y, z))), t: 1 });
    for (const [x, y, z] of cells) this.burst(this.cellPosition(x, y - 0.4, z), COLORS[type], 3, 1.6);
  }

  onClear({ layers }) {
    this.pulse = 1;
    if (!reducedMotion) this.shake = 0.12 + layers.length * 0.09;
    const { w, d } = this.game;
    const each = Math.min(9, Math.floor(MAX_PARTICLES / (w * d * layers.length)));
    for (const y of layers) {
      for (let z = 0; z < d; z++) {
        for (let x = 0; x < w; x++) {
          const type = this.game.at(x, y, z) - 1;
          this.burst(this.cellPosition(x, y, z), COLORS[type], each, 6);
        }
      }
    }
  }

  onCollapse({ drops }) {
    this.flashes = [];
    drops.forEach((n, y) => { this.layerOffset[y] = n; });
    this.fallSpeed = 0;
  }

  burst(origin, color, count, speed) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
      const angle = Math.random() * Math.PI * 2;
      const out = Math.random() * speed;
      this.particles.push({
        p: origin.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5)),
        v: new THREE.Vector3(Math.cos(angle) * out, (0.2 + Math.random()) * speed * 0.8, Math.sin(angle) * out),
        spin: Math.random() * 8,
        size: 0.06 + Math.random() * 0.12,
        life: 1,
        decay: 0.9 + Math.random() * 0.9,
        color,
      });
    }
  }

  // ---------------------------------------------------------------- Bild

  blockColor(type, y, out) {
    if (this.layerColors) return out.setHSL((0.52 + y * 0.085) % 1, 0.8, 0.55);
    return out.set(COLORS[type]);
  }

  updateLocked(dt) {
    const { game } = this;
    const m = this.tmpMatrix ??= new THREE.Matrix4();
    const p = this.tmpPosition ??= new THREE.Vector3();
    const s = this.tmpScale ??= new THREE.Vector3();
    const q = this.tmpQuaternion ??= new THREE.Quaternion();
    const color = this.tmpColor ??= new THREE.Color();
    q.identity();

    this.fallSpeed = (this.fallSpeed ?? 0) + 60 * dt;
    for (let y = 0; y < game.rows; y++) {
      this.layerOffset[y] = Math.max(0, this.layerOffset[y] - this.fallSpeed * dt);
    }
    for (const f of this.flashes) f.t -= dt * 4;
    this.flashes = this.flashes.filter((f) => f.t > 0);
    if (game.over) this.grey += dt * 16;

    const progress = game.clearing.length ? 1 - game.clearTimer / CLEAR_MS : 0;
    let n = 0;
    for (let y = 0; y < game.rows; y++) {
      const clearing = game.clearing.includes(y);
      for (let z = 0; z < game.d; z++) {
        for (let x = 0; x < game.w; x++) {
          const value = game.at(x, y, z);
          if (!value) continue;
          this.blockColor(value - 1, y, color);
          this.cellPosition(x, y + this.layerOffset[y], z, p);
          let scale = 1;
          if (clearing) {
            scale = Math.max(0.001, 1 - progress ** 2);
            color.lerp(this.white ??= new THREE.Color(1, 1, 1), 0.35).multiplyScalar(1 + 0.35 * (1 - progress));
          } else if (this.flashes.length) {
            const index = game.index(x, y, z);
            for (const f of this.flashes) if (f.cells.has(index)) color.multiplyScalar(1 + 2.2 * f.t);
          }
          if (y < this.grey) color.lerp(GREY, 0.85);
          this.locked.setMatrixAt(n, m.compose(p, q, s.setScalar(scale)));
          this.locked.setColorAt(n, color);
          n++;
        }
      }
    }
    this.locked.count = n;
    this.locked.instanceMatrix.needsUpdate = true;
    this.locked.instanceColor.needsUpdate = true;
  }

  updatePiece(dt) {
    const { game } = this;
    const show = game.active;
    this.active.visible = show;
    this.ghost.visible = show;
    for (const wall of this.walls) {
      const camera = wall.axis === 'x' ? this.camera.position.x : this.camera.position.z;
      wall.facing = (wall.offset - camera) * wall.sign > 0;
      wall.group.visible = wall.facing;
      for (const mark of wall.marks) mark.visible = false;
    }
    if (!show) return;

    const goal = this.pivotPosition(this.tmpGoal ??= new THREE.Vector3());
    this.active.position.lerp(goal, approach(22, dt));
    this.active.quaternion.slerp(this.unit ??= new THREE.Quaternion(), approach(20, dt));
    this.active.scale.lerp(this.one ??= new THREE.Vector3(1, 1, 1), approach(18, dt));
    const { cells, pivot } = game.piece;
    cells.forEach((c, i) => {
      this.active.children[i].position.set(c[0] - pivot[0] / 2, c[1] - pivot[1] / 2, c[2] - pivot[2] / 2);
    });
    // Kurz vor dem Einrasten pulsieren.
    this.activeMaterial.emissiveIntensity = 0.24 + (game.lockTimer > 0 ? 0.3 + 0.3 * Math.sin(this.time * 22) : 0);

    const drop = game.dropDistance();
    this.ghost.visible = drop > 0;
    game.worldCells(-drop).forEach(([x, y, z], i) => this.cellPosition(x, y, z, this.ghost.children[i].position));

    const world = game.worldCells();
    for (const wall of this.walls) {
      if (!wall.facing) continue;
      const seen = new Set();
      world.forEach(([x, y, z], i) => {
        const along = wall.axis === 'x' ? z : x;
        const id = along * 100 + y;
        if (seen.has(id)) return;
        seen.add(id);
        const mark = wall.marks[i];
        mark.visible = true;
        this.cellPosition(x, y, z, mark.position);
        mark.position[wall.axis] = wall.offset - wall.sign * 0.015;
      });
    }
  }

  updateParticles(dt) {
    const m = this.tmpMatrix;
    const q = this.tmpQuaternion;
    const s = this.tmpScale;
    const euler = this.tmpEuler ??= new THREE.Euler();
    this.particles = this.particles.filter((it) => (it.life -= it.decay * dt) > 0);
    this.particles.forEach((it, i) => {
      it.v.y -= 14 * dt;
      it.p.addScaledVector(it.v, dt);
      const a = it.spin * it.life * 3;
      q.setFromEuler(euler.set(a, a * 0.7, 0));
      this.particleMesh.setMatrixAt(i, m.compose(it.p, q, s.setScalar(it.size * it.life)));
      this.particleMesh.setColorAt(i, this.tmpColor.set(it.color).multiplyScalar(1.5));
    });
    this.particleMesh.count = this.particles.length;
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.particleMesh.instanceColor.needsUpdate = true;
  }

  render(dt) {
    this.time += dt;
    this.updateCamera(dt);
    this.updateLocked(dt);
    this.updatePiece(dt);
    this.updateParticles(dt);

    this.trailMaterial.opacity = Math.max(0, this.trailMaterial.opacity - dt * 2.2);
    this.trails.visible = this.trailMaterial.opacity > 0;
    this.dip *= Math.exp(-10 * dt);
    this.root.position.y = -this.dip;
    this.arrow.rotation.y = this.quadrant * QUARTER;
    this.arrow.visible = !this.orbiting;

    const height = this.game.stackHeight() / this.game.h;
    const danger = THREE.MathUtils.smoothstep(height, 0.6, 0.9);
    this.danger += (danger - this.danger) * approach(3, dt);
    this.rim.material.color.set('#2bbfe0').lerp(this.red ??= new THREE.Color('#ff2b3d'), this.danger);
    this.rim.material.color.multiplyScalar(1.2 + this.danger * (1 + Math.sin(this.time * 6)) * 0.8);
    this.pulse = Math.max(0, this.pulse - dt * 1.1);
    const u = this.backdrop.material.uniforms;
    u.time.value = this.time;
    u.pulse.value = this.pulse;
    u.danger.value = this.danger;

    this.composer.render(dt);
  }
}
