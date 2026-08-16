// =============================================================
//  PUPPET LAB — main.js
//  Редослед на работа:
//  1. Шејдери  (GLSL програми кои се извршуваат на GPU)
//  2. Коски    (хиерархија + матрици)
//  3. Mesh     (геометрија на човечка фигура)
//  4. Skinning (врзување на темиња за коски)
//  5. Анимација (keyframe loop)
//  6. Picking  (raycasting — кликаш на коска за да ја избереш)
//  7. Drag     (влечење на глувче → ротација на коска)
//  8. glTF/GLB import + auto-skinning (upload на сопствен модел)
//  9. Рендер   (draw call секој фрејм)
// =============================================================

const { mat4, mat3, quat, vec3, vec4 } = glMatrix;

// ─────────────────────────────────────────────
// 1. ШЕЈДЕРИ
// ─────────────────────────────────────────────

// Главен vertex shader — skinning + осветлување
const VS = `#version 300 es
precision highp float;

in vec3 a_position;
in vec3 a_normal;
in vec4 a_boneIdx;
in vec4 a_boneWt;

uniform mat4 u_projection;
uniform mat4 u_view;
uniform mat4 u_boneMatrices[20];

out vec3 v_normal;
out vec3 v_worldPos;

void main() {
  mat4 skinMatrix =
    a_boneWt.x * u_boneMatrices[int(a_boneIdx.x)] +
    a_boneWt.y * u_boneMatrices[int(a_boneIdx.y)] +
    a_boneWt.z * u_boneMatrices[int(a_boneIdx.z)] +
    a_boneWt.w * u_boneMatrices[int(a_boneIdx.w)];

  vec4 skinnedPos = skinMatrix * vec4(a_position, 1.0);
  v_worldPos = skinnedPos.xyz;
  v_normal   = normalize(mat3(skinMatrix) * a_normal);
  gl_Position = u_projection * u_view * skinnedPos;
}`;

// Главен fragment shader — Lambertово осветлување + highlight на избрана коска
const FS = `#version 300 es
precision highp float;

in vec3 v_normal;
in vec3 v_worldPos;

uniform vec3 u_lightDir;
uniform vec3 u_color;
uniform vec3 u_highlightColor;  // боја за означена коска
uniform float u_highlight;      // 0.0 = нормално, 1.0 = означено

out vec4 fragColor;

void main() {
  float diff  = max(dot(normalize(v_normal), normalize(u_lightDir)), 0.0);
  float light = 0.15 + 0.85 * diff;
  vec3  col   = mix(u_color, u_highlightColor, u_highlight);
  fragColor   = vec4(col * light, 1.0);
}`;

// Picking shader — рендерира секоја коска во различна боја (за детекција на клик)
// Бојата е енкодирана ID: R=boneIndex, G=0, B=0
const VS_PICK = `#version 300 es
precision highp float;

in vec3 a_position;
in vec4 a_boneIdx;
in vec4 a_boneWt;

uniform mat4 u_projection;
uniform mat4 u_view;
uniform mat4 u_boneMatrices[20];

flat out int v_boneId;   // flat = без интерполација (важно за ID)

void main() {
  mat4 skinMatrix =
    a_boneWt.x * u_boneMatrices[int(a_boneIdx.x)] +
    a_boneWt.y * u_boneMatrices[int(a_boneIdx.y)] +
    a_boneWt.z * u_boneMatrices[int(a_boneIdx.z)] +
    a_boneWt.w * u_boneMatrices[int(a_boneIdx.w)];

  // Примарна коска = онаа со најголема тежина (x компонента)
  v_boneId = int(a_boneIdx.x);
  gl_Position = u_projection * u_view * skinMatrix * vec4(a_position, 1.0);
}`;

const FS_PICK = `#version 300 es
precision highp float;

flat in int v_boneId;
out vec4 fragColor;

void main() {
  // Енкодирај го bone ID во боја: ID → (R/255, 0, 0, 1)
  // +1 за да не биде 0 (фон е чисто црно = ID 255 = "ништо")
  float r = float(v_boneId + 1) / 255.0;
  fragColor = vec4(r, 0.0, 0.0, 1.0);
}`;

// ─────────────────────────────────────────────
// 2. ПОМОШНИ ФУНКЦИИ
// ─────────────────────────────────────────────
function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
    throw new Error('Shader грешка: ' + gl.getShaderInfoLog(sh));
  return sh;
}

