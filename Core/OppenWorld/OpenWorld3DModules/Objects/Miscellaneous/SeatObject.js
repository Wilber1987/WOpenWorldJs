//@ts-check
import { ModernProp } from "../WorldObjectModels.js";

const STAND_KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Escape"];

/**
 * Mueble en el que se puede sentar o acostar el grupo (silla, sofá, cama).
 * No dibuja nada: es la zona interactiva colocada sobre el mueble.
 */
export class SeatObject extends ModernProp {
    /**
     * Devuelve [líder, ...followers]. Por defecto los detecta entre los personajes
     * que se están animando. Puedes sustituirlo si quieres indicarlos a mano.
     * @type {(engine: any, position?: {x: number, z: number} | null) => any[]}
     */
    static getParty = (engine, position) => {
        const now = performance.now();
        const live = [...(globalThis.__liveCharacters ?? [])]
            .filter(([, time]) => now - time < 1000)
            .map(([character]) => character);
        const distance = (c) => position ? Math.hypot(c.x - position.x, c.y - position.z) : 0;

        // Líder: el marcado como tal; si no, el más cercano a la posición del jugador
        const leader = live.find(c => c.partyLeader)
            ?? live.filter(c => !c.isFollower).sort((a, b) => distance(a) - distance(b))[0];
        if (!leader) return [];
        const followers = live
            .filter(c => c !== leader && (c.isFollower || c.partyPosition != null))
            .sort((a, b) => (a.partyPosition ?? 99) - (b.partyPosition ?? 99));
        return [leader, ...followers];
    };

    /**
     * Cómo mover a un personaje. Cámbialo si tu motor guarda la posición en otro sitio.
     * @type {(engine: any, character: any, x: number, y: number) => void}
     */
    static moveCharacter = (engine, character, x, y) => {
        character.x = x;
        character.y = y;
    };

    /**
     * @param {{minX: number, minY: number, maxX: number, maxY: number}} area huella en tiles
     * @param {{x: number, y: number, yaw: number, height: number}[]} spots un puesto por plaza
     * @param {any} [options] pose: "sitting" | "lieDown", interactionLabel...
     */
    constructor(area, spots, options = {}) {
        super(area.minX, area.minY, area.maxX - area.minX, area.maxY - area.minY, {
            interactionRadius: 0.8,
            indicatorHeight: 1.8,
            ...options,
            scale: 1,
            rotation: 0,
            blocks: false,
            // La acción debe existir para que funcionen el indicador y la tecla E
            action: () => this.toggle(),
            showIndicator: true
        });
        this.pose = options.pose ?? "sitting";
        this.interactionLabel = options.interactionLabel ?? (this.pose === "lieDown" ? "Acostarse" : "Sentarse");
        this.spots = spots.map(s => ({ ...s, occupant: null, previous: null }));

        this._onKey = (/** @type {KeyboardEvent} */ e) => {
            if (STAND_KEYS.includes(e.code)) this.releaseParty();
        };
        this._listening = false;
        /** @type {any[]} personajes sentados por la interacción del jugador */
        this._partySeated = [];
    }

    render(engine) {
        if (this.rendered) return;
        this._finishGroup(engine, new engine.THREE.Group(), "Seat");
        // AsingProps guarda el grupo como indicador: se limpia para que se cree el sprite "E"
        this._indicator = null;
    }

    get freeSpots() { return this.spots.filter(s => !s.occupant); }

    toggle() {
        if (this._partySeated.length) this.releaseParty();
        else this.seatParty(this.engine);
    }

    /** Sienta al líder y a los followers que quepan. */
    seatParty(engine) {
        const [leader, ...followers] = SeatObject.getParty(engine, this._getPlayerPosition(engine)).filter(Boolean);
        if (!leader) {
            console.warn("SeatObject: no se detectó al personaje del jugador (define SeatObject.getParty)");
            return false;
        }
        if (!this.seat(leader, engine)) return false;
        this._partySeated = [leader];
        for (const follower of followers) {
            if (!this.freeSpots.length) break;
            if (this.seat(follower, engine)) this._partySeated.push(follower);
        }
        window.addEventListener("keydown", this._onKey);
        this._listening = true;
        return true;
    }

    /** Sienta a un personaje concreto (sirve también para NPCs y cinemáticas). */
    seat(character, engine = this.engine) {
        if (!character.canPose?.(this.pose)) {
            console.warn(`${character.Name} no tiene la animación "${this.pose}"`);
            return false;
        }
        const spot = this.freeSpots[0];
        if (!spot) return false;
        character.seatedOn?.release(character);

        spot.occupant = character;
        spot.previous = { x: character.x, y: character.y };
        character.seatedOn = this;
        SeatObject.moveCharacter(engine, character, spot.x, spot.y);
        character.sitDown(this.pose, spot);
        return true;
    }

    /** Levanta a un personaje y lo devuelve a donde estaba. */
    release(character) {
        const spot = this.spots.find(s => s.occupant === character);
        if (!spot) return;
        spot.occupant = null;
        character.seatedOn = null;
        character.standUp();
        SeatObject.moveCharacter(this.engine, character, spot.previous.x, spot.previous.y);
        this._partySeated = this._partySeated.filter(c => c !== character);
        if (!this._partySeated.length) this._stopListening();
    }

    releaseParty() {
        for (const character of [...this._partySeated]) this.release(character);
        this._stopListening();
    }

    _stopListening() {
        if (!this._listening) return;
        window.removeEventListener("keydown", this._onKey);
        this._listening = false;
    }

    update(engine, delta = 0.016) {
        super.update(engine, delta);
        // Mantiene a los ocupantes en su sitio aunque la lógica de seguimiento los mueva
        for (const spot of this.spots) {
            if (!spot.occupant) continue;
            SeatObject.moveCharacter(engine, spot.occupant, spot.x, spot.y);
            spot.occupant.facingYaw = spot.yaw;
        }
    }

    destroy() {
        for (const spot of this.spots) if (spot.occupant) this.release(spot.occupant);
        this._stopListening();
        super.destroy();
    }
}
