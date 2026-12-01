"use strict";

import { colonyValues } from "./ColonyValues.js";
import { TextRepository } from "./TextRepository.js";
import { RobotWearPhase } from "./Turn.js";

/**
 * Barra della colonia, sopra la mappa fino alla minimappa: turno e valori principali su due righe (titolo e
 * valore), con l'andamento. I dettagli stanno nei suggerimenti delle colonne (attributo title). Si aggiorna
 * a ogni ridisegno; se non basta lo spazio il testo si rimpicciolisce.
 */
const FONT_SIZE = 11;
const MIN_FONT_SIZE = 8;
const WORN = 0.75;		// usura dei robot da cui si scrive in rosso

/** icone di un solo colore, quello del testo (16×16) */
const ICONS = {
	virus: '<path fill-rule="evenodd" d="M3.7 8a4.3 4.3 0 1 0 8.6 0a4.3 4.3 0 1 0 -8.6 0zM5.55 6.9a0.95 0.95 0 1 0 1.9 0a0.95 0.95 0 1 0 -1.9 0zM8.55 9a1.05 1.05 0 1 0 2.1 0a1.05 1.05 0 1 0 -2.1 0z"/><path d="M8 4.1L8 1.5M10.76 5.24L12.6 3.4M11.9 8L14.5 8M10.76 10.76L12.6 12.6M8 11.9L8 14.5M5.24 10.76L3.4 12.6M4.1 8L1.5 8M5.24 5.24L3.4 3.4" stroke="currentColor" stroke-width="0.9"/><path d="M6.75 1.5a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0zM11.35 3.4a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0zM13.25 8a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0zM11.35 12.6a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0zM6.75 14.5a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0zM2.15 12.6a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0zM0.25 8a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0zM2.15 3.4a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0 -2.5 0z"/>',
	worker: '<circle cx="8" cy="4.6" r="3.4"/><path d="M1.5 15.5c0-4.2 2.6-6.3 6.5-6.3s6.5 2.1 6.5 6.3z"/>',
	clone: '<path d="M4 1c0 4.6 8 4.800 8 7s-8 2.400-8 7M12 1c0 4.600-8 4.800-8 7s8 2.400 8 7M5 2.700h6M6 4.800h4M6 11.200h4M5 13.300h6" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linecap="round"/>',
	robot: '<path d="M1 13h8v2.500H1z"/><path d="M5 13V8l5-4.500" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="5" cy="8" r="1.900"/><circle cx="10" cy="3.500" r="1.700"/><path d="M10.500 4l2.500 2.500M11.300 9V6.500H15V9" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linejoin="round" stroke-linecap="round"/>'
};

let icon = function(name)
{
	return '<svg class="barIcon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">' + ICONS[name] + '</svg>';
};

let _escape = function(text) { return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); };
let _text = function(key) { return TextRepository.get(key); };
let _signed = function(value) { return (value > 0 ? "+" : (value < 0 ? "−" : "")) + Math.abs(value); };
let _percent = function(value) { return (value === null) ? "–" : value + "%"; };

let _arrow = function(trend)
{
	return (trend > 0) ? '<span class="trendUp">▲</span>' : ((trend < 0) ? '<span class="trendDown">▼</span>' : '');
};

let _value = function(html, level, trend)
{
	return '<span class="barValue' + (level ? ' bar_' + level : '') + '">' + html + '</span>' + _arrow(trend);
};

/** riga di un suggerimento: sostituisce in ordine i %s del testo */
let _tip = function(key)
{
	let values = Array.prototype.slice.call(arguments, 1);
	return values.reduce(function(text, value) { return text.replace("%s", function() { return value; }); }, _text(key));
};