function createProgram(gl, vsSrc, fsSrc) {
  const prog = gl.createProgram();
  gl.attachShader(prog, compileShader(gl, gl.VERTEX_SHADER,   vsSrc));
  gl.attachShader(prog, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
    throw new Error('Program грешка: ' + gl.getProgramInfoLog(prog));
  return prog;
}

// ─────────────────────────────────────────────
// 3. КОСКЕНА ХИЕРАРХИЈА
// ─────────────────────────────────────────────
const BONES = [
  { name: 'root',        parent: -1, localPos: [0, 0, 0]        }, // 0
  { name: 'hips',        parent:  0, localPos: [0, 0.95, 0]     }, // 1
  { name: 'spine',       parent:  1, localPos: [0, 0.15, 0]     }, // 2
  { name: 'chest',       parent:  2, localPos: [0, 0.20, 0]     }, // 3
  { name: 'neck',        parent:  3, localPos: [0, 0.22, 0]     }, // 4
  { name: 'head',        parent:  4, localPos: [0, 0.12, 0]     }, // 5

  { name: 'l_shoulder',  parent:  3, localPos: [-0.18, 0.18, 0] }, // 6
  { name: 'l_upper_arm', parent:  6, localPos: [-0.08, 0,    0] }, // 7
  { name: 'l_forearm',   parent:  7, localPos: [-0.25, 0,    0] }, // 8
  { name: 'l_hand',      parent:  8, localPos: [-0.22, 0,    0] }, // 9

  { name: 'r_shoulder',  parent:  3, localPos: [ 0.18, 0.18, 0] }, // 10
  { name: 'r_upper_arm', parent: 10, localPos: [ 0.08, 0,    0] }, // 11
  { name: 'r_forearm',   parent: 11, localPos: [ 0.25, 0,    0] }, // 12
  { name: 'r_hand',      parent: 12, localPos: [ 0.22, 0,    0] }, // 13

  { name: 'l_thigh',     parent:  1, localPos: [-0.10, -0.05, 0] }, // 14
  { name: 'l_shin',      parent: 14, localPos: [ 0,    -0.45, 0] }, // 15
  { name: 'l_foot',      parent: 15, localPos: [ 0,    -0.42, 0] }, // 16

  { name: 'r_thigh',     parent:  1, localPos: [ 0.10, -0.05, 0] }, // 17
  { name: 'r_shin',      parent: 17, localPos: [ 0,    -0.45, 0] }, // 18
  { name: 'r_foot',      parent: 18, localPos: [ 0,    -0.42, 0] }, // 19
];

BONES.forEach(b => {
  b.localRot   = quat.create();
  b.children   = [];
  b.localMat   = mat4.create();
  b.worldMat   = mat4.create();
  b.invBindMat = mat4.create();
  b.finalMat   = mat4.create();
  // Рачна ротација додадена од drag (одделена за да не се меша со анимација)
  b.manualRot  = quat.create();
});

BONES.forEach((b, i) => {
  if (b.parent !== -1) BONES[b.parent].children.push(i);
});

function computeBindPose() {
  function visit(idx, parentWorld) {
    const b = BONES[idx];
    mat4.fromRotationTranslation(b.localMat, b.localRot, b.localPos);
    mat4.multiply(b.worldMat, parentWorld, b.localMat);
    mat4.invert(b.invBindMat, b.worldMat);
    b.children.forEach(c => visit(c, b.worldMat));
  }
  visit(0, mat4.create());
}

function updateBoneMatrices() {
  function visit(idx, parentWorld) {
    const b = BONES[idx];

    // Комбинирај анимациска + рачна ротација: manual × anim
    const combined = quat.multiply(quat.create(), b.manualRot, b.localRot);
    quat.normalize(combined, combined);

    mat4.fromRotationTranslation(b.localMat, combined, b.localPos);
    mat4.multiply(b.worldMat, parentWorld, b.localMat);
    mat4.multiply(b.finalMat, b.worldMat, b.invBindMat);
    b.children.forEach(c => visit(c, b.worldMat));
  }
  visit(0, mat4.create());
}

// ─────────────────────────────────────────────
// 4. ГЕНЕРИРАЊЕ MESH (вграден placeholder човечки модел)
// ─────────────────────────────────────────────
function buildCylinder(boneA, boneB, radius, segments) {
  const posA = [BONES[boneA].worldMat[12], BONES[boneA].worldMat[13], BONES[boneA].worldMat[14]];
  const posB = [BONES[boneB].worldMat[12], BONES[boneB].worldMat[13], BONES[boneB].worldMat[14]];

  const positions = [], normals = [], boneIdx = [], boneWt = [], indices = [];

  const axis = vec3.normalize(vec3.create(), vec3.sub(vec3.create(), posB, posA));
  let perp = vec3.fromValues(1, 0, 0);
  if (Math.abs(vec3.dot(perp, axis)) > 0.9) perp = vec3.fromValues(0, 1, 0);
  const binorm  = vec3.normalize(vec3.create(), vec3.cross(vec3.create(), axis, perp));
  const tangent = vec3.normalize(vec3.create(), vec3.cross(vec3.create(), binorm, axis));

  for (let ring = 0; ring <= 1; ring++) {
    const bIdx   = ring === 0 ? boneA : boneB;
    const center = vec3.lerp(vec3.create(), posA, posB, ring);
    for (let s = 0; s <= segments; s++) {
      const angle  = (s / segments) * Math.PI * 2;
      const normal = vec3.normalize(vec3.create(),
        vec3.scaleAndAdd(vec3.create(), vec3.scale(vec3.create(), tangent, Math.cos(angle)), binorm, Math.sin(angle)));
      positions.push(...vec3.scaleAndAdd(vec3.create(), center, normal, radius));
      normals.push(...normal);
      boneIdx.push(bIdx, 0, 0, 0);
      boneWt.push(1, 0, 0, 0);
    }
  }

  const stride = segments + 1;
  for (let s = 0; s < segments; s++) {
    const a = s, b = s + 1, c = s + stride, d = s + stride + 1;
    indices.push(a, c, b, b, c, d);
  }
  return { positions, normals, boneIdx, boneWt, indices };
}

function buildSphere(centerBone, radius, rings, segs) {
  const cx = BONES[centerBone].worldMat[12];
  const cy = BONES[centerBone].worldMat[13];
  const cz = BONES[centerBone].worldMat[14];
  const positions = [], normals = [], boneIdx = [], boneWt = [], indices = [];

  for (let r = 0; r <= rings; r++) {
    const phi = (r / rings) * Math.PI;
    for (let s = 0; s <= segs; s++) {
      const theta = (s / segs) * Math.PI * 2;
      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.cos(phi);
      const nz = Math.sin(phi) * Math.sin(theta);
      positions.push(cx + nx * radius, cy + ny * radius, cz + nz * radius);
      normals.push(nx, ny, nz);
      boneIdx.push(centerBone, 0, 0, 0);
      boneWt.push(1, 0, 0, 0);
    }
  }

  const stride = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * stride + s, b = a + 1, c = (r + 1) * stride + s, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  return { positions, normals, boneIdx, boneWt, indices };
}

function mergeMeshes(parts) {
  const positions = [], normals = [], boneIdx = [], boneWt = [], indices = [];
  let offset = 0;
  parts.forEach(p => {
    positions.push(...p.positions);
    normals.push(...p.normals);
    boneIdx.push(...p.boneIdx);
    boneWt.push(...p.boneWt);
    p.indices.forEach(i => indices.push(i + offset));
    offset += p.positions.length / 3;
  });
  return { positions, normals, boneIdx, boneWt, indices };
}

function buildHumanMesh() {
  const SEG = 10, R = 14;
  return mergeMeshes([
    buildCylinder(1,  3,  0.13,  SEG),
    buildCylinder(3,  4,  0.07,  SEG),
    buildSphere(5,    0.12, R,   SEG),
    buildCylinder(7,  8,  0.045, SEG),
    buildCylinder(8,  9,  0.035, SEG),
    buildSphere(9,    0.04, 8,   SEG),
    buildCylinder(11, 12, 0.045, SEG),
    buildCylinder(12, 13, 0.035, SEG),
    buildSphere(13,   0.04, 8,   SEG),
    buildCylinder(14, 15, 0.07,  SEG),
    buildCylinder(15, 16, 0.055, SEG),
    buildSphere(16,   0.055, 8,  SEG),
    buildCylinder(17, 18, 0.07,  SEG),
    buildCylinder(18, 19, 0.055, SEG),
    buildSphere(19,   0.055, 8,  SEG),
    buildSphere(6,    0.055, 8, 8),
    buildSphere(10,   0.055, 8, 8),
    buildSphere(8,    0.04,  6, 6),
    buildSphere(12,   0.04,  6, 6),
    buildSphere(14,   0.065, 8, 8),
    buildSphere(15,   0.05,  8, 8),
    buildSphere(17,   0.065, 8, 8),
    buildSphere(18,   0.05,  8, 8),
  ]);
}

// ─────────────────────────────────────────────
// 5. АНИМАЦИЈА
// ─────────────────────────────────────────────
function deg2rad(d) { return d * Math.PI / 180; }

function eulerQuat(ex, ey, ez) {
  const q = quat.create();
  quat.rotateX(q, q, deg2rad(ex));
  quat.rotateY(q, q, deg2rad(ey));
  quat.rotateZ(q, q, deg2rad(ez));
  return q;
}

const ANIMATIONS = {
  idle: {
    fps: 1,
    frames: [
      { 2: [2, 0, 0], 7: [0, 0, 10], 11: [0, 0, -10] },
      { 2: [4, 0, 0], 7: [0, 0, 12], 11: [0, 0, -12] }
    ]
  },
  walk: {
    fps: 3,
    frames: [
      { 14:[30,0,0], 15:[-20,0,0], 17:[-30,0,0], 7:[0,0,-30], 11:[0,0,30],  8:[0,0,-20], 12:[0,0,20],  2:[5,3,0]  },
      { 14:[0,0,0],  15:[0,0,0],   17:[0,0,0],   7:[0,0,0],   11:[0,0,0],   8:[0,0,0],   12:[0,0,0],   2:[0,0,0]  },
      { 14:[-30,0,0],15:[20,0,0],  17:[30,0,0],  7:[0,0,30],  11:[0,0,-30], 8:[0,0,20],  12:[0,0,-20], 2:[5,-3,0] },
      { 14:[0,0,0],  15:[0,0,0],   17:[0,0,0],   7:[0,0,0],   11:[0,0,0],   8:[0,0,0],   12:[0,0,0],   2:[0,0,0]  }
    ]
  },
  // Поза за pose-mode — без анимација, само рачна контрола
  pose: {
    fps: 1,
    frames: [ {} ]
  }
};

let currentAnim = 'idle';
let animTime    = 0;
let poseMode    = false;   // кога е вклучено, анимацијата е замрзната

function applyAnimation(anim, t) {
  const { frames, fps } = anim;
  const totalDur = frames.length / fps;
  const loopT    = t % totalDur;
  const frameF   = loopT * fps;
  const frameIdx = Math.floor(frameF) % frames.length;
  const nextIdx  = (frameIdx + 1) % frames.length;
  const alpha    = frameF - Math.floor(frameF);
  const frameA   = frames[frameIdx];
  const frameB   = frames[nextIdx];

  BONES.forEach(b => quat.identity(b.localRot));

  const allBones = new Set([...Object.keys(frameA), ...Object.keys(frameB)]);
  allBones.forEach(idxStr => {
    const idx = Number(idxStr);
    const rA  = frameA[idx] ? eulerQuat(...frameA[idx]) : quat.create();
    const rB  = frameB[idx] ? eulerQuat(...frameB[idx]) : quat.create();
    quat.slerp(BONES[idx].localRot, rA, rB, alpha);
  });
}

// ─────────────────────────────────────────────
// 6. PICKING — детекција која коска е кликната
// ─────────────────────────────────────────────
// Начин на работа:
//   а) Рендерирај ја сцената во offscreen framebuffer
//      каде секоја коска има уникатна боја (R = boneID+1)
//   б) При клик, прочитај ја бојата на пикселот под курсорот
//   в) Декодирај ја бојата → bone ID

function setupPickFramebuffer(gl, w, h) {
  // Texture во која ќе рендерираме
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);

  // Renderbuffer за depth (потребен за depth test)
  const rbo = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, rbo);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);

  // Framebuffer — прикачи texture + depth
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbo);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return fbo;
}

