"use strict";

import { Cure } from "./Cure.js";
import { GenerationState } from "./Generations.js";
import { PrototypeLib } from "./PrototypeLib.js";
import { foodNeed } from "./TurnPopulation.js";

/**
 * Valori della Barra della colonia (vedi GLOSSARY.md: Andamento, Margine di energia, Copertura della manutenzione).
 *
 *   comparableValues(state)   valori che si confrontano con il turno precedente, come appaiono nella barra;
 *                             Turn li conserva all'inizio di ogni turno (ColonyState.getPreviousValues)
 *   colonyValues(state)       tutti i valori, secondo l'ultima proiezione del turno
 *
 * Andamento: 1 avanza o cresce, -1 non basta o cala, 0 pari o sconosciuto. Per cibo, energia e manutenzione
 * confronta produzione e fabbisogno del turno (senza le scorte), per gli altri il turno precedente.
 * Livello: "" normale, "warning" giallo, "error" rosso.
 */
const FOOD_TURNS = 5;			// cibo in rosso quando finirà entro questi turni
const HAPPINESS_LIMIT = 0.75;
const DAMAGE_COVERAGE = 0.8;	// copertura della manutenzione da cui gli edifici si danneggiano (vedi MaintenancePhase)

let _percent = function(value) { return Math.round((value || 0) * 100); };

let comparableValues = function(state)
{
	let date = state.getDate();
	let population = state.getPopulation();
	let colonists = 0, workers = 0, clones = 0;
	population.registry.forEach(function(generation)
	{
		if(generation.isClone())
		{
			clones += generation.getPopulation();
			return;
		}
		colonists += generation.getPopulation();
		if(generation.getState(date) == GenerationState.Scientists)
		{
			workers += generation.getHealthy();	// i malati non lavorano
		}
	});
	let inhabited = colonists + clones > 0;
	return {
		colonists: colonists,
		// senza coloni né cloni queste percentuali non dicono nulla
		subsistence: inhabited ? _percent(population.subsistence) : null,
		wellness: inhabited ? _percent(population.wellness) : null,
		happiness: inhabited ? _percent(population.happiness) : null,
		workers: workers,
		clones: clones,
		robots: state.getStored("roboWorker")
	};
};

let _food = function(state)
{
	let produced = state.getProduced("foodUnit") || 0;
	// coloni e cloni mangiano a fine turno, quindi il loro consumo non è nella proiezione
	let consumed = (state.getConsumed("foodUnit") || 0) + foodNeed(state.getPopulation().registry);
	let net = produced - consumed;
	let stored = state.getStored("foodUnit") || 0;
	return { produced: produced, consumed: consumed, net: net, stored: stored, capacity: state.getCapacity("foodUnit"),
		trend: Math.sign(net), level: (net < 0 && stored <= -net * FOOD_TURNS) ? "error" : "" };
};

let _energy = function(state)
{
	let produced = state.getProduced("power") || 0;
	let consumed = state.getConsumed("power") || 0;
	// gli edifici senza energia si spengono e non consumano: senza contarli la carenza non si vedrebbe
	let stopped = state.getBuildingIssues().reduce(function(sum, entry)
	{
		let unpowered = entry.issue.reason == "inactive" && (entry.issue.missing || []).indexOf("power") >= 0;
		return sum + (unpowered ? PrototypeLib.get(entry.building.getBuildingType()).getConsumption().power || 0 : 0);
	}, 0);
	let margin = produced - consumed - stopped;
	return { produced: produced, consumed: consumed, stopped: stopped, margin: margin, stored: state.getStored("power") || 0,
		capacity: state.getCapacity("power"), trend: Math.sign(margin), level: margin < 0 ? "error" : "" };
};

let _maintenance = function(state)
{
	let balance = state.getMaintenanceBalance();
	if(balance === null || balance.needed <= 0)
	{
		return { available: 0, needed: 0, coverage: null, trend: 0, level: "" };
	}
	let ratio = Math.min(1, balance.available / balance.needed);
	// 81% è il primo valore senza danni e il 100% compare solo se è pieno: così numero e colore dicono la stessa cosa
	let coverage = (ratio >= 1) ? 100 : Math.min(99, Math.ceil(ratio * 100 - 1e-9));
	return { available: balance.available, needed: balance.needed, coverage: coverage, trend: Math.sign(balance.available - balance.needed),
		level: ratio >= 1 ? "" : (ratio - 1e-9 > DAMAGE_COVERAGE ? "warning" : "error") };
};

let colonyValues = function(state)
{
	let now = comparableValues(state);
	let previous = state.getPreviousValues();
	let compared = function(key, level)
	{
		let before = (previous !== null && previous[key] !== undefined) ? previous[key] : null;
		let trend = (before === null || now[key] === null) ? 0 : Math.sign(now[key] - before);
		return { value: now[key], previous: before, trend: trend, level: level || "" };
	};
	let below = function(key, limit) { return (now[key] !== null && now[key] < limit) ? "error" : ""; };
	let date = state.getDate();
	return {
		colonists: compared("colonists"),
		sick: Cure.sick(state),
		capsules: state.getStored("cryoCapsule") || 0,
		geneticUnits: state.getStored("geneticUnit") || 0,
		subsistence: compared("subsistence", below("subsistence", 100)),
		wellness: compared("wellness", below("wellness", 100)),
		happiness: compared("happiness", below("happiness", HAPPINESS_LIMIT * 100)),
		food: _food(state),
		energy: _energy(state),
		maintenance: _maintenance(state),
		workers: compared("workers"),
		clones: compared("clones"),
		robots: compared("robots"),
		retirees: state.getPopulation().registry.reduce(function(n, generation)
		{
			return n + (generation.getState(date) == GenerationState.Retirees ? generation.getPopulation() : 0);
		}, 0),
		labor: { people: state.getStored("workerLabor") || 0, robots: state.getStored("roboLabor") || 0 }
	};
};

export { colonyValues, comparableValues };
