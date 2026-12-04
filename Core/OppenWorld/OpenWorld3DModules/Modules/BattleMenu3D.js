//@ts-check
import { html } from "../../../WDevCore/WModules/WComponentsTools.js";
import { css } from "../../../WDevCore/WModules/WStyledRender.js";

const FALLBACK_AVATAR = "./avatar.png";
const RESULTS = { victory: "¡Victoria!", defeat: "Derrota", draw: "Empate" };

/**
 * HUD de combate RPG. Solo presenta el estado de BattleSystem3D y delega las acciones en él
 * (beginTargeting, toggleTarget, cancelTargeting).
 */
export class BattleMenu3D {
    /**
     * @param {any} battle Instancia de BattleSystem3D
     * @param {HTMLElement} host Contenedor del canvas
     */
    constructor(battle, host) {
        this.battle = battle;
        /** Tarjetas por combatiente: se crean una vez para que las barras animen. @type {Map<any, any>} */
        this.cards = new Map();
        /** @type {any} */
        this.root = html`<div class="bm-root">
            ${this.CustomStyle()}
            <div class="bm-turns"></div>
            <div class="bm-banner"></div>
            <div class="bm-bottom">
                <div class="bm-panel bm-party"></div>
                <div class="bm-center">
                    <div class="bm-log"></div>
                    <div class="bm-panel bm-command">
                        <div class="bm-title"></div>
                        <div class="bm-subtitle"></div>
                        <div class="bm-skills"></div>
                        <div class="bm-description"></div>
                    </div>
                </div>
                <div class="bm-panel bm-foes"></div>
            </div>
        </div>`;
        host.appendChild(this.root);
    }

    /** @param {string} selector @returns {any} */
    $(selector) {
        return this.root.querySelector(selector);
    }

    /**
     * Imagen con respaldo: si falla usa `fallback`; si también falla muestra el texto alternativo.
     * @param {string | undefined} src
     * @param {string} text
     * @param {string} [fallback]
     */
    createIcon(src, text, fallback) {
        /** @type {any} */
        const box = html`<div class="bm-icon"><span></span><img alt="" draggable="false"></div>`;
        box.querySelector("span").textContent = text;
        const img = box.querySelector("img");
        const sources = [src, fallback].filter(Boolean);
        const next = () => {
            const url = sources.shift();
            if (url) img.src = url;
            else img.remove();
        };
        img.addEventListener("error", next);
        next();
        return box;
    }

    /** @param {any} c */
    createUnitCard(c) {
        /** @type {any} */
        const card = html`<div class="bm-unit"
            onclick="${() => this.battle.toggleTarget(c)}"
            onmouseenter="${() => this.hover(c)}"
            onmouseleave="${() => this.hover(null)}">
            <div class="bm-portrait"></div>
            <div class="bm-info">
                <div class="bm-head"><span class="bm-name"></span><span class="bm-level"></span></div>
                <div class="bm-bar bm-hp"><i class="bm-ghost"></i><i class="bm-fill"></i><b></b></div>
                <div class="bm-bar bm-mp"><i class="bm-fill"></i><b></b></div>
            </div>
        </div>`;
        const name = c.Name ?? (c.isEnemy ? "Enemigo" : "Aliado");
        card.querySelector(".bm-portrait").append(this.createIcon(c.CharacterIcon, name.charAt(0), FALLBACK_AVATAR));
        card.querySelector(".bm-name").textContent = name;
        card.querySelector(".bm-level").textContent = c.Level ? `Nv ${c.Level}` : "";
        return card;
    }

    /** Resalta en la escena 3D al combatiente bajo el cursor. @param {any} c */
    hover(c) {
        if (this.battle._targeting) this.battle._hover = c;
    }

    /** @param {any} card @param {string} selector @param {number} value @param {number} max */
    updateBar(card, selector, value, max) {
        const bar = card.querySelector(selector);
        const ratio = Math.max(0, Math.min(1, value / Math.max(1, max)));
        for (const fill of bar.querySelectorAll("i")) fill.style.width = `${ratio * 100}%`;
        bar.querySelector("b").textContent = `${selector === ".bm-hp" ? "HP" : "MP"} ${Math.round(value)} / ${Math.round(max)}`;
        return ratio;
    }

