"use strict";

import { PlanetCatalog, PlanetTypes, catalogImageId } from "./DataPlanets.js";
import { ImagesLib } from "./ImagesLib.js";
import { StructureTypes } from "./Enums.js";
import { Cargo } from "./Cargo.js";
import { Events } from "./Events.js";
import { Mission } from "./Mission.js";
import { Orbit } from "./Orbit.js";
import { PrototypeLib } from "./PrototypeLib.js";
import { RecipeLib } from "./RecipeLib.js";
import { SiteTerrain } from "./SiteTerrain.js";
import { TerrainMap } from "./TerrainMap.js";

/**
 * Creazione della partita: dal sito scelto (pianeta + sito del catalogo) alla mappa pronta per l'atterraggio.
 *   new Site(planetId, siteId)        sito del catalogo
 *   Site.fromData(data)               sito di una partita salvata (null se non è più nel catalogo)
 *   createGame(site) -> TerrainMap    nuova partita sul sito
 *   restartData(map, site)            ciò che serve per ricominciare una partita (dati semplici, da conservare)
 *   recreateGame(data) -> { site, map } | null   la stessa partita dal turno 0, sulla stessa mappa (null se il
 *                                     sito non è più nel catalogo)
 */
const MAP_SIZE = { x: 150, y: 300 };

function Site(planetId, siteId)
{
	let planet = PlanetCatalog.find(function(p) { return p.id == planetId; });
	let entry = planet ? planet.sites.find(function(s) { return s.id == siteId; }) : undefined;
	if(entry === undefined)
	{
		throw new Error("Sito non presente nel catalogo: " + planetId + "/" + siteId);
	}
	let morphology = null;
	let features = null;
	let background = null;

	/** morfologia iniziale della superficie, dalla mappa del terreno o generata */
	let _getMorphology = function()
	{
		if(morphology === null)
		{
			morphology = entry.terrain.fileName
				? SiteTerrain.fromImage(ImagesLib.getImage(catalogImageId(entry.terrain.fileName)), MAP_SIZE)
				: SiteTerrain.fromSeed(entry.terrain.seed, MAP_SIZE);
		}
		return morphology;
	};

	/** giacimenti e siti disegnati nella mappa del terreno (vedi SiteTerrain.features); senza mappa: nessuno */
	let _getFeatures = function()
	{
		if(features === null)
		{
			features = entry.terrain.fileName
				? SiteTerrain.features(ImagesLib.getImage(catalogImageId(entry.terrain.fileName)), MAP_SIZE)
				: { resources: null, sites: null };
		}
		return features;
	};

	/** immagine del sito per minimappa e anteprime: la foto, altrimenti la mappa del terreno */
	let _getBackground = function()
	{
		if(background === null)
		{
			if(entry.photo)
			{
				background = ImagesLib.getImage(catalogImageId(entry.photo.fileName));
			}
			else
			{
				// la mappa del terreno codifica i dati nei canali: si mostra la morfologia con i suoi colori
				background = SiteTerrain.render(_getMorphology(), MAP_SIZE);
			}
		}
		return background;
	};

	//-----------------------------------------

	this.getPlanet = function() { return planet; };
	this.getName = function() { return entry.name; };
	this.getTypology = function() { return planet.typology; };
	this.getMorphology = _getMorphology;
	this.getFeatures = _getFeatures;
	this.getBackground = _getBackground;
	this.toData = function() { return { planetId: planetId, siteId: siteId }; };

	//-----------------------------------------
}

Site.fromData = function(data)
{
	try { return new Site(data.planetId, data.siteId); }
	catch(e) { return null; }
};

/** posizione casuale sulla mappa */
let _randomPosition = function()
{
	return { x: Math.floor(Math.random() * MAP_SIZE.x), y: Math.floor(Math.random() * MAP_SIZE.y) };
};

/** nuova partita sul sito: terreno del sito, giacimenti secondo il tipo di pianeta, conoscenze e magazzini iniziali */
/**
 * @param {Site} site
 * @param {Array<{type, params}>} [objectives] obiettivi della partita (predefinito: popolazione felice)
 * @param {object} [mission] missione normalizzata (Mission.normalize): sostituisce gli obiettivi
 * @param {object} [campaign] campagna da cui si gioca la missione (Campaign.normalize)
 * @param {object} [events] eventi attivi nella partita libera: { epidemic: bool, ... } (predefinito: tutti)
 * @param {object} [cargo] carico scelto (vedi Cargo.js; predefinito: quello di partenza della missione o standard)
 */
function createGame(site, objectives, mission, campaign, events, cargo)
{
	return _create(site, mission, campaign, null, cargo, function(state)
	{
		state.setObjectives(objectives || [{ type: "happyPopulation", params: {} }]);
		state.setEventsConfig(Events.freeGame(events));
	});
}

/** giacimenti e Nidi alieni non si tolgono mai dalla mappa, quindi si leggono anche a partita avanzata */
function restartData(map, site)
{
	let state = map.getState();
	return {
		site: site.toData(),
		mission: state.getMission(),
		campaign: state.getCampaign(),
		stages: state.getStages(),
		events: state.getEvents().config,
		cargo: Object.assign({}, state.getCargo()),
		deposits: map.getStructure().filter(function(el) { return el.getType() == StructureTypes.Resource; })
			.map(function(el) { return { type: el.getResourceType(), x: el.getPosition().x, y: el.getPosition().y }; })
	};
}