// Прочитај го bone ID под пикселот (mx, my) во canvas координати
function pickBoneAt(gl, pickFbo, pickProg, vao, mesh, uniforms, proj, view, boneData, mx, my) {
  const w = gl.canvas.width;
  const h = gl.canvas.height;

  // Рендерирај во offscreen FBO
  gl.bindFramebuffer(gl.FRAMEBUFFER, pickFbo);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 1);   // фон = ID 255 = "ништо"
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);

  gl.useProgram(pickProg);
  // ВАЖНО: имињата мора да се совпаѓаат со клучевите во `pick` објектот
  // (uProj/uView/uBones), а не со скратени имиња (proj/view/bones).
  gl.uniformMatrix4fv(uniforms.uProj,  false, proj);
  gl.uniformMatrix4fv(uniforms.uView,  false, view);
  gl.uniformMatrix4fv(uniforms.uBones, false, boneData);

  gl.bindVertexArray(vao);
  gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(null);

  // Прочитај пиксел — WebGL Y е обратен (0 = долу)
  const pixel = new Uint8Array(4);
  gl.readPixels(mx, h - my, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // Декодирај: R = boneID+1, 0 = ништо кликнато
  const id = pixel[0] - 1;
  return (id >= 0 && id < BONES.length) ? id : -1;
}

