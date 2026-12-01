"use strict";

import { restartData } from "./GameSetup.js";
import { SaveGame } from "./SaveGame.js";
import { GameOutcome } from "./Turn.js";

/**
 * Lasciare la partita in corso: "Nuova partita" e "Ricomincia la partita" (vedi GLOSSARY.md).
 * game: { map, site } della partita in corso.
 *
 *   LeaveGame.kind(game)      "test" prova di una missione, "defeat" partita persa, "normal" le altre
 *   LeaveGame.newGame(game)   va alla schermata iniziale
 *   LeaveGame.restart(game)   ricomincia dal turno 0 sulla stessa mappa (App.js legge LeaveGame.takeRestart())
 *                             -> { ok } | { ok: false, reason: "leave" }: non è stato possibile, resta tutto com'è
 *
 * Prima di lasciare una partita "normal" la si salva, così si può ancora riprendere finché quella nuova non
 * aggiorna il salvataggio automatico. I dati per ricominciare passano alla pagina ricaricata con l'archivio
 * della scheda: il salvataggio automatico non cambia fino al primo della partita ricominciata.
 */
const RESTART_KEY = "outposttlh-restart";

let _failed = { ok: false, reason: "leave" };

let LeaveGame = {
	/** cambio di pagina (i test lo sostituiscono) */
	navigate: function(url) { window.location.href = url; },

	kind: function(game)
	{
		if(SaveGame.isDisabled())
		{
			return "test";
		}
		return (game.map.getState().getOutcome() == GameOutcome.Defeat) ? "defeat" : "normal";
	},

	/** salva la partita che si lascia, se si può riprendere; false se non riesce */
	_keep: function(game)
	{
		if(LeaveGame.kind(game) != "normal")
		{
			return true;
		}
		try { return SaveGame.save(game.map, game.site); } catch(e) { return false; }
	},

	newGame: function(game)
	{
		if(!LeaveGame._keep(game))
		{
			return _failed;
		}
		LeaveGame.navigate("index.html");
		return { ok: true };
	},

	restart: function(game)
	{
		try
		{
			window.sessionStorage.setItem(RESTART_KEY, JSON.stringify(restartData(game.map, game.site)));
		}
		catch(e)
		{
			return _failed;
		}
		if(!LeaveGame._keep(game))
		{
			window.sessionStorage.removeItem(RESTART_KEY);
			return _failed;
		}
		LeaveGame.navigate(LeaveGame.kind(game) == "test" ? "index.html?test=1&restart=1" : "index.html?restart=1");
		return { ok: true };
	},

	/** dati della partita da ricominciare, una volta sola; null se non ci sono */
	takeRestart: function()
	{
		try
		{
			let data = JSON.parse(window.sessionStorage.getItem(RESTART_KEY));
			window.sessionStorage.removeItem(RESTART_KEY);
			return data;
		}
		catch(e)
		{
			return null;
		}
	}
};

export { LeaveGame };
