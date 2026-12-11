//@ts-check

import { VisualNovelEngine } from "../VisualNovel/VisualNovelEngine.js";
import { WorldTimeSystem } from "../OppenWorld/OpenWorld3DModules/Modules/WorldTimeSystem.js";

/**
 * @typedef {Object} CurrentTime
 * @property {number} hour
 * @property {number} day
 * @property {string} weekDay
 * @property {string} season
 */

/**
 * Wrapper de WorldTimeSystem para la VisualNovelEngine.
 * 
 * Toda la lógica vive en WorldTimeSystem (propiedad del GameEngine3D).
 * Esta clase solo ofrece la API que el código de VN ya usaba
 * (`isMonday()`, `advanceTime()`, `getFormattedHour()`, etc.).
 */
export class TimeSystem {
    /**
     * @param {VisualNovelEngine} vnEngine
     * @param {WorldTimeSystem} worldTime - La instancia única del mundo 3D.
     */
    constructor(vnEngine, worldTime) {
        this.vnEngine = vnEngine;

        /** @type {WorldTimeSystem} Fuente única de verdad del tiempo */
        this.world = worldTime;

        // Compatibilidad retro: código antiguo lee `currentTime`.
        // Es un getter vivo, siempre refleja el estado real del WorldTimeSystem.
        Object.defineProperty(this, 'currentTime', {
            get: () => this.world.getTime(),
            enumerable: true,
            configurable: true
        });
    }

    // === Delegación pura a WorldTimeSystem ===

    /** @param {number} hoursToAdd */
    advanceTime(hoursToAdd = 1) {
        this.world.advanceTime(hoursToAdd);

        // La VN limpia menús al avanzar tiempo (dormir, viajar, etc.)
        this.vnEngine.clearMenus?.();
        if (this.vnEngine.UI?.isConnected && this.vnEngine.currentScene) {
            this.vnEngine.startScene(this.vnEngine.currentScene);
            this.updateTimeUI();
        }
    }

    /** @param {number} hoursToAdd @param {number} durationMs */
    async autoAdvanceTime(hoursToAdd = 1, durationMs = 5000) {
        // Avance instantáneo con fade en la VN; el WorldTimeSystem
        // interpola la iluminación automáticamente cada frame.
        this.advanceTime(hoursToAdd);
        this.updateTimeUI();
    }

    /** Fija la hora directamente (para load de partida, debug, cheats). */
    setTime(hour, day) {
        this.world.setTime(hour, day);
        this.updateTimeUI();
    }

    // === Acceso directo a la hora ===
    get hour()     { return this.world.hour; }
    get day()      { return this.world.day; }
    get weekDay()  { return this.world._getWeekDay(); }
    get season()   { return this.world._getSeason(); }

    getFormattedHour() { return this.world.getFormattedHour(); }
    getCurrentTime()   { return this.world.getTime(); }
    calculateSeason()  { return this.world._getSeason(); }

    // === Días y estaciones ===
    isMonday()    { return this.world.isMonday(); }
    isTuesday()   { return this.world.isTuesday(); }
    isWednesday() { return this.world.isWednesday(); }
    isThursday()  { return this.world.isThursday(); }
    isFriday()    { return this.world.isFriday(); }
    isSaturday()  { return this.world.isSaturday(); }
    isSunday()    { return this.world.isSunday(); }
    isWeekend()   { return this.world.isWeekend(); }
    isWeekday()   { return this.world.isWeekday(); }
    isSpring()    { return this.world.isSpring(); }
    isSummer()    { return this.world.isSummer(); }
    isAutumn()    { return this.world.isAutumn(); }
    isWinter()    { return this.world.isWinter(); }

    /** @param {number} multiplier */
    setSpeed(multiplier = 1) { this.world.setSpeed(multiplier); }

    /** Muestra el estado del tiempo en la UI de la VN (si existe). */
    updateTimeUI() {
        const timeDisplay = this.vnEngine.UI?.GetUIElement?.('game-time-display');
        if (!timeDisplay) return;
        timeDisplay.textContent =
            `Hora: ${this.getFormattedHour()} | ` +
            `Día: ${this.day} (${this.weekDay}) | ` +
            `Temporada: ${this.season}`;
    }
}