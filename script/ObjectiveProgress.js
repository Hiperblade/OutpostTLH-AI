"use strict";

import { missingMaterials } from "./Availability.js";
import { StructureTypes } from "./Enums.js";
import { Launch } from "./Launch.js";
import { objectiveText } from "./ObjectiveText.js";
import { PrototypeLib } from "./PrototypeLib.js";
import { RecipeLib, RecipeType } from "./RecipeLib.js";
import { TextRepository } from "./TextRepository.js";
import { OutcomePhase } from "./Turn.js";

/**
 * Avanzamento degli obiettivi della tappa in corso, per il Riquadro degli obiettivi e per il report.
 *
 *   objectiveProgress(map) -> [nodo]        un nodo per obiettivo, con i suoi requisiti (vedi GLOSSARY.md: Requisito)
 *   studyChain(name)       -> [nome]        lo studio con tutti i suoi prerequisiti, calcolati dalle ricette;
 *                                           ogni studio viene dopo quelli che richiede
 *
 * Nodo: { label, value, note, status, kind, children }
 *   value     avanzamento da mostrare a destra ("7/10", "45%"), note: ciò che manca (in rosso)
 *   status    "done" raggiunto, "active" si può già portare avanti, "future" dipende da altro
 *   kind      "studies": i figli sono studi (chi è compatto può raccogliere quelli bloccati in una riga)
 *   children  requisiti dell'obiettivo, o voci del requisito
 * È solo una lettura dello stato: le condizioni per raggiungere un obiettivo sono in OutcomePhase.
 */
let _text = function(key) { return TextRepository.get(key); };
let _ratio = function(value, target) { return Math.min(value, target) + "/" + target; };
/** percentuale per difetto: il 100% compare solo quando è davvero raggiunto */
let _percent = function(value) { return Math.floor(value * 100 + 1e-9) + "%"; };
let _signed = function(value) { return (value > 0 ? "+" : "−") + Math.abs(value); };
let _join = function(parts) { return parts.filter(function(part) { return part; }).join(" · "); };

let _node = function(label, value, status, options)
{
	return Object.assign({ label: label, value: value, note: "", status: status, kind: "", children: [] }, options || {});
};

//-----------------------------------------------------------------------------
// studi

/** studio che dà una conoscenza (teoria o tecnologia); undefined se non viene da uno studio */
let _producerOf = function(type, item)
{
	return RecipeLib.getAll().find(function(recipe)
	{
		return recipe.getRecipeType() == RecipeType.Research && (recipe.getResult()[type] || []).indexOf(item) >= 0;
	});
};

/** studi richiesti direttamente da uno studio */
let _prerequisites = function(name)
{
	let requirement = RecipeLib.get(name).getRequirement();
	let list = [];
	["theory", "technology"].forEach(function(type)
	{
		(requirement[type] || []).forEach(function(item)
		{
			let producer = _producerOf(type, item);
			if(producer !== undefined && list.indexOf(producer.getName()) < 0)
			{
				list.push(producer.getName());
			}
		});
	});
	return list;
};

let studyChain = function(name)
{
	let chain = [];
	let visiting = {};
	let visit = function(study)
	{
		if(visiting[study])
		{
			return;
		}
		visiting[study] = true;
		_prerequisites(study).forEach(visit);
		chain.push(study);
	};
	if(RecipeLib.get(name) !== undefined)
	{
		visit(name);
	}
	return chain;
};

/** avanzamento di un elemento in coda che soddisfa la condizione, come "45%"; null se non c'è */
let _queued = function(queue, matches)
{
	let item = queue.find(matches);
	return (item === undefined) ? null : _percent(item.getCurrentTime() / item.getTime());
};

