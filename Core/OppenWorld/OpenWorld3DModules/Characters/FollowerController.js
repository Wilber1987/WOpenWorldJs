//@ts-check

// 👇 1. IMPORTAR EL UTILITARIO COMPARTIDO (ajusta la ruta si es necesario)
import { CameraDirectionUtil } from "./CameraDirectionUtil.js";

export class FollowerController {
    /**
     * @param {any} module
     */
    constructor(module) {
        this.module = module;
        /** @type {{x:number,y:number}|null} */
        this._lastLeaderPos = null;
        /** Estado interno por follower (histéresis). */
        this._states = new WeakMap();
        /** Rumbo del líder en MUNDO (yaw = atan2(dx, dy)). No depende de la cámara. */
        this._leaderHeading = null;
    }

    /**
     * @param {any} follower
     */
    _state(follower) {
        let st = this._states.get(follower);
        if (!st) {
            st = { moving: false, heading: NaN };
            this._states.set(follower, st);
        }
        return st;
    }

    getFollowers() {
        const engine = this.module.engine;
        const set = new Set();

        for (const character of engine.Characters ?? []) {
            if (character.isFollower) set.add(character);
        }

        for (const npc of engine.currentMap?.NPCs ?? []) {
            if (npc.isFollower) set.add(npc);
        }

        return [...set];
    }

    /** Obligatorio al cambiar de mapa / teletransportar. */
    resetTracking() {
        this._lastLeaderPos = null;
        this._leaderHeading = null;
    }

    /**
     * Rumbo en MUNDO de un personaje. Usa `facingYaw`; si aún no existe,
     * lo deriva UNA vez de su dirección actual (único uso de la cámara).
     * @param {any} character
     */
    _headingOf(character) {
        if (Number.isFinite(character?.facingYaw)) return character.facingYaw;
        const engine = this.module.engine;
        try {
            const a = CameraDirectionUtil.getWorldAdvance(
                engine.THREE, engine.renderer.camera, character?.direction ?? "down"
            );
            if (Math.abs(a.x) > 1e-6 || Math.abs(a.z) > 1e-6) return Math.atan2(a.x, a.z);
        } catch { /* sin cámara válida */ }
        return 0;
    }

    /** Interpola ángulos por el camino corto. */
    _lerpAngle(a, b, t) {
        let d = b - a;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        return a + d * t;
    }

    /**
     * @param {any} leader
     */
    snapToLeader(leader) {
        if (!leader) return;

        this.resetTracking();

        const spacing = this.module.options.followerSpacing ?? 1.2;

        const heading = this._headingOf(leader);
        this._leaderHeading = heading;
        let prevX = leader.x, prevY = leader.y;

        for (const follower of this.getFollowers()) {
            if (typeof follower.follow === "function") {
                follower.follow(leader);
            } else {
                const pos = this._behind(prevX, prevY, heading, spacing);
                follower.x = pos.x;
                follower.y = pos.y;
            }
            prevX = follower.x;
            prevY = follower.y;

            follower.direction = leader.direction ?? "down";

            // Modelo 3D: hereda el rumbo en mundo del líder y reinicia el rastreo.
            this.module.engine.renderer?.model3d?.resetFacing?.(follower);
            if (Number.isFinite(leader.facingYaw)) {
                follower.facingYaw = leader.facingYaw;
            }

            follower.state = "idle";
            follower.animFrame = 0;
            follower.animTimer = 0;

            // 🔑 Sin histéresis residual tras el snap
            const st = this._state(follower);
            st.moving = false;
            st.heading = heading;
        }
    }