// ─────────────────────────────────────────────
// 7. DRAG — влечење на глувче → ротација
// ─────────────────────────────────────────────
let dragBone      = -1;   // индекс на коската која моментално се влечи (-1 кога не се влече)
let lastPickedBone = -1;  // последно избраната коска — се памети и по mouseup, за dblclick reset
let lastMouseX = 0;
let lastMouseY = 0;
const DRAG_SENSITIVITY = 0.008;  // радијани по пиксел

function onMouseDown(e, gl, pickFbo, pickProg, vao, mesh, pickUniforms, proj, view, boneData) {
  const rect = gl.canvas.getBoundingClientRect();
  const mx   = Math.round((e.clientX - rect.left) * (gl.canvas.width  / rect.width));
  const my   = Math.round((e.clientY - rect.top)  * (gl.canvas.height / rect.height));

  const id = pickBoneAt(gl, pickFbo, pickProg, vao, mesh, pickUniforms, proj, view, boneData, mx, my);

  if (id !== -1) {
    dragBone      = id;
    lastPickedBone = id;
    lastMouseX    = e.clientX;
    lastMouseY    = e.clientY;
    poseMode      = true;   // замрзни ја анимацијата при рачна контрола

    // Означи ја избраната коска во sidebar
    document.querySelectorAll('.bone-list li').forEach((li, i) => {
      li.classList.toggle('selected', i === id);
    });

    // Покажи го името во tooltip
    const tip = document.getElementById('bone-tip');
    if (tip) tip.textContent = BONES[id].name;

    e.preventDefault();
  }
}

function onMouseMove(e) {
  if (dragBone === -1) return;

  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;

  const bone = BONES[dragBone];

  // Примени инкрементална ротација врз manualRot на коската
  const rotY = quat.setAxisAngle(quat.create(), [0, 1, 0], dx * DRAG_SENSITIVITY);
  const rotX = quat.setAxisAngle(quat.create(), [1, 0, 0], dy * DRAG_SENSITIVITY);

  const delta = quat.multiply(quat.create(), rotY, rotX);
  quat.multiply(bone.manualRot, delta, bone.manualRot);
  quat.normalize(bone.manualRot, bone.manualRot);
}

function onMouseUp() {
  dragBone = -1;
}

// ─────────────────────────────────────────────
// 8. glTF / GLB IMPORT + AUTO-SKINNING
// ─────────────────────────────────────────────
// Цел: корисникот upload-ира сопствен .gltf/.glb модел. Ние ја вадиме
// само геометријата (позиции + нормали, триаголници) од сите meshes
// во датотеката, ја центрираме/скалираме во истиот простор каде што
// живее скелетот од 20 коски, и потоа автоматски ја "скинираме" —
// секое теме добива тежини кон 1-2 најблиски коски (по растојание
// точка→отсечка во bind pose), без потреба моделот да носи свој rig.
//
// Се игнорираат: материјали, текстури, animations, sopствен skeleton
// (ако постои) — намерно, бидејќи барањето е да се користат ИСТИТЕ
// 20 коски и истиот pose/walk/idle систем за секој upload-нат модел.

const GLTF_COMPONENT_SIZES = {
  5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4, // BYTE..FLOAT
};
const GLTF_TYPE_COUNTS = {
  SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16,
};

// Парсира .glb (бинарен) во { json, binChunk }
function parseGLB(arrayBuffer) {
  const dv = new DataView(arrayBuffer);
  const magic = dv.getUint32(0, true);
  if (magic !== 0x46546c67) throw new Error('Не е валиден .glb фајл (погрешен magic).');

  let offset = 12; // header: magic(4) + version(4) + length(4)
  let json = null, bin = null;

  while (offset < dv.byteLength) {
    const chunkLen  = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    const chunkData = arrayBuffer.slice(offset + 8, offset + 8 + chunkLen);
    if (chunkType === 0x4e4f534a) { // 'JSON'
      json = JSON.parse(new TextDecoder('utf-8').decode(chunkData));
    } else if (chunkType === 0x004e4942) { // 'BIN\0'
      bin = chunkData;
    }
    offset += 8 + chunkLen + (chunkLen % 4 ? 4 - (chunkLen % 4) : 0);
  }
  if (!json) throw new Error('.glb нема JSON chunk.');
  return { json, bin };
}

// Декодира data: URI или враќа null (надворешни .bin фајлови не се поддржани без upload на цела папка)
function decodeDataUri(uri) {
  if (!uri || !uri.startsWith('data:')) return null;
  const comma = uri.indexOf(',');
  const meta  = uri.slice(5, comma);
  const data  = uri.slice(comma + 1);
  if (meta.includes('base64')) {
    const bin = atob(data);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return buf.buffer;
  }
  return new TextEncoder().encode(decodeURIComponent(data)).buffer;
}

