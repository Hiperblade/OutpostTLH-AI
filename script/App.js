"use strict";

// Punto di ingresso del gioco: caricamento immagini, creazione o ripresa della partita, collegamento dei pulsanti.

import { Cargo } from "./Cargo.js";
import { imagesList } from "./DataImagesLib.js";
import { Site, createGame, recreateGame } from "./GameSetup.js";
import { ImagesLib } from "./ImagesLib.js";
import { LeaveGame } from "./LeaveGame.js";
import { InitializeMainSystem, Main, MainCommand } from "./Main.js";
import { Notifications } from "./Notifications.js";
import { Music } from "./Music.js";
import { Campaign, CampaignProgress, Campaigns } from "./Campaign.js";
import { Mission, Missions } from "./Mission.js";
import { SaveGame } from "./SaveGame.js";
import { Log } from "./SystemLib.js";
import { TextRepository } from "./TextRepository.js";
import { BuildingInfoView } from "./ViewBuildingInfo.js";
import { GameCreationView } from "./ViewGameCreation.js";
import { MusicView } from "./ViewMusic.js";
import { SaveLoadView } from "./ViewSaveLoad.js";
import { Queue } from "./ViewQueueBase.js";

// dati di gioco: registrano prototipi, ricette, testi e catalogo dei pianeti
import "./DataPrototype.js";
import "./DataRecipe.js";
import "./DataText_it.js";
import "./DataPlanets.js";

let main;

/** avvia la partita sul sito con la mappa data (nuova o salvata) */
function startGame(site, map)
{
	GameCreationView.hide();
	$("#creationMusic").hide();
	main = InitializeMainSystem("tileArea", "mapArea", "buildingArea", site, map);
	document.getElementById("mainScreen").style.display = "block";
	main.redraw();
	main.showStageGuide();
	main.showOutcome();
	main.updateDanger();
}

/** riprende la partita del salvataggio automatico (anche quella appena caricata da uno slot o da un file) */
function resumeGame()
{
	let saved = SaveGame.load();
	let site = (saved == null) ? null : Site.fromData(saved.siteData);
	if(site == null)
	{
		SaveGame.clear();
		Log.dialog(TextRepository.get("SavedGameNotFound"));
		showGameCreation();
		return;
	}
	startGame(site, saved.map);
	if(saved.notice !== null)
	{
		Notifications.show([], { keep: [saved.notice] });
	}
}

/** ricomincia la partita lasciata (vedi LeaveGame); senza i suoi dati va alla schermata iniziale */
function restartGame(test)
{
	let game = recreateGame(LeaveGame.takeRestart());
	if(game === null)
	{
		showGameCreation();
		return;
	}
	SaveGame.setDisabled(test);
	startGame(game.site, game.map);
}

function startMission(mission, campaign, cargo)
{
	let site = new Site(mission.planetId, mission.siteId);
	startGame(site, createGame(site, null, mission, campaign, undefined, cargo));
}

/** prova di una missione dall'editor: la partita non si salva */
function startTest(mission, cargo)
{
	startMission(mission, null, cargo);
	Log.dialog(TextRepository.get("TestMission").replace("%s", mission.name), "info");
}

/** @param {{mission, campaign}} [card] missione di cui mostrare subito la scheda, per sceglierne il carico */
function showGameCreation(card)
{
	$("#creationMusic").show();
	GameCreationView.show({
		canResume: SaveGame.exists(),
		onLoad: function() { SaveLoadView.show(null); },
		card: card,
		onStart: function(site, objectives, events, cargo) { startGame(site, createGame(site, objectives, null, null, events, cargo)); },
		onStartMission: startMission,
		onResume: resumeGame
	});
}

/** avvia una missione di una campagna (dopo la vittoria della precedente); se manca, torna alla schermata iniziale */
function startCampaignMission(campaignId, missionId)
{
	Promise.all([Campaigns.list(), Missions.list()]).then(function(lists)
	{
		let campaign = lists[0].find(function(c) { return c.id == campaignId; });
		let mission = lists[1].find(function(m) { return m.id == missionId; });
		let index = campaign ? campaign.missions.indexOf(missionId) : -1;
		if(!campaign || !mission || !Campaign.isUnlocked(campaign, index, CampaignProgress.won(campaignId)))
		{
			showGameCreation();
			return;
		}
		if(Cargo.isChoosable(mission.cargo))
		{
			showGameCreation({ mission: mission, campaign: campaign });
			return;
		}
		startMission(mission, campaign);
	});
}

/** chiave dell'archivio del browser con cui l'editor passa la missione da provare */
const TEST_MISSION_KEY = "outposttlh-test-mission";

//---------------------------------------------------
// avvio

let onUpdateLoading = function()
{
	let loadingPercentage = ImagesLib.getLoadingPercentage();
	document.getElementById("loadingScreenBar").style.width = Math.floor(loadingPercentage * 300) + "px";
	if(loadingPercentage == 1)
	{
		document.getElementById("loadingScreen").style.display = "none";
		// prova dall'editor: la missione arriva dall'archivio del browser e la partita non si salva
		let test = (location.search.indexOf("test=1") >= 0) ? localStorage.getItem(TEST_MISSION_KEY) : null;
		// prossima missione di una campagna: ?campaign=<id>&mission=<id>
		let query = new URLSearchParams(location.search);
		// partita da ricominciare; nella prova di una missione, se poi si ricarica la pagina, la prova riparte
		if(query.get("restart"))
		{
			let testing = query.get("test") == "1";
			history.replaceState(null, "", testing ? "index.html?test=1" : "index.html");
			restartGame(testing);
			return;
		}
		// partita appena caricata da uno slot o da un file (vedi SaveLoadView)
		if(query.get("resume"))
		{
			history.replaceState(null, "", "index.html");
			resumeGame();
			return;
		}
		if(query.get("campaign") && query.get("mission"))
		{
			startCampaignMission(query.get("campaign"), query.get("mission"));
			return;
		}
		if(test)
		{
			SaveGame.setDisabled(true);
			let mission = Mission.normalize(JSON.parse(test));
			if(Cargo.isChoosable(mission.cargo))
			{
				// solo la scheda: dalla prova non si torna alla schermata iniziale
				$("#creationMusic").show();
				GameCreationView.show({ card: { mission: mission, campaign: null }, cardOnly: true,
					onStartMission: function(m, campaign, cargo) { startTest(m, cargo); } });
				return;
			}
			startTest(mission);
			return;
		}
		showGameCreation();
	}
};

ImagesLib.initialize("tileArea", imagesList, onUpdateLoading);

// pulsanti della pagina
$("[data-command]").on("click", function() { Main.executeCommand(MainCommand[$(this).attr("data-command")]); });
$("#buildingInfoImage").on("click", function() { BuildingInfoView.goto(); });
$("#queueBackButton").on("click", function() { Queue.hide(); });

// musica di sottofondo, già dalla schermata iniziale
new MusicView(Music, function() { return SaveLoadView.isVisible(); });
Music.start();

// handle per il debug dalla console del browser
window.outpost = { getMain: function() { return main; }, creation: GameCreationView };
