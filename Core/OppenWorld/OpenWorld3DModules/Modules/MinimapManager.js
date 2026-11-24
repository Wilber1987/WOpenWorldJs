//@ts-check
import * as THREE from "three";

/**
 * Gestor del minimapa para el motor 3D.
 * Dibuja en un canvas 2D overlay mostrando:
 * - Fondo del mapa (zona caminable por defecto)
 * - Calles y caminos (zonas caminables especiales)
 * - Estructuras que bloquean movimiento
 * - NPCs, jugador y followers
 * - Viewport de la cámara
 */
export class MinimapManager {
    /**
     * @param {any} engine - GameEngine3D
     * @param {HTMLCanvasElement} canvas - Canvas del minimapa
     * @param {{
     *   width?: number,
     *   height?: number,
     *   backgroundColor?: string,
     *   walkableColor?: string,
     *   streetColor?: string,
     *   blockedColor?: string,
     *   npcColor?: string,
     *   playerColor?: string,
     *   followerColor?: string,
     *   viewportColor?: string,
     *   showLegend?: boolean
     * }} [options]
     */
    constructor(engine, canvas, options = {}) {
        this.engine = engine;
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        
        this.options = {
            width: options.width ?? 250,
            height: options.height ?? 250,
            backgroundColor: options.backgroundColor ?? 'rgba(255, 255, 255, 0.03)', // Verde oscuro (césped)
            walkableColor: options.walkableColor ?? '#4a5a4a',     // Verde más claro
            streetColor: options.streetColor ?? '#555555',          // Gris (asfalto)
            blockedColor: options.blockedColor ?? '#8b4513',        // Marrón (edificios)
            npcColor: options.npcColor ?? '#ff6b6b',
            playerColor: options.playerColor ?? '#4af',
            followerColor: options.followerColor ?? '#ffa500',
            viewportColor: options.viewportColor ?? 'rgba(255, 255, 255, 0.01)',
            showLegend: options.showLegend ?? true
        };

        this.canvas.width = this.options.width;
        this.canvas.height = this.options.height;

        // Click handler para navegación
        this._onClickBound = this._onClick.bind(this);
        this.canvas.addEventListener('click', this._onClickBound);
    }

    /**
     * Dibuja el minimapa completo.
     * Debe llamarse en cada frame después del render 3D.
     */
    draw() {
        const map = this.engine.currentMap;
        if (!map || !this.ctx) return;

        const ctx = this.ctx;
        const w = this.canvas.width;
        const h = this.canvas.height;

        // Limpiar canvas
        ctx.clearRect(0, 0, w, h);

        // 1. Fondo base (zona caminable por defecto)
        ctx.fillStyle = this.options.backgroundColor;
        ctx.fillRect(0, 0, w, h);

        // Escalas: mapa completo -> canvas
        const scaleX = w / map.w;
        const scaleY = h / map.h;

        // 2. Dibujar calles y caminos (zonas caminables especiales)
        this._drawStreets(ctx, map, scaleX, scaleY);

        // 3. Dibujar objetos que bloquean movimiento
        this._drawBlockedAreas(ctx, map, scaleX, scaleY);

        // 4. Dibujar NPCs
        this._drawNPCs(ctx, map, scaleX, scaleY);

        // 5. Dibujar followers
        this._drawFollowers(ctx, scaleX, scaleY);

        // 6. Dibujar jugador
        this._drawPlayer(ctx, scaleX, scaleY);

        // 7. Dibujar viewport de la cámara
        this._drawViewport(ctx, map, scaleX, scaleY);

        // 8. Leyenda (opcional)
        if (this.options.showLegend) {
            this._drawLegend(ctx);
        }
    }

    /**
     * Dibuja calles y caminos (objetos con blocksMovement = false y tipo street/path).
     * @private
     */
    _drawStreets(ctx, map, scaleX, scaleY) {
        ctx.fillStyle = this.options.streetColor;
        
        for (const obj of map.objects) {
            if (!obj.rendered) continue;
            
            // Detectar si es una calle/camino (no bloquea movimiento)
            const isStreet = 
                !obj.blocksMovement && 
                (obj.constructor.name.includes('Street') || 
                 obj.constructor.name.includes('Path') ||
                 obj.constructor.name.includes('Crosswalk') ||
                 obj.layer === 'ground');

            if (isStreet) {
                const x = obj.x * scaleX;
                const y = obj.y * scaleY;
                const w = (obj.w ?? 1) * scaleX;
                const h = (obj.h ?? 1) * scaleY;

                ctx.fillRect(x, y, w, h);
            }
        }
    }

    /**
     * Dibuja objetos que bloquean movimiento (edificios, paredes, etc).
     * @private
     */
    _drawBlockedAreas(ctx, map, scaleX, scaleY) {
        ctx.fillStyle = this.options.blockedColor;
        
        for (const obj of map.objects) {
            if (!obj.rendered) continue;
            if (!obj.blocksMovement) continue; // Solo objetos que bloquean
            
            const x = obj.x * scaleX;
            const y = obj.y * scaleY;
            const w = (obj.w ?? 1) * scaleX;
            const h = (obj.h ?? 1) * scaleY;

            ctx.fillRect(x, y, w, h);

            // Borde sutil para mejor definición
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
            ctx.lineWidth = 0.5;
            ctx.strokeRect(x, y, w, h);
        }
    }

