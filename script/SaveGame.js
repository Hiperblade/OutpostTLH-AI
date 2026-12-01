"use strict";

import { Cargo } from "./Cargo.js";
import { Mission } from "./Mission.js";
import { Orbit, microwavePlants } from "./Orbit.js";
import { configureStorage } from "./GameSetup.js";
import { RecipeLib } from "./RecipeLib.js";
import { TerrainMap } from "./TerrainMap.js";
import { TextRepository } from "./TextRepository.js";

/**
 * Salvataggi della partita (vedi GLOSSARY.md: salvataggio automatico, manuale, su file).
 *
 *   SaveGame.save(map, site)               salvataggio automatico (a ogni turno)
 *   SaveGame.load() -> { map, siteData, notice } | null   partita del salvataggio automatico; notice: notifica
 *                                          da mostrare se è stata adeguata a regole nuove, altrimenti null
 *   SaveGame.exists(), SaveGame.clear()
 *
 *   SaveGame.SLOT_COUNT                    slot di salvataggio manuale nel browser
 *   SaveGame.listSlots() -> [{ slot, name, savedAt, turn, place } | null]
 *   SaveGame.saveSlot(slot, name, map, site) -> { ok } | { ok: false, reason: "disabled" | "over" | "space" }
 *   SaveGame.loadSlot(slot) -> { ok } | { ok: false, reason: "empty" }
 *   SaveGame.deleteSlot(slot)
 *   SaveGame.toFile(name, map, site) -> { ok, text, fileName } | { ok: false, reason }
 *   SaveGame.loadFile(text) -> { ok } | { ok: false, reason: "invalid" | "space" }
 *   SaveGame.defaultName(map, site)        "Pianeta – Sito, turno N"
 *
 * Caricare uno slot o un file lo rende la partita in corso: diventa il salvataggio automatico, che il
 * gioco riprende (vedi App.js). Gli strati della mappa si salvano compressi (vedi _pack), i salvataggi
 * precedenti non compressi restano leggibili.
 */
