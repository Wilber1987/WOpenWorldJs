//@ts-check

import { CharacterModel } from "../../Core/Common/CharacterModel.js";

export class HeeroModel extends CharacterModel{
    /**
     * @param {Partial<CharacterModel> | undefined} [props]
     */
    constructor(props = {}) {
        props.WithNormalData = false
        //props.height = 2.2
        super(props)
        this.model3d = {
            url: "Media/assets/models/heero.glb",
            animations: {       // estado del CharacterModel -> nombre del clip
                idle: "Man waiting (Studio)",
                walk: "Man walking (Studio)",
                run: "Man running (Studio)",
                attack: "Attack",
                battle: "BattleIdle",
                feel: "feel",//sentarse
                ride: "ride",//jinete a caballo (montura)
                lieDown: "lieDown",//acostarse
                death: "Death",
                dance1: "Dance 1 (Studio)",
                dance2: "Dance 2 (Studio)",
                sitting: "Queen sitting (Studio)",
                dependence: "Dependence 2 (Studio)"
            }
        }

    }
}

export const Heero = new HeeroModel();