    renderUnits() {
        const b = this.battle;
        const t = b._targeting;
        for (const [c, card] of this.cards) {
            if (!b.combatants.includes(c)) { card.remove(); this.cards.delete(c); }
        }
        for (const c of b.combatants) {
            let card = this.cards.get(c);
            if (!card) {
                card = this.createUnitCard(c);
                this.cards.set(c, card);
                this.$(c.isEnemy ? ".bm-foes" : ".bm-party").append(card);
            }
            const hp = Number(c.Stats?.hp ?? 0);
            const ratio = this.updateBar(card, ".bm-hp", hp, Number(c.Stats?.maxHp ?? hp));
            const maxMana = Number(c.Stats?.maxMana ?? c.Stats?.maxMp ?? 0);
            card.querySelector(".bm-mp").hidden = maxMana <= 0;
            if (maxMana > 0) this.updateBar(card, ".bm-mp", Number(c.Stats.mana ?? c.Stats.mp ?? maxMana), maxMana);
            card.classList.toggle("low", ratio <= 0.5 && ratio > 0.25);
            card.classList.toggle("critical", ratio <= 0.25);
            card.classList.toggle("dead", hp <= 0);
            card.classList.toggle("active", c === b.currentCombatant && hp > 0);
            card.classList.toggle("targetable", !!t && t.pool.includes(c));
            card.classList.toggle("picked", !!t && t.picked.includes(c));
        }
    }

    renderTurns() {
        const b = this.battle;
        const bar = this.$(".bm-turns");
        const queue = [b.currentCombatant, ...b._roundQueue]
            .filter(c => c && Number(c.Stats?.hp) > 0).slice(0, 8);
        bar.replaceChildren(...queue.map((c, i) => {
            const chip = this.createIcon(c.CharacterIcon, String(c.Name ?? "?").charAt(0), FALLBACK_AVATAR);
            chip.classList.add("bm-chip", c.isEnemy ? "foe" : "ally");
            if (i === 0) chip.classList.add("now");
            chip.title = c.Name ?? "";
            return chip;
        }));
        bar.hidden = !queue.length;
    }

    /** @param {any} actor @param {any} skill */
    createSkillButton(actor, skill) {
        const b = this.battle;
        const pool = b._poolFor(actor, skill);
        const need = b._requiredTargets(skill, pool);
        const support = b._isSupport(skill);
        const cooldown = Number(skill.actualCooldown ?? 0);
        const symbol = support ? "✚" : b._isMelee(skill) ? "⚔" : "➶";
        const scope = b._isAreaSkill(skill) ? "Área" : need > 1 ? `×${need}` : "1 objetivo";
        const description = `${skill.description ?? skill.name ?? ""} · ${support ? "solo aliados" : "solo enemigos"}`;
        const show = () => { this.$(".bm-description").textContent = description; };
        /** @type {any} */
        const button = html`<button type="button" class="bm-skill"
            onclick="${() => b.beginTargeting(skill, actor)}"
            onmouseenter="${show}" onfocus="${show}">
            <div class="bm-skill-icon"></div>
            <div class="bm-skill-text"><span class="bm-skill-name"></span><small></small></div>
            <span class="bm-cooldown"></span>
        </button>`;
        button.querySelector(".bm-skill-icon").append(this.createIcon(skill.icon, symbol));
        button.querySelector(".bm-skill-name").textContent = skill.name ?? "Habilidad";
        button.querySelector("small").textContent = `${symbol} ${scope}${skill.manaCost ? ` · ${skill.manaCost} MP` : ""}`;
        button.querySelector(".bm-cooldown").textContent = cooldown > 0 ? `⏳${cooldown}` : "";
        button.classList.toggle("support", support);
        button.title = description;
        button.disabled = cooldown > 0 || !pool.length;
        return button;
    }

    /** @param {any} actor */
    renderCommands(actor) {
        const b = this.battle;
        const title = this.$(".bm-title");
        const subtitle = this.$(".bm-subtitle");
        const skills = this.$(".bm-skills");
        this.$(".bm-description").textContent = "";
        skills.replaceChildren();
        const t = b._targeting;
        if (!b.isActive || b.phase !== "player-turn") {
            title.textContent = !b.isActive ? "Combate finalizado"
                : b.phase === "action" ? `${b.currentCombatant?.Name ?? "Combatiente"} actúa...`
                    : b.phase === "enemy-turn" ? "Turno enemigo..."
                        : b.phase === "loading" ? "Preparando combate..." : "Combate";
            subtitle.textContent = "";
        } else if (t) {
            const side = b._isSupport(t.skill) ? "aliado" : "enemigo";
            title.textContent = `${actor?.Name ?? "Aliado"} · ${t.skill.name ?? "Habilidad"}`;
            subtitle.textContent = t.area
                ? `Área: señala un ${side} y afectará a todos (${t.pool.length}).`
                : `Elige ${t.need} ${side}${t.need > 1 ? "s" : ""}: ${t.picked.length}/${t.need} (tarjeta o modelo 3D)`;
            skills.append(html`<button type="button" class="bm-cancel" onclick="${() => b.cancelTargeting()}">Cancelar (Esc)</button>`);
        } else {
            title.textContent = `Turno de ${actor?.Name ?? "Aliado"}`;
            subtitle.textContent = "Elige una habilidad";
            for (const skill of actor?.Skills ?? []) skills.append(this.createSkillButton(actor, skill));
        }
    }

