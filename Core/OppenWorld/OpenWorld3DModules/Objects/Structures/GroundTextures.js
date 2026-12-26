// ============================================================
// GroundTextures.js — texturas PBR procedurales para suelo urbano.
// Genera color, relieve y rugosidad de forma determinista y cacheada.
// ============================================================

const _surfaceCache = new Map();

const DEFAULT_COLORS = {
    asphalt: 0x383a3d,
    concrete: 0xb8b0a6,
    paver: 0x9a958c,
    dirt: 0x5c4a3a,
    paint: 0xf0f0e8
};

function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function rgb(hex) {
    const value = typeof hex === "string"
        ? parseInt(hex.replace("#", ""), 16)
        : Number(hex);
    const safe = Number.isFinite(value) ? value : DEFAULT_COLORS.asphalt;
    return [(safe >> 16) & 255, (safe >> 8) & 255, safe & 255];
}

function rgba(color, alpha = 1) {
    return `rgba(${Math.max(0, Math.min(255, Math.round(color[0])))},${Math.max(0, Math.min(255, Math.round(color[1])))},${Math.max(0, Math.min(255, Math.round(color[2])))},${alpha})`;
}

function gray(value, alpha = 1) {
    const v = Math.max(0, Math.min(255, Math.round(value)));
    return `rgba(${v},${v},${v},${alpha})`;
}

function makeCanvas(size) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    return canvas;
}

function disk(ctx, x, y, radius, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
}

function radial(ctx, x, y, radius, inner, outer = "rgba(0,0,0,0)") {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, inner);
    gradient.addColorStop(1, outer);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
}