/** colonne della barra: [{ key, title, html, tip }] */
let colonyBarColumns = function(state)
{
	let v = colonyValues(state);
	RobotWearPhase.sync(state, "roboWorker");
	let wear = RobotWearPhase.averageWear(state, "roboWorker");
	let wearText = Math.round(wear * 100) + "%";
	let home = state.getHabitability();
	let column = function(key, title, html, tips)
	{
		return { key: key, title: _text(title), html: html, tip: tips.filter(function(tip) { return tip !== null; }).join("\n") };
	};
	let before = function(entry, suffix) { return (entry.previous === null) ? null : _tip("Bar_previous", entry.previous + (suffix || "")); };
	let coverage = function(key, name) { return (home === null) ? null : _tip(key, home[name].available, home[name].needed); };

	return [
		column("colonists", "Bar_colonists", _value(v.colonists.value, "", v.colonists.trend) +
			(v.sick > 0 ? ' <span class="barValue bar_error">' + icon("virus") + v.sick + '</span>' : ''),
			[_tip("Bar_tipColonists", v.colonists.value), _tip("Bar_tipSick", v.sick), _tip("Bar_tipCapsules", v.capsules), _tip("Bar_tipGeneticUnits", v.geneticUnits), before(v.colonists)]),
		column("subsistence", "subsistence", _value(_percent(v.subsistence.value), v.subsistence.level, v.subsistence.trend),
			[coverage("Bar_tipHabitat", "habitat"), coverage("Bar_tipMeals", "food"), before(v.subsistence, "%")]),
		column("wellness", "wellness", _value(_percent(v.wellness.value), v.wellness.level, v.wellness.trend),
			[coverage("Bar_tipHousing", "housing"), coverage("Bar_tipMedical", "medical"), before(v.wellness, "%")]),
		column("happiness", "happiness", _value(_percent(v.happiness.value), v.happiness.level, v.happiness.trend),
			[_text("Bar_tipHappiness"), before(v.happiness, "%")]),
		column("food", "Bar_food", _value(v.food.stored, v.food.level, v.food.trend),
			[_tip("Bar_tipFood", v.food.produced, v.food.consumed, _signed(v.food.net)), _tip("Bar_tipStored", v.food.stored, v.food.capacity)]),
		column("energy", "power", _value(_signed(v.energy.margin), v.energy.level, v.energy.trend),
			[_tip("Bar_tipEnergy", v.energy.produced, v.energy.consumed), _tip("Bar_tipStopped", v.energy.stopped),
				_tip("Bar_tipMargin", _signed(v.energy.margin)), _tip("Bar_tipCharge", v.energy.stored, v.energy.capacity)]),
		column("maintenance", "Bar_maintenance", _value(_percent(v.maintenance.coverage), v.maintenance.level, v.maintenance.trend),
			(v.maintenance.coverage === null) ? [_text("Bar_tipNoMaintenance")] :
				[_tip("Bar_tipMaintenance", v.maintenance.available, v.maintenance.needed), _text("Bar_tipDamage")]),
		column("workers", "Bar_workers",
			'<span class="barGroup">' + _value(icon("worker") + v.workers.value, "", v.workers.trend) + '</span>' +
			'<span class="barGroup">' + _value(icon("clone") + v.clones.value, "", v.clones.trend) + '</span>' +
			'<span class="barGroup">' + _value(icon("robot") + v.robots.value, "", v.robots.trend) +
				'<span class="barValue' + (wear >= WORN ? ' bar_error' : '') + '">·' + wearText + '</span></span>',
			[_tip("Bar_tipWorkers", v.workers.value), _tip("Bar_tipClones", v.clones.value), _tip("Bar_tipRobots", v.robots.value, wearText),
				_tip("Bar_tipRetirees", v.retirees), _tip("Bar_tipLabor", v.labor.people, v.labor.robots),
				v.workers.previous === null ? null : _tip("Bar_previous", [v.workers, v.clones, v.robots].map(function(entry) { return entry.previous; }).join(" / "))])
	];
};

function ColonyBarView(elementId, map)
{
	let element = document.getElementById(elementId);

	this.redraw = function()
	{
		let state = map.getState();
		let columns = colonyBarColumns(state);
		element.innerHTML = '<div class="barTurn"><span class="barTitle">' + _text("Bar_turn") + '</span><span class="barTurnNumber">' + state.getDate() + '</span></div>' +
			columns.map(function(column)
			{
				return '<div class="barColumn" data-key="' + column.key + '" title="' + _escape(column.tip) + '"><span class="barTitle">' + _escape(column.title) +
					'</span><span class="barCell">' + column.html + '</span></div>';
			}).join("");
		// tutte le misure della barra sono relative al testo
		let size = FONT_SIZE;
		element.style.fontSize = size + "px";
		while(size > MIN_FONT_SIZE && element.scrollWidth > element.clientWidth)
		{
			size -= 0.5;
			element.style.fontSize = size + "px";
		}
	};
}

export { ColonyBarView, colonyBarColumns, icon };
