"use strict";

import { TextRepository } from "./TextRepository.js";

/**
 * Descrizione di un obiettivo { type, params } per il giocatore, per esempio
 * "Costruire: Impianto a Microonde" o "Accumulare: 10 Barre di Ferro".
 * I parametri lasciati ai valori predefiniti degli obiettivi di vittoria non si scrivono.
 * @param {boolean} [short] senza le quantità, per chi mostra già l'avanzamento a parte (come "7/10")
 */
let objectiveText = function(objective, short)
{
	let p = objective.params || {};
	let name = TextRepository.get;
	let base = name("Objective_" + objective.type);
	switch(objective.type)
	{
		case "building":
			return base + ": " + name(p.building) + ((p.count || 1) > 1 ? " ×" + p.count : "");
		case "study":
			return base + ": " + name(p.study);
		case "stock":
			return base + ": " + (short ? "" : (p.amount || 1) + " ") + name(p.material);
		case "population":
			return base + ": " + (short ? "" : (p.count || 1) + " ") + name("ObjectiveWho_" + (p.who || "all"));
		case "turn":
			return base + " " + (p.turn || 1);
		case "ruins":
			return base + (short ? "" : ": " + (p.count || 1));
	}
	if(short)
	{
		return base;
	}
	let parts = [];
	if(p.population) { parts.push(p.population + " " + name("MissionParam_colonists")); }
	if(p.turns) { parts.push(p.turns + " " + name("TimeUnitTurns")); }
	if(p.points) { parts.push(p.points + " " + name("MissionParam_points")); }
	return base + (parts.length ? " (" + parts.join(", ") + ")" : "");
};

/** titolo di una tappa: "Tappa 2 di 7: Energia e ricerca" */
let stageTitle = function(stages, index)
{
	let text = TextRepository.get("Stage_title").replace("%n", index + 1).replace("%t", stages.length);
	return stages[index].title ? text + ": " + stages[index].title : text;
};

export { objectiveText, stageTitle };