function makeTexture(THREE, canvas, isColor, repeatX, repeatY) {
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(repeatX, repeatY);
    texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = 8;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

// Convierte un mapa de alturas en un normal map tangente, con bordes wrap.
function heightToNormal(THREE, heightCanvas, size) {
    const height = heightCanvas.getContext("2d").getImageData(0, 0, size, size).data;
    const canvas = makeCanvas(size);
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(size, size);
    const data = image.data;
    const at = (x, y) => {
        const xx = (x + size) % size;
        const yy = (y + size) % size;
        return height[(yy * size + xx) * 4] / 255;
    };

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const dx = (at(x - 1, y) - at(x + 1, y)) * 2.4;
            const dy = (at(x, y - 1) - at(x, y + 1)) * 2.4;
            const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
            const i = (y * size + x) * 4;
            data[i] = (dx * inv * 0.5 + 0.5) * 255;
            data[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
            data[i + 2] = (inv * 0.5 + 0.5) * 255;
            data[i + 3] = 255;
        }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
}

function drawAsphalt(colorCtx, heightCtx, roughCtx, size, random, base) {
    // Nubes de tono y parches de reparación.
    for (let i = 0; i < 28; i++) {
        const x = random() * size, y = random() * size;
        const radius = size * (0.04 + random() * 0.13);
        const delta = (random() - 0.5) * 35;
        radial(colorCtx, x, y, radius, rgba(base.map(c => c + delta), 0.10 + random() * 0.10));
        radial(heightCtx, x, y, radius, gray(128 + delta, 0.10));
    }

    // Áridos de distintas tailles: la clave del asfalto real a corta distancia.
    for (let i = 0; i < 15000; i++) {
        const x = random() * size, y = random() * size;
        const radius = 0.35 + random() * 1.65;
        const tone = (random() - 0.5) * 85;
        const alpha = 0.25 + random() * 0.5;
        disk(colorCtx, x, y, radius, rgba(base.map(c => c + tone), alpha));
        disk(heightCtx, x, y, radius, gray(128 + tone * 1.25, 0.65));
        disk(roughCtx, x, y, radius, gray(215 + tone * 0.25, 0.35));
    }

    // Grietas ramificadas, con una arista ligera de relieve.
    for (let i = 0; i < 18; i++) {
        let x = random() * size, y = random() * size;
        const points = [[x, y]];
        for (let j = 0; j < 12; j++) {
            x += (random() - 0.5) * size * 0.055;
            y += (random() - 0.35) * size * 0.045;
            points.push([x, y]);
        }
        for (const [ctx, style, width] of [
            [colorCtx, rgba(base.map(c => c - 35), 0.65), 0.7 + random() * 1.2],
            [heightCtx, gray(45, 0.75), 1.0 + random() * 1.4],
            [roughCtx, gray(245, 0.45), 1.0]
        ]) {
            ctx.strokeStyle = style;
            ctx.lineWidth = width;
            ctx.beginPath();
            points.forEach(([px, py], index) => index ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
            ctx.stroke();
        }
    }

    // Aceite: pocas manchas irregulares y discretas, sin un patrón de puntos.
    for (let i = 0; i < 4; i++) {
        const x = random() * size, y = random() * size;
        const radius = size * (0.02 + random() * 0.05);
        radial(colorCtx, x, y, radius, "rgba(8,9,10,0.10)");
        radial(roughCtx, x, y, radius, "rgba(120,120,120,0.18)");
    }

    // Desgaste de neumáticos, muy sutil para no repetir una banda visible.
    for (const x of [size * 0.28, size * 0.72]) {
        const gradient = colorCtx.createLinearGradient(x - size * 0.08, 0, x + size * 0.08, 0);
        gradient.addColorStop(0, "rgba(0,0,0,0)");
        gradient.addColorStop(0.5, "rgba(0,0,0,0.055)");
        gradient.addColorStop(1, "rgba(0,0,0,0)");
        colorCtx.fillStyle = gradient;
        colorCtx.fillRect(x - size * 0.08, 0, size * 0.16, size);
    }
}

function drawConcrete(colorCtx, heightCtx, roughCtx, size, random, base) {
    const tiles = 4;
    const tile = size / tiles;
    colorCtx.fillStyle = rgba(base.map(c => c - 38));
    colorCtx.fillRect(0, 0, size, size);
    heightCtx.fillStyle = gray(65);
    heightCtx.fillRect(0, 0, size, size);
    roughCtx.fillStyle = gray(245);
    roughCtx.fillRect(0, 0, size, size);

    for (let row = 0; row < tiles; row++) {
        for (let col = 0; col < tiles; col++) {
            const x = col * tile, y = row * tile;
            const tone = (random() - 0.5) * 22;
            colorCtx.fillStyle = rgba(base.map(c => c + tone));
            colorCtx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
            heightCtx.fillStyle = gray(145 + tone * 1.5);
            heightCtx.fillRect(x + 2, y + 2, tile - 4, tile - 4);
            roughCtx.fillStyle = gray(220 + tone * 0.3);
            roughCtx.fillRect(x + 2, y + 2, tile - 4, tile - 4);

            // Chaflán de la losa: luz en un borde y sombra en el opuesto.
            colorCtx.strokeStyle = rgba(base.map(c => c + 22), 0.35);
            colorCtx.lineWidth = 1.2;
            colorCtx.strokeRect(x + 3, y + 3, tile - 6, tile - 6);
            heightCtx.strokeStyle = gray(185, 0.65);
            heightCtx.lineWidth = 2;
            heightCtx.strokeRect(x + 3, y + 3, tile - 6, tile - 6);
        }
    }

    // Porosidad y manchas de humedad.
    for (let i = 0; i < 9000; i++) {
        const x = random() * size, y = random() * size;
        const tone = (random() - 0.5) * 45;
        disk(colorCtx, x, y, 0.3 + random() * 1.1, rgba(base.map(c => c + tone), 0.18 + random() * 0.25));
        disk(heightCtx, x, y, 0.4 + random(), gray(128 + tone, 0.35));
    }
    for (let i = 0; i < 12; i++) {
        const x = random() * size, y = random() * size;
        radial(colorCtx, x, y, size * (0.025 + random() * 0.07), "rgba(45,42,38,0.10)");
    }

    // Grietas cortas en algunas losas.
    for (let i = 0; i < 9; i++) {
        let x = random() * size, y = random() * size;
        colorCtx.strokeStyle = rgba(base.map(c => c - 45), 0.45);
        heightCtx.strokeStyle = gray(55, 0.65);
        colorCtx.lineWidth = heightCtx.lineWidth = 0.8 + random();
        colorCtx.beginPath(); heightCtx.beginPath();
        colorCtx.moveTo(x, y); heightCtx.moveTo(x, y);
        for (let j = 0; j < 5; j++) {
            x += (random() - 0.5) * 24;
            y += (random() - 0.5) * 24;
            colorCtx.lineTo(x, y); heightCtx.lineTo(x, y);
        }
        colorCtx.stroke(); heightCtx.stroke();
    }
}

function drawPaver(colorCtx, heightCtx, roughCtx, size, random, base) {
    const rows = 8, cols = 8;
    const cell = size / cols;
    colorCtx.fillStyle = rgba(base.map(c => c - 48));
    colorCtx.fillRect(0, 0, size, size);
    heightCtx.fillStyle = gray(55); heightCtx.fillRect(0, 0, size, size);
    roughCtx.fillStyle = gray(245); roughCtx.fillRect(0, 0, size, size);

    for (let row = 0; row < rows; row++) {
        for (let col = -1; col < cols + 1; col++) {
            const offset = row % 2 ? cell * 0.5 : 0;
            const x = col * cell + offset + 2;
            const y = row * cell + 2;
            const w = cell - 4, h = cell - 4;
            const tone = (random() - 0.5) * 42;
            colorCtx.fillStyle = rgba(base.map(c => c + tone));
            colorCtx.fillRect(x, y, w, h);
            heightCtx.fillStyle = gray(150 + tone);
            heightCtx.fillRect(x + 2, y + 2, w - 4, h - 4);
            roughCtx.fillStyle = gray(220 + tone * 0.2);
            roughCtx.fillRect(x, y, w, h);
            colorCtx.strokeStyle = rgba(base.map(c => c + 25), 0.35);
            colorCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);
        }
    }

    for (let i = 0; i < 5000; i++) {
        const x = random() * size, y = random() * size;
        const tone = (random() - 0.5) * 50;
        disk(colorCtx, x, y, 0.4 + random(), rgba(base.map(c => c + tone), 0.22));
        disk(heightCtx, x, y, 0.5 + random(), gray(128 + tone, 0.35));
    }
}

function drawDirt(colorCtx, heightCtx, roughCtx, size, random, base) {
    for (let i = 0; i < 18000; i++) {
        const x = random() * size, y = random() * size;
        const radius = 0.35 + random() * 2.2;
        const tone = (random() - 0.5) * 65;
        disk(colorCtx, x, y, radius, rgba(base.map(c => c + tone), 0.15 + random() * 0.3));
        disk(heightCtx, x, y, radius, gray(128 + tone, 0.45));
        disk(roughCtx, x, y, radius, gray(225 + tone * 0.2, 0.25));
    }

    // Surcos de rodaje y huellas, alineados con la dirección del camino.
    for (let i = 0; i < 7; i++) {
        const x = random() * size;
        const width = size * (0.015 + random() * 0.035);
        const gradient = colorCtx.createLinearGradient(x - width, 0, x + width, 0);
        gradient.addColorStop(0, "rgba(0,0,0,0)");
        gradient.addColorStop(0.5, "rgba(25,15,8,0.13)");
        gradient.addColorStop(1, "rgba(0,0,0,0)");
        colorCtx.fillStyle = gradient;
        colorCtx.fillRect(x - width, 0, width * 2, size);
    }
    for (let i = 0; i < 16; i++) {
        const x = random() * size, y = random() * size;
        const rx = 5 + random() * 10, ry = 12 + random() * 18;
        colorCtx.fillStyle = "rgba(35,22,12,0.10)";
        colorCtx.beginPath(); colorCtx.ellipse(x, y, rx, ry, random() * 0.4, 0, Math.PI * 2); colorCtx.fill();
        heightCtx.fillStyle = gray(85, 0.25);
        heightCtx.beginPath(); heightCtx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); heightCtx.fill();
    }

    // Piedras pequeñas incrustadas.
    for (let i = 0; i < 320; i++) {
        const x = random() * size, y = random() * size;
        const radius = 1.5 + random() * 4;
        const tone = 25 + random() * 45;
        disk(colorCtx, x, y, radius, rgba(base.map(c => c + tone), 0.65));
        disk(heightCtx, x, y, radius, gray(175 + tone, 0.75));
        disk(roughCtx, x, y, radius, gray(235, 0.5));
    }
}