    /**
     * @private
     */
    _drawNPCs(ctx, map, scaleX, scaleY) {
        ctx.fillStyle = this.options.npcColor;

        for (const npc of map.NPCs) {
            if (npc.isFollower) continue;
            if ((npc.Stats?.hp ?? 1) <= 0) continue;

            const mapData = npc.MapData?.find(d => d.name === map.name);
            
            if (mapData?.rendered instanceof Function && !mapData.rendered()) {
                continue;
            }

            const x = (mapData?.posX ?? npc.x) * scaleX;
            const y = (mapData?.posY ?? npc.y) * scaleY;

            // Dibujar como punto con borde
            ctx.beginPath();
            ctx.arc(x, y, 3, 0, Math.PI * 2);
            ctx.fill();
            
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
            ctx.lineWidth = 1;
            ctx.stroke();
        }
    }

    /**
     * @private
     */
    _drawFollowers(ctx, scaleX, scaleY) {
        ctx.fillStyle = this.options.followerColor;

        const followers = this.engine.Characters?.filter(c => c.isFollower) ?? [];
        
        for (const follower of followers) {
            const x = follower.x * scaleX;
            const y = follower.y * scaleY;

            ctx.beginPath();
            ctx.arc(x, y, 2.5, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    /**
     * @private
     */
    _drawPlayer(ctx, scaleX, scaleY) {
        const player = this.engine.SelectedCharacter;
        if (!player) return;

        const x = player.x * scaleX;
        const y = player.y * scaleY;

        // Círculo exterior (glow)
        ctx.fillStyle = 'rgba(68, 170, 255, 0.3)';
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();

        // Círculo interior (jugador)
        ctx.fillStyle = this.options.playerColor;
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();

        // Borde blanco
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }

    /**
     * Dibuja el viewport de la cámara como un rectángulo.
     * @private
     */
    _drawViewport(ctx, map, scaleX, scaleY) {
        const camera = this.engine.renderer?.camera;
        if (!camera) return;

        ctx.strokeStyle = this.options.viewportColor;
        ctx.lineWidth = 2;

        const target = this.engine.renderer?.target ?? new THREE.Vector3();
        const distance = this.engine.renderer?.cameraDistance ?? 10;
        
        const fovRad = (camera.fov * Math.PI) / 180;
        const viewportHeight = 2 * distance * Math.tan(fovRad / 2);
        const viewportWidth = viewportHeight * camera.aspect;

        const centerX = target.x * scaleX;
        const centerY = target.z * scaleY;
        const w = viewportWidth * scaleX;
        const h = viewportHeight * scaleY;

        ctx.strokeRect(
            centerX - w / 2,
            centerY - h / 2,
            w,
            h
        );
    }

    /**
     * Dibuja una leyenda explicativa en la esquina.
     * @private
     */
    _drawLegend(ctx) {
        return
        const x = 10;
        const y = this.canvas.height - 70;
        const boxSize = 12;
        const spacing = 18;

        ctx.font = '10px Arial';
        ctx.textBaseline = 'middle';

        // Fondo semi-transparente
        ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.fillRect(x - 5, y - 5, 100, 65);

        // // Calles
        // ctx.fillStyle = this.options.streetColor;
        // ctx.fillRect(x, y, boxSize, boxSize);
        // ctx.fillStyle = '#fff';
        // ctx.fillText('Calles', x + boxSize + 5, y + boxSize / 2);

        // // Bloqueado
        // ctx.fillStyle = this.options.blockedColor;
        // ctx.fillRect(x, y + spacing, boxSize, boxSize);
        // ctx.fillStyle = '#fff';
        // ctx.fillText('Edificios', x + boxSize + 5, y + spacing + boxSize / 2);

        // // Jugador
        // ctx.fillStyle = this.options.playerColor;
        // ctx.beginPath();
        // ctx.arc(x + boxSize / 2, y + spacing * 2 + boxSize / 2, 4, 0, Math.PI * 2);
        // ctx.fill();
        // ctx.fillStyle = '#fff';
        // ctx.fillText('Jugador', x + boxSize + 5, y + spacing * 2 + boxSize / 2);
    }

    /**
     * Handler de click para navegar con el minimapa.
     * @private
     */
    _onClick(event) {
        const map = this.engine.currentMap;
        if (!map) return;

        const rect = this.canvas.getBoundingClientRect();
        const canvasX = event.clientX - rect.left;
        const canvasY = event.clientY - rect.top;

        const scaleX = this.canvas.width / map.w;
        const scaleY = this.canvas.height / map.h;

        const mapX = canvasX / scaleX;
        const mapY = canvasY / scaleY;

        // Mover el target de la cámara a esa posición
        if (this.engine.renderer?.target) {
            this.engine.renderer.target.set(mapX, 0, mapY);
            this.engine.renderer.updateCameraPose?.();
        }
    }

    /**
     * Limpia recursos.
     */
    dispose() {
        this.canvas.removeEventListener('click', this._onClickBound);
    }
}