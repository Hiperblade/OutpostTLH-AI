"use strict";

import { StructureTypes } from "./Enums.js";
import { Generation, GenerationState, createClones, createColonists } from "./Generations.js";
import { BuildingGraph } from "./PipeNetwork.js";
import { foodNeed } from "./TurnPopulation.js";

/**
 * Arrivo di gruppi di 5 persone (vedi GLOSSARY.md): bambini dall'Asilo, coloni adulti dal Centro Criogenico e
 * cloni dall'Impianto di clonazione. I tre edifici accumulano unità di lavoro, che non si conservano: a COST
 * un gruppo è pronto, e arriva se la colonia può accoglierlo, altrimenti aspetta senza usare scorte.
 *
 *   Arrivals.TYPES                  per chiave (births, cryo, cloning, nell'ordine di arrivo): edificio, unità di
 *                                   lavoro, scorta usata (5 per gruppo), studi necessari
 *   Arrivals.typeOf(buildingType)   chiave dell'edificio; undefined se non fa arrivare nessuno
 *   Arrivals.restReason(state, buildingType)
 *                                   perché l'edificio resta a riposo: "suspended" spento, "noStock" scorta
 *                                   insufficiente, "fewAdults" troppo pochi adulti; null se può lavorare
 *   Arrivals.adults(state)          Lavoratori e cloni, anche malati
 *   Arrivals.possible(state, map)   si può ancora far arrivare un gruppo dal carico (anche costruendo l'edificio)
 *   ArrivalPhase                    fase del turno, dopo popolazione e malattie
 */
const GROUP = 5;			// persone per gruppo
const COST = 8;				// unità di lavoro per gruppo: 2 turni di un edificio a pieno ritmo
const MIN_ADULTS = 10;		// Lavoratori e cloni necessari all'Asilo

const TYPES = {
	births: {
		building: "Nursery", unit: "nurseryUnit", stock: null, event: "BIRTHS", studies: [],
		create: function(date) { return new Generation(date, 1); }
	},
	cryo: {
		building: "CryoCenter", unit: "cryoUnit", stock: "cryoCapsule", event: "COLONISTS_AWAKENED", studies: ["Medicine", "Cryogenics"],
		create: function(date) { return createColonists(date, 1); }
	},
	cloning: {
		building: "CloningFacility", unit: "cloningUnit", stock: "geneticUnit", event: "CLONES_CREATED", studies: ["Medicine", "Cloning"],
		create: function(date) { return createClones(date, 1); }
	}
};
const KEYS = Object.keys(TYPES);

let _people = function(state)
{
	return state.getPopulation().registry.reduce(function(n, generation) { return n + generation.getPopulation(); }, 0);
};

/** scorta sufficiente per un altro gruppo (l'Asilo non ne usa), tolti i gruppi già previsti */
let _hasStock = function(state, key, planned)
{
	let stock = TYPES[key].stock;
	return stock === null || state.getStored(stock) - (planned || 0) * GROUP >= GROUP;
};

let Arrivals = {
	GROUP: GROUP,
	COST: COST,
	MIN_ADULTS: MIN_ADULTS,
	TYPES: TYPES,

	typeOf: function(buildingType)
	{
		return KEYS.find(function(key) { return TYPES[key].building == buildingType; });
	},

	adults: function(state)
	{
		let date = state.getDate();
		return state.getPopulation().registry.reduce(function(n, generation)
		{
			let phase = generation.getState(date);
			return n + ((phase == GenerationState.Scientists || phase == GenerationState.Clones) ? generation.getPopulation() : 0);
		}, 0);
	},

	restReason: function(state, buildingType)
	{
		let key = Arrivals.typeOf(buildingType);
		if(key === undefined)
		{
			return null;
		}
		if(!state.isArrivalOn(key))
		{
			return "suspended";
		}
		if(!_hasStock(state, key))
		{
			return "noStock";
		}
		return (key == "births" && Arrivals.adults(state) < MIN_ADULTS) ? "fewAdults" : null;
	},

	possible: function(state, map)
	{
		return KEYS.some(function(key)
		{
			let type = TYPES[key];
			if(type.stock === null || !_hasStock(state, key))
			{
				return false;
			}
			let standing = map.getStructure().some(function(el) { return el.getType() == StructureTypes.Building && el.getBuildingType() == type.building && !el.isDestroyed(); });
			// l'edificio si può costruire, oppure i suoi studi sono completati o ancora possibili
			return standing || state.getTechnology().indexOf(type.building) >= 0 || (!state.isExcludedBuilding(type.building) &&
				type.studies.every(function(study) { return state.isCompletedKnowledge(study) || !state.isExcludedResearch(study); }));
		});
	}
};

