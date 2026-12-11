//@ts-check

import { NPCBehaviorSystem } from "./NPCBehaviorSystem.js";
import { NPCInteractionAdapter } from "./NPCInteractionAdapter.js";

export class NPCController {
    /**
     * @param {any} module
     */
    constructor(module) {
        this.module = module;
        this.map = null;

        /** @type {Map<any, NPCInteractionAdapter>} */
        this.adapters = new Map();
    }

    /**
     * @param {any} map
     */
    onMapEntered(map) {
        this.map = map;
        this.adapters.clear();

        const npcs = map?.NPCs ?? [];

        for (const npc of npcs) {
            if (npc.isFollower) continue;

            const mapData = this._getMapData(npc);

            if (mapData) {
                npc.x = mapData.posX ?? npc.x;
                npc.y = mapData.posY ?? npc.y;
            }

            // Rumbo 3D limpio al entrar al mapa (vuelve a la orientación original).
            this.module.engine.renderer?.model3d?.resetFacing?.(npc);
            this.module.visuals.resetGround?.(npc);

            npc.state = npc.state ?? "idle";
            npc.direction =
                mapData?.direction ??
                npc.direction ??
                "down";

            this._ensureSprites(npc);

            const hasInteraction =
                mapData?.action ||
                mapData?.Action ||
                mapData?.ActionQuestion ||
                npc.Action ||
                npc.ActionQuestion;

            if (hasInteraction) {
                this.adapters.set(
                    npc,
                    new NPCInteractionAdapter(npc, mapData ?? {}, this.module)
                );
            }
        }
        this._syncFollowerAdapters();
    }

    /**
     * @param {any} npc
     */
    _getMapData(npc) {
        if (!this.map || !npc?.MapData) return null;
        return npc.MapData.find(d => d.name === this.map.name) ?? null;
    }

    /**
     * @param {any} npc
     */
    _ensureSprites(npc) {
        if (!npc) return;

        if (npc.isBasicRegistered) {
            this.module.visuals.update(npc, {
                visible: this.isVisible(npc),
                height: this.module.options.npcHeight
            });
            return;
        }

        const isFullPerspective =
            this.module.engine.view?.Config?.isFullPerspective ?? false;

        Promise.resolve(npc.ChargeBasicSprites?.(isFullPerspective))
            .catch(err => {
                console.warn("Error cargando sprites de NPC", npc?.Name, err);
            })
            .finally(() => {
                this.module.visuals.update(npc, {
                    visible: this.isVisible(npc),
                    height: this.module.options.npcHeight
                });
            });
    }

    /**
     * @param {any} npc
     */
    isVisible(npc) {
        if (!npc) return false;
        if (npc.isFollower) return false;
        if (npc.Stats?.hp <= 0) return false;

        const mapData = this._getMapData(npc);

        if (
            mapData?.rendered instanceof Function &&
            mapData.rendered() === false
        ) {
            return false;
        }

        return true;
    }

    getVisibleNPCs() {
        return (this.map?.NPCs ?? [])
            .filter(npc => !npc.isFollower && this.isVisible(npc));
    }

    // En NPCController.js

    /**
     * @param {number} dt
     */
    update(dt) {
        this._syncFollowerAdapters();
        const npcs = this.map?.NPCs ?? [];

        for (const npc of npcs) {
            if (npc.isFollower) {
                continue
            };

            const visible = this.isVisible(npc);
            const mapData = this._getMapData(npc);

            if (visible) {
                // 1. 🧠 EJECUTAR CEREBRO (AI/Script)
                // Esto modifica npc.x, npc.y, npc.direction, npc.state
                NPCBehaviorSystem.update(npc, this.module.engine, dt, mapData);

                // 2. 🏃 ACTUALIZAR ANIMACIÓN
                // Ahora usamos el estado real (walk/idle) definido por la AI
                try {
                    const isMoving = npc.state === "walk";
                    npc.updateAnimation?.(dt, isMoving);
                } catch (error) {
                    console.warn("Error animación NPC", npc?.Name, error);
                }
            }

            // 3. 🎨 ACTUALIZAR VISUAL 3D
            // Los NPC con modelo 3D NO siguen el giro de la cámara:
            // mantienen la orientación original y solo giran hacia el jugador
            // mientras la interacción está disponible (indicador visible).
            const adapter = this.adapters.get(npc);
            const interacting = Boolean(adapter?.isNear && adapter.hasAction());
            const player = interacting
                ? this.module.engine.getPlayerWorldPosition?.()
                : null;

            this.module.visuals.update(npc, {
                visible,
                height: this.module.options.npcHeight,
                modelOrientation: player
                    ? { x: player.x, y: player.z }
                    : "original"
            });
        }

        // 4. 🖐️ ACTUALIZAR INTERACCIÓN (Proximidad)

        for (const adapter of this.adapters.values()) {
            const ok = this.isInteractable(adapter.npc);
            if (ok) adapter.update(this.module.engine, dt);
            else { adapter.isNear = false; adapter.interactionDistance = Infinity; }

            const showHint = ok && adapter.isNear && adapter.hasAction();
            this.module.visuals.setIndicator(adapter.npc, showHint, adapter.interactionKey);
        }
    }

    getInteractionCandidates() {
        return [...this.adapters.values()]
            .filter(adapter => this.isInteractable(adapter.npc));
    }

    clear() {
        this.adapters.clear();
        this.map = null;
    }

    _followers() {
        const set = new Set();
        for (const c of this.module.engine.Characters ?? []) if (c.isFollower) set.add(c);
        for (const n of this.map?.NPCs ?? []) if (n.isFollower) set.add(n);
        return [...set];
    }

    _hasInteraction(npc, mapData) {
        return Boolean(
            mapData?.action || mapData?.Action || mapData?.ActionQuestion ||
            npc.Action || npc.ActionQuestion
        );
    }

    /** Crea/elimina adapters de followers según el grupo actual. */
    _syncFollowerAdapters() {
        const followers = this._followers();
        const present = new Set(followers);

        for (const npc of [...this.adapters.keys()]) {
            if (npc.isFollower && !present.has(npc)) {
                this.module.visuals.setIndicator(npc, false);
                this.adapters.delete(npc);
            }
        }
        for (const f of followers) {
            if (this.adapters.has(f)) continue;
            const mapData = this._getMapData(f);
            if (this._hasInteraction(f, mapData)) {
                this.adapters.set(f, new NPCInteractionAdapter(f, mapData ?? {}, this.module));
            }
        }
    }

    /** Visible para el mundo (NPCs) o en pie (followers, que dibuja FollowerController). */
    isInteractable(npc) {
        if (!npc) return false;
        if (npc.isFollower) return (npc.Stats?.hp ?? 1) > 0;
        return this.isVisible(npc);
    }
}
