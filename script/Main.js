"use strict";

import { PipeType, RobotTypes, TerrainLayer } from "./Enums.js";
import { Placement, PlacementReason } from "./Placement.js";
import { Campaign, CampaignProgress } from "./Campaign.js";
import { Cure } from "./Cure.js";
import { Events } from "./Events.js";
import { Music } from "./Music.js";
import { Launch } from "./Launch.js";
import { LeaveGame } from "./LeaveGame.js";
import { Orbit } from "./Orbit.js";
import { Ruins } from "./Ruins.js";
import { SaveGame } from "./SaveGame.js";
import { SaveLoadView } from "./ViewSaveLoad.js";
import { stageTitle } from "./ObjectiveText.js";
import { Notifications } from "./Notifications.js";
import { Log } from "./SystemLib.js";
import { TextRepository } from "./TextRepository.js";
import { GameOutcome, Turn } from "./Turn.js";
import { InitializeBuildingInfoView } from "./ViewBuildingInfo.js";
import { BuildingSelectorView } from "./ViewBuildingSelector.js";
import { IsometricView } from "./ViewIsometric.js";
import { ColonyBarView } from "./ViewColonyBar.js";
import { MapView } from "./ViewMap.js";
import { ObjectivesView } from "./ViewObjectives.js";
import { InitializeQueueView, ProductionQueueData, ResearchQueueData } from "./ViewQueueBase.js";
import { HelpQueueData } from "./ViewQueueHelp.js";
import { ReportQueueData } from "./ViewQueueReport.js";

let Main;

/**
 * @param {Site} siteType sito della partita
 * @param {TerrainMap} map mappa della partita (nuova o salvata)
 */
function InitializeMainSystem(mapCanvas, miniMapCanvas, selectorCanvas, siteType, map)
{
	Main = new MainSystemConstructor(mapCanvas, miniMapCanvas, selectorCanvas, siteType, map);
	return Main;
}

let MainCommand =
{
	GoNorth: "GoNorth",
	GoEast: "GoEast",
	GoSouth: "GoSouth",
	GoWest: "GoWest",
	GoUp: "GoUp",
	GoDown: "GoDown",
	Dozer: "Dozer",
	Digger: "Digger",
	Miner: "Miner",
	Explorer: "Explorer",
	PipeNorthEastSouthWest: "PipeNorthEastSouthWest",
	PipeEastWest: "PipeEastWest",
	PipeNorthSouth: "PipeNorthSouth",
	PipeDown: "PipeDown",
	SelectBuilding: "Building",
	ShowHelp: "ShowHelp",
	ShowReport: "ShowReport",
	ShowProduction: "ShowProduction",
	ShowResearch: "ShowResearch",
	DoNext: "DoNext",
	Cure: "Cure",
	SaveLoad: "SaveLoad",
	ClearSelection: "ClearSelection"
};