function SaveGameConstructor()
{
	const KEY = "outposttlh-save";
	const SLOT_KEY = "outposttlh-save-slot-";
	const SLOT_COUNT = 5;
	const VERSION = 1;
	const LAYERS = ["surface", "underground", "deep"];

	let _storage = function()
	{
		try { return window.localStorage; } catch(e) { return null; }
	};

	let disabled = false;

	//-----------------------------------------
	// compressione degli strati: cifre per colonna (separate da "|"), ripetizioni come "<cifra>~<numero>,"

	let _packLayer = function(layer)
	{
		let digits = layer.map(function(column) { return column.join(""); }).join("|");
		return digits.replace(/(\d)\1{3,}/g, function(run, digit) { return digit + "~" + run.length + ","; });
	};

	let _unpackLayer = function(text)
	{
		let digits = text.replace(/(\d)~(\d+),/g, function(all, digit, count) { return digit.repeat(Number(count)); });
		return digits.split("|").map(function(column) { return column.split("").map(Number); });
	};

	/** copia dei dati della mappa con gli strati compressi (solo se fatti di sole cifre) */
	let _pack = function(mapData)
	{
		let packable = LAYERS.every(function(name)
		{
			return mapData[name].every(function(column) { return column.every(function(v) { return Number.isInteger(v) && v >= 0 && v <= 9; }); });
		});
		if(!packable)
		{
			return mapData;
		}
		let packed = Object.assign({}, mapData, { packed: true });
		LAYERS.forEach(function(name) { packed[name] = _packLayer(mapData[name]); });
		return packed;
	};

	let _unpack = function(mapData)
	{
		if(!mapData.packed)
		{
			return mapData;
		}
		let data = Object.assign({}, mapData);
		delete data.packed;
		LAYERS.forEach(function(name) { data[name] = _unpackLayer(mapData[name]); });
		return data;
	};

	//-----------------------------------------

	let _record = function(map, site, extra)
	{
		return Object.assign({ version: VERSION, site: site.toData(), map: _pack(map.toData()) }, extra || {});
	};

	/** scrive nell'archivio del browser; false se lo spazio è esaurito o l'archivio non è disponibile */
	let _write = function(key, text)
	{
		let storage = _storage();
		if(storage == null)
		{
			return false;
		}
		try
		{
			storage.setItem(key, text);
			return true;
		}
		catch(e)
		{
			return false;
		}
	};

	let _parse = function(text)
	{
		if(text == null)
		{
			return null;
		}
		try
		{
			let data = JSON.parse(text);
			return (data.version === VERSION && data.map && data.site) ? data : null;
		}
		catch(e)
		{
			return null;
		}
	};

	let _readKey = function(key)
	{
		let storage = _storage();
		return _parse(storage == null ? null : storage.getItem(key));
	};

	let _save = function(map, site)
	{
		if(disabled)
		{
			return true;	// partita di prova: non si salva, e il salvataggio vero resta intatto
		}
		return _write(KEY, JSON.stringify(_record(map, site)));
	};

	/**
	 * Partite precedenti al Carico iniziale (una volta sola): le capsule già prodotte diventano unità genetiche e,
	 * se il kit è già arrivato, la colonia riceve ora capsule e unità genetiche del carico standard.
	 * @return notifica per il giocatore
	 */
	let _addCargo = function(state)
	{
		// le missioni tengono i satelliti e i robot del loro vecchio kit, anche per ricominciare la partita
		let mission = state.getMission();
		state.setCargo(Cargo.initial(mission ? Mission.normalize(mission).cargo : Cargo.standard(true)));
		let old = state.getStored("cryoCapsule");
		if(old > 0)
		{
			state.destroyMaterials({ cryoCapsule: old });
		}
		if(state.isKitDelivered())
		{
			let standard = Cargo.initial(Cargo.standard(true));
			state.createMaterials({ cryoCapsule: standard.cryoCapsule, geneticUnit: standard.geneticUnit + old });
			Cargo.discover(state);
		}
		if(state.getTechnology().indexOf("CryoCenter") >= 0 && !state.isCompletedKnowledge("Cryogenics"))
		{
			state.addCompletedResearch("Cryogenics");
		}
		state.clearCargoMissing();
		let notice = { date: state.getDate(), level: "warning", text: TextRepository.get(state.isKitDelivered() ? "CargoUpdate_delivered" : "CargoUpdate_landing") };
		state.addNotifications([notice]);
		return notice;
	};

	let _load = function()
	{
		let data = _readKey(KEY);
		if(data == null)
		{
			return null;
		}
		let map = TerrainMap.fromData(_unpack(data.map));
		// le ricerche completate riconsegnano ciò che sbloccano oggi (es. edifici aggiunti dopo il salvataggio)
		let state = map.getState();
		// materiali aggiunti dopo il salvataggio vanno nei loro magazzini
		configureStorage(state);
		// prima delle orbite: un satellite a microonde per ogni impianto costruito (fino ai posti) e uno minerario
		if(state.isOrbitsMissing())
		{
			for(let i = microwavePlants(map); i > 0; i--) { Orbit.put(state, "MicrowaveSatellite"); }
			Orbit.put(state, "MiningSatellite");
			state.getOrbits().kitDeployed = true;
			state.clearOrbitsMissing();
		}
		let notice = state.isCargoMissing() ? _addCargo(state) : null;
		state.getCompletedResearch().slice().forEach(function(name)
		{
			let recipe = RecipeLib.get(name);
			if(recipe != undefined)
			{
				state.addKnowledge(recipe.getResult());
			}
		});
		return { map: map, siteData: data.site, notice: notice };
	};

	//-----------------------------------------
	// salvataggi manuali e su file

	/** si salva a mano solo durante una partita vera e non conclusa */
	let _canSave = function(map)
	{
		if(disabled) { return "disabled"; }
		if(map.getState().getOutcome() != null) { return "over"; }
		return null;
	};

	let _defaultName = function(map, site)
	{
		return site.getPlanet().name + " – " + site.getName() + ", turno " + map.getState().getDate();
	};

	let _meta = function(name, map, site)
	{
		return { name: name || _defaultName(map, site), savedAt: Date.now(), turn: map.getState().getDate(), place: site.getPlanet().name + " – " + site.getName() };
	};

	let _listSlots = function()
	{
		let list = [];
		for(let slot = 1; slot <= SLOT_COUNT; slot++)
		{
			let data = _readKey(SLOT_KEY + slot);
			list.push(data == null ? null : { slot: slot, name: data.name, savedAt: data.savedAt, turn: data.turn, place: data.place });
		}
		return list;
	};

	let _saveSlot = function(slot, name, map, site)
	{
		let blocked = _canSave(map);
		if(blocked !== null)
		{
			return { ok: false, reason: blocked };
		}
		let ok = _write(SLOT_KEY + slot, JSON.stringify(_record(map, site, _meta(name, map, site))));
		return ok ? { ok: true } : { ok: false, reason: "space" };
	};

	/** la partita salvata diventa quella in corso (il salvataggio automatico) */
	let _makeCurrent = function(data)
	{
		let current = { version: data.version, site: data.site, map: _pack(_unpack(data.map)) };
		return _write(KEY, JSON.stringify(current)) ? { ok: true } : { ok: false, reason: "space" };
	};

	let _loadSlot = function(slot)
	{
		let data = _readKey(SLOT_KEY + slot);
		return (data == null) ? { ok: false, reason: "empty" } : _makeCurrent(data);
	};

	let _toFile = function(name, map, site)
	{
		let blocked = _canSave(map);
		if(blocked !== null)
		{
			return { ok: false, reason: blocked };
		}
		let meta = _meta(name, map, site);
		let fileName = "outposttlh-" + meta.name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") + ".json";
		return { ok: true, text: JSON.stringify(_record(map, site, meta)), fileName: fileName };
	};

	let _loadFile = function(text)
	{
		let data = _parse(text);
		return (data == null) ? { ok: false, reason: "invalid" } : _makeCurrent(data);
	};

	this.save = _save;
	this.setDisabled = function(value) { disabled = !!value; };
	this.isDisabled = function() { return disabled; };
	this.load = _load;
	this.exists = function() { return _readKey(KEY) != null; };
	this.clear = function() { if(disabled) { return; } let storage = _storage(); if(storage != null) { storage.removeItem(KEY); } };

	this.SLOT_COUNT = SLOT_COUNT;
	this.listSlots = _listSlots;
	this.saveSlot = _saveSlot;
	this.loadSlot = _loadSlot;
	this.deleteSlot = function(slot) { let storage = _storage(); if(storage != null) { storage.removeItem(SLOT_KEY + slot); } };
	this.toFile = _toFile;
	this.loadFile = _loadFile;
	this.defaultName = _defaultName;
	this.canSave = _canSave;
	// per le verifiche: compressione degli strati
	this.pack = _pack;
	this.unpack = _unpack;
}

// singleton
let SaveGame = new SaveGameConstructor();

export { SaveGame };