    /**
     * @param {any} leader
     * @param {number} dt
     * @param {boolean} leaderMoving
     */
    update(leader, dt, leaderMoving) {
        if (!leader) return;

        dt = Math.min(Math.max(dt, 0), 0.05);
        if (dt <= 0) return;

        const opts = this.module.options;

        const spacing = opts.followerSpacing ?? 1.2;
        const catchUp = opts.followerCatchUp ?? 1.35;
        const responsiveness = opts.followerResponsiveness ?? 8;

        // ── Umbrales de histéresis ──
        const START_SPEED = opts.followerStartSpeed ?? 0.35;
        const STOP_SPEED = opts.followerStopSpeed ?? 0.12;
        const DIR_MIN = opts.followerDirMinSpeed ?? 0.50;
        const ARRIVE_EPS = opts.followerArriveEpsilon ?? 0.04;
        // Zona muerta: si el líder está quieto y el follower ya está cerca, no corrige.
        const DEAD_ZONE = opts.followerDeadZone ?? 0.3;
        const DIR_MARGIN = opts.followerDirMarginRad ?? 0.12;

        // Misma fórmula de velocidad que el motor: caminar se reduce sobre la
        // base (walkSpeedMultiplier) y correr es caminar * runSpeedMultiplier.
        // Los seguidores usan la velocidad efectiva del líder para poder seguirlo.
        const engine = this.module.engine;
        const engineOpts = engine?.options ?? {};
        const baseSpeed = leader.speed ?? opts.moveSpeed ?? 3;
        const walkSpeed = baseSpeed * (opts.walkSpeedMultiplier ?? engineOpts.walkSpeedMultiplier ?? 0.75);
        const leaderSpeed = engine?.isRunning
            ? walkSpeed * (engine.runSpeedMultiplier ?? 2)
            : walkSpeed;
        const maxSpeed = leaderSpeed * catchUp;

        // Velocidad real del líder (feedforward)
        const lp = this._lastLeaderPos;
        const lvx = lp ? (leader.x - lp.x) / dt : 0;
        const lvy = lp ? (leader.y - lp.y) / dt : 0;
        this._lastLeaderPos = { x: leader.x, y: leader.y };

        const leaderSettled = Math.hypot(lvx, lvy) < STOP_SPEED;

        // 🧭 Rumbo del líder en MUNDO: solo cambia si de verdad se desplazó.
        // Girar la cámara no lo toca, así que nadie se reacomoda por eso.
        if (this._leaderHeading == null) this._leaderHeading = this._headingOf(leader);
        const leaderStep = Math.hypot(lvx, lvy) * dt;
        if (!leaderSettled && leaderStep < 4) {          // <4: ignora teletransportes
            this._leaderHeading = Number.isFinite(leader.facingYaw)
                ? leader.facingYaw
                : Math.atan2(lvx, lvy);
        }

        // Cadena de seguimiento
        let prevX = leader.x;
        let prevY = leader.y;
        let prevDir = leader.direction ?? "down";
        let prevYaw = this._leaderHeading;
        let chainStill = leaderSettled;   // nadie delante se está moviendo

        for (const follower of this.getFollowers()) {
            // Aliado caído (hp <= 0): se queda tumbado donde está y no sigue al líder.
            // La cadena de seguimiento continúa con el último aliado en pie.
            if (Number(follower.Stats?.hp ?? 1) <= 0) {
                try {
                    follower.updateAnimation?.(dt, false);
                } catch (error) {
                    console.warn("Error animación follower caído", follower?.Name, error);
                }
                this.module.visuals.update(follower, {
                    visible: true,
                    height: opts.playerHeight ?? 1.6
                });
                continue;
            }

            // Sentado o acostado (o con el líder sentado): se queda donde está.
            // La posición de los sentados la fija su mueble.
            if (follower.seatPose || leader.seatPose) {
                this._state(follower).moving = false;
                try {
                    follower.updateAnimation?.(dt, false);
                } catch (error) {
                    console.warn("Error animación follower sentado", follower?.Name, error);
                }
                this.module.visuals.update(follower, {
                    visible: true,
                    height: opts.playerHeight ?? 1.6
                });
                continue;
            }

            const st = this._state(follower);
            if (!Number.isFinite(st.heading)) st.heading = prevYaw;

            // Objetivo: detrás de la espalda del anterior, según su rumbo en mundo.
            const target = this._behind(prevX, prevY, prevYaw, spacing);
            const ox = follower.x, oy = follower.y;

            const dx = target.x - follower.x;
            const dy = target.y - follower.y;
            const dist = Math.hypot(dx, dy);

            // Resorte + feedforward
            const vx = dx * responsiveness + lvx;
            const vy = dy * responsiveness + lvy;
            const desired = Math.hypot(vx, vy);

            let speedNow = 0;

            // ── 1) SNAP DE LLEGADA ──
            if (dist <= ARRIVE_EPS && leaderSettled) {
                follower.x = target.x;
                follower.y = target.y;
                speedNow = 0;
            } else if (!st.moving && chainStill && dist < DEAD_ZONE) {
                // Quieto y cerca: no se corrige hasta que el líder se mueva.
                speedNow = 0;
            } else if (desired > 1e-6 && dist > 1e-6) {
                const speed = Math.min(desired, maxSpeed);
                const step = Math.min(speed * dt, dist);

                follower.x += (vx / desired) * step;
                follower.y += (vy / desired) * step;

                speedNow = step / dt;
            }

            // ── 2) HISTÉRESIS walk / idle ──
            if (!st.moving && speedNow > START_SPEED) {
                st.moving = true;
            } else if (st.moving && speedNow < STOP_SPEED) {
                st.moving = false;
            }

            // ── 2b) Rumbo en mundo del follower (para el siguiente de la cadena) ──
            if (st.moving && speedNow > DIR_MIN) {
                const mx = follower.x - ox, my = follower.y - oy;
                if (Math.hypot(mx, my) > 1e-6) {
                    st.heading = this._lerpAngle(
                        st.heading, Math.atan2(mx, my), 1 - Math.exp(-10 * dt)
                    );
                }
            } else if (!st.moving) {
                // Quieto: se alinea con el rumbo del de adelante (gira en el sitio).
                // El modelo 3D lee facingYaw; sin esto conserva el último vector
                // de movimiento, que tras un frenazo puede apuntar a cualquier lado.
                st.heading = this._lerpAngle(
                    st.heading, prevYaw, 1 - Math.exp(-(opts.followerTurnSpeed ?? 8) * dt)
                );
                follower.facingYaw = st.heading;
            }

            // ── 3) DIRECCIÓN DEL SPRITE (relativa a cámara, solo visual) ──
            if (!st.moving) {
                // ✅ Llegó: se alinea EN EL MISMO FRAME con el de delante.
                follower.direction = prevDir;
            } else if (speedNow > DIR_MIN) {
                // 👇 Usa el utilitario compartido para dirección relativa a cámara
                const candidate = this._directionFromVector(
                    vx, vy, follower.direction
                );

                if (
                    candidate !== follower.direction &&
                    this._needsTurn(follower.direction, vx, vy, DIR_MARGIN)
                ) {
                    follower.direction = candidate;
                }
            }

            // Refleja el modo correr para que el follower también cambie
            // la animación de walk a run.
            follower.isRunning = Boolean(engine?.isRunning);

            try {
                follower.updateAnimation?.(dt, st.moving);
            } catch (error) {
                console.warn("Error animación follower", follower?.Name, error);
            }

            this.module.visuals.update(follower, {
                visible: (follower.Stats?.hp ?? 1) > 0,
                height: opts.playerHeight ?? 1.6
            });

            prevX = follower.x;
            prevY = follower.y;
            prevDir = follower.direction;
            prevYaw = st.heading;
            chainStill = chainStill && !st.moving;
        }
    }