// Прочитај accessor → плосната JS низа на броеви
function readAccessor(json, buffers, accessorIdx) {
  const acc        = json.accessors[accessorIdx];
  const bufferView = json.bufferViews[acc.bufferView];
  const buffer     = buffers[bufferView.buffer];

  const compSize  = GLTF_COMPONENT_SIZES[acc.componentType];
  const numComps  = GLTF_TYPE_COUNTS[acc.type];
  const byteStride = bufferView.byteStride || (compSize * numComps);

  const base = (bufferView.byteOffset || 0) + (acc.byteOffset || 0);
  const out  = new Float32Array(acc.count * numComps);

  for (let i = 0; i < acc.count; i++) {
    const elOffset = base + i * byteStride;
    for (let c = 0; c < numComps; c++) {
      const byteOff = elOffset + c * compSize;
      let val;
      switch (acc.componentType) {
        case 5126: val = buffer.getFloat32(byteOff, true); break;          // FLOAT
        case 5125: val = buffer.getUint32(byteOff, true);  break;          // UINT
        case 5123: val = buffer.getUint16(byteOff, true);  break;          // USHORT
        case 5122: val = buffer.getInt16(byteOff, true);   break;          // SHORT
        case 5121: val = buffer.getUint8(byteOff);          break;         // UBYTE
        case 5120: val = buffer.getInt8(byteOff);            break;        // BYTE
        default: val = 0;
      }
      out[i * numComps + c] = val;
    }
  }
  return out;
}

// Главна функција: glTF JSON + бинарни буфери → { positions, normals, indices } (geometry-only, во локален простор)
function extractGeometryFromGLTF(json, binBuffers) {
  const bufferViews = json.bufferViews || [];
  const dataViews = binBuffers.map(b => new DataView(b));

  let allPos = [], allNorm = [], allIdx = [];
  let vertOffset = 0;

  function visitNode(nodeIdx, parentMat) {
    const node = json.nodes[nodeIdx];
    let local = mat4.create();
    if (node.matrix) {
      mat4.copy(local, node.matrix);
    } else {
      const t = node.translation || [0, 0, 0];
      const r = node.rotation    || [0, 0, 0, 1];
      const s = node.scale       || [1, 1, 1];
      mat4.fromRotationTranslationScale(local, r, t, s);
    }
    const world = mat4.multiply(mat4.create(), parentMat, local);

    if (node.mesh !== undefined) {
      const meshDef = json.meshes[node.mesh];
      meshDef.primitives.forEach(prim => {
        if (prim.attributes.POSITION === undefined) return;
        const pos = readAccessor(json, dataViews, prim.attributes.POSITION);
        let norm = prim.attributes.NORMAL !== undefined
          ? readAccessor(json, dataViews, prim.attributes.NORMAL)
          : null;
        const vertCount = pos.length / 3;

        const normalMat = mat3FromMat4Normal(world);

        for (let i = 0; i < vertCount; i++) {
          const p = vec3.fromValues(pos[i*3], pos[i*3+1], pos[i*3+2]);
          vec3.transformMat4(p, p, world);
          allPos.push(p[0], p[1], p[2]);

          if (norm) {
            const n = vec3.fromValues(norm[i*3], norm[i*3+1], norm[i*3+2]);
            vec3.transformMat3(n, n, normalMat);
            vec3.normalize(n, n);
            allNorm.push(n[0], n[1], n[2]);
          }
        }

        if (prim.indices !== undefined) {
          const idx = readAccessor(json, dataViews, prim.indices);
          for (let i = 0; i < idx.length; i++) allIdx.push(idx[i] + vertOffset);
        } else {
          for (let i = 0; i < vertCount; i++) allIdx.push(i + vertOffset);
        }

        if (!norm) {
          // Нема нормали во фајлот → пресметај флет нормали по триаголник
          const startVtx = vertOffset;
          const flat = new Float32Array(vertCount * 3);
          const triStart = allIdx.length - (prim.indices !== undefined
            ? readAccessor(json, dataViews, prim.indices).length
            : vertCount);
          for (let t = triStart; t < allIdx.length; t += 3) {
            const ia = allIdx[t] - startVtx, ib = allIdx[t+1] - startVtx, ic = allIdx[t+2] - startVtx;
            const a = vec3.fromValues(allPos[(ia+startVtx)*3], allPos[(ia+startVtx)*3+1], allPos[(ia+startVtx)*3+2]);
            const b = vec3.fromValues(allPos[(ib+startVtx)*3], allPos[(ib+startVtx)*3+1], allPos[(ib+startVtx)*3+2]);
            const c = vec3.fromValues(allPos[(ic+startVtx)*3], allPos[(ic+startVtx)*3+1], allPos[(ic+startVtx)*3+2]);
            const fn = vec3.normalize(vec3.create(), vec3.cross(vec3.create(),
              vec3.sub(vec3.create(), b, a), vec3.sub(vec3.create(), c, a)));
            [ia, ib, ic].forEach(vi => {
              flat[vi*3]   += fn[0]; flat[vi*3+1] += fn[1]; flat[vi*3+2] += fn[2];
            });
          }
          for (let i = 0; i < vertCount; i++) {
            const n = vec3.normalize(vec3.create(), vec3.fromValues(flat[i*3], flat[i*3+1], flat[i*3+2]));
            allNorm.push(n[0], n[1], n[2]);
          }
        }

        vertOffset += vertCount;
      });
    }

    (node.children || []).forEach(c => visitNode(c, world));
  }

  const scene = json.scenes[json.scene || 0];
  scene.nodes.forEach(n => visitNode(n, mat4.create()));

  return { positions: allPos, normals: allNorm, indices: allIdx };
}

// 3x3 нормал-матрица (inverse-transpose) од 4x4
function mat3FromMat4Normal(m4) {
  const m3 = mat3.create();
  mat3.fromMat4(m3, m4);
  mat3.invert(m3, m3);
  mat3.transpose(m3, m3);
  return m3;
}

