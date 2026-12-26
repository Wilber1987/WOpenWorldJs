// ============================================================
// VegetationShared.js — Recursos compartidos de alta calidad
// para la biblioteca de vegetación (Tree, Bush, GrassPatch).
//
// - Texturas procedurales cacheadas (corteza, hojas con nervios).
// - Materiales con viento por shader (onBeforeCompile), actualizados
//   una sola vez por frame desde el registro global.
// - Geometría de hoja curvada 3D con nervio central.
//
// Todo se genera por código: no hay assets externos.
// ============================================================

/** Registro global de shaders de viento activos (se actualiza 1 vez/frame). */
const _windShaders = new Set();

let _windTime = 0;

/** Llamado por el motor cada frame (o desde cualquier bucle de animación). */
export function updateVegetationWind(timeSeconds) {
    _windTime = timeSeconds;
    for (const shader of _windShaders) {
        if (shader.uniforms?.uWindTime) {
            shader.uniforms.uWindTime.value = timeSeconds;
        }
    }
}

/** RNG con semilla (mulberry32) — determinista por objeto. */
export function seededRng(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

// ------------------------------------------------------------
// TEXTURAS PROCEDURALES (cacheadas por clave)
// ------------------------------------------------------------
const _textureCache = new Map();

/**
 * Textura de corteza: vetas verticales con grietas, nudos y
 * variación de tono. Devuelve { map, bumpMap } cacheados por color.
 */
export function getBarkTextures(THREE, hexColor) {
    const key = `bark_${hexColor}`;
    if (_textureCache.has(key)) return _textureCache.get(key);

    const s = 512;
    const c = document.createElement("canvas");
    c.width = c.height = s;
    const ctx = c.getContext("2d");

    // Base con gradiente vertical sutil
    const base = new THREE.Color(hexColor);
    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.fillRect(0, 0, s, s);

    // Manchas de tono (variación natural)
    for (let i = 0; i < 40; i++) {
        const x = Math.random() * s, y = Math.random() * s;
        const r = 20 + Math.random() * 70;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        const dark = Math.random() > 0.5;
        g.addColorStop(0, dark ? "rgba(20,12,6,0.30)" : "rgba(255,235,200,0.22)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }

    // Vetas verticales (grietas de la corteza)
    for (let i = 0; i < 90; i++) {
        let cx = Math.random() * s;
        const w = 1 + Math.random() * 4;
        const alpha = 0.25 + Math.random() * 0.55;
        ctx.strokeStyle = `rgba(25,15,7,${alpha})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(cx, -5);
        for (let y = 0; y <= s + 5; y += 8) {
            cx += (Math.random() - 0.5) * 6;
            // Las vetas se ensanchan/afinan aleatoriamente
            ctx.lineTo(cx, y);
        }
        ctx.stroke();

        // Brillo junto a la veta (relieve)
        ctx.strokeStyle = `rgba(255,240,210,${alpha * 0.45})`;
        ctx.lineWidth = Math.max(1, w * 0.5);
        ctx.beginPath();
        ctx.moveTo(cx + w, -5);
        let cx2 = cx + w;
        for (let y = 0; y <= s + 5; y += 8) {
            cx2 += (Math.random() - 0.5) * 6;
            ctx.lineTo(cx2, y);
        }
        ctx.stroke();
    }

    // Micro-grietas horizontales (relieve fino entre las vetas)
    for (let i = 0; i < 50; i++) {
        const cy = Math.random() * s;
        const cx0 = Math.random() * s;
        const len = 8 + Math.random() * 30;
        ctx.strokeStyle = `rgba(25,15,7,${0.10 + Math.random() * 0.25})`;
        ctx.lineWidth = 0.8 + Math.random() * 1.6;
        ctx.beginPath();
        ctx.moveTo(cx0, cy);
        for (let x = cx0; x < cx0 + len; x += 6) {
            ctx.lineTo(x, cy + (Math.random() - 0.5) * 4);
        }
        ctx.stroke();
    }

    // Nudos horizontales ocasionales
    for (let i = 0; i < 6; i++) {
        const x = Math.random() * s, y = Math.random() * s;
        const rw = 10 + Math.random() * 22, rh = 5 + Math.random() * 9;
        ctx.strokeStyle = "rgba(20,12,6,0.5)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(x, y, rw, rh, (Math.random() - 0.5) * 0.6, 0, Math.PI * 2);
        ctx.stroke();
    }

    // Mapa de relieve (bump): las vetas oscuras = hundidas
    const bc = document.createElement("canvas");
    bc.width = bc.height = s;
    const bctx = bc.getContext("2d");
    bctx.fillStyle = "#808080";
    bctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) {
        let cx = Math.random() * s;
        ctx.strokeStyle = `rgba(25,15,7,${0.12 + Math.random() * 0.45})`;
        bctx.strokeStyle = `rgba(30,30,30,${0.3 + Math.random() * 0.4})`;
        bctx.lineWidth = ctx.lineWidth;
        bctx.beginPath();
        bctx.moveTo(cx, -5);
        for (let y = 0; y <= s + 5; y += 8) {
            cx += (Math.random() - 0.5) * 6;
            bctx.lineTo(cx, y);
        }
        bctx.stroke();
    }

    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(2, 3);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;

    const bumpMap = new THREE.CanvasTexture(bc);
    bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
    bumpMap.repeat.set(2, 3);

    const result = { map, bumpMap };
    _textureCache.set(key, result);
    return result;
}

/**
 * Textura de hoja con nervio central y degradado base→punta.
 * Se usa como map sobre un material blanco (el color real viene
 * de instanceColor por hoja). Cacheada.
 */
export function getLeafTexture(THREE) {
    const key = "leaf_aaa_v2";
    if (_textureCache.has(key)) return _textureCache.get(key);

    const s = 256;
    const c = document.createElement("canvas");
    c.width = c.height = s;
    const ctx = c.getContext("2d");

    // El color real viene de instanceColor: esta textura sólo añade
    // variación, nervios y un leve degradado, sin apagarlo.
    const grad = ctx.createLinearGradient(0, s, 0, 0);
    grad.addColorStop(0.0, "#d8dfd2");
    grad.addColorStop(0.45, "#f2f5ed");
    grad.addColorStop(1.0, "#ffffff");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    // Nervio central oscuro y un brillo fino a su lado.
    ctx.strokeStyle = "rgba(70,95,55,0.22)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(s / 2, s);
    ctx.lineTo(s / 2, 4);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(s / 2 + 2, s);
    ctx.lineTo(s / 2 + 2, 4);
    ctx.stroke();

    // Nervios secundarios diagonales, sutiles a distancia de juego.
    ctx.strokeStyle = "rgba(70,95,55,0.13)";
    ctx.lineWidth = 1.2;
    for (let i = 1; i < 7; i++) {
        const y = s - i * (s / 7);
        ctx.beginPath();
        ctx.moveTo(s / 2, y);
        ctx.lineTo(s / 2 + s * 0.32, y - s * 0.14);
        ctx.moveTo(s / 2, y);
        ctx.lineTo(s / 2 - s * 0.32, y - s * 0.14);
        ctx.stroke();
    }

    // Pequeñas manchas de variación
    for (let i = 0; i < 60; i++) {
        const x = Math.random() * s, y = Math.random() * s;
        ctx.fillStyle = `rgba(${120 + Math.random() * 80},${140 + Math.random() * 80},${100 + Math.random() * 60},0.08)`;
        ctx.beginPath();
        ctx.arc(x, y, 2 + Math.random() * 6, 0, Math.PI * 2);
        ctx.fill();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    _textureCache.set(key, tex);
    return tex;
}

// ------------------------------------------------------------
// GEOMETRÍA DE HOJA 3D (curvada, con doblez lateral)
// ------------------------------------------------------------
/**
 * Hoja con forma real OVADA (estilo referencia AAA): base estrecha de
 * pecíolo, ancho máximo en el tercio medio y punta REDONDEADA (nunca
 * punta de flecha). La lámina tiene arco longitudinal y cazoleta lateral
 * para dar volumen 3D, y la gravedad se aplica al orientar cada instancia
 * (ver Tree/Bush: la punta cae hacia abajo).
 *
 * @param {Object} THREE
 * @param {number} size - Longitud de la hoja.
 * @param {number} [widthRatio=0.62] - Anchura relativa (0.62 = hoja ancha).
 * @param {"low"|"medium"|"high"} [detail="high"] - Tessellation de la lámina.
 * @returns {THREE.BufferGeometry} con origen en la base del pecíolo (y=0).
 */
export function createLeafGeometry(THREE, size, widthRatio = 0.62, detail = "high") {
    const w = size * widthRatio;
    const segX = detail === "low" ? 4 : detail === "medium" ? 6 : 8;
    const segY = detail === "low" ? 6 : detail === "medium" ? 8 : 12;

    // Perfil ovado: ancho hacia la base y una punta redondeada, no una
    // silueta de flecha. Los exponentes < 1 redondean los extremos.
    const a = 0.42, b = 0.58;
    const peakT = a / (a + b);
    const peak = Math.pow(peakT, a) * Math.pow(1 - peakT, b);
    const profileAt = t => Math.pow(t, a) * Math.pow(1 - t, b) / peak;

    const positions = [];
    const uvs = [];
    const indices = [];

    const pushVertex = (x, y, z, u, v) => {
        positions.push(x, y, z);
        uvs.push(u, v);
        return positions.length / 3 - 1;
    };

    // Un único vértice en base y punta evita triángulos degenerados.
    const base = pushVertex(0, 0, 0, 0.5, 0);

    // Pecíolo corto: conecta visualmente la hoja con la rama y evita que
    // parezca una lámina aislada clavada directamente en el aire.
    const petioleHalfWidth = Math.max(size * 0.018, 0.0005);
    const petioleLength = size * 0.16;
    const petioleBottomLeft = pushVertex(-petioleHalfWidth, -petioleLength, -size * 0.025, 0.45, 0);
    const petioleBottomRight = pushVertex(petioleHalfWidth, -petioleLength, -size * 0.025, 0.55, 0);
    const petioleTopLeft = pushVertex(-petioleHalfWidth, 0, 0, 0.45, 0);
    const petioleTopRight = pushVertex(petioleHalfWidth, 0, 0, 0.55, 0);
    indices.push(
        petioleBottomLeft, petioleBottomRight, petioleTopLeft,
        petioleBottomRight, petioleTopRight, petioleTopLeft
    );

    const rows = [];

    for (let iy = 1; iy < segY; iy++) {
        const t = iy / segY;
        const edgeRipple = 1 + Math.sin(t * Math.PI * 16) * 0.025 * Math.sin(t * Math.PI);
        const halfWidth = w * 0.5 * profileAt(t) * edgeRipple;
        const row = [];

        for (let ix = 0; ix <= segX; ix++) {
            const u = ix / segX * 2 - 1;
            const x = u * halfWidth + Math.sin(t * Math.PI) * size * 0.006 * (1 - u * u);
            const y = t * size;

            // Arco longitudinal + cazoleta lateral + nervio central.
            const arch = Math.sin(t * Math.PI) * size * 0.14;
            const cup = Math.abs(u) ** 1.7 * halfWidth * 0.38;
            const midrib = (1 - Math.abs(u)) * Math.sin(t * Math.PI) * size * 0.018;
            const tipCurl = -Math.pow(t, 3) * size * 0.12;
            const twist = u * Math.sin(t * Math.PI) * size * 0.018;
            row.push(pushVertex(x, y, arch + cup + midrib + tipCurl + twist, ix / segX, t));
        }
        rows.push(row);
    }

    const tip = pushVertex(0, size, -size * 0.12, 0.5, 1);

    // Abanico de la base.
    for (let ix = 0; ix < segX; ix++) {
        indices.push(base, rows[0][ix + 1], rows[0][ix]);
    }

    // Cuadros de la lámina, con normales coherentes hacia +Z.
    for (let iy = 0; iy < rows.length - 1; iy++) {
        const lower = rows[iy], upper = rows[iy + 1];
        for (let ix = 0; ix < segX; ix++) {
            const a0 = lower[ix], b0 = lower[ix + 1];
            const c0 = upper[ix], d0 = upper[ix + 1];
            indices.push(a0, b0, c0, b0, d0, c0);
        }
    }

    // Abanico de la punta redondeada.
    const lastRow = rows[rows.length - 1];
    for (let ix = 0; ix < segX; ix++) {
        indices.push(lastRow[ix], lastRow[ix + 1], tip);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
}

// ------------------------------------------------------------
// MATERIAL CON VIENTO (shader injection)
// ------------------------------------------------------------
/**
 * Crea un MeshStandardMaterial de hoja/follaje con:
 *  - soporte instanceColor (variación por instancia),
 *  - viento por shader ( ráfagas + ondulación, según altura local ),
 *  - doble cara y brillo suave de hoja viva.
 *
 * El shader se registra en el registro global de viento; se actualiza
 * una vez por frame con updateVegetationWind().
 *
 * @param {Object} THREE
 * @param {Object} opts
 * @param {number} [opts.windStrength=0.35] - Amplitud del balanceo.
 * @param {number} [opts.swaySpeed=1.4]     - Velocidad de las ondas.
 * @param {number} [opts.gustScale=0.35]    - Escala espacial de las ráfagas.
 * @param {number} [opts.flexHeight=1]      - Altura a la que el viento es máximo.
 * @param {number} [opts.leafLength=1]      - Longitud local de la hoja o brizna.
 */
export function createFoliageMaterial(THREE, opts = {}) {
    const windStrength = opts.windStrength ?? 0.35;
    const swaySpeed = opts.swaySpeed ?? 1.4;
    const gustScale = opts.gustScale ?? 0.35;
    const flexHeight = Math.max(opts.flexHeight ?? 1, 0.001);
    const leafLength = Math.max(opts.leafLength ?? 1, 0.0001);

    const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,           // el color real viene de instanceColor
        map: getLeafTexture(THREE),
        side: THREE.DoubleSide,
        roughness: 0.72,
        metalness: 0.0,
        envMapIntensity: 0.30,
        alphaTest: 0.05
    });

    mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = { value: _windTime };
        shader.uniforms.uWindStrength = { value: windStrength };
        shader.uniforms.uSwaySpeed = { value: swaySpeed };
        shader.uniforms.uGustScale = { value: gustScale };
        shader.uniforms.uFlexHeight = { value: flexHeight };
        shader.uniforms.uLeafLength = { value: leafLength };

        shader.vertexShader = `
            uniform float uWindTime;
            uniform float uWindStrength;
            uniform float uSwaySpeed;
            uniform float uGustScale;
            uniform float uFlexHeight;
            uniform float uLeafLength;
        ` + shader.vertexShader;

        shader.vertexShader = shader.vertexShader.replace(
            "#include <begin_vertex>",
            `
            #include <begin_vertex>

            // El origen de cada instancia da una fase propia de viento.
            // instanceMatrix no estaba incluido antes: todas las hojas
            // compartían la misma posición y se movían de forma uniforme.
            vec3 foliageOrigin = position;
            #ifdef USE_INSTANCING
                foliageOrigin = instanceMatrix[3].xyz;
            #endif
            vec4 wPos = modelMatrix * vec4(foliageOrigin, 1.0);

            // Balanceo general de la copa; la flexión local va aparte.
            float canopyFlex = clamp(wPos.y / uFlexHeight, 0.0, 1.0);
            canopyFlex *= canopyFlex;
            float gust = sin(uWindTime * 0.5 + wPos.x * uGustScale + wPos.z * uGustScale * 0.7) * 0.5 + 0.5;
            gust = 0.35 + gust * 0.65;
            float phase = wPos.x * 2.1 + wPos.z * 1.7 + wPos.y * 1.3;
            float wave = sin(uWindTime * uSwaySpeed + phase) * 0.65
                       + sin(uWindTime * uSwaySpeed * 1.73 + phase * 1.31 + position.y * 5.0) * 0.35;

            float sway = canopyFlex * uWindStrength * gust * wave * 0.08;
            transformed.x += sway;
            transformed.z += sway * 0.55;

            // El pecíolo (y=0) queda fijo; la punta se flexiona progresivamente.
            float localFlex = pow(clamp(position.y / uLeafLength, 0.0, 1.0), 1.35);
            float flutter = uLeafLength * uWindStrength * localFlex * wave;
            transformed.z += flutter * 0.22;
            transformed.x += flutter * 0.10;
            `
        );

        mat.userData.shader = shader;
        _windShaders.add(shader);
    };

    // Cache de programa por configuración (evita recompilaciones duplicadas)
    mat.customProgramCacheKey = () =>
        `foliage_${windStrength}_${swaySpeed}_${gustScale}_${flexHeight}`;

    return mat;
}

/** Elimina del registro los shaders de un material destruido. */
export function releaseFoliageMaterial(mat) {
    if (mat?.userData?.shader) {
        _windShaders.delete(mat.userData.shader);
        mat.userData.shader = null;
    }
}

// ------------------------------------------------------------
// MALLAS DE SOMBRA / DESCARTES
// ------------------------------------------------------------
/** Desactiva el raycast de mallas decorativas (rendimiento). */
export function noRaycast(mesh) {
    mesh.raycast = () => {};
    return mesh;
}