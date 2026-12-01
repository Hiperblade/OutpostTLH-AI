"use strict";

import { Cargo } from "./Cargo.js";
import { TextRepository } from "./TextRepository.js";

/**
 * Riquadro del Carico iniziale nella Creazione della partita, per la partita libera e la scheda di una missione.
 * Le categorie a scelta hanno i pulsanti − e + e il peso rispetto al massimo, le altre solo le quantità.
 *
 *   new CargoView(container, config, orbits)   container: elemento jQuery; config: vedi Cargo.js;
 *                                              orbits: posti delle orbite, per i satelliti che andrebbero persi
 *   view.getCargo()                            quantità scelte
 */
function CargoView(container, config, orbits)
{
	let cargo = Cargo.initial(config);
	let _text = function(key) { return TextRepository.get(key); };

	let _button = function(label, id, hint, target)
	{
		let button = $('<button type="button" class="cargoButton"></button>').text(label).attr("data-cargo", id).attr("title", hint)
			.attr("aria-label", hint).prop("disabled", target === null);
		return button.on("click", function()
		{
			let selector = '[data-cargo="' + id + '"]';
			cargo[id.slice(1)] = target;
			_draw();
			// il riquadro è stato ridisegnato: il fuoco resta sul pulsante, per chi usa la tastiera
			container.find(selector).trigger("focus");
		});
	};

	let _drawCategory = function(category)
	{
		let settings = config[category.id];
		let items = category.items.filter(function(item) { return settings.items[item.id].available; });
		if(items.length == 0)
		{
			return;
		}
		let weight = Cargo.weight(category, cargo);
		let box = $('<div class="cargoCategory"></div>').attr("data-category", category.id).appendTo(container);
		let head = $('<div class="cargoHead"></div>').append($('<span></span>').text(_text("Cargo_" + category.id))).appendTo(box);
		$('<span class="cargoWeight"></span>').text(settings.choosable ? weight + " / " + settings.maxWeight + " kg" : weight + " kg").appendTo(head);
		if(settings.choosable)
		{
			let ratio = (settings.maxWeight > 0) ? Math.min(1, weight / settings.maxWeight) : 1;
			$('<div class="cargoBar"></div>').append($('<div></div>').css("width", (ratio * 100) + "%")).appendTo(box);
		}
		items.forEach(function(item)
		{
			let row = $('<div class="cargoItem"></div>').appendTo(box);
			let label = $('<span class="cargoName"></span>').text(_text(item.id)).appendTo(row);
			label.append($('<span class="cargoHint"></span>').text(_text("CargoItem_" + item.id)));
			$('<span class="cargoUnit"></span>').text(item.weight + " kg").appendTo(row);
			let amount = $('<span class="cargoAmount"></span>').text(cargo[item.id]);
			if(settings.choosable)
			{
				row.append(_button("−", "-" + item.id, _text("Cargo_less").replace("%s", _text(item.id)), Cargo.remove(config, category, cargo, item.id)));
				row.append(amount);
				row.append(_button("+", "+" + item.id, _text("Cargo_more").replace("%s", _text(item.id)), Cargo.add(config, category, cargo, item.id)));
			}
			else
			{
				row.append(amount);
			}
		});
	};

	let _draw = function()
	{
		container.addClass("cargo").empty();
		Cargo.CATEGORIES.forEach(_drawCategory);
		let warnings = Cargo.warnings(config, cargo).map(_text);
		let lost = Cargo.lost(cargo, orbits);
		if(lost > 0)
		{
			warnings.push(_text("CargoWarning_lost").replace("%s", lost));
		}
		warnings.forEach(function(text) { $('<div class="cargoWarning"></div>').text("⚠ " + text).appendTo(container); });
	};

	_draw();
	this.getCargo = function() { return Object.assign({}, cargo); };
}

export { CargoView };
