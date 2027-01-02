//@ts-check
import { CharacterModel } from "./CharacterModel.js";
import { CharacterRegistry } from "./CharacterRegistry.js";
import { SkillRegistry } from "./SkillRegistry.js";

export const ElementsType = {
    FIRE: "fire",
    ICE: "ice",
    THUNDER: "thunder",
    POISON: "poison",
    EARTH: "earth",
    LIGHT: "light",
    DARK: "dark",
}

/**
 * MELE / LONG_RANGE: atacan SOLO a enemigos.
 * SUPPORT: afecta SOLO a aliados (incluido el que la usa).
 */
export const SkillsType = {
    MELE: "MELE",
    LONG_RANGE: "LONG_RANGE",
    SUPPORT: "SUPPORT"
}

export class SkillModel {
    static _registeredClasses = new Set();
    /**
    * @param {Partial<SkillModel>} props 
    */
    constructor(props) {
        /**@type {String} */
        this.name = props.name ?? "Basic Attack";
        /**@type {String} */
        this.icon = `./Media/assets/sprites/skills/${props.icon ?? "basic_attack"}.png`;
        this.actualCooldown = 0;
        // FIX: antes `this.cooldown ?? 0` (siempre 0): ignoraba props.cooldown.
        /**@type {Number} */
        this.cooldown = props.cooldown ?? 0;

        /**
         * Número de golpes/impactos que muestra la animación de daño. El daño calculado se
         * reparte entre todos los hits y cada impacto aparece cada `animationDuration / hits`
         * segundos. Por defecto 1 (un solo impacto, comportamiento anterior).
         * @type {Number}
         */
        this.hits = props.hits ?? 1;

        /**
         * Objetivos que hay que marcar. Si hay menos combatientes válidos, basta con marcarlos todos
         * (75 con 2 enemigos = 2). `-1` = habilidad en ÁREA: se señala a uno y afecta a todos.
         * @type {Number}
         */
        this.numberTargets = props.numberTargets ?? 1;
        /**@type {HTMLImageElement[]} */
        this.spriteSkillAnimation = props.spriteSkillAnimation ?? [];
        /**@type {String} */
        // FIX: antes fijo a "attack"; ahora se puede indicar (p. ej. "cast" para curas).
        this.Animation3DName = props.Animation3DName ?? "attack";
        /**@type {String} */
        this.description = props.description ?? "Ataque";
        // 🔥 Auto-registro UNA VEZ por tipo de clase
        const className = this.constructor.name;
        if (!SkillModel._registeredClasses.has(className)) {
            // @ts-ignore
            SkillRegistry.register(className, this.constructor);
            SkillModel._registeredClasses.add(className);
        };
        /**@type {Number} */
        this.manaCost = props.manaCost ?? 0;
        /**@type {Number} */
        this.level = props.level ?? 1;
        /**
         * @type {string|undefined}
         */
        this.element = props.element ?? ElementsType.LIGHT;
        /**
         * @type {string}
         */
        this.skillType = props.skillType ?? SkillsType.MELE;

        if (this.skillType == SkillsType.SUPPORT) {
            // El combate llama a SupportSkill(...objetivos) una sola vez con todos los aliados elegidos.
            this.SupportSkill = (/** @type {CharacterModel[]} */ ...targets) => {
                targets.forEach(target => {
                    if (props.SupportSkill) {
                        props.SupportSkill(target);
                    }
                });
            }
        } else {
            /**@type {Function} */
            this.calculateDamage = props.calculateDamage ?? this.basicSkill();
        }
        /**
         * @type {number|undefined}
         */
        this.animationPause = props.animationPause;
        /**
         * @type {number|undefined}
         */
        this.animationPauseEnd = props.animationPauseEnd;
        /**
         * @type {any}
         */
        this.animationDuration = undefined;

    }

    get isSupport() {
        return this.skillType == SkillsType.SUPPORT;
    }
    get isMelee() {
        return this.skillType == SkillsType.MELE;
    }

    excute(
        /** @type {CharacterModel} */ user,
        /** @type {CharacterModel} */ target) {
        if (this.actualCooldown == 0) {
            this.actualCooldown = this.cooldown;
            // FIX: una SUPPORT no tiene calculateDamage (lanzaba TypeError). No hace daño: aplica su efecto.
            if (this.isSupport) {
                // @ts-ignore
                this.SupportSkill(target);
                return 0;
            }
            return this.calculateDamage(user, target);
        } else {
            return undefined;
        }
    }

    basicSkill() {
        return (
            /** @type {CharacterModel} */ user,
            /** @type {CharacterModel} */ target
        ) => {
            return Math.max(1, user.Stats.strength);
        }
    }

    reduceCooldDown() {
        this.actualCooldown--;
        if (this.actualCooldown < 0) {
            this.reset()
        }
    }

    reset() {
        this.actualCooldown = 0;
    }
}