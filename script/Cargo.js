"use strict";

/**
 * Carico iniziale (vedi GLOSSARY.md): che cosa porta la colonia, per categorie con un peso massimo.
 *
 * Configurazione, per categoria:
 *   { population: { maxWeight, choosable, items: { geneticUnit: { available, min, max, amount }, ... } }, ... }
 *   choosable: il giocatore può scegliere le quantità; altrimenti riceve "amount" così com'è
 *   amount: punto di partenza della scelta, oppure quantità ricevuta
 * Carico scelto: quantità per elemento, { geneticUnit: 100, cryoCapsule: 50, ... }.
 *
 *   Cargo.CATEGORIES                       [{ id, maxWeight, items: [{ id, weight, step, min, max, amount }] }] standard
 *   Cargo.standard(choosable)              configurazione standard (quella della partita libera)
 *   Cargo.normalize(data, kit, capsules)   configurazione completa; kit e capsules vengono dalle missioni senza
 *                                          carico: vecchio kit di atterraggio e capsule nelle scorte iniziali
 *   Cargo.initial(config)                  carico di partenza: scritto dall'autore nelle categorie fisse,
 *                                          riportato nei limiti in quelle a scelta
 *   Cargo.amounts(data)                    carico con tutti gli elementi (0 quelli mancanti)
 *   Cargo.weight(category, cargo)          peso di una categoria
 *   Cargo.add(config, category, cargo, id), Cargo.remove(...)
 *                                          quantità dopo un passo in più o in meno; null se non si può
 *   Cargo.isChoosable(config)              c'è almeno una categoria a scelta
 *   Cargo.warnings(config, cargo)          chiavi dei testi degli avvisi al giocatore, che non bloccano
 *   Cargo.lost(cargo, orbits)              satelliti che non trovano posto in orbita
 *   Cargo.mostOf(config, id)               quanto se ne può portare al massimo
 *   Cargo.deliver(state)                   consegna con il kit capsule, unità genetiche, materiali e macchinari
 *                                          (i RoboWorker arrivano prima, i satelliti sono già in orbita)
 */
let _item = function(id, weight, step, min, max, amount) { return { id: id, weight: weight, step: step, min: min, max: max, amount: amount }; };

const CATEGORIES = [
	{ id: "population", maxWeight: 5000, items: [_item("geneticUnit", 25, 5, 0, 200, 100), _item("cryoCapsule", 50, 5, 0, 100, 50)] },
	{ id: "satellites", maxWeight: 300, items: [_item("MicrowaveSatellite", 150, 1, 0, 2, 1), _item("MiningSatellite", 150, 1, 0, 2, 1)] },
	{ id: "materials", maxWeight: 2000, items: [_item("metalOre", 20, 5, 0, 100, 50), _item("cristalOre", 20, 5, 0, 100, 50)] },
	{ id: "robots", maxWeight: 4500, items: [_item("roboWorker", 100, 5, 5, 25, 10), _item("dozer", 500, 1, 1, 5, 3), _item("digger", 500, 1, 1, 5, 1), _item("miner", 500, 1, 1, 5, 2),
		_item("explorer", 500, 1, 0, 3, 1)] }
];
const DELIVERED = ["cryoCapsule", "geneticUnit", "metalOre", "cristalOre", "dozer", "digger", "miner", "explorer"];
/** scoperte che sbloccano gli studi di chi ha portato capsule o unità genetiche */
const DISCOVERIES = { cryoCapsule: "CryoCapsule", geneticUnit: "GeneticUnit" };
const FEW_PEOPLE = 10;
const FEW_WORKERS = 10;

let _count = function(value, fallback) { return (Number.isFinite(value) && value >= 0) ? Math.floor(value) : fallback; };

/** limiti di un elemento: un massimo sotto il minimo vale quanto il minimo */
let _limits = function(entry) { return { min: entry.min, max: Math.max(entry.min, entry.max) }; };