function MainSystemConstructor(mapCanvas, miniMapCanvas, selectorCanvas, siteType, map)
{
	const OBJECTIVES_MARGIN = 190;	// dal fondo: barra degli strumenti e pannello dell'edificio selezionato
	const TILE_DIMENSION = { x: 106, y: 46 };
	const MIN_AREA = 9;			// Area di gioco: almeno 9 x 9 caselle, sempre dispari
	const AREA_EXTRA_HEIGHT = 142;	// canvas oltre le caselle: spazio sopra (2 righe) e sotto (50 px)
	const SCREEN_MARGIN = 12;		// margine e bordo di #mainScreen

	let site = siteType;
	let areaSize = { x: MIN_AREA, y: MIN_AREA };	// la minimappa legge lo stesso oggetto
	let canvasSize = { x: 0, y: 0 };
	let terrainMap;
	let view;
	let mapView;
	let selectorView;
	let queueView;
	let colonyBar;
	let objectivesView;
	let buildingInfo;
	let position = { x: 0, y: 0 };
	let state = null;

	let currentTile = null;

	let _initialize = function()
	{
		document.onkeydown = function(event)
		{
			event = event || window.event;
			let e = event.keyCode;
			// si scrive in un campo (es. il nome del salvataggio): niente comandi da tastiera
			let target = event.target || {};
			if(target.tagName == "INPUT" || target.tagName == "TEXTAREA")
			{
				return;
			}
			// finestra Salva/Carica aperta: Esc la chiude, gli altri comandi aspettano
			if(SaveLoadView.isVisible())
			{
				if(e == 27) { SaveLoadView.hide(); }
				return;
			}
			switch(e)
			{
				case 116: // F5: Salva/Carica (invece di ricaricare la pagina)
					event.preventDefault();
					_executeCommand(MainCommand.SaveLoad);
					break;

				case 38: // up
				case 87: // w
					_executeCommand(MainCommand.GoNorth);
					break;
				case 39: // right
				case 68: // d
					_executeCommand(MainCommand.GoEast);
					break;
				case 40: // down
				case 83: // s
					_executeCommand(MainCommand.GoSouth);
					break;
				case 37: // left
				case 65: // a
					_executeCommand(MainCommand.GoWest);
					break;

				case 33: // pageUp
					_executeCommand(MainCommand.GoUp);
					break;
				case 34: // pageDown
					_executeCommand(MainCommand.GoDown);
					break;

				case 60: // < (it)
				case 220: // \ (en)
					_executeCommand(MainCommand.Dozer);
					break;
				case 90: // z
					_executeCommand(MainCommand.Digger);
					break;
				case 88: // x
					_executeCommand(MainCommand.Miner);
					break;
				case 69: // e
					_executeCommand(MainCommand.Explorer);
					break;
				case 67: // c
					_executeCommand(MainCommand.PipeNorthEastSouthWest);
					break;
				case 86: // v
					_executeCommand(MainCommand.PipeEastWest);
					break;
				case 66: // b
					_executeCommand(MainCommand.PipeNorthSouth);
					break;
				case 78: // n
					_executeCommand(MainCommand.PipeDown);
					break;
				case 77: // m
					_executeCommand(MainCommand.SelectBuilding);
					break;

				case 72: // h
					_executeCommand(MainCommand.ShowHelp);
					break;
				case 74: // j
					_executeCommand(MainCommand.ShowReport);
					break;
				case 75: // k
					_executeCommand(MainCommand.ShowProduction);
					break;
				case 76: // l
					_executeCommand(MainCommand.ShowResearch);
					break;

				case 71: // g
					_executeCommand(MainCommand.Cure);
					break;

				case 13: // enter
					_executeCommand(MainCommand.DoNext);
					break;
			}
		};

		let _onChangePosition = function(newPosition)
		{
			newPosition.x -= Math.floor(areaSize.x / 2);
			newPosition.y -= Math.floor(areaSize.y / 2);
			if(newPosition.x < 0) newPosition.x = 0;
			if(newPosition.y < 0) newPosition.y = 0;

			_setPosition(newPosition);
		};

		let _onClearCurrentItem = function()
		{
			_executeCommand(MainCommand.ClearSelection);
		};

		let _onSelected = function(item)
		{
			if(item != null)
			{
				_setCurrentTile({ buildingType: item });
			}
			else
			{
				_setCurrentTile(null);
			}
		};

		terrainMap = map;
		state = terrainMap.getState();
		let side = _fittingSide();
		areaSize.x = side;
		areaSize.y = side;
		view = new IsometricView (terrainMap, mapCanvas, areaSize, TILE_DIMENSION);
		canvasSize = view.getCanvasSize();
		_sizeScreen();

		colonyBar = new ColonyBarView("colonyBar", terrainMap);
		// il riquadro, sotto la barra, si ferma prima del pannello dell'edificio selezionato
		objectivesView = new ObjectivesView("objectivesBox", terrainMap, function(top) { return canvasSize.y - OBJECTIVES_MARGIN - top; });
		mapView = new MapView(terrainMap, miniMapCanvas, site.getBackground(), areaSize, _onChangePosition);
		selectorView = new BuildingSelectorView(selectorCanvas, canvasSize.x, state, _onSelected);

		buildingInfo = InitializeBuildingInfoView(_onChangePosition, _onClearCurrentItem, function(building) { return state.getBuildingIssue(building); },
			function()
			{
				// nuova assegnazione del personale o interruttore della colonia: si ricalcola la proiezione del turno
				Turn.project(terrainMap);
				_redraw();
				_save();
			},
			function() { return state; },
			function(action)
			{
				if(action == "launch")
				{
					_launch();
				}
				if(action == "satellite")
				{
					_chooseSatellite();
				}
			},
			function(element) { return terrainMap.getStructureImageId(element); });
		queueView = InitializeQueueView("queueDiv", canvasSize);
		// code cambiate nelle finestre (per esempio uno studio nuovo)
		queueView.setOnHide(function() { _redrawPanels(); });

		_addAreaControls();

		view.setGridCallback(function(point)
			{
				if(currentTile != null)
				{
					let result = Placement.place(terrainMap, currentTile, point);
					if(result.ok)
					{
						_setCurrentTile(null);
					}
					else if(!Placement.isSilent(result))
					{
Log.dialog(_placementMessage(result));
					}
					_redraw();
					return;
				}

				if(!terrainMap.isVisible(point))
				{
					return;
				}

				// nessuno strumento selezionato: informazioni sull'elemento cliccato
				let target = _findBuilding(point);
				if(target != null)
				{
					buildingInfo.show(target);

					if(target.isPipe() && !target.underConstruction() && !target.isDestroyed())
					{
						if(target.haveUp())
						{
							_goUp();
						}
						else if(target.haveDown())
						{
							_goDown();
						}
					}
				}
				else
				{
					let resource = terrainMap.findResource(point);
					if(resource != null)
					{
						if(resource.getResourceType() == "Ruins")
						{
							// nome della rovina e stato dell'esplorazione
							let ruinState = Ruins.isExplored(state, point) ? "explored" : (Ruins.explorerOf(terrainMap, point) ? "exploring" : "unexplored");
							let title = Ruins.title(state, terrainMap.getTypology(), point) + " (" + TextRepository.get("RuinState_" + ruinState) + ")";
							resource.getInfoTitle = function() { return title; };
						}
						buildingInfo.show(resource);
					}
					else
					{
						buildingInfo.hide();
					}
				}
			});

		view.setButtonsCallback(function(id)
			{
			});

		Turn.project(terrainMap);
		_setAbsolutePosition({x: 0, y: 0});
		_setLayer(TerrainLayer.Surface);

		// l'Area di gioco segue la finestra
		let resizeTimer = null;
		window.addEventListener("resize", function()
		{
			window.clearTimeout(resizeTimer);
			resizeTimer = window.setTimeout(_resizeArea, 150);
		});
	};

	/** lato dell'Area di gioco: il dispari più grande che entra nella finestra, almeno MIN_AREA */
	let _fittingSide = function()
	{
		let byWidth = Math.floor((window.innerWidth - SCREEN_MARGIN) / TILE_DIMENSION.x);
		let byHeight = Math.floor((window.innerHeight - SCREEN_MARGIN - AREA_EXTRA_HEIGHT) / TILE_DIMENSION.y);
		let side = Math.min(byWidth, byHeight);
		if(side % 2 == 0)
		{
			side--;
		}
		return Math.max(MIN_AREA, side);
	};

	/** #mainScreen grande quanto l'Area di gioco: i pannelli sono posizionati al suo interno */
	let _sizeScreen = function()
	{
		let mainArea = $("#mainScreen");
		mainArea.css("width", canvasSize.x);
		mainArea.css("height", canvasSize.y);
	};

	/** pulsanti di spostamento, bordo e pulsanti dei livelli, che dipendono dalla dimensione */
	let _addAreaControls = function()
	{
		// pulsanti spostamento
		view.addButtonGrid(10, { x: Math.floor(areaSize.x / 2), y: -1 }, "button_west", function (){ _goWest(); });
		view.addButtonGrid(11, { x: areaSize.x, y: Math.floor(areaSize.y / 2) }, "button_north", function() { _goNorth(); });
		view.addButtonGrid(12, { x: Math.floor(areaSize.x / 2), y: areaSize.y }, "button_east",  function() { _goEast(); });
		view.addButtonGrid(13, { x: -1, y: Math.floor(areaSize.y / 2) }, "button_south", function() { _goSouth(); });

		// bordo
		let index;
		for(index = 0; index < areaSize.y; index++)
		{
			view.addImageGrid(300 + index, { x: -1, y: index }, "tileBorder_left")
		}
		for(index = areaSize.x -1; index >= 0; index--)
		{
			view.addImageGrid(200 + index, { x: index, y: areaSize.y }, "tileBorder_right")
		}

		// pulsanti selezione livello
		view.addButton(30, { x: canvasSize.x - 40, y: view.getVerticalMiddle() - 50 }, "button_up", function() { _goUp(); });
		view.addButton(31, { x: canvasSize.x - 40, y: view.getVerticalMiddle() + 50 + 30 }, "button_down", function() { _goDown(); });
	};

	/** posizione in alto a sinistra perché la casella center stia al centro dell'Area di gioco */
	let _positionAround = function(center)
	{
		let maxX = Math.max(0, terrainMap.getSize().x - areaSize.x - 1);
		let maxY = Math.max(0, terrainMap.getSize().y - areaSize.y - 1);
		return {
			x: Math.max(0, Math.min(maxX, center.x - Math.floor(areaSize.x / 2))),
			y: Math.max(0, Math.min(maxY, center.y - Math.floor(areaSize.y / 2)))
		};
	};

	/** la finestra è cambiata: nuova Area di gioco con la stessa casella al centro */
	let _resizeArea = function()
	{
		let side = _fittingSide();
		if(side == areaSize.x)
		{
			return;
		}
		let center = { x: position.x + Math.floor(areaSize.x / 2), y: position.y + Math.floor(areaSize.y / 2) };
		areaSize.x = side;
		areaSize.y = side;
		view.resize(areaSize);
		canvasSize = view.getCanvasSize();
		_sizeScreen();
		_addAreaControls();
		selectorView.resize(canvasSize.x);
		queueView.setSize(canvasSize);
		_setAbsolutePosition({x: 0, y: 0});
		_refreshLayerButtons();
		_setPosition(_positionAround(center));
		_redraw();
	};

	let _placementMessage = function(result)
	{
		switch(result.reason)
		{
			case PlacementReason.NoDozer:
			case PlacementReason.NoDigger:
			case PlacementReason.NoMiner:
				return "Non \u00E8 disponibile nessuna " + TextRepository.get(result.data.robotType) + "!";
			case PlacementReason.NoExplorer:
				return "Non \u00E8 disponibile nessun " + TextRepository.get(result.data.robotType) + "!";
			case PlacementReason.RuinExplored:
			case PlacementReason.RuinUnderExploration:
			case PlacementReason.NoHeadquarter:
				return TextRepository.get("Placement_" + result.reason);
			case PlacementReason.NoExtractionTechnology:
				return "Non hai la tecnologia per estrarre questa risorsa!";
			case PlacementReason.NotRazed:
				return "Il terreno non \u00E8 spianato!";
			case PlacementReason.NoResourceRequired:
				return "Questo edificio non richiede la presenza di risorse!";
			case PlacementReason.RequiresResource:
				return "Questo edificio richiede la presenza della risorsa " + TextRepository.get("Resource_" + result.data.resource) + "!";
			case PlacementReason.LimitReached:
				return TextRepository.get("Placement_limitReached").replace("%n", result.data.limit).replace("%s", TextRepository.get(result.data.buildingType));
			case PlacementReason.MissingMaterial:
				return TextRepository.get("Placement_missingMaterial").replace("%s", TextRepository.get(result.data.material));
			case PlacementReason.NoLaunch:
				return TextRepository.get("Placement_noLaunch");
		}
		return result.reason;
	};

	let _createCurrentTilePipe = function(pipeType, layer)
	{
		return { buildingType: "Pipe_" + pipeType + "_" + layer, image: "Pipe_" + pipeType + "_" + layer};
	};

	let _setPosition = function(point)
	{
		position = point;
		view.setPosition(position);
		mapView.setPosition(position);
	};

	/** Barra della colonia e Riquadro degli obiettivi */
	let _redrawPanels = function()
	{
		colonyBar.redraw();
		objectivesView.redraw();
	};

	let _redraw = function()
	{
		_updateRoboAvailable();
		_redrawPanels();
		view.redraw();
		mapView.redraw();
	};

	let _fromScreenPosition = function(point)
	{
		return view.fromScreenPosition(point);
	};

	let _findBuilding = function(point)
	{
		return terrainMap.findBuilding(point);
	};

	let disableCommand = {};

	let _setAbilitationButton = function(name, enable)
	{
		disableCommand[name] = !enable;

		let button = $(".button" + name);
		if(enable)
		{
			button.addClass("buttonEnable");
			button.removeClass("buttonDisable");
		}
		else
		{
			button.addClass("buttonDisable");
			button.removeClass("buttonEnable");
		}
	};

	let _updateRoboAvailable = function()
	{
		if(state.getRoboDozerAvailable() <= 0)
		{
			_setAbilitationButton(MainCommand.Dozer, false);

		}
		else
		{
			_setAbilitationButton(MainCommand.Dozer, true);
		}

		_setAbilitationButton(MainCommand.Miner, state.getRoboMinerAvailable() > 0);
		_setAbilitationButton(MainCommand.Explorer, state.getRoboExplorerAvailable() > 0 && terrainMap.getLayer() == TerrainLayer.Surface);

		if((state.getRoboDiggerAvailable() <= 0) || (terrainMap.getLayer() == TerrainLayer.Surface))
		{
			_setAbilitationButton(MainCommand.Digger, false);
		}
		else
		{
			_setAbilitationButton(MainCommand.Digger, true);
		}
	};

	/** pulsanti su e giù dell'Area di gioco secondo il livello visualizzato */
	let _refreshLayerButtons = function()
	{
		let layer = terrainMap.getLayer();
		view.setButton(26, true); // elevator
		view.setButton(30, layer != TerrainLayer.Surface); // up
		view.setButton(31, layer != TerrainLayer.Deep); // down
	};

	let _setLayer = function(layer)
	{
		_setCurrentTile(null);

		terrainMap.setLayer(layer);

		_setAbilitationButton(MainCommand.PipeDown, layer != TerrainLayer.Deep);
		_refreshLayerButtons();

		selectorView.setLayer(layer);

		_redraw();
	};

	let _goUp = function()
	{
		if(terrainMap.getLayer() == TerrainLayer.Underground)
		{
			_setLayer(TerrainLayer.Surface);
		}
		else if(terrainMap.getLayer() == TerrainLayer.Deep)
		{
			_setLayer(TerrainLayer.Underground);
		}
		_redraw();
	};

	let _goDown = function()
	{
		if(terrainMap.getLayer() == TerrainLayer.Surface)
		{
			_setLayer(TerrainLayer.Underground);
		}
		else if(terrainMap.getLayer() == TerrainLayer.Underground)
		{
			_setLayer(TerrainLayer.Deep);
		}
		_redraw();
	};

	let _goNorth = function()
	{
		if(position.x < terrainMap.getSize().x - view.getSize().x - 1)
		{
			position = { x: position.x + 1, y: position.y };
			_setPosition(position);
		}
	};

	let _goSouth = function()
	{
		if(position.x > 0)
		{
			position = { x: position.x - 1, y: position.y };
			_setPosition(position);
		}
	};

	let _goEast = function()
	{
		if(position.y < terrainMap.getSize().y - view.getSize().y - 1)
		{
			position = { x: position.x, y: position.y + 1 };
			_setPosition(position);
		}
	};

	let _goWest = function()
	{
		if(position.y > 0)
		{
			position = { x: position.x, y: position.y - 1 };
			_setPosition(position);
		}
	};

	/** lancio della navicella dallo Spazioporto */
	let _launch = function()
	{
		let result = Launch.perform(terrainMap);
		if(result.ok)
		{
			Notifications.show([{ text: TextRepository.get("Launch_done"), level: "info" }]);
			state.addNotifications([{ date: state.getDate(), text: TextRepository.get("Launch_done"), level: "info" }]);
			Turn.project(terrainMap);
			_redraw();
			_save();
			return;
		}
		Log.dialog(TextRepository.get("Launch_" + result.reason).replace("%s", result.missing.map(function(name) { return TextRepository.get(name); }).join(", ")));
	};

	/** lancio di un satellite dal Silos: si sceglie tra quelli in magazzino */
	let _chooseSatellite = function()
	{
		let types = Object.keys(Orbit.TYPES).filter(function(type) { return state.getStored(type) > 0; });
		if(Orbit.launchesLeft(state) <= 0)
		{
			Log.dialog(TextRepository.get("SiloLaunch_" + (Orbit.silos(state) == 0 ? "noSilo" : "noLaunch")), "warning");
			return;
		}
		if(types.length == 0)
		{
			Log.dialog(TextRepository.get("SiloLaunch_noSatellite"), "warning");
			return;
		}
		Notifications.show([{ text: TextRepository.get("SiloLaunch_choose"), level: "info" }], { sticky: true, actions: types.map(function(type)
		{
			return { label: TextRepository.get(type) + " (" + state.getStored(type) + ")", onClick: function() { _launchSatellite(type); } };
		}) });
	};

	let _launchSatellite = function(type)
	{
		let result = Orbit.launch(state, type);
		if(!result.ok)
		{
			Log.dialog(TextRepository.get("SiloLaunch_" + result.reason), "warning");
			return;
		}
		let text = TextRepository.get("SiloLaunch_done").replace("%s", TextRepository.get(type));
		Notifications.show([{ text: text, level: "info" }]);
		state.addNotifications([{ date: state.getDate(), text: text, level: "info" }]);
		Turn.project(terrainMap);
		_redraw();
		_save();
	};

	/** prenota le cure dei coloni malati (avvengono a fine turno) */
	let _cure = function()
	{
		let result = Cure.request(terrainMap);
		Log.dialog(result.ok ? TextRepository.get("CureScheduled").replace("%s", state.getPendingCures()) : TextRepository.get("Cure_" + result.reason), result.ok ? "info" : "warning");
		colonyBar.redraw();
	};

	/** musica del pericolo durante gli eventi della colonia; a partita conclusa torna il sottofondo */
	let _updateDanger = function(turnEvents)
	{
		Music.setDanger(state.getOutcome() == null && Events.isDanger(state, turnEvents));
	};

	let _doNext = function()
	{
		if(state.getOutcome() != null)
		{
			// chi ha chiuso la notifica di fine partita la ritrova qui, con i suoi pulsanti
			_showOutcome([]);
			return;
		}
		let report = Turn.advance(terrainMap);
		_updateDanger(report.events);

		// prima si aggiorna la mappa, così i messaggi del turno si leggono sopra la situazione nuova
		_redraw();
		buildingInfo.refresh();

		// notifiche del turno, con l'importanza; finiscono anche nello storico della colonia
		let messages = report.events.map(function(event)
		{
			return { date: report.date - 1, text: _eventText(event), level: EVENT_LEVEL[event.type] || "info" };
		});
		if(report.outcome != null)
		{
			state.addNotifications(messages.concat([_outcomeMessage()]));
		}
		else
		{
			state.addNotifications(messages);
		}
		// tappa nuova: la sua guida resta in cima alle notifiche (segnata prima di salvare)
		let guide = (report.outcome == null) ? _takeStageGuide() : null;
		if(guide !== null)
		{
			state.addNotifications([guide]);
		}
		if(report.outcome != null)
		{
			Notifications.clearKept();
		}
		if(report.outcome != GameOutcome.Defeat)
		{
			// anche la vittoria si salva: si può scegliere di continuare più tardi
			// un salvataggio non riuscito non deve fermare la partita
			if(!_save() && !saveWarningShown)
			{
				saveWarningShown = true;
				messages.push({ text: TextRepository.get("SaveFailed"), level: "warning" });
			}
		}
		else
		{
			// sconfitta: alla prossima apertura si crea una nuova partita
			SaveGame.clear();
		}
		if(report.outcome != null)
		{
			// campagna: la missione vinta sblocca la successiva
			let campaign = state.getCampaign();
			if(report.outcome == GameOutcome.Victory && campaign)
			{
				CampaignProgress.markWon(campaign.id, campaign.missionId);
			}
			_showOutcome(messages);
			return;
		}
		Notifications.show(messages, { keep: guide !== null ? [guide] : undefined });
	};

	let _outcomeMessage = function()
	{
		let victory = (state.getOutcome() == GameOutcome.Victory);
		return { date: state.getDate() - 1, text: TextRepository.get(victory ? "GameVictory" : "GameDefeat"), level: victory ? "info" : "danger" };
	};

	/**
	 * Notifica di fine partita, che resta aperta finché il giocatore non la chiude. Dopo la vittoria si può
	 * continuare a giocare e, in una campagna, passare alla missione successiva; dopo la sconfitta ricominciare.
	 * "Nuova partita" chiede conferma solo dopo la vittoria: dopo la sconfitta non c'è più niente da perdere.
	 * @param {Array} messages altre notifiche del turno, da mostrare prima
	 */
	let _showOutcome = function(messages)
	{
		if(state.getOutcome() == null)
		{
			return;
		}
		messages = messages.concat([_outcomeMessage()]);
		let actions = [];
		let victory = (state.getOutcome() == GameOutcome.Victory);
		let campaign = state.getCampaign();
		if(victory)
		{
			actions.push({ label: TextRepository.get("ContinueGame"), onClick: _continueGame });
		}
		if(victory && campaign)
		{
			let next = Campaign.next(campaign, campaign.missionId);
			messages.push({ text: TextRepository.get(next ? "CampaignNextUnlocked" : "CampaignCompleted").replace("%s", campaign.name), level: "info" });
			if(next)
			{
				actions.push({ label: TextRepository.get("NextMission"), onClick: function()
				{
					window.location.href = "index.html?campaign=" + encodeURIComponent(campaign.id) + "&mission=" + encodeURIComponent(next);
				} });
			}
		}
		let game = { map: terrainMap, site: site };
		if(victory)
		{
			actions.push({ label: TextRepository.get("NewGame"), onClick: function() { SaveLoadView.show(game, true); } });
		}
		else
		{
			let leave = function(result) { if(!result.ok) { Log.dialog(TextRepository.get("SaveLoad_" + result.reason), "danger"); } };
			actions.push({ label: TextRepository.get("RestartGame"), onClick: function() { leave(LeaveGame.restart(game)); } });
			actions.push({ label: TextRepository.get("NewGame"), onClick: function() { leave(LeaveGame.newGame(game)); } });
		}
		Notifications.clearKept();
		Notifications.show(messages, { sticky: true, actions: actions });
	};

	/** dopo la vittoria: la colonia prosegue senza obiettivi né limite di turni */
	let _continueGame = function()
	{
		if(!state.continueAfterVictory())
		{
			return;
		}
		let message = { date: state.getDate(), text: TextRepository.get("GameContinued"), level: "info" };
		state.addNotifications([message]);
		Turn.project(terrainMap);
		_updateDanger([]);
		_redraw();
		buildingInfo.refresh();
		Notifications.show(_save() ? [message] : [message, { text: TextRepository.get("SaveFailed"), level: "warning" }]);
	};

	let saveWarningShown = false;

	/** importanza delle notifiche di fine turno: rosso per le perdite, giallo per gli avvisi, verde il resto */
	/** guida della tappa in corso, la prima volta che si incontra; null se già mostrata o se non ha testi */
	let _takeStageGuide = function()
	{
		let stages = state.getStages();
		let index = state.getStageIndex();
		if(state.getStageAnnounced() >= index)
		{
			return null;
		}
		state.setStageAnnounced(index);
		let stage = stages[index];
		if(stages.length == 1 && !stage.title && !stage.text)
		{
			return null;
		}
		return { date: state.getDate(), text: stageTitle(stages, index) + (stage.text ? "\n" + stage.text : ""), level: "info" };
	};

	/** all'inizio della partita: la guida della prima tappa */
	let _showStageGuide = function()
	{
		let guide = _takeStageGuide();
		if(guide !== null)
		{
			state.addNotifications([guide]);
			Notifications.show([], { keep: [guide] });
		}
	};

	const EVENT_LEVEL = {
		ROBOT_BROKEN: "warning",
		CLONES_EXPIRING: "warning",
		CLONES_EXPIRED: "danger",
		FELL_ILL: "warning",
		FOOD_SHORTAGE: "warning",
		ROBOTS_WORN: "warning",
		STORAGE_FULL: "warning",
		POWER_SHORTAGE: "danger",
		MAINTENANCE_SHORTAGE: "danger",
		FOOD_EXHAUSTED: "danger",
		STARVATION_DEATHS: "danger",
		HABITAT_DEATHS: "danger",
		ILLNESS_DEATHS: "danger",
		EPIDEMIC: "danger",
		EPIDEMIC_SPREAD: "warning",
		EARTHQUAKE: "danger",
		EARTHQUAKE_DESTROYED: "danger",
		SATELLITE_EXPIRING: "warning",
		SATELLITE_EXPIRED: "danger",
		SANDSTORM: "warning"
	};

	const Event_HAS_NAME = ["STORAGE_FULL", "STORAGE_OK"];

	/** testo di un evento: "%s" nel testo prende il numero o il nome, altrimenti si aggiunge dopo i due punti */
	let _eventText = function(event)
	{
		// testo già composto (es. il ritrovamento di una rovina)
		if(event.text) { return event.text; }
		let text = TextRepository.get("Event_" + event.type);
		// %t = nome (tradotto), %a = quantità aggiuntiva
		if(text.indexOf("%t") >= 0) { text = text.replace("%t", TextRepository.get(event.name)); }
		if(text.indexOf("%a") >= 0) { text = text.replace("%a", event.amount); }
		if(event.count === undefined && event.name === undefined) { return text; }
		let value = (event.count !== undefined) ? event.count : TextRepository.get(event.name);
		if(text.indexOf("%s") >= 0) { return text.replace("%s", value); }
		return (Event_HAS_NAME.indexOf(event.type) >= 0) ? text : text + ": " + value;
	};

	let _save = function()
	{
		try
		{
			return SaveGame.save(terrainMap, site);
		}
		catch(e)
		{
			return false;
		}
	};

	let _setAbsolutePosition = function(point)
	{
//TODO
		let canvasSize = view.getCanvasSize();
		view.setAbsolutePosition(point);

		selectorView.setAbsolutePosition({x: point.x, y: point.y + canvasSize.y});
	};

	let _setCurrentTile = function(item)
	{
		currentTile = item;
		buildingInfo.show(currentTile);
		// moduli d'atterraggio: zone consigliate sulla minimappa
		let landing = item != null && (item.buildingType == "LandingModule" || item.buildingType == "AutoLandingModule");
		if(landing)
		{
			Notifications.show([{ text: TextRepository.get("LandingZonesHint"), level: "info" }]);
		}
		if(mapView) { mapView.setLandingZones(landing); }
		_redraw();
	};

	let _executeCommand = function(cmd)
	{
		if(disableCommand[cmd])
		{
			return;
		}

		switch(cmd)
		{
			case MainCommand.GoNorth:
				_goNorth();
				break;
			case MainCommand.GoEast:
				_goEast();
				break;
			case MainCommand.GoSouth:
				_goSouth();
				break;
			case MainCommand.GoWest:
				_goWest();
				break;

			case MainCommand.GoUp:
				_goUp();
				break;
			case MainCommand.GoDown:
				_goDown();
				break;

			case MainCommand.Dozer:
				_setCurrentTile({ isRobot: true, robotType: RobotTypes.Dozer, buildingType: "RoboDozer", image: "RoboDozer" });
				break;
			case MainCommand.Digger:
				_setCurrentTile({ isRobot: true, robotType: RobotTypes.Digger, buildingType: "RoboDigger", image: "RoboDigger" } );
				break;
			case MainCommand.Miner:
				_setCurrentTile({ isRobot: true, robotType: RobotTypes.Miner, buildingType: "RoboMiner", image: "RoboMiner" });
				break;
			case MainCommand.Explorer:
				_setCurrentTile({ isRobot: true, robotType: RobotTypes.Explorer, buildingType: "RoboExplorer", image: "RoboExplorer" });
				break;
			case MainCommand.PipeNorthEastSouthWest:
				_setCurrentTile(_createCurrentTilePipe(PipeType.NorthEastSouthWest, terrainMap.getLayer()));
				break;
			case MainCommand.PipeEastWest:
				_setCurrentTile(_createCurrentTilePipe(PipeType.EastWest, terrainMap.getLayer()));
				break;
			case MainCommand.PipeNorthSouth:
				_setCurrentTile(_createCurrentTilePipe(PipeType.NorthSouth, terrainMap.getLayer()));
				break;
			case MainCommand.PipeDown:
				_setCurrentTile(_createCurrentTilePipe(PipeType.Down, terrainMap.getLayer()));
				break;
			case MainCommand.SelectBuilding:
				selectorView.show();
				break;

			case MainCommand.ShowHelp:
				queueView.show(new HelpQueueData(state));
				break;
			case MainCommand.ShowReport:
				queueView.show(new ReportQueueData(state, terrainMap));
				break;
			case MainCommand.ShowProduction:
				queueView.show(new ProductionQueueData(state));
				break;
			case MainCommand.ShowResearch:
				queueView.show(new ResearchQueueData(state));
				break;

			case MainCommand.DoNext:
				_doNext();
				break;

			case MainCommand.Cure:
				_cure();
				break;

			case MainCommand.SaveLoad:
				SaveLoadView.show({ map: terrainMap, site: site });
				break;

			case MainCommand.ClearSelection:
				_setCurrentTile(null);
				break;
		}
	};

	_initialize();

	//-----------------------------------------

	this.getTerrainMap = function() { return terrainMap; };
	this.getState = function() { return state; };

	this.getLayer = function() { return terrainMap.getLayer(); };
	this.setLayer = _setLayer;

	this.setPosition = _setPosition;
	this.redraw = _redraw;
	this.showStageGuide = _showStageGuide;
	/** partita ripresa durante un evento */
	this.updateDanger = function() { _updateDanger([]); };
	/** partita ripresa dopo la vittoria, senza aver ancora scelto se continuare */
	this.showOutcome = function() { _showOutcome([]); };
	this.fromScreenPosition = _fromScreenPosition;
	this.findBuilding = _findBuilding;
	this.goUp = _goUp;
	this.goDown = _goDown;
	this.goNorth = _goNorth;
	this.goSouth = _goSouth;
	this.goEast = _goEast;
	this.goWest = _goWest;
	this.doNext = _doNext;
	this.setAbsolutePosition = _setAbsolutePosition;

	this.executeCommand = _executeCommand;

	//----------------------------------------- */
}

export { Main, InitializeMainSystem, MainCommand, MainSystemConstructor };