// Растојание од точка `p` до отсечка [a,b]; враќа { dist, t } каде t∈[0,1] е позицијата по отсечката
function pointSegmentDistance(p, a, b) {
  const ab = vec3.sub(vec3.create(), b, a);
  const len2 = vec3.squaredLength(ab);
  if (len2 < 1e-10) return { dist: vec3.distance(p, a), t: 0 };
  const ap = vec3.sub(vec3.create(), p, a);
  let t = vec3.dot(ap, ab) / len2;
  t = Math.max(0, Math.min(1, t));
  const closest = vec3.scaleAndAdd(vec3.create(), a, ab, t);
  return { dist: vec3.distance(p, closest), t };
}

// Нормализира upload-натиот mesh (центрирање + скалирање) во просторот на скелетот,
// потоа доделува bone weights по близина до коскените отсечки во bind pose.
function normalizeAndAutoSkin(geometry) {
  const { positions, normals, indices } = geometry;
  const vertCount = positions.length / 3;
  if (vertCount === 0) throw new Error('Моделот нема геометрија (0 темиња).');

  // 1) Bounding box на upload-натата геометрија
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertCount; i++) {
    for (let c = 0; c < 3; c++) {
      const v = positions[i*3 + c];
      if (v < min[c]) min[c] = v;
      if (v > max[c]) max[c] = v;
    }
  }
  const center = [(min[0]+max[0])/2, (min[1]+max[1])/2, (min[2]+max[2])/2];
  const size   = [max[0]-min[0], max[1]-min[1], max[2]-min[2]];
  const height = Math.max(size[1], 1e-5);

  // Скелетот (bind pose) е висок приближно од root(y=0) до head-врв (~1.85)
  const SKELETON_HEIGHT = 1.85;
  const scale = SKELETON_HEIGHT / height;

  // 2) Применти transform: центрирај по X/Z, постави основа (min.y) на y=0, скалирај
  const outPos = new Float32Array(vertCount * 3);
  for (let i = 0; i < vertCount; i++) {
    outPos[i*3]   = (positions[i*3]   - center[0]) * scale;
    outPos[i*3+1] = (positions[i*3+1] - min[1])     * scale;
    outPos[i*3+2] = (positions[i*3+2] - center[2]) * scale;
  }

  // 3) Отсечки на коските во bind pose (worldMat од BONES, веќе computeBindPose())
  const segments = BONES.map((b, i) => {
    if (b.parent === -1) return null;
    const p = BONES[b.parent];
    return {
      a: vec3.fromValues(p.worldMat[12], p.worldMat[13], p.worldMat[14]),
      b: vec3.fromValues(b.worldMat[12], b.worldMat[13], b.worldMat[14]),
      boneIdx: i,
    };
  }).filter(Boolean);

  // 4) За секое теме, најди ги 2 најблиски коскени отсечки → тежини по инверзна дистанца
  const boneIdxAttr = new Float32Array(vertCount * 4);
  const boneWtAttr  = new Float32Array(vertCount * 4);

  for (let i = 0; i < vertCount; i++) {
    const p = vec3.fromValues(outPos[i*3], outPos[i*3+1], outPos[i*3+2]);

    let best1 = { dist: Infinity, boneIdx: 1 };
    let best2 = { dist: Infinity, boneIdx: 1 };

    for (const seg of segments) {
      const { dist } = pointSegmentDistance(p, seg.a, seg.b);
      if (dist < best1.dist) {
        best2 = best1;
        best1 = { dist, boneIdx: seg.boneIdx };
      } else if (dist < best2.dist) {
        best2 = { dist, boneIdx: seg.boneIdx };
      }
    }

    // Инверзна дистанца (со мал epsilon да не дели со нула) → нормализирани тежини
    const eps = 1e-4;
    const w1 = 1 / (best1.dist + eps);
    const w2 = 1 / (best2.dist + eps);
    const sum = w1 + w2;

    boneIdxAttr[i*4]   = best1.boneIdx;
    boneIdxAttr[i*4+1] = best2.boneIdx;
    boneIdxAttr[i*4+2] = 0;
    boneIdxAttr[i*4+3] = 0;

    boneWtAttr[i*4]   = w1 / sum;
    boneWtAttr[i*4+1] = w2 / sum;
    boneWtAttr[i*4+2] = 0;
    boneWtAttr[i*4+3] = 0;
  }

  return {
    positions: Array.from(outPos),
    normals:   normals.length === outPos.length ? normals : recomputeFlatNormals(outPos, indices),
    boneIdx:   Array.from(boneIdxAttr),
    boneWt:    Array.from(boneWtAttr),
    indices:   indices,
  };
}

function recomputeFlatNormals(positions, indices) {
  const vertCount = positions.length / 3;
  const acc = new Float32Array(vertCount * 3);
  for (let t = 0; t < indices.length; t += 3) {
    const ia = indices[t], ib = indices[t+1], ic = indices[t+2];
    const a = vec3.fromValues(positions[ia*3], positions[ia*3+1], positions[ia*3+2]);
    const b = vec3.fromValues(positions[ib*3], positions[ib*3+1], positions[ib*3+2]);
    const c = vec3.fromValues(positions[ic*3], positions[ic*3+1], positions[ic*3+2]);
    const fn = vec3.normalize(vec3.create(), vec3.cross(vec3.create(),
      vec3.sub(vec3.create(), b, a), vec3.sub(vec3.create(), c, a)));
    [ia, ib, ic].forEach(vi => { acc[vi*3]+=fn[0]; acc[vi*3+1]+=fn[1]; acc[vi*3+2]+=fn[2]; });
  }
  const out = new Float32Array(vertCount * 3);
  for (let i = 0; i < vertCount; i++) {
    const n = vec3.normalize(vec3.create(), vec3.fromValues(acc[i*3], acc[i*3+1], acc[i*3+2]));
    out[i*3]=n[0]; out[i*3+1]=n[1]; out[i*3+2]=n[2];
  }
  return Array.from(out);
}