let Cargo = {
	CATEGORIES: CATEGORIES,

	standard: function(choosable)
	{
		let config = {};
		CATEGORIES.forEach(function(category)
		{
			let items = {};
			category.items.forEach(function(item) { items[item.id] = { available: true, min: item.min, max: item.max, amount: item.amount }; });
			config[category.id] = { maxWeight: category.maxWeight, choosable: !!choosable, items: items };
		});
		return config;
	},

	normalize: function(data, kit, capsules)
	{
		let config = Cargo.standard(false);
		CATEGORIES.forEach(function(category)
		{
			let target = config[category.id];
			let source = (data || {})[category.id] || {};
			target.maxWeight = _count(source.maxWeight, target.maxWeight);
			target.choosable = !!source.choosable;
			category.items.forEach(function(item)
			{
				let entry = target.items[item.id];
				let saved = (source.items || {})[item.id] || {};
				entry.available = (saved.available === undefined) ? true : !!saved.available;
				["min", "max", "amount"].forEach(function(key) { entry[key] = _count(saved[key], entry[key]); });
				if(!data && kit && kit[item.id] !== undefined)
				{
					entry.amount = _count(kit[item.id], entry.amount);
				}
				if(item.id == "geneticUnit")
				{
					entry.amount += _count(capsules, 0);	// le capsule delle scorte di una volta diventavano cloni
				}
				if(!data)
				{
					entry.min = Math.min(entry.min, entry.amount);
					entry.max = Math.max(entry.max, entry.amount);
				}
			});
		});
		return config;
	},

	amounts: function(data)
	{
		let cargo = {};
		CATEGORIES.forEach(function(category)
		{
			category.items.forEach(function(item) { cargo[item.id] = _count((data || {})[item.id], 0); });
		});
		return cargo;
	},

	weight: function(category, cargo)
	{
		return category.items.reduce(function(sum, item) { return sum + item.weight * cargo[item.id]; }, 0);
	},

	initial: function(config)
	{
		let cargo = {};
		CATEGORIES.forEach(function(category)
		{
			let settings = config[category.id];
			category.items.forEach(function(item)
			{
				let entry = settings.items[item.id];
				let limits = _limits(entry);
				cargo[item.id] = !entry.available ? 0 : (settings.choosable ? Math.min(limits.max, Math.max(limits.min, entry.amount)) : entry.amount);
			});
			if(!settings.choosable)
			{
				return;
			}
			// troppo pesante: si toglie un passo alla volta, dal più abbondante, senza scendere sotto i minimi
			while(Cargo.weight(category, cargo) > settings.maxWeight)
			{
				let reducible = category.items.filter(function(item) { return Cargo.remove(config, category, cargo, item.id) !== null; });
				if(reducible.length == 0)
				{
					break;
				}
				let heaviest = reducible.reduce(function(best, item) { return (cargo[item.id] * item.weight > cargo[best.id] * best.weight) ? item : best; });
				cargo[heaviest.id] = Cargo.remove(config, category, cargo, heaviest.id);
			}
		});
		return cargo;
	},

	add: function(config, category, cargo, id)
	{
		let item = category.items.find(function(i) { return i.id == id; });
		let settings = config[category.id];
		let target = Math.min(_limits(settings.items[id]).max, cargo[id] + item.step);
		let fits = Cargo.weight(category, cargo) + (target - cargo[id]) * item.weight <= settings.maxWeight;
		return (settings.choosable && settings.items[id].available && target > cargo[id] && fits) ? target : null;
	},

	remove: function(config, category, cargo, id)
	{
		let item = category.items.find(function(i) { return i.id == id; });
		let settings = config[category.id];
		let target = Math.max(_limits(settings.items[id]).min, cargo[id] - item.step);
		return (settings.choosable && settings.items[id].available && target < cargo[id]) ? target : null;
	},

	isChoosable: function(config)
	{
		return CATEGORIES.some(function(category)
		{
			let settings = config[category.id];
			return settings.choosable && category.items.some(function(item) { return settings.items[item.id].available; });
		});
	},

	warnings: function(config, cargo)
	{
		let list = [];
		// solo su ciò che il giocatore può cambiare
		let check = function(category, id, few, text)
		{
			if(config[category].choosable && (id === null || config[category].items[id].available) && few)
			{
				list.push(text);
			}
		};
		check("population", null, cargo.geneticUnit + cargo.cryoCapsule < FEW_PEOPLE, "CargoWarning_people");
		check("population", "cryoCapsule", cargo.cryoCapsule == 0, "CargoWarning_capsules");
		check("satellites", "MicrowaveSatellite", cargo.MicrowaveSatellite == 0, "CargoWarning_microwave");
		check("satellites", "MiningSatellite", cargo.MiningSatellite == 0, "CargoWarning_mining");
		check("robots", "miner", cargo.miner <= 1, "CargoWarning_miner");
		check("robots", "roboWorker", cargo.roboWorker < FEW_WORKERS, "CargoWarning_workers");
		return list;
	},

	lost: function(cargo, orbits)
	{
		return Math.max(0, cargo.MicrowaveSatellite - orbits.microwave) + Math.max(0, cargo.MiningSatellite - orbits.observation);
	},

	mostOf: function(config, id)
	{
		let category = CATEGORIES.find(function(c) { return c.items.some(function(item) { return item.id == id; }); });
		let settings = config[category.id];
		let entry = settings.items[id];
		if(!entry.available)
		{
			return 0;
		}
		return settings.choosable ? Math.max(Cargo.initial(config)[id], Math.min(_limits(entry).max,
			Math.floor(settings.maxWeight / category.items.find(function(item) { return item.id == id; }).weight))) : entry.amount;
	},

	deliver: function(state)
	{
		let cargo = state.getCargo();
		let materials = {};
		DELIVERED.forEach(function(id)
		{
			if(cargo[id] > 0) { materials[id] = cargo[id]; }
		});
		state.createMaterials(materials);
		Cargo.discover(state);
	},

	/** scoperte di capsule e unità genetiche presenti nella colonia */
	discover: function(state)
	{
		Object.keys(DISCOVERIES).forEach(function(id)
		{
			if(state.getStored(id) > 0)
			{
				state.addKnowledge({ discovery: [DISCOVERIES[id]] });
			}
		});
	}
};

export { Cargo };