/**
 * Che cosa manca per accogliere un altro gruppo (nomi da tradurre); vuoto se può arrivare.
 * @param {object} base     disponibilità del turno (vedi ArrivalPhase.project)
 * @param {object} extra    persone già previste in questo turno ma non ancora nella popolazione: { colonists, clones }
 * @param {boolean} subsistent la colonia è in piena sussistenza (serve alle nascite)
 */
let _missing = function(state, key, base, extra, subsistent)
{
	let clones = extra.clones + (key == "cloning" ? GROUP : 0);
	let colonists = extra.colonists + (key == "cloning" ? 0 : GROUP);
	let missing = [];
	if(key == "births" && Arrivals.adults(state) < MIN_ADULTS) { missing.push("Arrival_adults"); }
	if(key == "births" && !subsistent) { missing.push("subsistence"); }
	if(base.pipes <= 0 || base.habitat < base.pipes) { missing.push("habitatUnit"); }
	if(base.housing < _people(state) + clones + colonists) { missing.push("residentialUnit"); }
	// conta solo il cibo prodotto: con le scorte la colonia crescerebbe fino a finirle
	if(base.food < foodNeed(state.getPopulation().registry, clones, colonists)) { missing.push("Arrival_food"); }
	return missing;
};

/**
 * Gruppi del turno, nell'ordine di TYPES; ogni controllo conta quelli già arrivati.
 * @param {function(string)|null} onArrival fa arrivare un gruppo, aggiungendolo alla popolazione e togliendo la
 *                                          scorta; null nella proiezione, che conta soltanto i gruppi
 * @return per chiave: { progress, missing }: avanzamento che resta e cosa manca al gruppo pronto
 */
let _run = function(state, base, subsistent, onArrival)
{
	let extra = { colonists: 0, clones: 0 };
	let result = {};
	KEYS.forEach(function(key)
	{
		let total = state.getArrivalProgress(key) + base.units[key];
		if(key == "births")
		{
			total = Math.min(COST, total);	// al massimo un gruppo di bambini a turno
		}
		let missing = [];
		let groups = 0;
		while(base.active[key] && total >= COST && _hasStock(state, key, onArrival === null ? groups : 0))
		{
			missing = _missing(state, key, base, extra, subsistent);
			if(missing.length > 0)
			{
				break;
			}
			total -= COST;
			groups++;
			if(onArrival !== null)
			{
				onArrival(key);
			}
			else if(key == "cloning") { extra.clones += GROUP; }
			else { extra.colonists += GROUP; }
		}
		result[key] = { progress: Math.min(COST, total), missing: missing };
	});
	return result;
};

let ArrivalPhase = {
	/** disponibilità del turno prima che la popolazione consumi; segnala gli edifici con un gruppo che aspetta */
	project: function(ctx)
	{
		let state = ctx.state;
		let base = {
			food: (state.getProduced("foodUnit") || 0) - (state.getConsumed("foodUnit") || 0),
			housing: state.getRemainder("residentialUnit"),
			habitat: state.getRemainder("habitatUnit"),
			pipes: ctx.networks.reduce(function(n, graph) { return n + (BuildingGraph.hasHeadquarter(graph) ? BuildingGraph.countPipes(graph) : 0); }, 0),
			units: {},
			active: {}
		};
		KEYS.forEach(function(key)
		{
			base.units[key] = Math.max(0, state.getRemainder(TYPES[key].unit) || 0);
			base.active[key] = (state.getActiveList()[TYPES[key].building] || []).length > 0;
		});
		let preview = _run(state, base, state.getPopulation().subsistence == 1, null);
		KEYS.forEach(function(key)
		{
			if(preview[key].missing.length > 0)
			{
				state.getActiveList()[TYPES[key].building].forEach(function(building)
				{
					state.setBuildingIssue(building, { reason: "waiting", missing: preview[key].missing });
				});
			}
		});
		return base;
	},

	apply: function(ctx, base)
	{
		let state = ctx.state;
		let arrived = {};
		let result = _run(state, base, ctx.subsistent === true, function(key)
		{
			let type = TYPES[key];
			if(type.stock !== null)
			{
				state.destroyMaterials({ [type.stock]: GROUP });
			}
			state.getPopulation().registry.push(type.create(state.getDate()));
			arrived[key] = (arrived[key] || 0) + GROUP;
		});
		KEYS.forEach(function(key)
		{
			state.setArrivalProgress(key, result[key].progress);
			if(arrived[key] > 0)
			{
				ctx.events.push({ type: TYPES[key].event, count: arrived[key] });
			}
		});
	}
};

export { Arrivals, ArrivalPhase };