/** uno studio: completato, in coda (percentuale), disponibile, oppure bloccato */
let _studyNode = function(state, name)
{
	let label = _text(name);
	if(state.isCompletedKnowledge(name))
	{
		return _node(label, "✓", "done");
	}
	let queued = _queued(state.getResearchQueue(), function(item) { return item.getName() == name; });
	if(queued !== null)
	{
		return _node(label, queued, "active");
	}
	if(RecipeLib.getAvailableResearch(state).some(function(recipe) { return recipe.getName() == name; }))
	{
		// stesso controllo della finestra Ricerca: senza questi materiali non si può mettere in coda
		let missing = missingMaterials(state, RecipeLib.get(name).getCost());
		// le unità di ricerca le danno i laboratori stessi: si scrivono solo se sono l'unica cosa che manca
		let specific = missing.filter(function(material) { return material != "researchUnit"; });
		missing = (specific.length > 0) ? specific : missing;
		return _node(label, _text("Progress_available"), "active",
			{ note: missing.length > 0 ? _text("Progress_missing").replace("%s", missing.map(_text).join(", ")) : "" });
	}
	if(!_prerequisites(name).every(function(study) { return state.isCompletedKnowledge(study); }))
	{
		return _node(label, "–", "future");
	}
	// i prerequisiti ci sono: manca una scoperta, oppure la missione esclude qualcosa
	let discovery = (RecipeLib.get(name).getRequirement().discovery || []).find(function(item) { return state.getDiscovery().indexOf(item) < 0; });
	return _node(label, "–", "active", { note: _text(discovery !== undefined ? "Progress_discover_" + discovery : "Progress_excluded") });
};

/** requisito con tutti gli studi della catena */
let _studiesNode = function(state, label, target)
{
	let children = studyChain(target).map(function(name) { return _studyNode(state, name); });
	let done = children.filter(function(child) { return child.status == "done"; }).length;
	// se lo studio finale è completato contano come fatti anche i prerequisiti (per esempio in una missione)
	let complete = state.isCompletedKnowledge(target);
	return _node(label, _ratio(complete ? children.length : done, children.length), complete ? "done" : "active", { kind: "studies", children: children });
};

/** studi per ottenere una tecnologia */
let _unlockNode = function(state, label, technology)
{
	let producer = _producerOf("technology", technology);
	return (producer === undefined) ? null : _studiesNode(state, label, producer.getName());
};

//-----------------------------------------------------------------------------
// edifici e materiali

/** edifici costruiti e cantiere più avanti, per tipo: { built: { tipo: n }, sites: { tipo: 0-1 } } */
let _buildings = function(map)
{
	let sites = {};
	map.getStructure().forEach(function(el)
	{
		if(el.getType() == StructureTypes.Building && el.underConstruction() && !el.isDestroyed() && el.getMainBuilding() === el)
		{
			let time = PrototypeLib.get(el.getBuildingType()).getBuildingTime();
			let done = (time > 0) ? (time + el.getProgressState()) / time : 0;
			sites[el.getBuildingType()] = Math.max(sites[el.getBuildingType()] || 0, done);
		}
	});
	return { built: OutcomePhase._built(map), sites: sites };
};

/** "1/2 · cantiere 60%" per uno o più tipi di edificio equivalenti */
let _buildingValue = function(buildings, types, target)
{
	let built = 0, site = null;
	types.forEach(function(type)
	{
		built += buildings.built[type] || 0;
		if(buildings.sites[type] !== undefined) { site = Math.max(site || 0, buildings.sites[type]); }
	});
	let value = _ratio(built, target);
	return { built: built, value: (built < target && site !== null) ? _join([value, _text("Progress_site").replace("%s", _percent(site))]) : value };
};

/** requisito "costruire un edificio di uno di questi tipi": si può portare avanti quando è sbloccato */
let _buildingNode = function(state, buildings, label, types)
{
	let progress = _buildingValue(buildings, types, 1);
	let unlocked = types.some(function(type) { return state.getTechnology().indexOf(type) >= 0; });
	return _node(label, progress.value, progress.built > 0 ? "done" : (unlocked ? "active" : "future"));
};

/** avanzamento di ciò che è in produzione e produce il materiale, come "40%"; null se non c'è */
let _inProduction = function(state, material)
{
	return _queued(state.getProductionQueue(), function(item) { return RecipeLib.get(item.getName()).getResult()[material] > 0; });
};

//-----------------------------------------------------------------------------
// obiettivi

