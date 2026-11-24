//@ts-check
import * as THREE from "three";

/**
 * Gestor de mensajes flotantes para el motor 3D.
 * Dibuja burbujas de diálogo sobre personajes en un canvas 2D overlay.
 */
export class FloatingMessageManager {
    /**
     * @param {any} engine - GameEngine3D
     * @param {HTMLCanvasElement} canvas - Canvas overlay para mensajes
     * @param {{
     *   defaultColor?: string,
     *   defaultBgColor?: string,
     *   defaultFontSize?: number,
     *   fadeTime?: number,
     *   verticalOffset?: number
     * }} [options]
     */
    constructor(engine, canvas, options = {}) {
        this.engine = engine;
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        
        this.options = {
            defaultColor: options.defaultColor ?? "#FFFFFF",
            defaultBgColor: options.defaultBgColor ?? "rgba(0, 0, 0, 0.85)",
            defaultFontSize: options.defaultFontSize ?? 14,
            fadeTime: options.fadeTime ?? 500,
            verticalOffset: options.verticalOffset ?? 2.2 // Altura sobre el personaje
        };

        // Sincronizar tamaño con el canvas principal
        this._resizeObserver = new ResizeObserver(() => this._resize());
        this._resizeObserver.observe(canvas);
        this._resize();
    }

    /**
     * Sincroniza el tamaño del canvas overlay con el canvas 3D.
     * @private
     */
    _resize() {
        const rect = this.canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        this.canvas.width = Math.floor(rect.width * dpr);
        this.canvas.height = Math.floor(rect.height * dpr);
        this.ctx?.scale(dpr, dpr);
    }

    /**
     * Dibuja todos los mensajes flotantes activos.
     * Debe llamarse en cada frame después del render 3D.
     */
    draw() {
        if (!this.ctx || !this.engine.currentMap) return;

        const ctx = this.ctx;
        const w = this.canvas.width / (window.devicePixelRatio || 1);
        const h = this.canvas.height / (window.devicePixelRatio || 1);

        // Limpiar canvas
        ctx.clearRect(0, 0, w, h);

        // Recopilar todos los personajes
        const allChars = new Set([
            this.engine.SelectedCharacter,
            ...(this.engine.Characters ?? []),
            ...(this.engine.currentMap.NPCs ?? [])
        ]);

        const now = performance.now();

        for (const char of allChars) {
            if (!char?.floatingMessage) continue;

            const msg = char.floatingMessage;
            const elapsed = now - msg.startTime;

            // Limpiar mensaje si expiró
            if (elapsed > msg.duration) {
                char.floatingMessage = null;
                continue;
            }

            // Calcular posición en pantalla
            const screenPos = this._projectToScreen(char);
            if (!screenPos) continue;

            // Fade-out en los últimos ms
            let alpha = 1;
            if (elapsed > msg.duration - this.options.fadeTime) {
                alpha = Math.max(0, (msg.duration - elapsed) / this.options.fadeTime);
            }

            this._drawBubble(ctx, screenPos.x, screenPos.y, msg, alpha);
        }
    }

    /**
     * Proyecta la posición 3D del personaje a coordenadas de pantalla.
     * @param {any} character
     * @returns {{x: number, y: number} | null}
     * @private
     */
    _projectToScreen(character) {
        const camera = this.engine.renderer?.camera;
        if (!camera) return null;

        // Posición en mundo 3D (map.x -> world.x, map.y -> world.z)
        const worldPos = new THREE.Vector3(
            character.x ?? 0,
            this.options.verticalOffset, // Altura sobre el suelo
            character.y ?? 0
        );

        // Proyectar a coordenadas normalizadas de la cámara [-1, 1]
        worldPos.project(camera);

        // Verificar si está detrás de la cámara
        if (worldPos.z > 1) return null;

        // Convertir a píxeles del canvas
        const rect = this.canvas.getBoundingClientRect();
        const x = (worldPos.x * 0.5 + 0.5) * rect.width;
        const y = (-worldPos.y * 0.5 + 0.5) * rect.height;

        return { x, y };
    }

    /**
     * Dibuja una burbuja de diálogo con texto.
     * @param {CanvasRenderingContext2D} ctx
     * @param {number} px - Posición X en pantalla
     * @param {number} py - Posición Y en pantalla (base de la burbuja)
     * @param {any} msg - Objeto floatingMessage
     * @param {number} alpha - Opacidad (0-1)
     * @private
     */
    _drawBubble(ctx, px, py, msg, alpha) {
        ctx.save();
        ctx.globalAlpha = alpha;

        const fontSize = msg.fontSize ?? this.options.defaultFontSize;
        ctx.font = `bold ${fontSize}px Arial, sans-serif`;

        const textWidth = ctx.measureText(msg.text).width;
        const padding = 12;
        const bubbleW = textWidth + padding * 2;
        const bubbleH = fontSize + padding * 1.5;
        const bubbleX = px - bubbleW / 2;
        const bubbleY = py - bubbleH - 10; // 10px de margen sobre la cabeza

        // Fondo de la burbuja (rectángulo redondeado)
        ctx.fillStyle = msg.bgColor || this.options.defaultBgColor;
        const r = 8;
        ctx.beginPath();
        ctx.moveTo(bubbleX + r, bubbleY);
        ctx.lineTo(bubbleX + bubbleW - r, bubbleY);
        ctx.quadraticCurveTo(bubbleX + bubbleW, bubbleY, bubbleX + bubbleW, bubbleY + r);
        ctx.lineTo(bubbleX + bubbleW, bubbleY + bubbleH - r);
        ctx.quadraticCurveTo(bubbleX + bubbleW, bubbleY + bubbleH, bubbleX + bubbleW - r, bubbleY + bubbleH);
        ctx.lineTo(bubbleX + r, bubbleY + bubbleH);
        ctx.quadraticCurveTo(bubbleX, bubbleY + bubbleH, bubbleX, bubbleY + bubbleH - r);
        ctx.lineTo(bubbleX, bubbleY + r);
        ctx.quadraticCurveTo(bubbleX, bubbleY, bubbleX + r, bubbleY);
        ctx.closePath();
        ctx.fill();

        // Borde sutil
        ctx.strokeStyle = "rgba(255, 255, 255, 0.3)";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Flecha apuntando hacia abajo (hacia el personaje)
        ctx.fillStyle = msg.bgColor || this.options.defaultBgColor;
        ctx.beginPath();
        ctx.moveTo(px - 6, bubbleY + bubbleH);
        ctx.lineTo(px, bubbleY + bubbleH + 8);
        ctx.lineTo(px + 6, bubbleY + bubbleH);
        ctx.closePath();
        ctx.fill();

        // Texto con sombra
        ctx.fillStyle = msg.color || this.options.defaultColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
        ctx.shadowBlur = 2;
        ctx.shadowOffsetY = 1;

        ctx.fillText(msg.text, px, bubbleY + bubbleH / 2);

        ctx.restore();
    }

    /**
     * Limpia recursos.
     */
    dispose() {
        this._resizeObserver?.disconnect();
    }
}