function drawPaint(colorCtx, heightCtx, roughCtx, size, random, base) {
    // Pintura con porosidad y pequeñas roturas que dejan ver el asfalto.
    for (let i = 0; i < 1200; i++) {
        const x = random() * size, y = random() * size;
        const radius = 0.3 + random() * 1.8;
        disk(colorCtx, x, y, radius, rgba(base.map(c => c - 75), 0.12 + random() * 0.35));
        disk(heightCtx, x, y, radius, gray(85, 0.35));
        disk(roughCtx, x, y, radius, gray(235, 0.3));
    }
}

/**
 * Devuelve { map, normalMap, roughnessMap } para una superficie.
 * El color ya está integrado en el mapa; el material debe usar color blanco.
 */
export function getSurfaceTextures(THREE, type, options = {}) {
    if (!DEFAULT_COLORS[type]) throw new Error(`Tipo de superficie desconocida: ${type}`);
    const color = options.color ?? DEFAULT_COLORS[type];
    const size = options.size ?? 512;
    const repeatX = Math.max(0.05, Number(options.repeatX) || 1);
    const repeatY = Math.max(0.05, Number(options.repeatY) || 1);
    const seed = (options.seed ?? 0x51A7E) >>> 0;
    const key = `${type}|${color}|${size}|${repeatX}|${repeatY}|${seed}`;
    if (_surfaceCache.has(key)) return _surfaceCache.get(key);

    const random = rng(seed);
    const base = rgb(color);
    const colorCanvas = makeCanvas(size);
    const heightCanvas = makeCanvas(size);
    const roughCanvas = makeCanvas(size);
    const colorCtx = colorCanvas.getContext("2d");
    const heightCtx = heightCanvas.getContext("2d");
    const roughCtx = roughCanvas.getContext("2d");

    colorCtx.fillStyle = rgba(base); colorCtx.fillRect(0, 0, size, size);
    heightCtx.fillStyle = gray(128); heightCtx.fillRect(0, 0, size, size);
    roughCtx.fillStyle = gray(225); roughCtx.fillRect(0, 0, size, size);

    if (type === "asphalt") drawAsphalt(colorCtx, heightCtx, roughCtx, size, random, base);
    else if (type === "concrete") drawConcrete(colorCtx, heightCtx, roughCtx, size, random, base);
    else if (type === "paver") drawPaver(colorCtx, heightCtx, roughCtx, size, random, base);
    else if (type === "dirt") drawDirt(colorCtx, heightCtx, roughCtx, size, random, base);
    else drawPaint(colorCtx, heightCtx, roughCtx, size, random, base);

    const result = {
        map: makeTexture(THREE, colorCanvas, true, repeatX, repeatY),
        normalMap: makeTexture(THREE, heightToNormal(THREE, heightCanvas, size), false, repeatX, repeatY),
        roughnessMap: makeTexture(THREE, roughCanvas, false, repeatX, repeatY)
    };
    _surfaceCache.set(key, result);
    return result;
}

/** Crea un MeshStandardMaterial con color, normal y rugosidad coherentes. */
export function createSurfaceMaterial(THREE, type, options = {}) {
    const maps = getSurfaceTextures(THREE, type, options);
    const normalScale = options.normalScale ?? (type === "asphalt" ? 0.32 : 0.42);
    return new THREE.MeshStandardMaterial({
        map: maps.map,
        normalMap: maps.normalMap,
        roughnessMap: maps.roughnessMap,
        color: 0xffffff,
        roughness: 1,
        metalness: 0,
        normalScale: new THREE.Vector2(normalScale, normalScale),
        envMapIntensity: 0.35,
        transparent: options.transparent ?? false,
        alphaTest: options.alphaTest ?? 0,
        defines: options.defines ?? {},
        side: options.side ?? THREE.FrontSide
    });
}
