"use strict";

import { StructureTypes, Typology } from "./Enums.js";
import { RecipeLib } from "./RecipeLib.js";
import { TextRepository } from "./TextRepository.js";

/**
 * Rovine: scoperte in superficie che si esplorano mandando un Robot Esploratore (vedi GLOSSARY.md).
 *
 * L'esploratore parte dall'Headquarter più vicino, viaggia fino alla rovina (2 caselle a turno, 1 se la
 * casella in cui entra è impervia o inaccessibile), resta sulla rovina EXPLORE_TURNS turni e torna indietro:
 * al rientro la rovina è esplorata e la colonia ottiene il suo contenuto.
 *
 * Contenuto di una rovina: quello che la missione descrive per la sua posizione (mission.ruins), altrimenti
 * quello predefinito del tipo di pianeta (RUIN_TYPES): materiali e/o studi completati.
 *   { name?, text?, materials: { materiale: quantità }, studies: ["Studio"], randomStudies: n }
 *
 *   Ruins.TYPES, Ruins.EXPLORE_TURNS
 *   Ruins.list(map)                        rovine sulla mappa
 *   Ruins.isExplored(state, position)      già esplorata
 *   Ruins.explorerOf(map, position)        esploratore in viaggio verso quella rovina (o null)
 *   Ruins.home(map, position)              Headquarter da cui parte l'esploratore (null se non c'è)
 *   Ruins.contents(state, typology, position)  contenuto della rovina
 *   Ruins.title(state, typology, position) nome della rovina per il giocatore
 *   Ruins.KINDS                            tipi di rovina, indipendenti dal pianeta: ["CrashedProbe", "Meteorite", ...]
 *   Ruins.imageId(state, typology, position)  immagine della rovina sulla mappa
 * Tipo di una rovina: quello scritto dalla missione per la sua posizione (mission.ruins[].type), altrimenti quello
 * del tipo di pianeta; decide l'immagine e il nome predefinito.
 *   Ruins.step(map, robot, ctx) -> bool    un turno di spedizione; true quando l'esploratore è rientrato
 */

/** rovine predefinite per tipo di pianeta */
const RUIN_TYPES = {};
RUIN_TYPES[Typology.Vulcanic] = { id: "Ruin_CrashedProbe", image: "Crashed_Probe", materials: { ironBar: 10 } };
RUIN_TYPES[Typology.Asteroid] = { id: "Ruin_Meteorite", image: "Crater", materials: { metalOre: 30, cristalOre: 15 } };
RUIN_TYPES[Typology.Ice] = { id: "Ruin_FrozenCarcass", image: "AlienCarcass", materials: { foodUnit: 40 } };
RUIN_TYPES[Typology.Desert] = { id: "Ruin_BuriedCity", image: "AlienRuin_City", materials: { goods: 20 } };
RUIN_TYPES[Typology.Jungle] = { id: "Ruin_OvergrownTemple", image: "AlienRuin_Temple", randomStudies: 1 };
RUIN_TYPES[Typology.Rock] = { id: "Ruin_AlienRuins", image: "AlienRuin_Structure", randomStudies: 1 };
RUIN_TYPES[Typology.Stone] = { id: "Ruin_ShipWreck", image: "Crashed_Ship", materials: { cryoCapsule: 5 } };

/** tipi di rovina che una missione può scegliere: id senza il prefisso "Ruin_" */
const KINDS = Object.keys(RUIN_TYPES).map(function(typology) { return RUIN_TYPES[typology].id.replace("Ruin_", ""); });

const EXPLORE_TURNS = 3;
const MOVE_POINTS = 2;		// punti di movimento a turno
const HARD_TERRAIN = 4;		// detriti da cui una casella costa 2 punti (impervio, inaccessibile)

/** scoperte che i materiali ottenuti portano con sé (come per il carico iniziale) */
const MATERIAL_DISCOVERIES = { cryoCapsule: "CryoCapsule", geneticUnit: "GeneticUnit" };

let _same = function(a, b) { return a.x == b.x && a.y == b.y; };