    /**
     * ¿El vector de movimiento se salió del sector de la dirección actual
     * más un margen? (histéresis angular, AHORA RELATIVA A CÁMARA)
     * @param {string} currentDir
     * @param {number} vx
     * @param {number} vy
     * @param {number} marginRad
     */
    _needsTurn(currentDir, vx, vy, marginRad) {
        const len = Math.hypot(vx, vy);
        if (len < 1e-6) return false;

        const engine = this.module.engine;
        const camera = engine.renderer.camera;
        const THREE = engine.THREE;

        // 1. Proyectar vector de movimiento a coordenadas de pantalla
        const movement = new THREE.Vector3(vx, 0, vy);
        if (movement.lengthSq() < 1e-8) return false;
        movement.normalize();

        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
        right.y = 0; right.normalize();

        const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
        up.y = 0;
        if (up.lengthSq() < 1e-8) up.set(0, 0, -1);
        else up.normalize();

        // Componentes del movimiento en el espacio de la cámara
        const cx = movement.dot(right);
        const cy = movement.dot(up);

        // 2. Calcular ángulo relativo a pantalla (0 = arriba, horario positivo)
        const angle = Math.atan2(cx, -cy);
        const center = this._angleOf(currentDir);

        let delta = angle - center;
        while (delta > Math.PI) delta -= 2 * Math.PI;
        while (delta < -Math.PI) delta += 2 * Math.PI;

        const full = engine.view?.Config?.isFullPerspective ?? false;
        const halfSector = full ? Math.PI / 8 : Math.PI / 4; // 22.5° u 45°

        return Math.abs(delta) > halfSector + marginRad;
    }

    /**
     * Ángulo central de cada dirección (0 = up, horario positivo).
     * @param {string} dir
     */
    _angleOf(dir) {
        switch (dir) {
            case "up": return 0;
            case "up_right": return Math.PI / 4;
            case "right": return Math.PI / 2;
            case "down_right": return 3 * Math.PI / 4;
            case "down": return Math.PI;
            case "down_left": return -3 * Math.PI / 4;
            case "left": return -Math.PI / 2;
            case "up_left": return -Math.PI / 4;
            default: return 0;
        }
    }

    /**
     * Dirección del sprite RELATIVA A CÁMARA (delegado al utilitario compartido).
     * @param {number} dx - delta en map.x
     * @param {number} dy - delta en map.y (world.z)
     * @param {string} fallback
     */
    _directionFromVector(dx, dy, fallback) {
        return CameraDirectionUtil.getRelativeDirection(
            this.module.engine.THREE,
            this.module.engine.renderer.camera,
            dx,
            dy,
            fallback,
            this.module.engine.view?.Config?.isFullPerspective ?? false
        );
    }

    /**
     * Punto DETRÁS de un personaje según su rumbo en MUNDO.
     * Forward = (sin yaw, cos yaw) en (map.x, map.y). No usa la cámara.
     * @param {number} x
     * @param {number} y
     * @param {number} yaw
     * @param {number} offset  tiles
     */
    _behind(x, y, yaw, offset) {
        return { x: x - Math.sin(yaw) * offset, y: y - Math.cos(yaw) * offset };
    }
}
