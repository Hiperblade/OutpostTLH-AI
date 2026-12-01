"use strict";

import { PlanetCatalog, PlanetTypes, catalogImageId } from "./DataPlanets.js";
import { Site } from "./GameSetup.js";
import { ImagesLib } from "./ImagesLib.js";
import { Campaign, CampaignProgress, Campaigns } from "./Campaign.js";
import { Cargo } from "./Cargo.js";
import { EVENT_TYPES, Events } from "./Events.js";
import { Missions } from "./Mission.js";
import { CargoView } from "./ViewCargo.js";
import { objectiveText } from "./ObjectiveText.js";
import { Notifications } from "./Notifications.js";
import { Orbit } from "./Orbit.js";
import { TextRepository } from "./TextRepository.js";

/**
 * Schermata di Creazione della partita: scelta del pianeta, poi del sito; in alternativa
 * ripresa della partita salvata.
 *
 * GameCreationView.show({ canResume, card, cardOnly, onStart(site, objectives, events, cargo),
 *                         onStartMission(mission, campaign, cargo), onResume(), onLoad() })
 *   card: { mission, campaign } mostra subito la scheda di questa missione; cardOnly: senza tornare alla schermata
 */
function GameCreationViewConstructor()
{
	const PLANET_SIZE = 96;
	const SITE_WIDTH = 150, SITE_HEIGHT = 75;
	const TUTORIAL_MISSION = "tutorial";
	const OBJECTIVES = ["happyPopulation", "shipLaunch", "superintelligence", "terraforming"];

	let root = null;
	let options = null;
	let selectedPlanet = null;
	let selectedSite = null;

	let _drawPlanet = function(canvas, planet)
	{
		let ctx = canvas.getContext("2d");
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		if(planet.image)
		{
			// primo fotogramma del foglio di animazione
			let image = ImagesLib.getImage(catalogImageId(planet.image.fileName));
			let frame = image.width / planet.image.cols;
			ctx.drawImage(image, 0, 0, frame, frame, 0, 0, canvas.width, canvas.height);
			return;
		}
		let r = canvas.width / 2 - 4;
		let gradient = ctx.createRadialGradient(r * 0.7, r * 0.7, r * 0.1, r + 4, r + 4, r);
		gradient.addColorStop(0, "#ffffff");
		gradient.addColorStop(0.25, PlanetTypes[planet.typology].color);
		gradient.addColorStop(1, "#000000");
		ctx.fillStyle = gradient;
		ctx.beginPath();
		ctx.arc(r + 4, r + 4, r, 0, Math.PI * 2);
		ctx.fill();
	};

	let _item = function(canvas, title, subtitle, onClick)
	{
		let item = $('<div class="creationItem"></div>');
		item.append(canvas);
		item.append($('<div class="creationItemTitle"></div>').text(title));
		if(subtitle)
		{
			item.append($('<div class="creationItemSubtitle"></div>').text(subtitle));
		}
		item.on("click", function()
		{
			item.parent().children().removeClass("creationItemSelected");
			item.addClass("creationItemSelected");
			onClick();
		});
		return item;
	};

	let _canvas = function(width, height)
	{
		let canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		return canvas;
	};

	let _showSites = function(planet)
	{
		selectedPlanet = planet;
		selectedSite = null;
		$("#creationStart").addClass("buttonDisable");
		let list = $("#creationSites").empty();
		planet.sites.forEach(function(entry)
		{
			let site = new Site(planet.id, entry.id);
			let canvas = _canvas(SITE_WIDTH, SITE_HEIGHT);
			canvas.getContext("2d").drawImage(site.getBackground(), 0, 0, SITE_WIDTH, SITE_HEIGHT);
			list.append(_item(canvas, entry.name, null, function()
			{
				selectedSite = site;
				$("#creationStart").removeClass("buttonDisable");
			}));
		});
		$("#creationSitesBlock").show();
	};

	let _build = function()
	{
		root.empty();
		let panel = $('<div class="creationPanel"></div>').appendTo(root);
		panel.append($('<h2></h2>').text(TextRepository.get("NewGame")));
		// il tutorial è una missione nascosta dall'elenco, con un pulsante tutto suo
		$('<div id="creationTutorial" class="creationButton"></div>').text(TextRepository.get("Tutorial"))
			.attr("title", TextRepository.get("TutorialHint"))
			.on("click", function()
			{
				Missions.list().then(function(list)
				{
					let tutorial = list.find(function(m) { return m.id == TUTORIAL_MISSION; });
					if(tutorial && Cargo.isChoosable(tutorial.cargo))
					{
						_showCard(tutorial, null);
					}
					else if(tutorial)
					{
						options.onStartMission(tutorial, null);
					}
					else
					{
						Notifications.show([{ text: TextRepository.get("TutorialMissing"), level: "warning" }]);
					}
				});
			})
			.appendTo(panel);
		if(options.canResume)
		{
			$('<div id="creationResume" class="creationButton"></div>').text(TextRepository.get("ResumeGame"))
				.on("click", function() { options.onResume(); })
				.appendTo(panel);
		}
		if(options.onLoad)
		{
			$('<div id="creationLoad" class="creationButton"></div>').text(TextRepository.get("LoadGame"))
				.on("click", function() { options.onLoad(); })
				.appendTo(panel);
		}

		// due strade: partita libera o missione
		let modes = $('<div class="creationModes"></div>').appendTo(panel);
		let freeMode = $('<div class="creationButton creationMode"></div>').text(TextRepository.get("FreeGame")).appendTo(modes);
		let missionMode = $('<div class="creationButton creationMode"></div>').text(TextRepository.get("Missions")).appendTo(modes);
		let campaignMode = $('<div class="creationButton creationMode"></div>').text(TextRepository.get("Campaigns")).appendTo(modes);
		let free = $('<div id="creationFree"></div>').appendTo(panel);
		let missions = $('<div id="creationMissions" class="hide"></div>').appendTo(panel);
		let campaigns = $('<div id="creationCampaigns" class="hide"></div>').appendTo(panel);
		let select = function(mode, section)
		{
			[free, missions, campaigns].forEach(function(s) { s.toggle(s === section); });
			[freeMode, missionMode, campaignMode].forEach(function(m) { m.toggleClass("creationModeSelected", m === mode); });
		};
		freeMode.on("click", function() { select(freeMode, free); });
		missionMode.on("click", function() { select(missionMode, missions); _showMissions(missions); });
		campaignMode.on("click", function() { select(campaignMode, campaigns); _showCampaigns(campaigns); });
		freeMode.addClass("creationModeSelected");
		panel = free;

		panel.append($('<h3></h3>').text(TextRepository.get("ChoosePlanet")));
		let planets = $('<div id="creationPlanets" class="creationList"></div>').appendTo(panel);
		PlanetCatalog.forEach(function(planet)
		{
			let canvas = _canvas(PLANET_SIZE, PLANET_SIZE);
			_drawPlanet(canvas, planet);
			planets.append(_item(canvas, planet.name, TextRepository.get("Typology_" + planet.typology), function() { _showSites(planet); }));
		});

		let sites = $('<div id="creationSitesBlock" class="hide"></div>').appendTo(panel);
		sites.append($('<h3></h3>').text(TextRepository.get("ChooseSite")));
		sites.append('<div id="creationSites" class="creationList"></div>');

		// 3. obiettivi della partita libera (anche nessuno: si gioca senza vittoria)
		panel.append($('<h3></h3>').text(TextRepository.get("ChooseObjectives")));
		let objectives = $('<div id="creationObjectives" class="creationObjectives"></div>').appendTo(panel);
		OBJECTIVES.forEach(function(type)
		{
			let label = $('<label class="creationObjective"></label>');
			$('<input type="checkbox">').attr("data-objective", type).prop("checked", type == "happyPopulation").appendTo(label);
			label.append($('<span></span>').text(" " + TextRepository.get("Objective_" + type)));
			label.attr("title", TextRepository.get("Objective_" + type + "Description"));
			objectives.append(label);
		});

		// 4. eventi: tutti attivi, ciascuno si può spegnere; accanto, i pianeti su cui può avvenire
		panel.append($('<h3></h3>').text(TextRepository.get("ChooseEvents")));
		let events = $('<div id="creationEvents" class="creationObjectives"></div>').appendTo(panel);
		EVENT_TYPES.forEach(function(type)
		{
			let label = $('<label class="creationObjective"></label>');
			$('<input type="checkbox">').attr("data-event", type).prop("checked", true).appendTo(label);
			let planets = Events.PLANETS[type];
			let where = (planets === null) ? TextRepository.get("EventAllPlanets") : planets.map(function(t) { return TextRepository.get("Typology_" + t); }).join(", ");
			label.append($('<span></span>').text(" " + TextRepository.get("GameEvent_" + type) + " (" + where + ")"));
			label.attr("title", TextRepository.get("GameEvent_" + type + "Description"));
			events.append(label);
		});

		// 5. carico iniziale
		panel.append($('<h3></h3>').text(TextRepository.get("ChooseCargo")));
		let cargoView = new CargoView($('<div id="creationCargo"></div>').appendTo(panel), Cargo.standard(true), Orbit.CAPACITY);

		$('<div id="creationStart" class="creationButton buttonDisable"></div>').text(TextRepository.get("StartGame"))
			.on("click", function()
			{
				if(selectedSite !== null)
				{
					let chosen = $("#creationObjectives input:checked").map(function() { return { type: $(this).attr("data-objective"), params: {} }; }).get();
					let enabled = {};
					$("#creationEvents input").each(function() { enabled[$(this).attr("data-event")] = $(this).prop("checked"); });
					options.onStart(selectedSite, chosen, enabled, cargoView.getCargo());
				}
			})
			.appendTo(panel);
	};

	/** elenco delle missioni (caricate da data/missions) e scheda di quella scelta */
	let _showMissions = function(container)
	{
		if(container.data("loaded"))
		{
			return;
		}
		container.data("loaded", true);
		container.empty().append($('<p></p>').text(TextRepository.get("MissionsLoading")));
		Missions.list().then(function(all)
		{
			let list = all.filter(function(m) { return !m.hidden; });
			container.empty();
			if(list.length == 0)
			{
				container.append($('<p></p>').text(TextRepository.get("NoMissions")));
				return;
			}
			let listBox = $('<div class="creationMissionList"></div>').appendTo(container);
			let detail = $('<div class="creationMissionDetail"></div>').appendTo(container);
			list.forEach(function(mission)
			{
				$('<div class="creationMissionItem"></div>').text(mission.name).appendTo(listBox).on("click", function()
				{
					listBox.children().removeClass("creationItemSelected");
					$(this).addClass("creationItemSelected");
					_showMissionDetail(detail, mission);
				});
			});
		});
	};

	let _showMissionDetail = function(detail, mission, campaign)
	{
		let planet = PlanetCatalog.find(function(p) { return p.id == mission.planetId; });
		let site = planet ? planet.sites.find(function(s) { return s.id == mission.siteId; }) : null;
		detail.empty();
		detail.append($('<h3></h3>').text(mission.name));
		detail.append($('<p class="creationMissionBriefing"></p>').text(mission.briefing));
		detail.append($('<p></p>').text(TextRepository.get("MissionPlace").replace("%p", planet ? planet.name : mission.planetId).replace("%s", site ? site.name : mission.siteId)));
		let objectives = $('<ul class="creationMissionObjectives"></ul>').appendTo(detail);
		if(mission.stages.length > 1)
		{
			// le tappe si scoprono giocando
			objectives.append($('<li></li>').text(TextRepository.get("MissionStages").replace("%s", mission.stages.length)));
		}
		else if(mission.stages[0].objectives.length == 0)
		{
			objectives.append($('<li></li>').text(TextRepository.get("NoObjectivesShort")));
		}
		else
		{
			mission.stages[0].objectives.forEach(function(objective)
			{
				objectives.append($('<li></li>').text(objectiveText(objective)));
			});
		}
		if(mission.turnLimit > 0)
		{
			detail.append($('<p></p>').text(TextRepository.get("MissionTurnLimit").replace("%s", mission.turnLimit)));
		}
		detail.append($('<h3></h3>').text(TextRepository.get("Cargo")));
		let cargoView = new CargoView($('<div></div>').appendTo(detail), mission.cargo, mission.orbits);
		$('<div class="creationButton creationMissionStart"></div>').text(TextRepository.get("StartGame")).appendTo(detail).on("click", function()
		{
			options.onStartMission(mission, campaign || null, cargoView.getCargo());
		});
	};

	/** solo la scheda di una missione, quando si arriva direttamente a lei e c'è un carico da scegliere */
	let _showCard = function(mission, campaign)
	{
		root.empty();
		let panel = $('<div class="creationPanel"></div>').appendTo(root);
		_showMissionDetail($('<div class="creationMissionDetail"></div>').appendTo(panel), mission, campaign);
		if(!options.cardOnly)
		{
			$('<div class="creationButton"></div>').text(TextRepository.get("BackToNewGame")).appendTo(panel).on("click", _build);
		}
	};

	/** elenco delle campagne e scheda di quella scelta, con le missioni vinte, disponibili e bloccate */
	let _showCampaigns = function(container)
	{
		container.empty().append($('<p></p>').text(TextRepository.get("MissionsLoading")));
		Promise.all([Campaigns.list(), Missions.list()]).then(function(lists)
		{
			let campaigns = lists[0];
			let missions = lists[1];
			container.empty();
			if(campaigns.length == 0)
			{
				container.append($('<p></p>').text(TextRepository.get("NoCampaigns")));
				return;
			}
			let listBox = $('<div class="creationMissionList"></div>').appendTo(container);
			let detail = $('<div class="creationMissionDetail"></div>').appendTo(container);
			campaigns.forEach(function(campaign)
			{
				$('<div class="creationMissionItem"></div>').text(campaign.name).appendTo(listBox).on("click", function()
				{
					listBox.children().removeClass("creationItemSelected");
					$(this).addClass("creationItemSelected");
					_showCampaignDetail(detail, campaign, missions);
				});
			});
		});
	};

	let _showCampaignDetail = function(detail, campaign, missions)
	{
		let won = CampaignProgress.won(campaign.id);
		detail.empty();
		detail.append($('<h3></h3>').text(campaign.name));
		detail.append($('<p class="creationMissionBriefing"></p>').text(campaign.briefing));
		let list = $('<div></div>').appendTo(detail);
		let missionDetail = $('<div class="creationCampaignMission"></div>').appendTo(detail);
		campaign.missions.forEach(function(id, index)
		{
			let mission = missions.find(function(m) { return m.id == id; });
			let unlocked = Campaign.isUnlocked(campaign, index, won);
			let mark = (won.indexOf(id) >= 0) ? "\u2713 " : (unlocked ? "\u25B6 " : "\uD83D\uDD12 ");
			let item = $('<div class="creationMissionItem"></div>').text(mark + (index + 1) + ". " + (mission ? mission.name : id)).appendTo(list);
			if(!mission || !unlocked)
			{
				item.addClass("creationMissionLocked");
				item.attr("title", mission ? TextRepository.get("CampaignLocked") : TextRepository.get("CampaignMissingMission"));
				return;
			}
			item.on("click", function()
			{
				list.children().removeClass("creationItemSelected");
				item.addClass("creationItemSelected");
				_showMissionDetail(missionDetail, mission, campaign);
			});
		});
	};

	let _show = function(showOptions)
	{
		options = showOptions;
		root = $("#creationScreen");
		if(options.card)
		{
			_showCard(options.card.mission, options.card.campaign);
		}
		else
		{
			_build();
		}
		root.show();
	};

	let _hide = function()
	{
		$("#creationScreen").hide();
	};

	//-----------------------------------------

	this.show = _show;
	this.hide = _hide;
	this.selectPlanet = function(planetId) { _showSites(PlanetCatalog.find(function(p) { return p.id == planetId; })); };

	//-----------------------------------------
}

// singleton
let GameCreationView = new GameCreationViewConstructor();

export { GameCreationView };