let _requirements = {
	happyPopulation: function(map, state, entry)
	{
		// condizioni da avere tutte insieme
		let population = state.getPopulation();
		let condition = function(key, value, met) { return _node(_text(key), value, met ? "done" : "active"); };
		return [
			condition("Progress_citizens", entry.value + "/" + entry.target, entry.value >= entry.target),
			condition("subsistence", _percent(population.subsistence) + "/100%", population.subsistence == 1),
			condition("happiness", _percent(population.happiness) + "/" + Math.round(entry.happiness * 100) + "%", population.happiness >= entry.happiness),
			condition("Progress_turns", _ratio(entry.streak, entry.turns), entry.streak >= entry.turns)
		];
	},

	shipLaunch: function(map, state, entry, buildings)
	{
		let port = _buildingNode(state, buildings, _text("SpacePort"), ["SpacePort"]);
		let parts = Object.keys(Launch.SHIP_PARTS).map(function(part)
		{
			let target = Launch.SHIP_PARTS[part];
			let stored = state.getStored(part);
			return _node(_text(part), _join([_ratio(stored, target), stored < target ? _inProduction(state, part) : null]), stored >= target ? "done" : "active");
		});
		let ready = parts.filter(function(part) { return part.status == "done"; }).length;
		let complete = ready == parts.length;
		return [
			_unlockNode(state, _text("Progress_shipStudies"), "SpacePort"),
			port,
			_node(_text("Progress_shipParts"), _ratio(ready, parts.length), complete ? "done" : (port.status == "done" ? "active" : "future"), { children: parts }),
			_node(_text("Progress_shipLaunch"), _ratio(entry.value, entry.target), Launch.check(map).ok ? "active" : "future")
		];
	},

	superintelligence: function(map, state, entry, buildings)
	{
		return [
			_studiesNode(state, _text("Progress_studies"), OutcomePhase.SUPERINTELLIGENCE_STUDY),
			_buildingNode(state, buildings, _text("Mainframe"), ["Mainframe"])
		];
	},

	terraforming: function(map, state, entry, buildings)
	{
		let terraformers = _buildingNode(state, buildings, _text("Progress_terraformers"), ["Terraformer", "TerraformerAdv"]);
		let perTurn = Math.max(0, state.getProduced("terraformPoint") || 0);
		return [
			_unlockNode(state, _text("Progress_studies"), "Terraformer"),
			terraformers,
			_node(_text("Progress_points"), _join([_ratio(entry.value, entry.target), perTurn > 0 ? _signed(perTurn) : null]),
				(terraformers.status == "done" || entry.value > 0) ? "active" : "future")
		];
	}
};

/** obiettivi piccoli, senza requisiti (tranne uno studio ancora bloccato) */
let _simple = function(state, entry, label, buildings)
{
	let status = entry.done ? "done" : "active";
	switch(entry.type)
	{
		case "building":
			// un obiettivo raggiunto resta raggiunto anche se poi l'edificio viene distrutto
			return _node(label, entry.done ? _ratio(entry.target, entry.target) : _buildingValue(buildings, [entry.params.building], entry.target).value, status);
		case "stock":
		{
			let material = entry.params.material;
			let net = (state.getProduced(material) || 0) - (state.getConsumed(material) || 0);
			return _node(label, entry.done ? _ratio(entry.target, entry.target) :
				_join([_ratio(entry.value, entry.target), _inProduction(state, material), net != 0 ? _signed(net) : null]), status);
		}
		case "study":
		{
			if(entry.done || RecipeLib.get(entry.params.study) === undefined)
			{
				return _node(label, entry.done ? "" : "–", status);
			}
			let study = _studyNode(state, entry.params.study);
			if(study.status == "future")
			{
				return Object.assign(_studiesNode(state, label, entry.params.study), { label: label });
			}
			return Object.assign(study, { label: label });
		}
	}
	return _node(label, _ratio(entry.done ? entry.target : entry.value, entry.target), status);
};

let objectiveProgress = function(map)
{
	let state = map.getState();
	let buildings = _buildings(map);
	return OutcomePhase.status(state, undefined, map).map(function(entry)
	{
		let label = objectiveText(entry, true);
		let requirements = _requirements[entry.type];
		if(requirements === undefined)
		{
			return _simple(state, entry, label, buildings);
		}
		return _node(label, "", entry.done ? "done" : "active",
			{ children: requirements(map, state, entry, buildings).filter(function(child) { return child !== null; }) });
	});
};

export { objectiveProgress, studyChain };
