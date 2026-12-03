"use strict";

import { Cargo } from "./Cargo.js";
import { Events } from "./Events.js";
import { Orbit } from "./Orbit.js";
import { Ruins } from "./Ruins.js";

/**
 * Missioni: partite preparate, descritte da file JSON in data/missions/ (elencati in index.json).
 *
 * Formato di una missione (tutti i campi tranne id, name, planetId e siteId sono facoltativi):
 * {
 *   "id": "primo-atterraggio",
 *   "name": "Primo atterraggio",
 *   "briefing": "Testo di presentazione",
 *   "planetId": "ignis", "siteId": "1",
 *   "stages": [{ "title": "Atterraggio", "text": "Guida della tappa", "objectives": [{ "type": "building", "params": { "building": "LandingModule", "count": 1 } }] }],
 *   "cargo": { "population": { "maxWeight": 5000, "choosable": true,
 *              "items": { "cryoCapsule": { "available": true, "min": 0, "max": 100, "amount": 20 } } } },
 *   "orbits": { "microwave": 3, "observation": 3 },
 *   "stock": { "foodUnit": 100 },
 *   "completedResearch": ["Medicine"],
 *   "excludedResearch": ["Terraforming"],
 *   "excludedBuildings": ["Terraformer"],
 *   "includedBuildings": ["Drill"],
 *   "events": { "earthquake": { "enabled": true, "probability": 0.01, ... } },
 *   "ruins": [{ "x": 40, "y": 120, "type": "ShipWreck", "name": "Relitto della Aurora", "text": "Nel diario di bordo...",
 *              "materials": { "cryoCapsule": 10 }, "studies": ["Medicine"] }],
 *   "turnLimit": 400,
 *   "hidden": false
 * }
 * Le missioni con hidden non compaiono nell'elenco della schermata iniziale (il tutorial ha il suo pulsante).
 * Le tappe si completano una dopo l'altra (vedi GLOSSARY.md: Tappa); una missione con la vecchia lista "objectives"
 * diventa una missione a tappa unica. Tipi di obiettivo: vedi OutcomePhase.status.
 * Gli edifici a inclusione (INCLUSION_BUILDINGS) esistono solo nelle missioni che li elencano in includedBuildings;
 * Le rovine (vedi Ruins.js) sono quelle della mappa del sito più quelle elencate in "ruins": una rovina elencata
 * dà il suo contenuto e mostra il suo testo invece di quello predefinito del tipo di pianeta; "type" (uno di Ruins.KINDS,
 * facoltativo) ne sceglie l'aspetto e il nome predefinito indipendentemente dal pianeta.
 * gli eventi sono spenti finché la missione non li attiva (parametri: vedi Events.DEFAULTS).
 * Del carico (vedi Cargo.js) basta scrivere ciò che cambia rispetto a quello standard; senza "cargo" vale lo standard
 * con le quantità del vecchio "kit", se c'è. "orbits" sono i posti di ogni orbita.
 *
 *   Mission.normalize(data)  missione con tutti i campi (valori predefiniti per quelli mancanti)
 *   Missions.list()          -> Promise<Array<missione>> nell'ordine di index.json
 */
/** edifici a inclusione: non esistono nella partita libera, solo nelle missioni che li includono */
const INCLUSION_BUILDINGS = ["Drill"];
const BASE_PATH = "data/missions/";

/** copia di un obiettivo { type, params } */
let _objective = function(o) { return { type: o.type, params: Object.assign({}, o.params || {}) }; };

let Mission = {
	/** tappe complete { title, text, objectives }; senza tappe, gli obiettivi formano una tappa unica */
	normalizeStages: function(stages, objectives)
	{
		if(!Array.isArray(stages) || stages.length == 0)
		{
			return [{ title: "", text: "", objectives: (objectives || []).map(_objective) }];
		}
		return stages.map(function(stage)
		{
			return { title: stage.title || "", text: stage.text || "", objectives: (stage.objectives || []).map(_objective) };
		});
	},

	/** tutti gli obiettivi della missione, di tutte le tappe */
	allObjectives: function(mission)
	{
		return mission.stages.reduce(function(list, stage) { return list.concat(stage.objectives); }, []);
	},

	normalize: function(data)
	{
		// le capsule non sono più tra le scorte: arrivano con il carico
		let stock = Object.assign({}, data.stock || {});
		let capsules = stock.cryoCapsule;
		delete stock.cryoCapsule;
		return {
			id: data.id,
			name: data.name || data.id,
			briefing: data.briefing || "",
			planetId: data.planetId,
			siteId: String(data.siteId),
			stages: Mission.normalizeStages(data.stages, data.objectives),
			cargo: Cargo.normalize(data.cargo, data.kit, capsules),
			stock: stock,
			completedResearch: (data.completedResearch || []).slice(),
			excludedResearch: (data.excludedResearch || []).slice(),
			excludedBuildings: (data.excludedBuildings || []).slice(),
			includedBuildings: (data.includedBuildings || []).filter(function(id) { return INCLUSION_BUILDINGS.indexOf(id) >= 0; }),
			events: Events.normalize(data.events),
			orbits: Object.assign({}, Orbit.CAPACITY, data.orbits || {}),
			ruins: (data.ruins || []).map(function(r)
			{
				return { x: r.x | 0, y: r.y | 0, type: (Ruins.KINDS.indexOf(r.type) >= 0) ? r.type : "", name: r.name || "", text: r.text || "",
					materials: Object.assign({}, r.materials || {}), studies: (r.studies || []).slice() };
			}),
			turnLimit: data.turnLimit || 0,
			hidden: !!data.hidden
		};
	}
};

let Missions = {
	/** le missioni elencate in index.json, già normalizzate; quelle che non si caricano vengono saltate */
	list: function()
	{
		return fetch(BASE_PATH + "index.json", { cache: "no-store" })
			.then(function(response) { return response.ok ? response.json() : { missions: [] }; })
			.then(function(index)
			{
				return Promise.all((index.missions || []).map(function(id)
				{
					return fetch(BASE_PATH + id + ".json", { cache: "no-store" })
						.then(function(response) { return response.ok ? response.json() : null; })
						.catch(function() { return null; });
				}));
			})
			.then(function(list) { return list.filter(function(m) { return m != null; }).map(Mission.normalize); })
			.catch(function() { return []; });
	}
};

export { INCLUSION_BUILDINGS, Mission, Missions };