    /** @param {{actor?: any}} [detail] */
    render(detail = {}) {
        const b = this.battle;
        this.renderUnits();
        this.renderTurns();
        this.renderCommands(detail.actor ?? b.currentCombatant);
        this.$(".bm-log").replaceChildren(...b.log.slice(-3).map((/** @type {string} */ message) => {
            const line = document.createElement("div");
            line.textContent = message;
            return line;
        }));
        const banner = this.$(".bm-banner");
        const result = RESULTS[/** @type {"victory"} */ (b.phase)];
        banner.textContent = result ?? "";
        banner.hidden = !result;
        banner.classList.toggle("defeat", b.phase === "defeat");
    }

    destroy() {
        this.root.remove();
        this.cards.clear();
    }

    CustomStyle() {
        return css`
            .bm-root {
                position: absolute;
                inset: 0;
                z-index: 19;
                pointer-events: none;
                color: #f8fafc;
                font: 13px system-ui, sans-serif;
                container-type: inline-size;
            }

            .bm-root * {
                box-sizing: border-box;
            }

            .bm-root [hidden] {
                display: none !important;
            }

            .bm-bottom {
                position: absolute;
                left: 12px;
                right: 12px;
                bottom: 12px;
                display: grid;
                grid-template-columns: minmax(200px, 270px) 1fr minmax(200px, 270px);
                gap: 12px;
                align-items: end;
            }

            .bm-panel {
                pointer-events: auto;
                padding: 10px;
                border: 1px solid #d9b86c66;
                border-radius: 14px;
                background: rgba(0, 0 , 0 , 0.4);
                box-shadow: 0 8px 28px #0007, inset 0 0 0 1px #ffffff0d;
            }

            .bm-party,
            .bm-foes {
                display: flex;
                flex-direction: column;
                gap: 7px;
                max-height: 45vh;
                overflow: auto;
            }

            .bm-unit {
                flex-shrink: 0;
                display: flex;
                gap: 9px;
                align-items: center;
                padding: 6px;
                border: 1px solid transparent;
                border-radius: 10px;
                background: #ffffff0c;
                transition: .2s;
            }

            .bm-unit.active {
                border-color: #ffd66b;
                background: #ffd66b22;
                box-shadow: 0 0 12px #ffd66b55;
            }

            .bm-unit.targetable {
                cursor: pointer;
                border-color: #7dd3fc;
            }

            .bm-unit.targetable:hover {
                background: #7dd3fc33;
                transform: translateY(-1px);
            }

            .bm-unit.picked {
                border-color: #fb923c;
                background: #fb923c40;
            }

            .bm-unit.dead {
                opacity: .45;
                filter: grayscale(1);
            }

            .bm-icon {
                position: relative;
                width: 100%;
                height: 100%;
                display: grid;
                place-items: center;
                overflow: hidden;
                border-radius: inherit;
                background: #25304f;
                font-weight: 800;
                font-size: 18px;
            }

            .bm-icon img {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                object-fit: cover;
                background: #25304f;
            }

            .bm-portrait {
                width: 46px;
                height: 46px;
                flex-shrink: 0;
                border-radius: 50%;
                border: 2px solid #d9b86c;
            }

            .bm-foes .bm-portrait {
                border-color: #f87171;
            }

            .bm-info {
                flex: 1;
                min-width: 0;
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .bm-head {
                display: flex;
                justify-content: space-between;
                gap: 6px;
            }

            .bm-name {
                font-weight: 700;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }

            .bm-level {
                color: #d9b86c;
                font-size: 11px;
                white-space: nowrap;
            }

            .bm-bar {
                position: relative;
                height: 14px;
                overflow: hidden;
                border-radius: 7px;
                border: 1px solid #ffffff26;
                background: #0009;
            }

            .bm-bar i {
                position: absolute;
                top: 0;
                bottom: 0;
                left: 0;
            }

            .bm-bar b {
                position: relative;
                display: block;
                text-align: center;
                font-size: 10px;
                line-height: 12px;
                text-shadow: 0 1px 2px #000;
            }

            .bm-ghost {
                background: #fef3c7aa;
                transition: width .8s ease .25s;
            }

            .bm-hp .bm-fill {
                background: linear-gradient(#4ade80, #15803d);
                transition: width .25s;
            }

            .low .bm-hp .bm-fill {
                background: linear-gradient(#facc15, #a16207);
            }

            .critical .bm-hp .bm-fill {
                background: linear-gradient(#f87171, #991b1b);
            }

            .bm-mp .bm-fill {
                background: linear-gradient(#60a5fa, #1d4ed8);
                transition: width .25s;
            }

            .bm-center {
                display: flex;
                flex-direction: column;
                gap: 8px;
                min-width: 0;
            }

            .bm-log {
                text-align: center;
                color: #e2e8f0;
                font-size: 12px;
                text-shadow: 0 1px 3px #000, 0 0 6px #000;
            }

            .bm-title {
                font-size: 15px;
                font-weight: 800;
                color: #ffe3a3;
            }

            .bm-subtitle {
                color: #cbd5e1;
                margin-bottom: 8px;
            }

            .bm-skills {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
                gap: 7px;
                max-height: 26vh;
                overflow: auto;
            }

            .bm-skill,
            .bm-cancel {
                font: inherit;
                color: inherit;
                cursor: pointer;
                border-radius: 10px;
                border: 1px solid #ffffff2e;
            }

            .bm-skill {
                position: relative;
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 6px;
                text-align: left;
                background: linear-gradient(#475569aa, #1e293bcc);
            }

            .bm-skill.support {
                background: linear-gradient(#15803daa, #14532dcc);
            }

            .bm-skill:hover:enabled {
                border-color: #ffd66b;
                filter: brightness(1.2);
            }

            .bm-skill:disabled {
                cursor: not-allowed;
                opacity: .5;
            }

            .bm-skill-icon {
                width: 38px;
                height: 38px;
                flex-shrink: 0;
                border-radius: 8px;
            }

            .bm-skill-text {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }

            .bm-skill-name {
                font-weight: 700;
            }

            .bm-skill small {
                color: #cbd5e1;
            }

            .bm-cooldown {
                position: absolute;
                top: 3px;
                right: 6px;
                font-weight: 800;
            }

            .bm-cancel {
                padding: 9px;
                background: #7f1d1dcc;
            }

            .bm-description {
                min-height: 16px;
                margin-top: 6px;
                font-size: 12px;
                color: #cbd5e1;
            }

            .bm-turns {
                position: absolute;
                top: 12px;
                left: 12px;
                display: flex;
                gap: 6px;
                align-items: center;
                padding: 6px 10px;
                border-radius: 30px;
                background: #090c16a8;
                backdrop-filter: blur(6px);
                pointer-events: auto;
                max-width: calc(100% - 430px);
                overflow: auto;
            }

            .bm-chip {
                width: 32px;
                height: 32px;
                border-radius: 50%;
                border: 2px solid #4ade80;
                font-size: 13px;
            }

            .bm-chip.foe {
                border-color: #f87171;
            }

            .bm-chip.now {
                width: 46px;
                height: 46px;
                box-shadow: 0 0 12px #ffd66b;
                border-color: #ffd66b;
            }

            .bm-banner {
                position: absolute;
                top: 30%;
                left: 0;
                right: 0;
                padding: 16px;
                text-align: center;
                font-size: 42px;
                font-weight: 900;
                color: #ffe3a3;
                background: linear-gradient(90deg, transparent, #000b, transparent);
            }

            .bm-banner.defeat {
                color: #fca5a5;
            }

            @container (max-width:760px) {
                .bm-bottom {
                    grid-template-columns: 1fr 1fr;
                }

                .bm-center {
                    grid-column: 1 / -1;
                    grid-row: 2;
                }

                .bm-party,
                .bm-foes {
                    max-height: 25vh;
                }

                .bm-turns {
                    top: auto;
                    bottom: calc(100% - 130px);
                    max-width: calc(100% - 24px);
                    overflow: auto;
                }

                .bm-log {
                    display: none;
                }
            }
        `;
    }
}
