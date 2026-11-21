//@ts-check

/**
 * Sistema de tiempo del mundo 3D. Fuente única de verdad del tiempo del juego.
 * 
 * - Avanza con `update(dt)` cada frame (controlado por `enabled`).
 * - `getTime()` devuelve `{ hour, day, weekDay, season }`.
 * - `advanceTime(hours)` adelanta el reloj de golpe (útil para dormir/viajar).
 * - `setTime(hour, day?)` fija la hora/día sin avanzar el contador.
 * 
 * El motor 2D deprecado usaba `TimeSystem` en `vnEngine`. Ese ahora es un wrapper
 * de esta clase (ver TimeSystem.js adaptado).
 */
export class WorldTimeSystem {
    /**
     * @param {{
     *   initialHour?: number,
     *   day?: number,
     *   gameHoursPerRealSecond?: number,
     *   enabled?: boolean,
     *   weekDays?: string[],
     *   seasonLengthDays?: number,
     *   seasons?: string[]
     * }} [options]
     */
    constructor(options = {}) {
        this.hour = options.initialHour ?? 8;
        this.day = options.day ?? 1;

        // Velocidad: horas de juego por segundo real.
        // 1/60 ≈ 1 hora de juego por minuto real.
        this.gameHoursPerRealSecond = options.gameHoursPerRealSecond ?? (1 / 60);

        this.enabled = options.enabled ?? true;

        // Calendario
        this.weekDays = options.weekDays ?? [
            'Monday', 'Tuesday', 'Wednesday', 'Thursday',
            'Friday', 'Saturday', 'Sunday'
        ];
        this.seasons = options.seasons ?? ['Spring', 'Summer', 'Autumn', 'Winter'];
        this.seasonLengthDays = options.seasonLengthDays ?? 90;
    }

    /**
     * Avanza el reloj continuamente cada frame.
     * @param {number} dt segundos transcurridos desde el frame anterior
     */
    update(dt) {
        if (!this.enabled) return;
        this.advanceTime(this.gameHoursPerRealSecond * dt);
    }

    /**
     * Adelanta el reloj X horas (enteras o fraccionarias).
     * Ajusta día, weekday y estación si se cruzan límites.
     * @param {number} hours
     */
    advanceTime(hours) {
        if (!Number.isFinite(hours)) return;

        let total = this.hour + hours;

        // Normalizar horas: total % 24, sumando días al cruzar.
        const daysDelta = Math.floor(total / 24);
        total = total - daysDelta * 24;
        if (total < 0) total += 24;

        this.hour = total;
        this.day += daysDelta;
    }

    /**
     * Fija la hora (y opcionalmente el día) sin animación.
     * @param {number} hour 0..24
     * @param {number} [day]
     */
    setTime(hour, day) {
        this.hour = ((hour % 24) + 24) % 24;
        if (Number.isFinite(day)) this.day = Math.max(1, Math.floor(day));
    }

    /**
     * @returns {{hour: number, day: number, weekDay: string, season: string}}
     */
    getTime() {
        return {
            hour: this.hour,
            day: this.day,
            weekDay: this._getWeekDay(),
            season: this._getSeason()
        };
    }

    /** Alias de getTime() para compatibilidad con código que lo pedía así. */
    getCurrentTime() { return this.getTime(); }

    /** Día de la semana derivado del contador de días. */
    _getWeekDay() {
        const idx = ((this.day - 1) % this.weekDays.length + this.weekDays.length) % this.weekDays.length;
        return this.weekDays[idx];
    }

    /** Estación derivada del día (90 días por estación por defecto). */
    _getSeason() {
        const cycle = this.seasonLengthDays * this.seasons.length;
        const idx = Math.floor(((this.day - 1) % cycle + cycle) % cycle / this.seasonLengthDays);
        return this.seasons[idx];
    }

    // ===== Helpers de consulta usados por VN =====
    isMonday()    { return this._getWeekDay() === 'Monday'; }
    isTuesday()   { return this._getWeekDay() === 'Tuesday'; }
    isWednesday() { return this._getWeekDay() === 'Wednesday'; }
    isThursday()  { return this._getWeekDay() === 'Thursday'; }
    isFriday()    { return this._getWeekDay() === 'Friday'; }
    isSaturday()  { return this._getWeekDay() === 'Saturday'; }
    isSunday()    { return this._getWeekDay() === 'Sunday'; }

    isWeekend()   { return this.isSaturday() || this.isSunday(); }
    isWeekday()   { return !this.isWeekend(); }

    isSpring() { return this._getSeason() === 'Spring'; }
    isSummer() { return this._getSeason() === 'Summer'; }
    isAutumn() { return this._getSeason() === 'Autumn'; }
    isWinter() { return this._getSeason() === 'Winter'; }

    /** Hora en formato AM/PM */
    getFormattedHour() {
        const h = Math.floor(this.hour);
        const hour12 = h % 12 || 12;
        const period = h < 12 ? 'AM' : 'PM';
        const min = Math.floor((this.hour - h) * 60);
        return `${hour12}:${min.toString().padStart(2, '0')} ${period}`;
    }

    /** Cambio de velocidad del paso del tiempo. */
    setSpeed(multiplier = 1) {
        this.gameHoursPerRealSecond = (1 / 60) * multiplier;
    }

    /** Serialización para SaveSystem */
    serialize() {
        return {
            hour: this.hour,
            day: this.day,
            gameHoursPerRealSecond: this.gameHoursPerRealSecond,
            enabled: this.enabled
        };
    }

    /** Restauración desde SaveSystem */
    deserialize(data) {
        if (!data) return;
        if (Number.isFinite(data.hour)) this.hour = data.hour;
        if (Number.isFinite(data.day)) this.day = data.day;
        if (Number.isFinite(data.gameHoursPerRealSecond)) {
            this.gameHoursPerRealSecond = data.gameHoursPerRealSecond;
        }
        if (typeof data.enabled === 'boolean') this.enabled = data.enabled;
    }
}