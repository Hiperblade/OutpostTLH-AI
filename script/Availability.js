"use strict";

import { PrototypeLib } from "./PrototypeLib.js";

/**
 * Disponibilità dei materiali per studi e produzioni in coda, secondo l'ultima proiezione del turno.
 *   availablePerTurn(state, material)   quanto se ne può usare in un turno
 *   missingMaterials(state, cost)       materiali del costo che non bastano mai in un turno: con questi
 *                                       la riga non si può mettere in coda (finestre e Riquadro degli obiettivi)
 */

/**
 * Gli edifici a riposo (nessuno studio o produzione li usa) produrrebbero appena messo in coda qualcosa;
 * quelli con personale solo in proporzione alla manodopera di Lavoratori e cloni del turno.
 */
let _idlePotential = function(state, material)
{
	return state.getBuildingIssues().reduce(function(sum, entry)
	{
		if(entry.issue.reason != "idle")
		{
			return sum;
		}
		let prototype = PrototypeLib.get(entry.building.getBuildingType());
		let need = prototype.getStaffLabor();
		let ratio = (need > 0) ? Math.min(1, Math.max(0, state.getStored("workerLabor")) / need) : 1;
		return sum + Math.floor((prototype.getProduction()[material] || 0) * ratio);
	}, 0);
};

/** la manodopera è quella di robot e Lavoratori, gli altri materiali scorta più produzione */
let availablePerTurn = function(state, material)
{
	if(material == "labor")
	{
		return state.getStored("roboLabor") + state.getStored("workerLabor");
	}
	return state.getStored(material) + state.getProduced(material) + _idlePotential(state, material);
};

let missingMaterials = function(state, cost)
{
	return Object.keys(cost).filter(function(material) { return cost[material] > availablePerTurn(state, material); });
};

export { availablePerTurn, missingMaterials };