// Прочита .gltf (JSON, со надворешни/data-uri буфери) или .glb (бинарен) фајл → skinned mesh
async function loadModelFile(file) {
  const isGLB = file.name.toLowerCase().endsWith('.glb');
  let json, binBuffers = [];

  if (isGLB) {
    const arrayBuffer = await file.arrayBuffer();
    const { json: j, bin } = parseGLB(arrayBuffer);
    json = j;
    binBuffers = (json.buffers || []).map((buf, i) => {
      if (i === 0 && bin && !buf.uri) return bin;
      const decoded = decodeDataUri(buf.uri);
      if (!decoded) throw new Error('Надворешни .bin фајлови без data-URI не се поддржани — exportирај го моделот со "embed buffers" опцијата.');
      return decoded;
    });
  } else {
    const text = await file.text();
    json = JSON.parse(text);
    binBuffers = (json.buffers || []).map(buf => {
      const decoded = decodeDataUri(buf.uri);
      if (!decoded) throw new Error('.gltf со надворешни .bin фајлови не е поддржан — upload-ирај .glb или .gltf со embedded (data-URI) буфери.');
      return decoded;
    });
  }

  if (!json.meshes || json.meshes.length === 0) throw new Error('Фајлот не содржи meshes.');

  const geometry = extractGeometryFromGLTF(json, binBuffers);
  if (geometry.positions.length === 0) throw new Error('Не се пронајдени темиња во моделот.');

  return normalizeAndAutoSkin(geometry);
}