function recreateGame(data)
{
	let site = data ? Site.fromData(data.site) : null;
	if(site === null)
	{
		return null;
	}
	// le missioni iniziate con versioni precedenti del gioco possono non avere tutti i campi
	let mission = data.mission ? Mission.normalize(data.mission) : null;
	let map = _create(site, mission, null, data.deposits, data.cargo, function(state)
	{
		state.setStages(data.stages);
		state.setEventsConfig(data.events);
	});
	map.getState().setCampaign(data.campaign);
	return { site: site, map: map };
}

/**
 * @param {Array<{type, x, y}>|null} deposits giacimenti e Nidi già stabiliti; null: casuali
 * @param {object} [cargo] carico scelto
 * @param {function(ColonyState)} prepare obiettivi ed eventi della partita libera (la missione li sostituisce)
 */
function _create(site, mission, campaign, deposits, cargo, prepare)
{
	let map = new TerrainMap(site.getTypology(), MAP_SIZE, site.getMorphology());

	if(deposits)
	{
		deposits.forEach(function(deposit) { map.addResource(deposit.type, { x: deposit.x, y: deposit.y }); });
	}
	else
	{
		// giacimenti (verde) e Fumarole (blu) disegnati nella mappa del terreno; altrimenti casuali secondo il pianeta
		let features = site.getFeatures();
		let drawn = (features.resources || []).concat((features.sites || []).filter(function(f) { return f.type == "Fumarole" || f.type == "Ruins"; }));
		// rovine della missione in posizioni non disegnate nella mappa
		((mission && mission.ruins) || []).forEach(function(r) { drawn.push({ type: "Ruins", x: r.x, y: r.y }); });
		drawn.forEach(function(f)
		{
			// due risorse dello stesso layer sulla stessa casella (es. Radioattivo e Fumarole): vale la prima
			let position = { x: f.x, y: f.y };
			if(position.x >= 0 && position.y >= 0 && position.x < MAP_SIZE.x && position.y < MAP_SIZE.y &&
				map.findResource(position, PrototypeLib.get("Resource_" + f.type).getTerrainLayer()) == null)
			{
				map.addResource(f.type, position);
			}
		});
		let resources = PlanetTypes[site.getTypology()].resources;
		for(let resourceType in resources)
		{
			let fromMap = (resourceType == "Fumarole") ? features.sites : features.resources;
			if(resources.hasOwnProperty(resourceType) && fromMap === null)
			{
				for(let i = 0; i < resources[resourceType]; i++)
				{
					map.addResource(resourceType, _randomPosition());
				}
			}
		}
	}

	let state = map.getState();
	state.addKnowledge({ technology: ["LandingModule"] });
	state.addKnowledge({ discovery: ["ElectrostaticDischarge", "Robotics", "Resource_Metal"] });

	configureStorage(state);
	prepare(state);
	if(mission)
	{
		_applyMission(state, mission);
	}
	if(!deposits)
	{
		// Nidi alieni nascosti nel sottosuolo (solo pianeti giungla, con l'epidemia attiva): quelli disegnati
		// nella mappa del terreno se ha il canale blu, altrimenti casuali
		let sites = site.getFeatures().sites;
		Events.placeNests(map, sites ? sites.filter(function(f) { return f.type == "AlienNest"; }) : undefined);
	}
	// i satelliti del carico esplorano il sito dall'orbita già prima dell'atterraggio
	state.setCargo(cargo || Cargo.initial(mission ? mission.cargo : Cargo.standard(true)));
	Orbit.deployKit(state, state.getCargo());
	if(mission && campaign)
	{
		state.setCampaign({ id: campaign.id, name: campaign.name, missions: campaign.missions.slice(), missionId: mission.id });
	}
	return map;
}

/** condizioni iniziali della missione: esclusioni, studi già completati, scorte aggiuntive */
function _applyMission(state, mission)
{
	state.setMission(mission);
	state.setStages(mission.stages);
	state.setEventsConfig(mission.events);
	state.setOrbitCapacity(mission.orbits);
	mission.completedResearch.forEach(function(name)
	{
		let recipe = RecipeLib.get(name);
		if(recipe != undefined && !state.isCompletedKnowledge(name))
		{
			state.addKnowledge(recipe.getResult());
			state.addCompletedResearch(name);
		}
	});
	if(Object.keys(mission.stock).length > 0)
	{
		state.createMaterials(mission.stock);
	}
}

/** magazzini condivisi: cosa va in ciascuno (anche per le partite salvate prima di nuovi materiali) */
function configureStorage(state)
{
	["mediKit", "goods", "toxicWaste", "fusionWaste", "shipHull", "shipEngine", "shipFuel"].forEach(function(name) { state.configureMaterial(name, "genericStorage"); });
	["dozer", "digger", "miner", "explorer", "roboWorker", "MicrowaveSatellite", "MiningSatellite", "MiningSatelliteAdv", "ThermalSatelliteAdv", "autoLandingModule"].forEach(function(name) { state.configureMaterial(name, "roboticStorage"); });
	["radioactiveBar", "radioactiveWaste"].forEach(function(name) { state.configureMaterial(name, "radioactiveStorage"); });
}

export { MAP_SIZE, Site, configureStorage, createGame, recreateGame, restartData };
