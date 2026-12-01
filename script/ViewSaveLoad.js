"use strict";

import { LeaveGame } from "./LeaveGame.js";
import { SaveGame } from "./SaveGame.js";
import { TextRepository } from "./TextRepository.js";

/**
 * Finestra Salva/Carica: i 5 slot di salvataggio manuale (nome, pianeta e sito, turno, data e ora) con
 * Salva qui, Carica ed Elimina, più Salva su file e Carica da file.
 *
 *   SaveLoadView.show({ map, site })   durante la partita: si salva e si carica
 *   SaveLoadView.show(null)            dalla schermata iniziale: si carica soltanto
 *   SaveLoadView.show(game, true)      durante la partita, con la conferma di "Nuova partita" già aperta
 * Durante la partita ci sono anche "Ricomincia la partita" e "Nuova partita" (vedi LeaveGame.js).
 *   SaveLoadView.hide()
 *
 * Le conferme si chiedono dentro la finestra, al posto dei pulsanti: i popup di sistema (confirm) possono
 * essere bloccati dal browser, e allora rispondono sempre di no.
 * Caricare rende la partita scelta quella in corso e riapre il gioco su di essa (index.html?resume=1).
 */
function SaveLoadViewConstructor()
{
	let game = null;	// { map, site } della partita in corso, null dalla schermata iniziale
	let name = "";		// nome del salvataggio scritto dal giocatore

	let _text = function(key) { return TextRepository.get(key); };

	let _root = function()
	{
		let root = $("#saveWindow");
		if(root.length == 0)
		{
			root = $('<div id="saveWindow" class="saveWindow hide"></div>').appendTo(document.body);
		}
		return root;
	};

	let _message = function(text, error)
	{
		$("#saveWindowMessage").text(text).toggleClass("colorError", !!error);
	};

	let _formatDate = function(time)
	{
		let d = new Date(time);
		let pad = function(n) { return (n < 10 ? "0" : "") + n; };
		return pad(d.getDate()) + "/" + pad(d.getMonth() + 1) + "/" + d.getFullYear() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
	};

	/** la partita caricata diventa quella in corso: si riapre il gioco su di essa */
	let _resume = function(result)
	{
		if(!result.ok)
		{
			_render();
			_message(_text("SaveLoad_" + result.reason), true);
			return;
		}
		window.location.href = "index.html?resume=1";
	};

	/** chiede conferma al posto dei pulsanti di container; Annulla li rimette com'erano */
	let _ask = function(container, question, label, onConfirm)
	{
		container.empty().addClass("saveWindowAsking");
		container.append($('<div class="saveWindowQuestion"></div>').text(question));
		_button(label, onConfirm).appendTo(container);
		_button(_text("SaveLoad_cancel"), _render).appendTo(container);
	};

	/** durante una partita caricare fa perdere i progressi: si chiede conferma */
	let _askLoad = function(container, onConfirm)
	{
		if(game == null)
		{
			onConfirm();
			return;
		}
		_ask(container, _text("SaveLoad_confirmLoad"), _text("SaveLoad_load"), onConfirm);
	};

	/** lascia la partita: la conferma dice cosa succede a quella in corso; se non riesce, resta tutto com'è */
	let _askLeave = function(container, action, button)
	{
		_ask(container, _text("SaveLoad_" + action + "_" + LeaveGame.kind(game)), _text(button), function()
		{
			let result = (action == "restart") ? LeaveGame.restart(game) : LeaveGame.newGame(game);
			if(!result.ok)
			{
				_render();
				_message(_text("SaveLoad_" + result.reason), true);
			}
		});
	};

	let _saveBlocked = function()
	{
		return (game == null) ? "start" : SaveGame.canSave(game.map);
	};

	let _render = function()
	{
		let root = _root().empty();
		let panel = $('<div class="saveWindowPanel"></div>').appendTo(root);
		panel.append($('<h2></h2>').text(_text(game ? "SaveLoad_title" : "SaveLoad_loadTitle")));

		let blocked = _saveBlocked();
		if(game != null)
		{
			let nameRow = $('<div class="saveWindowRow"></div>').appendTo(panel);
			nameRow.append($('<span></span>').text(_text("SaveLoad_name") + " "));
			$('<input type="text" id="saveWindowName" size="40">').val(name).appendTo(nameRow).on("input", function() { name = this.value; });
			if(blocked !== null)
			{
				panel.append($('<div class="saveWindowNote"></div>').text(_text("SaveLoad_" + blocked)));
			}
		}

		let table = $('<table class="saveWindowSlots"></table>').appendTo(panel);
		SaveGame.listSlots().forEach(function(entry, i)
		{
			let slot = i + 1;
			let row = $('<tr></tr>').appendTo(table);
			row.append($('<td class="saveWindowSlot"></td>').text(slot));
			if(entry === null)
			{
				row.append($('<td class="saveWindowEmpty"></td>').text(_text("SaveLoad_empty")));
			}
			else
			{
				row.append($('<td></td>').append($('<div class="saveWindowName"></div>').text(entry.name))
					.append($('<div class="saveWindowDetail"></div>').text(entry.place + " · " + _text("SaveLoad_turn").replace("%s", entry.turn) + " · " + _formatDate(entry.savedAt))));
			}
			let actions = $('<td class="saveWindowActions"></td>').appendTo(row);
			if(game != null && blocked === null)
			{
				let saveHere = function()
				{
					let result = SaveGame.saveSlot(slot, name.trim(), game.map, game.site);
					_render();
					_message(result.ok ? _text("SaveLoad_saved") : _text("SaveLoad_" + result.reason), !result.ok);
				};
				_button(_text("SaveLoad_saveHere"), function()
				{
					if(entry === null)
					{
						saveHere();
						return;
					}
					_ask(actions, _text("SaveLoad_confirmOverwrite").replace("%s", function() { return entry.name; }), _text("SaveLoad_overwrite"), saveHere);
				}).appendTo(actions);
			}
			if(entry !== null)
			{
				_button(_text("SaveLoad_load"), function()
				{
					_askLoad(actions, function() { _resume(SaveGame.loadSlot(slot)); });
				}).appendTo(actions);
				_button(_text("SaveLoad_delete"), function()
				{
					_ask(actions, _text("SaveLoad_confirmDelete").replace("%s", function() { return entry.name; }), _text("SaveLoad_delete"), function()
					{
						SaveGame.deleteSlot(slot);
						_render();
					});
				}).appendTo(actions);
			}
		});

		let files = $('<div class="saveWindowRow"></div>').appendTo(panel);
		if(game != null && blocked === null)
		{
			_button(_text("SaveLoad_toFile"), function()
			{
				let result = SaveGame.toFile(name.trim(), game.map, game.site);
				if(!result.ok)
				{
					_message(_text("SaveLoad_" + result.reason), true);
					return;
				}
				let link = document.createElement("a");
				link.href = URL.createObjectURL(new Blob([result.text], { type: "application/json" }));
				link.download = result.fileName;
				link.click();
				URL.revokeObjectURL(link.href);
			}).appendTo(files);
		}
		_button(_text("SaveLoad_fromFile"), function() { $("#saveWindowFile").val("").trigger("click"); }).appendTo(files);
		$('<input type="file" id="saveWindowFile" accept=".json,application/json" class="hide">').appendTo(files).on("change", function()
		{
			let file = this.files[0];
			if(!file)
			{
				return;
			}
			_askLoad(files, function()
			{
				file.text().then(function(text) { _resume(SaveGame.loadFile(text)); });
			});
		});
		if(game != null)
		{
			_button(_text("RestartGame"), function() { _askLeave(files, "restart", "RestartGame"); }).appendTo(files);
			_button(_text("NewGame"), function() { _askLeave(files, "newGame", "NewGame"); }).addClass("saveWindowNewGame").appendTo(files);
		}
		_button(_text("SaveLoad_close"), _hide).appendTo(files);

		panel.append($('<div id="saveWindowMessage" class="saveWindowNote"></div>'));
	};

	let _button = function(label, onClick)
	{
		return $('<span class="creationButton saveWindowButton"></span>').text(label).on("click", onClick);
	};

	let _show = function(current, newGame)
	{
		game = current;
		name = (game == null) ? "" : SaveGame.defaultName(game.map, game.site);
		_render();
		_root().removeClass("hide");
		if(newGame)
		{
			_root().find(".saveWindowNewGame").trigger("click");
		}
	};

	let _hide = function()
	{
		_root().addClass("hide");
	};

	this.show = _show;
	this.hide = _hide;
	this.isVisible = function() { return !_root().hasClass("hide"); };
}

// singleton
let SaveLoadView = new SaveLoadViewConstructor();

export { SaveLoadView };