// ─────────────────────────────────────────────
// 9. ГЛАВНА ФУНКЦИЈА
// ─────────────────────────────────────────────
function init() {
  const canvas = document.getElementById('gl-canvas');
  const gl     = canvas.getContext('webgl2');
  if (!gl) { alert('WebGL2 не е поддржан!'); return; }

  // Компајлирај ги двата програми
  const mainProg = createProgram(gl, VS,      FS);
  const pickProg = createProgram(gl, VS_PICK, FS_PICK);

  // ── Локации за главниот програм ──
  const main = {
    aPos:     gl.getAttribLocation(mainProg,  'a_position'),
    aNorm:    gl.getAttribLocation(mainProg,  'a_normal'),
    aBoneIdx: gl.getAttribLocation(mainProg,  'a_boneIdx'),
    aBoneWt:  gl.getAttribLocation(mainProg,  'a_boneWt'),
    uProj:    gl.getUniformLocation(mainProg, 'u_projection'),
    uView:    gl.getUniformLocation(mainProg, 'u_view'),
    uBones:   gl.getUniformLocation(mainProg, 'u_boneMatrices'),
    uLight:   gl.getUniformLocation(mainProg, 'u_lightDir'),
    uColor:   gl.getUniformLocation(mainProg, 'u_color'),
    uHL:      gl.getUniformLocation(mainProg, 'u_highlight'),
    uHLColor: gl.getUniformLocation(mainProg, 'u_highlightColor'),
  };

  // ── Локации за picking програмот ──
  const pick = {
    aPos:     gl.getAttribLocation(pickProg,  'a_position'),
    aBoneIdx: gl.getAttribLocation(pickProg,  'a_boneIdx'),
    aBoneWt:  gl.getAttribLocation(pickProg,  'a_boneWt'),
    uProj:    gl.getUniformLocation(pickProg, 'u_projection'),
    uView:    gl.getUniformLocation(pickProg, 'u_view'),
    uBones:   gl.getUniformLocation(pickProg, 'u_boneMatrices'),
  };

  computeBindPose();
  let mesh = buildHumanMesh();

  // ── Буфери + VAO-и. Се чуваат во затворена состојба за да можат
  //    да се re-upload-ираат кога ќе се вчита нов модел. ──
  let posBuf, normBuf, idxBuf, wtBuf, ibo;
  let mainVAO, pickVAO;

  function makeBuffer(data, usage) {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), usage || gl.STATIC_DRAW);
    return buf;
  }

  function bindAttr(buf, attrib, size) {
    if (attrib < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(attrib);
    gl.vertexAttribPointer(attrib, size, gl.FLOAT, false, 0, 0);
  }

  // Создава (или ре-создава) VAO-и + буфери од дадена mesh структура
  function setupBuffersForMesh(m) {
    posBuf  = makeBuffer(m.positions, gl.DYNAMIC_DRAW);
    normBuf = makeBuffer(m.normals,   gl.DYNAMIC_DRAW);
    idxBuf  = makeBuffer(m.boneIdx,   gl.DYNAMIC_DRAW);
    wtBuf   = makeBuffer(m.boneWt,    gl.DYNAMIC_DRAW);

    mainVAO = gl.createVertexArray();
    gl.bindVertexArray(mainVAO);
    bindAttr(posBuf,  main.aPos,     3);
    bindAttr(normBuf, main.aNorm,    3);
    bindAttr(idxBuf,  main.aBoneIdx, 4);
    bindAttr(wtBuf,   main.aBoneWt,  4);
    ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(m.indices), gl.DYNAMIC_DRAW);
    gl.bindVertexArray(null);

    pickVAO = gl.createVertexArray();
    gl.bindVertexArray(pickVAO);
    bindAttr(posBuf, pick.aPos,     3);
    bindAttr(idxBuf, pick.aBoneIdx, 4);
    bindAttr(wtBuf,  pick.aBoneWt,  4);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bindVertexArray(null);
  }

  setupBuffersForMesh(mesh);

  // Камера и проекција
  const proj = mat4.create();
  const view = mat4.create();

  function resize() {
    canvas.width  = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    gl.viewport(0, 0, canvas.width, canvas.height);
    mat4.perspective(proj, Math.PI / 4, canvas.width / canvas.height, 0.01, 100);
  }
  window.addEventListener('resize', resize);
  resize();

  mat4.lookAt(view, [0, 1.1, 3.2], [0, 0.9, 0], [0, 1, 0]);

  // Picking FBO (се пресоздава при resize)
  let pickFbo = setupPickFramebuffer(gl, canvas.width, canvas.height);
  window.addEventListener('resize', () => {
    pickFbo = setupPickFramebuffer(gl, canvas.width, canvas.height);
  });

  // ── Mouse events ──
  canvas.addEventListener('mousedown', e => {
    const bd = getBoneData();
    onMouseDown(e, gl, pickFbo, pickProg, pickVAO, mesh, pick, proj, view, bd);
  });
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup',   onMouseUp);

  // Двоен клик — ресетирај ја рачната ротација на последно избраната коска
  canvas.addEventListener('dblclick', () => {
    if (lastPickedBone !== -1) {
      quat.identity(BONES[lastPickedBone].manualRot);
    }
  });

  function getBoneData() {
    const bd = new Float32Array(BONES.length * 16);
    BONES.forEach((b, i) => bd.set(b.finalMat, i * 16));
    return bd;
  }

  // ── Upload на сопствен .gltf/.glb модел ──
  const uploadInput  = document.getElementById('model-upload-input');
  const uploadBtn     = document.getElementById('model-upload-btn');
  const uploadStatus  = document.getElementById('model-upload-status');

  function setUploadStatus(text, isError) {
    if (!uploadStatus) return;
    uploadStatus.textContent = text;
    uploadStatus.classList.toggle('error', !!isError);
    uploadStatus.classList.toggle('visible', !!text);
  }

  if (uploadBtn && uploadInput) {
    uploadBtn.addEventListener('click', () => uploadInput.click());

    uploadInput.addEventListener('change', async () => {
      const file = uploadInput.files && uploadInput.files[0];
      if (!file) return;

      setUploadStatus('Вчитувам модел…', false);
      uploadBtn.disabled = true;

      try {
        const skinned = await loadModelFile(file);
        mesh = skinned;
        setupBuffersForMesh(mesh);
        setUploadStatus(`Учитано: ${file.name} · ${mesh.positions.length / 3} темиња`, false);
      } catch (err) {
        console.error(err);
        setUploadStatus('Грешка: ' + err.message, true);
      } finally {
        uploadBtn.disabled = false;
        uploadInput.value = '';
      }
    });
  }

  // ── PNG Screenshot ──
  // Без preserveDrawingBuffer, canvas-от се чисти автоматски по секој фрејм,
  // па снимката мора да се земе СИНХРОНО, веднаш по drawElements, во истиот
  // render циклус — пред browser-от да го "swap"-ира бафер-от.
  let screenshotRequested = false;

  const screenshotBtn   = document.getElementById('screenshot-btn');
  const screenshotToast = document.getElementById('screenshot-toast');
  let toastTimer = null;

  function flashScreenshotToast() {
    if (!screenshotToast) return;
    screenshotToast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => screenshotToast.classList.remove('visible'), 1600);
  }

  function downloadCanvasSnapshot() {
    canvas.toBlob(blob => {
      if (!blob) {
        console.error('Снимката не успеа (toBlob врати null).');
        return;
      }
      const url = URL.createObjectURL(blob);
      const ts  = new Date().toISOString().replace(/[:.]/g, '-');
      const a   = document.createElement('a');
      a.href     = url;
      a.download = `puppet-lab-pose-${ts}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      flashScreenshotToast();
      // Ослободи го URL-от штом downloadot започне
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  }

  if (screenshotBtn) {
    screenshotBtn.addEventListener('click', () => {
      // Не земај снимка веднаш — побарај да се направи на следниот render
      // циклус, за да гарантираме дека буферот содржи свежо нацртана сцена.
      screenshotRequested = true;
    });
  }

  // ── Рендер loop ──
  let last = 0;

  function render(ts) {
    const dt  = (ts - last) / 1000;
    last      = ts;

    if (!poseMode) {
      animTime += dt;
      applyAnimation(ANIMATIONS[currentAnim], animTime);
    }

    updateBoneMatrices();
    const boneData = getBoneData();

    // Исчисти и рендерирај
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.07, 0.07, 0.12, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    gl.useProgram(mainProg);
    gl.uniformMatrix4fv(main.uProj,  false, proj);
    gl.uniformMatrix4fv(main.uView,  false, view);
    gl.uniformMatrix4fv(main.uBones, false, boneData);
    gl.uniform3f(main.uLight, 0.6, 1.0, 0.8);
    gl.uniform3f(main.uColor, 0.72, 0.82, 0.95);
    gl.uniform3f(main.uHLColor, 1.0, 0.65, 0.2);  // портокалова за избрана коска
    gl.uniform1f(main.uHL, 0.0);  // highlight на мрежата не е активиран (sidebar highlight е доволен)

    gl.bindVertexArray(mainVAO);
    gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);

    // Земи снимка ТОЧНО тука — буферот сега содржи токму она што е нацртано горе,
    // пред следниот rAF циклус да го избрише.
    if (screenshotRequested) {
      screenshotRequested = false;
      downloadCanvasSnapshot();
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);

  // ── UI копчиња (анимации) ──
  document.querySelectorAll('[data-anim]').forEach(btn => {
    btn.addEventListener('click', () => {
      currentAnim = btn.dataset.anim;
      animTime    = 0;
      poseMode    = (btn.dataset.anim === 'pose');

      // Ресетирај рачни ротации кога се враќаш на анимација
      if (!poseMode) {
        BONES.forEach(b => quat.identity(b.manualRot));
        dragBone       = -1;
        lastPickedBone = -1;
        document.querySelectorAll('.bone-list li').forEach(li => li.classList.remove('selected'));
        const tip = document.getElementById('bone-tip');
        if (tip) tip.textContent = '';
      }

      document.querySelectorAll('[data-anim]').forEach(b =>
        b.classList.toggle('active', b === btn));
    });
  });
}

window.addEventListener('load', init);