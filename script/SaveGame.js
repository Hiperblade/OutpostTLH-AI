"use strict";

import { Orbit, microwavePlants } from "./Orbit.js";
import { configureStorage } from "./GameSetup.js";
import { RecipeLib } from "./RecipeLib.js";
import { TerrainMap } from "./TerrainMap.js";

/**
 * Salvataggio della partita in un unico slot del browser (localStorage).
 *   SaveGame.save(map, site)     salva lo stato completo
 *   SaveGame.load() -> { map, siteData } | null
 *   SaveGame.exists(), SaveGame.clear()
 */
function SaveGameConstructor()
{
	const KEY = "outposttlh-save";
	const VERSION = 1;

	let _storage = function()
	{
		try { return window.localStorage; } catch(e) { return null; }
	};

	let disabled = false;

	let _save = function(map, site)
	{
		if(disabled)
		{
			return true;	// partita di prova: non si salva, e il salvataggio vero resta intatto
		}
		let storage = _storage();
		if(storage == null)
		{
			return false;
		}
		storage.setItem(KEY, JSON.stringify({ version: VERSION, site: site.toData(), map: map.toData() }));
		return true;
	};

	let _read = function()
	{
		let storage = _storage();
		let text = (storage == null) ? null : storage.getItem(KEY);
		if(text == null)
		{
			return null;
		}
		try
		{
			let data = JSON.parse(text);
			return (data.version === VERSION) ? data : null;
		}
		catch(e)
		{
			return null;
		}
	};

	let _load = function()
	{
		let data = _read();
		if(data == null)
		{
			return null;
		}
		let map = TerrainMap.fromData(data.map);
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
		state.getCompletedResearch().slice().forEach(function(name)
		{
			let recipe = RecipeLib.get(name);
			if(recipe != undefined)
			{
				state.addKnowledge(recipe.getResult());
			}
		});
		return { map: map, siteData: data.site };
	};

	this.save = _save;
	this.setDisabled = function(value) { disabled = !!value; };
	this.load = _load;
	this.exists = function() { return _read() != null; };
	this.clear = function() { if(disabled) { return; } let storage = _storage(); if(storage != null) { storage.removeItem(KEY); } };
}

// singleton
let SaveGame = new SaveGameConstructor();

export { SaveGame };