let Ruins = {
	TYPES: RUIN_TYPES,
	KINDS: KINDS,
	EXPLORE_TURNS: EXPLORE_TURNS,

	list: function(map)
	{
		return map.getStructure().filter(function(el) { return el.getType() == StructureTypes.Resource && el.getResourceType() == "Ruins"; });
	},

	isExplored: function(state, position)
	{
		return state.getRuinsExplored().some(function(p) { return _same(p, position); });
	},

	explorerOf: function(map, position)
	{
		return map.getStructure().find(function(el)
		{
			return el.getType() == StructureTypes.Robot && el.getExpedition && el.getExpedition() != null && _same(el.getExpedition().target, position);
		}) || null;
	},

	/** Headquarter attivo più vicino alla rovina */
	home: function(map, position)
	{
		let best = null, bestDistance = Infinity;
		map.getStructure().forEach(function(el)
		{
			if(el.getType() != StructureTypes.Building || !el.isHeadquarter() || el.underConstruction() || el.isDestroyed())
			{
				return;
			}
			let p = el.getPosition();
			let d = Math.max(Math.abs(p.x - position.x), Math.abs(p.y - position.y));
			if(d < bestDistance) { best = p; bestDistance = d; }
		});
		return best ? { x: best.x, y: best.y } : null;
	},

	/** rovina descritta dalla missione in quella posizione (o undefined) */
	_missionRuin: function(state, position)
	{
		let mission = state.getMission();
		return (mission && mission.ruins) ? mission.ruins.find(function(r) { return _same(r, position); }) : undefined;
	},

	contents: function(state, typology, position)
	{
		let base = RUIN_TYPES[typology] || RUIN_TYPES[Typology.Rock];
		let ruin = Ruins._missionRuin(state, position);
		if(ruin === undefined)
		{
			return { name: "", text: "", materials: Object.assign({}, base.materials || {}), studies: [], randomStudies: base.randomStudies || 0 };
		}
		return { name: ruin.name || "", text: ruin.text || "", materials: Object.assign({}, ruin.materials || {}), studies: (ruin.studies || []).slice(), randomStudies: 0 };
	},

	/** tipo della rovina in quella posizione: scelto dalla missione o del pianeta */
	_type: function(state, typology, position)
	{
		let ruin = state ? Ruins._missionRuin(state, position) : undefined;
		let chosen = (ruin && ruin.type) ? Object.keys(RUIN_TYPES).find(function(t) { return RUIN_TYPES[t].id == "Ruin_" + ruin.type; }) : undefined;
		return RUIN_TYPES[chosen] || RUIN_TYPES[typology] || RUIN_TYPES[Typology.Rock];
	},

	imageId: function(state, typology, position)
	{
		return Ruins._type(state, typology, position).image;
	},

	title: function(state, typology, position)
	{
		let contents = Ruins.contents(state, typology, position);
		return contents.name || TextRepository.get(Ruins._type(state, typology, position).id);
	},

	/** dà alla colonia il contenuto della rovina; restituisce il testo del ritrovamento */
	_reward: function(state, typology, position)
	{
		let contents = Ruins.contents(state, typology, position);
		let found = [];
		if(Object.keys(contents.materials).length > 0)
		{
			state.createMaterials(contents.materials);
			Object.keys(contents.materials).forEach(function(name)
			{
				found.push(contents.materials[name] + " " + TextRepository.get(name));
				if(MATERIAL_DISCOVERIES[name]) { state.addKnowledge({ discovery: [MATERIAL_DISCOVERIES[name]] }); }
			});
		}
		let studies = contents.studies.filter(function(name) { return RecipeLib.get(name) != undefined && !state.isCompletedKnowledge(name); });
		for(let i = 0; i < contents.randomStudies; i++)
		{
			let available = RecipeLib.getAvailableResearch(state).filter(function(r) { return studies.indexOf(r.getName()) < 0; });
			if(available.length == 0) { break; }
			studies.push(available[Math.floor(Math.random() * available.length)].getName());
		}
		studies.forEach(function(name)
		{
			state.addKnowledge(RecipeLib.get(name).getResult());
			state.addCompletedResearch(name);
			// uno studio in coda non si ripete
			let queue = state.getResearchQueue();
			for(let i = queue.length - 1; i >= 0; i--)
			{
				if(queue[i].getName() == name) { queue.splice(i, 1); }
			}
			found.push(TextRepository.get("RuinStudy").replace("%s", TextRepository.get(name)));
		});
		let text = TextRepository.get("RuinExplored").replace("%s", Ruins.title(state, typology, position)) + ": " +
			(found.length ? found.join(", ") : TextRepository.get("RuinNothing"));
		return contents.text ? text + ". " + contents.text : text;
	},

	/** prossima casella verso la destinazione (anche in diagonale) */
	_next: function(from, to)
	{
		return { x: from.x + Math.sign(to.x - from.x), y: from.y + Math.sign(to.y - from.y) };
	},

	/** muove il robot verso la destinazione con i punti del turno; true se ci è arrivato */
	_move: function(map, robot, to)
	{
		let points = MOVE_POINTS;
		while(points > 0 && !_same(robot.getPosition(), to))
		{
			let next = Ruins._next(robot.getPosition(), to);
			let cost = (map.getMorphologyValue(next) >= HARD_TERRAIN) ? 2 : 1;
			// una casella difficile si attraversa comunque in un turno intero
			if(cost > points && points < MOVE_POINTS) { break; }
			points -= cost;
			robot.setPosition(next);
		}
		return _same(robot.getPosition(), to);
	},

	step: function(map, robot, ctx)
	{
		let expedition = robot.getExpedition();
		switch(expedition.phase)
		{
			case "out":
				if(Ruins._move(map, robot, expedition.target))
				{
					expedition.phase = "explore";
					expedition.turns = EXPLORE_TURNS;
				}
				return false;
			case "explore":
				expedition.turns--;
				if(expedition.turns <= 0)
				{
					expedition.phase = "back";
				}
				return false;
			default:
				if(!Ruins._move(map, robot, expedition.home))
				{
					return false;
				}
				let state = ctx.state;
				let text = Ruins._reward(state, map.getTypology(), expedition.target);
				state.addRuinExplored(expedition.target);
				ctx.events.push({ type: "RUIN_EXPLORED", text: text, position: { x: expedition.target.x, y: expedition.target.y } });
				return true;
		}
	}
};

export { Ruins, RUIN_TYPES };
