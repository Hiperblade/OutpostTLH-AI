"use strict";

/**
 * Editor delle missioni (editor.html).
 *
 * Con "Apri cartella missioni" (Chrome, Edge) l'editor legge data/missions e vi salva direttamente
 * le missioni e index.json; altrimenti mostra le missioni del server in sola lettura e permette di
 * esportare e importare singoli file. "Prova missione" apre il gioco con la missione in modifica,
 * passata tramite l'archivio del browser (la partita di prova non si salva).
 */

import { Arrivals } from "./Arrivals.js";
import { Cargo } from "./Cargo.js";
import { imagesList } from "./DataImagesLib.js";
import { PlanetCatalog } from "./DataPlanets.js";
import { INCLUSION_BUILDINGS, LANDING_TECHNOLOGIES } from "./DataPrototype.js";
import { EVENT_TYPES, Events } from "./Events.js";
import { Site } from "./GameSetup.js";
import { ImagesLib } from "./ImagesLib.js";
import { Mission, Missions } from "./Mission.js";
import { Orbit } from "./Orbit.js";
import { RecipeLib, RecipeType } from "./RecipeLib.js";
import { RUIN_TYPES, Ruins } from "./Ruins.js";
import { TextRepository } from "./TextRepository.js";
import "./DataRecipe.js";
import "./DataText_it.js";

const TEST_MISSION_KEY = "outposttlh-test-mission";

/** tipi di obiettivo e loro parametri; kind: "number" (predefinito), "building", "study", "material", "who" */
const OBJECTIVES = [
	{ type: "building", params: [
		{ key: "building", label: "edificio", kind: "building", value: "MicrowavePlant" },
		{ key: "count", label: "quanti", value: 1 }] },
	{ type: "study", params: [{ key: "study", label: "studio", kind: "study", value: "Metallurgy" }] },
	{ type: "stock", params: [
		{ key: "material", label: "materiale", kind: "material", value: "ironBar" },
		{ key: "amount", label: "quantità", value: 10 }] },
	{ type: "population", params: [
		{ key: "count", label: "quanti", value: 5 },
		{ key: "who", label: "chi", kind: "who", value: "all" }] },
	{ type: "turn", params: [{ key: "turn", label: "turno", value: 10 }] },
	{ type: "ruins", params: [{ key: "count", label: "quante", value: 3 }] },
	{ type: "happyPopulation", params: [
		{ key: "population", label: "coloni", value: 200 },
		{ key: "turns", label: "turni", value: 20 },
		{ key: "happiness", label: "felicità minima (0-1)", value: 0.75, step: 0.05 }] },
	{ type: "shipLaunch", params: [{ key: "ships", label: "navicelle", value: 1 }] },
	{ type: "superintelligence", params: [] },
	{ type: "terraforming", params: [{ key: "points", label: "punti", value: 300 }] }
];
/** materiali che una rovina può dare: le scorte più capsule, unità genetiche e robot */
const RUIN_MATERIALS = ["cryoCapsule", "geneticUnit", "roboWorker", "dozer", "digger", "miner", "explorer"];
const STOCK_MATERIALS = ["foodUnit", "ironBar", "metalOre", "mineralOre", "cristalOre", "radioactiveOre", "radioactiveBar",
	"pharmaceuticalUnit", "goodsUnit", "mediKit", "goods", "shipHull", "shipEngine", "shipFuel"];

let missions = [];		// { data: missione normalizzata, savedId: id del file su disco (null se nuova), dirty }
let current = -1;
let folder = null;		// cartella data/missions (File System Access API)
let removedIds = [];	// file da eliminare al prossimo salvataggio

let name = function(id) { return TextRepository.get(id); };
let escape = function(text) { return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); };

// ---------------------------------------------------------------- catalogo di studi ed edifici

let studies = RecipeLib.getAll().filter(function(r) { return r.getRecipeType() == RecipeType.Research; })
	.sort(function(a, b) { return name(a.getName()).localeCompare(name(b.getName())); });

let buildings = (function()
{
	let set = new Set(LANDING_TECHNOLOGIES);
	studies.forEach(function(r) { (r.getResult().technology || []).forEach(function(t) { set.add(t); }); });
	// gli edifici a inclusione hanno una sezione a parte: non esistono se la missione non li include
	return Array.from(set).filter(function(id) { return INCLUSION_BUILDINGS.indexOf(id) < 0; }).sort(function(a, b) { return name(a).localeCompare(name(b)); });
})();

/** edifici che un obiettivo può chiedere: anche il Modulo d'Atterraggio, le miniere e quelli a inclusione */
let objectiveBuildings = Array.from(new Set(buildings.concat(["LandingModule", "CommandCenter", "MineMetal", "MineMineral", "MineRadioactive"], INCLUSION_BUILDINGS)))
	.sort(function(a, b) { return name(a).localeCompare(name(b)); });

/** scelte di un parametro per tipo: [valore, testo] */
let paramChoices = function(kind)
{
	switch(kind)
	{
		case "building": return objectiveBuildings.map(function(id) { return [id, name(id)]; });
		case "study": return studies.map(function(r) { return [r.getName(), name(r.getName())]; });
		case "material": return STOCK_MATERIALS.map(function(id) { return [id, name(id)]; });
		case "who": return ["all", "colonists", "born", "clones"].map(function(id) { return [id, name("ObjectiveWho_" + id)]; });
	}
	return null;
};

/** parametri predefiniti di un tipo di obiettivo */
let defaultParams = function(type)
{
	let params = {};
	OBJECTIVES.find(function(def) { return def.type == type; }).params.forEach(function(param) { params[param.key] = param.value; });
	return params;
};

/** parametri degli eventi modificabili nell'editor */
const EVENT_FIELDS = {
	epidemic: [
		{ key: "rate", label: "Nidi: quota delle caselle del sottosuolo (0-1)", step: 0.0005 },
		{ key: "radius", label: "distanza di costruzione pericolosa (caselle)" },
		{ key: "probability", label: "probabilità di epidemia per costruzione (0-1)", step: 0.05 }],
	earthquake: [
		{ key: "probability", label: "probabilità a turno (0-1)", step: 0.005 },
		{ key: "minTurn", label: "dal turno" },
		{ key: "minDuration", label: "durata minima" },
		{ key: "maxDuration", label: "durata massima" },
		{ key: "minIntensity", label: "intensità minima (1-3)" },
		{ key: "maxIntensity", label: "intensità massima (1-3)" }],
	sandstorm: [
		{ key: "probability", label: "probabilità a turno (0-1)", step: 0.01 },
		{ key: "minTurn", label: "dal turno" },
		{ key: "minDuration", label: "durata minima" },
		{ key: "maxDuration", label: "durata massima" }]
};

/** studi che producono una conoscenza (teoria o tecnologia) */
let producersOf = function(item)
{
	return studies.filter(function(r)
	{
		let result = r.getResult();
		return (result.theory || []).indexOf(item) >= 0 || (result.technology || []).indexOf(item) >= 0;
	}).map(function(r) { return r.getName(); });
};

// ---------------------------------------------------------------- avvisi di coerenza

let warnings = function(m)
{
	let list = [];
	let excludedStudy = function(id) { return m.excludedResearch.indexOf(id) >= 0 && m.completedResearch.indexOf(id) < 0; };
	let excludedBuilding = function(id) { return m.excludedBuildings.indexOf(id) >= 0; };
	if(!PlanetCatalog.some(function(p) { return p.id == m.planetId && p.sites.some(function(s) { return s.id == m.siteId; }); }))
	{
		list.push("Pianeta o sito non presenti nel catalogo.");
	}
	m.stages.forEach(function(stage, i)
	{
		if(stage.objectives.length == 0 && m.stages.length > 1)
		{
			list.push("La tappa " + (i + 1) + (i < m.stages.length - 1 ? " non ha obiettivi: si completa da sola al turno successivo." : " è l'ultima e non ha obiettivi: la missione non si può vincere."));
		}
	});
	Mission.allObjectives(m).forEach(function(o)
	{
		let p = o.params;
		if(o.type == "building" && (excludedBuilding(p.building) || (INCLUSION_BUILDINGS.indexOf(p.building) >= 0 && m.includedBuildings.indexOf(p.building) < 0)))
		{
			list.push("L'obiettivo “Costruire: " + name(p.building) + "” chiede un edificio che la missione non permette.");
		}
		if(o.type == "ruins")
		{
			let drawn = 0;
			try { drawn = (new Site(m.planetId, m.siteId).getFeatures().sites || []).filter(function(f) { return f.type == "Ruins"; }).length; } catch(e) { /* sito assente */ }
			if((p.count || 1) > drawn + m.ruins.length)
			{
				list.push("L'obiettivo “Esplorare rovine: " + (p.count || 1) + "” chiede più rovine di quelle del sito e della missione (" + (drawn + m.ruins.length) + ").");
			}
			if(Cargo.mostOf(m.cargo, "explorer") == 0)
			{
				list.push("Un obiettivo chiede di esplorare rovine: nel carico può servire un Robot Esploratore (si può anche produrre).");
			}
		}
		if(o.type == "study" && excludedStudy(p.study))
		{
			list.push("L'obiettivo “Studiare: " + name(p.study) + "” chiede uno studio escluso.");
		}
		if(o.type == "happyPopulation" && (excludedBuilding("Nursery") || excludedStudy("Embryology")))
		{
			list.push("Popolazione felice: senza Asilo (o Embriologia) i coloni sono solo quelli delle capsule.");
		}
		let needed = cargoNeeded(o);
		if(needed !== null && Cargo.mostOf(m.cargo, needed) == 0)
		{
			list.push("Un obiettivo richiede “" + name(needed) + "”, ma nel carico non ce ne possono essere.");
		}
		let who = p.who || "all";
		let fewAdults = Cargo.mostOf(m.cargo, "cryoCapsule") + Cargo.mostOf(m.cargo, "geneticUnit") < Arrivals.MIN_ADULTS;
		if(fewAdults && (o.type == "happyPopulation" || (o.type == "population" && who != "clones")))
		{
			list.push("Un obiettivo chiede abitanti, ma il carico ha meno di " + Arrivals.MIN_ADULTS + " persone: l'Asilo non può lavorare.");
		}
		if(o.type == "shipLaunch" && (excludedBuilding("SpacePort") || excludedStudy("QuantumPhysics")))
		{
			list.push("Navicella: servono lo Spazioporto e Fisica Quantistica.");
		}
		if(o.type == "superintelligence" && (excludedBuilding("Mainframe") ||
			["AI", "AdvancedNeuralNetworks", "ArtificialConsciousness", "Superintelligence"].some(excludedStudy)))
		{
			list.push("Superintelligenza: servono il Mainframe e gli studi da Intelligenza Artificiale a Superintelligenza.");
		}
		if(o.type == "terraforming" && ((excludedBuilding("Terraformer") && excludedBuilding("TerraformerAdv")) || excludedStudy("Terraforming")))
		{
			list.push("Terraformazione: servono almeno un tipo di Terraformatore e lo studio Terraformazione.");
		}
	});
	// studi già completati con un prerequisito impossibile da ottenere
	m.completedResearch.forEach(function(id)
	{
		let recipe = RecipeLib.get(id);
		if(recipe == undefined) { return; }
		let req = recipe.getRequirement();
		(req.theory || []).concat(req.technology || []).forEach(function(item)
		{
			let producers = producersOf(item);
			if(producers.length > 0 && producers.every(function(p) { return excludedStudy(p); }))
			{
				list.push("“" + name(id) + "” è già completato ma il suo prerequisito “" + name(item) + "” si ottiene solo da studi esclusi.");
			}
		});
	});
	if(m.excludedResearch.some(function(id) { return m.completedResearch.indexOf(id) >= 0; }))
	{
		list.push("Alcuni studi sono sia esclusi sia già completati.");
	}
	// eventi attivi che non possono avvenire sul pianeta della missione
	let planet = PlanetCatalog.find(function(p) { return p.id == m.planetId; });
	EVENT_TYPES.forEach(function(type)
	{
		if(m.events[type].enabled && planet && !Events.canHappen(type, planet.typology))
		{
			list.push("L'evento “" + name("GameEvent_" + type) + "” non può avvenire su questo tipo di pianeta.");
		}
	});
	if(m.events.epidemic.enabled && (excludedBuilding("MedicalResearchCenter") || excludedStudy("Vaccine")))
	{
		list.push("Epidemia: senza Centro di ricerca medico o Vaccino il contagio non si può fermare.");
	}
	return list.concat(cargoWarnings(m));
};

/** elemento del carico senza il quale un obiettivo non si può raggiungere; null se non ne serve nessuno */
let cargoNeeded = function(o)
{
	let p = o.params;
	if((o.type == "building" && p.building == "CloningFacility") || (o.type == "study" && p.study == "Cloning") || (o.type == "population" && p.who == "clones"))
	{
		return "geneticUnit";
	}
	if((o.type == "building" && p.building == "CryoCenter") || (o.type == "study" && p.study == "Cryogenics"))
	{
		return "cryoCapsule";
	}
	return null;
};

let cargoWarnings = function(m)
{
	let list = [];
	let start = Cargo.initial(m.cargo);
	Cargo.CATEGORIES.forEach(function(category)
	{
		let settings = m.cargo[category.id];
		let title = "Carico, " + name("Cargo_" + category.id) + ": ";
		let available = category.items.filter(function(item) { return settings.items[item.id].available; });
		let weightOf = function(key) { return available.reduce(function(sum, item) { return sum + item.weight * settings.items[item.id][key]; }, 0); };
		available.forEach(function(item)
		{
			let entry = settings.items[item.id];
			if(entry.min > entry.max)
			{
				list.push(title + "il minimo di “" + name(item.id) + "” supera il massimo.");
			}
			else if(entry.amount < entry.min || entry.amount > entry.max)
			{
				list.push(title + "la quantità iniziale di “" + name(item.id) + "” è fuori da minimo e massimo.");
			}
			if(category.id == "population" && entry.amount % Arrivals.GROUP != 0)
			{
				list.push(title + "“" + name(item.id) + "” non forma gruppi da " + Arrivals.GROUP + ": il resto non si userà.");
			}
		});
		if(weightOf("amount") > settings.maxWeight)
		{
			list.push(title + "le quantità iniziali pesano " + weightOf("amount") + " kg, più del massimo.");
		}
		if(weightOf("min") > settings.maxWeight)
		{
			list.push(title + "i minimi pesano " + weightOf("min") + " kg, più del massimo.");
		}
	});
	if(Cargo.lost(start, m.orbits) > 0)
	{
		list.push("Il carico ha più satelliti dei posti in orbita: quelli in più vanno persi.");
	}
	if(start.roboWorker == 0)
	{
		list.push("Il carico non ha Lavoratori Robotici: senza manodopera la missione è persa in partenza.");
	}
	return list;
};

/** carico iniziale: peso massimo e scelta del giocatore per categoria; disponibilità, limiti e quantità per elemento */
let renderCargo = function(form, m, changed)
{
	form.append('<h3>Carico iniziale</h3>');
	Cargo.CATEGORIES.forEach(function(category)
	{
		let settings = m.cargo[category.id];
		let box = $('<div class="objective"></div>').attr("data-category", category.id).appendTo(form);
		let head = $('<div class="row"></div>').append($('<b></b>').text(name("Cargo_" + category.id) + " ")).appendTo(box);
		let weight = $('<span class="cargoTotal"></span>');
		let update = function()
		{
			let total = category.items.reduce(function(sum, item)
			{
				let entry = settings.items[item.id];
				return sum + (entry.available ? entry.amount * item.weight : 0);
			}, 0);
			weight.text("Iniziali: " + total + " kg");
		};
		let number = function(target, key)
		{
			return $('<input type="number" min="0">').attr("data-key", key).val(target[key]).on("input", function()
			{
				target[key] = Math.max(0, Math.floor(Number(this.value) || 0));
				update();
				changed();
			});
		};
		$('<label></label>').text("Peso massimo (kg) ").append(number(settings, "maxWeight")).appendTo(head);
		$('<label></label>').append($('<input type="checkbox" data-key="choosable">').prop("checked", settings.choosable)
			.on("change", function() { settings.choosable = this.checked; changed(); })).append(" Il giocatore può scegliere").appendTo(head);
		head.append(weight);
		let table = $('<table></table>').appendTo(box);
		table.append('<tr><th></th><th>Disponibile</th><th>Minimo</th><th>Massimo</th><th>Iniziale</th></tr>');
		category.items.forEach(function(item)
		{
			let entry = settings.items[item.id];
			let row = $('<tr></tr>').attr("data-item", item.id).appendTo(table);
			row.append($('<td></td>').text(name(item.id) + " (" + item.weight + " kg)"));
			$('<td></td>').append($('<input type="checkbox" data-key="available">').prop("checked", entry.available)
				.on("change", function() { entry.available = this.checked; update(); changed(); })).appendTo(row);
			["min", "max", "amount"].forEach(function(key) { $('<td></td>').append(number(entry, key)).appendTo(row); });
		});
		update();
	});
};

// ---------------------------------------------------------------- elenco

let renderList = function()
{
	let box = $("#missionList").empty();
	missions.forEach(function(entry, i)
	{
		$('<div class="item"></div>').toggleClass("selected", i == current)
			.html(escape(entry.data.name) + (entry.dirty ? ' <span class="dirty">●</span>' : ''))
			.attr("title", entry.data.id).appendTo(box).on("click", function() { current = i; render(); });
	});
	$("#folderStatus").text(folder ? "Cartella aperta: le modifiche si salvano nei file." :
		(window.showDirectoryPicker ? "Missioni del server in sola lettura: apri la cartella per salvarle." : "Questo browser non apre le cartelle: usa Esporta e Importa."));
};

// ---------------------------------------------------------------- scheda della missione

let render = function()
{
	renderList();
	let form = $("#form").empty();
	if(current < 0 || current >= missions.length)
	{
		form.append("<p>Nessuna missione selezionata.</p>");
		return;
	}
	let m = missions[current].data;
	let changed = function() { missions[current].dirty = true; renderList(); renderWarnings(); };

	// identità
	form.append('<h3>Missione</h3>');
	let idRow = $('<div class="row"></div>').appendTo(form);
	$('<label>Nome <input type="text" size="40"></label>').appendTo(idRow).find("input").val(m.name).on("input", function()
	{
		let auto = (m.id == slug(m.name));
		m.name = this.value;
		if(auto) { m.id = slug(m.name); $("#missionId").val(m.id); }
		changed();
	});
	$('<label>File <input type="text" id="missionId" size="28"></label>').appendTo(idRow).find("input").val(m.id).on("input", function() { m.id = slug(this.value); changed(); });
	$('<div class="row"><label style="display:block">Presentazione</label><textarea></textarea></div>').appendTo(form).find("textarea").val(m.briefing).on("input", function() { m.briefing = this.value; changed(); });

	$('<label></label>').append($('<input type="checkbox">').prop("checked", m.hidden).on("change", function() { m.hidden = this.checked; changed(); }))
		.append(" Nascosta dall'elenco Missioni (come il tutorial)").appendTo($('<div class="row"></div>').appendTo(form));

	// pianeta e sito
	form.append('<h3>Pianeta e sito</h3>');
	let placeRow = $('<div class="row"></div>').appendTo(form);
	let planetSelect = $('<select></select>').appendTo($('<label>Pianeta </label>').appendTo(placeRow));
	PlanetCatalog.forEach(function(p) { planetSelect.append($('<option></option>').val(p.id).text(p.name + " (" + name("Typology_" + p.typology) + ")")); });
	let siteSelect = $('<select></select>').appendTo($('<label>Sito </label>').appendTo(placeRow));
	let preview = $('<canvas id="sitePreview" width="300" height="150"></canvas>').appendTo(form);
	let fillSites = function()
	{
		let planet = PlanetCatalog.find(function(p) { return p.id == m.planetId; }) || PlanetCatalog[0];
		siteSelect.empty();
		planet.sites.forEach(function(s) { siteSelect.append($('<option></option>').val(s.id).text(s.name)); });
		if(!planet.sites.some(function(s) { return s.id == m.siteId; })) { m.siteId = planet.sites[0].id; }
		siteSelect.val(m.siteId);
		drawPreview(preview[0], m);
	};
	planetSelect.val(m.planetId).on("change", function() { m.planetId = this.value; fillSites(); changed(); renderRuins(); });
	siteSelect.on("change", function() { m.siteId = this.value; drawPreview(preview[0], m); changed(); });
	fillSites();

	// rovine: quelle della mappa del sito più quelle elencate; clic sull'anteprima per spostare la rovina scelta
	form.append('<h3>Rovine (si esplorano con il Robot Esploratore)</h3>');
	let ruinsBox = $('<div></div>').appendTo(form);
	let selectedRuin = -1;
	let renderRuins = function()
	{
		ruinsBox.empty();
		let planet = PlanetCatalog.find(function(p) { return p.id == m.planetId; });
		let base = planet ? RUIN_TYPES[planet.typology] : null;
		let drawn = 0;
		try { drawn = (new Site(m.planetId, m.siteId).getFeatures().sites || []).filter(function(f) { return f.type == "Ruins"; }).length; } catch(e) { /* sito assente */ }
		$('<div class="status"></div>').text("Rovine disegnate nella mappa del sito: " + drawn + ". Senza indicazioni una rovina è “" +
			(base ? name(base.id) : "?") + "” e dà il contenuto predefinito del tipo di pianeta. Scegli una rovina e fai clic sull'anteprima per spostarla.").appendTo(ruinsBox);
		m.ruins.forEach(function(ruin, i)
		{
			let box = $('<div class="objective"></div>').toggleClass("selected", i == selectedRuin).appendTo(ruinsBox);
			let head = $('<div class="row"></div>').appendTo(box);
			$('<span class="tool"></span>').text(i == selectedRuin ? "Scelta" : "Scegli").toggleClass("primary", i == selectedRuin).appendTo(head).on("click", function() { selectedRuin = i; renderRuins(); });
			["x", "y"].forEach(function(key)
			{
				$('<label></label>').text(key + " ").append($('<input type="number" min="0">').val(ruin[key]).on("input", function() { ruin[key] = Number(this.value) || 0; changed(); drawPreview(preview[0], m, selectedRuin); })).appendTo(head);
			});
			// tipo di rovina: aspetto e nome predefinito, anche diverso da quello del pianeta
			let kind = $('<select></select>').append($('<option value=""></option>').text("del pianeta" + (base ? " (" + name(base.id) + ")" : "")));
			Ruins.KINDS.forEach(function(k) { kind.append($('<option></option>').val(k).text(name("Ruin_" + k))); });
			$('<label>Tipo </label>').append(kind).appendTo(head);
			kind.val(ruin.type || "").on("change", function() { ruin.type = this.value; changed(); renderRuins(); });
			let defaultName = ruin.type ? name("Ruin_" + ruin.type) : (base ? name(base.id) : "");
			$('<label>Nome <input type="text" size="28"></label>').appendTo(head).find("input").val(ruin.name).attr("placeholder", defaultName).on("input", function() { ruin.name = this.value; changed(); });
			$('<span class="tool">Togli</span>').appendTo(head).on("click", function() { m.ruins.splice(i, 1); selectedRuin = -1; changed(); renderRuins(); });
			$('<div class="row"><label style="display:block">Testo mostrato al rientro dell\'esploratore (informazioni, indizi)</label><textarea></textarea></div>').appendTo(box)
				.find("textarea").css("height", "50px").val(ruin.text).on("input", function() { ruin.text = this.value; changed(); });
			// materiali
			let materials = $('<div class="row">Materiali: </div>').appendTo(box);
			Object.keys(ruin.materials).forEach(function(key)
			{
				$('<label></label>').text(name(key) + " ").append($('<input type="number" min="0">').val(ruin.materials[key]).on("input", function()
				{
					let value = Number(this.value) || 0;
					if(value > 0) { ruin.materials[key] = value; } else { delete ruin.materials[key]; }
					changed();
				})).appendTo(materials);
			});
			let addMaterial = $('<select><option value="">+ materiale</option></select>').appendTo(materials);
			STOCK_MATERIALS.concat(RUIN_MATERIALS).filter(function(key) { return !(key in ruin.materials); }).forEach(function(key) { addMaterial.append($('<option></option>').val(key).text(name(key))); });
			addMaterial.on("change", function() { if(this.value) { ruin.materials[this.value] = 10; changed(); renderRuins(); } });
			// studi completati
			let studyRow = $('<div class="row">Studi completati: </div>').appendTo(box);
			ruin.studies.forEach(function(id, k)
			{
				$('<span class="tool"></span>').text(name(id) + " ✕").attr("title", "Togli").appendTo(studyRow).on("click", function() { ruin.studies.splice(k, 1); changed(); renderRuins(); });
			});
			let addStudy = $('<select><option value="">+ studio</option></select>').appendTo(studyRow);
			studies.filter(function(r) { return ruin.studies.indexOf(r.getName()) < 0; }).forEach(function(r) { addStudy.append($('<option></option>').val(r.getName()).text(name(r.getName()))); });
			addStudy.on("change", function() { if(this.value) { ruin.studies.push(this.value); changed(); renderRuins(); } });
			if(Object.keys(ruin.materials).length == 0 && ruin.studies.length == 0)
			{
				$('<div class="status"></div>').text("Senza materiali né studi la rovina dà solo il suo testo.").appendTo(box);
			}
		});
		$('<span class="tool">Aggiungi rovina</span>').appendTo($('<div class="row"></div>').appendTo(ruinsBox)).on("click", function()
		{
			m.ruins.push({ x: 75, y: 150, type: "", name: "", text: "", materials: {}, studies: [] });
			selectedRuin = m.ruins.length - 1;
			changed();
			renderRuins();
		});
		drawPreview(preview[0], m, selectedRuin);
	};
	// la casella (x, y) è il pixel (y, 150 - x) della mappa 300x150
	preview.css("cursor", "crosshair").on("click", function(e)
	{
		if(selectedRuin < 0 || selectedRuin >= m.ruins.length) { return; }
		let rect = this.getBoundingClientRect();
		let px = Math.floor((e.clientX - rect.left) / rect.width * this.width);
		let py = Math.floor((e.clientY - rect.top) / rect.height * this.height);
		m.ruins[selectedRuin].x = Math.max(0, Math.min(149, 150 - py));
		m.ruins[selectedRuin].y = Math.max(0, Math.min(299, px));
		changed();
		renderRuins();
	});
	renderRuins();

	// obiettivi
	form.append('<h3>Tappe (si completano una dopo l\'altra; l\'ultima dà la vittoria)</h3>');
	let stageBox = $('<div></div>').appendTo(form);
	m.stages.forEach(function(stage, i) { renderStage(stageBox, m, stage, i, changed); });
	$('<span class="tool">Aggiungi tappa</span>').appendTo($('<div class="row"></div>').appendTo(form)).on("click", function()
	{
		m.stages.push({ title: "", text: "", objectives: [] });
		changed();
		render();
	});
	let limitRow = $('<div class="row"></div>').appendTo(form);
	$('<label>Limite di turni (0 = nessuno) <input type="number" min="0"></label>').appendTo(limitRow).find("input").val(m.turnLimit).on("input", function() { m.turnLimit = Number(this.value) || 0; changed(); });

	// condizioni iniziali: carico, orbite e scorte
	renderCargo(form, m, changed);
	form.append('<h3>Posti delle orbite</h3>');
	let orbitRow = $('<div class="row"></div>').appendTo(form);
	Orbit.ORBITS.forEach(function(orbit)
	{
		$('<label></label>').text(name("Orbit_" + orbit) + " ").append($('<input type="number" min="0">').val(m.orbits[orbit]).on("input", function() { m.orbits[orbit] = Number(this.value) || 0; changed(); })).appendTo(orbitRow);
	});
	form.append('<h3>Scorte iniziali (oltre al carico, senza peso)</h3>');
	let stockBox = $('<div class="grid"></div>').appendTo(form);
	STOCK_MATERIALS.forEach(function(key)
	{
		$('<div class="entry"></div>').append($('<span></span>').text(name(key)))
			.append($('<input type="number" min="0">').val(m.stock[key] || 0).on("input", function()
			{
				let value = Number(this.value) || 0;
				if(value > 0) { m.stock[key] = value; } else { delete m.stock[key]; }
				changed();
			})).appendTo(stockBox);
	});

	// studi: normale, già completato, escluso
	form.append('<h3>Studi</h3>');
	let studyBox = $('<div class="grid"></div>').appendTo(form);
	studies.forEach(function(recipe)
	{
		let id = recipe.getName();
		let select = $('<select><option value="">normale</option><option value="done">già completato</option><option value="excluded">escluso</option></select>');
		select.val(m.completedResearch.indexOf(id) >= 0 ? "done" : (m.excludedResearch.indexOf(id) >= 0 ? "excluded" : ""));
		select.on("change", function()
		{
			m.completedResearch = m.completedResearch.filter(function(x) { return x != id; });
			m.excludedResearch = m.excludedResearch.filter(function(x) { return x != id; });
			if(this.value == "done") { m.completedResearch.push(id); }
			if(this.value == "excluded") { m.excludedResearch.push(id); }
			changed();
		});
		$('<div class="entry"></div>').append($('<span></span>').text(name(id))).append(select).appendTo(studyBox);
	});

	// edifici esclusi
	form.append('<h3>Edifici esclusi</h3>');
	let buildingBox = $('<div class="grid"></div>').appendTo(form);
	buildings.forEach(function(id)
	{
		let check = $('<input type="checkbox">').prop("checked", m.excludedBuildings.indexOf(id) >= 0).on("change", function()
		{
			m.excludedBuildings = m.excludedBuildings.filter(function(x) { return x != id; });
			if(this.checked) { m.excludedBuildings.push(id); }
			changed();
		});
		$('<label class="entry"></label>').append($('<span></span>').text(name(id))).append(check).appendTo(buildingBox);
	});

	// edifici a inclusione: esistono solo se la missione li include
	form.append('<h3>Edifici inclusi (non esistono nella partita libera)</h3>');
	let includedBox = $('<div class="grid"></div>').appendTo(form);
	INCLUSION_BUILDINGS.forEach(function(id)
	{
		let check = $('<input type="checkbox">').prop("checked", m.includedBuildings.indexOf(id) >= 0).on("change", function()
		{
			m.includedBuildings = m.includedBuildings.filter(function(x) { return x != id; });
			if(this.checked) { m.includedBuildings.push(id); }
			changed();
		});
		$('<label class="entry"></label>').append($('<span></span>').text(name(id))).append(check).appendTo(includedBox);
	});

	// eventi: spenti se non attivati; i parametri partono dai valori predefiniti
	form.append('<h3>Eventi</h3>');
	EVENT_TYPES.forEach(function(type)
	{
		let config = m.events[type];
		let box = $('<div class="objective"></div>').appendTo(form);
		let planets = Events.PLANETS[type];
		let where = (planets === null) ? "tutti i pianeti" : planets.map(function(t) { return name("Typology_" + t); }).join(", ");
		let params = $('<div class="row"></div>');
		$('<label></label>').append($('<input type="checkbox">').prop("checked", config.enabled).on("change", function()
		{
			config.enabled = this.checked;
			params.toggle(this.checked);
			changed();
		})).append($('<span></span>').text(" " + name("GameEvent_" + type) + " (" + where + ")")).appendTo(box);
		EVENT_FIELDS[type].forEach(function(field)
		{
			$('<label></label>').text(field.label + " ").append($('<input type="number" min="0">').attr("step", field.step || 1).val(config[field.key]).on("input", function()
			{
				config[field.key] = Number(this.value) || 0;
				changed();
			})).appendTo(params);
		});
		params.toggle(config.enabled).appendTo(box);
	});

	form.append('<h3>Avvisi</h3><div id="warnings"></div>');
	renderWarnings();
};

/** scheda di una tappa: titolo, testo di guida, obiettivi e comandi per spostarla o toglierla */
let renderStage = function(container, m, stage, index, changed)
{
	let box = $('<div class="objective stage"></div>').appendTo(container);
	let head = $('<div class="row"></div>').appendTo(box);
	head.append($('<b></b>').text("Tappa " + (index + 1) + " "));
	$('<label>Titolo <input type="text" size="36"></label>').appendTo(head).find("input").val(stage.title).on("input", function() { stage.title = this.value; changed(); });
	let moveStage = function(delta)
	{
		let target = index + delta;
		if(target < 0 || target >= m.stages.length) { return; }
		m.stages.splice(target, 0, m.stages.splice(index, 1)[0]);
		changed();
		render();
	};
	$('<span class="tool">Su</span>').appendTo(head).on("click", function() { moveStage(-1); });
	$('<span class="tool">Giù</span>').appendTo(head).on("click", function() { moveStage(1); });
	$('<span class="tool">Togli tappa</span>').appendTo(head).on("click", function()
	{
		if(m.stages.length == 1)
		{
			window.alert("Una missione ha almeno una tappa: senza obiettivi è una partita senza vittoria.");
			return;
		}
		if(window.confirm("Togliere la tappa " + (index + 1) + "?"))
		{
			m.stages.splice(index, 1);
			changed();
			render();
		}
	});
	$('<div class="row"><label style="display:block">Guida per il giocatore</label><textarea></textarea></div>').appendTo(box).find("textarea").val(stage.text).on("input", function() { stage.text = this.value; changed(); });

	stage.objectives.forEach(function(objective, i)
	{
		let row = $('<div class="row"></div>').appendTo(box);
		let typeSelect = $('<select></select>').appendTo(row);
		OBJECTIVES.forEach(function(def) { typeSelect.append($('<option></option>').val(def.type).text(name("Objective_" + def.type))); });
		typeSelect.val(objective.type).on("change", function()
		{
			objective.type = this.value;
			objective.params = defaultParams(objective.type);
			changed();
			render();
		});
		row.append(" ");
		let def = OBJECTIVES.find(function(d) { return d.type == objective.type; });
		(def ? def.params : []).forEach(function(param)
		{
			let value = (objective.params[param.key] !== undefined) ? objective.params[param.key] : param.value;
			let choices = paramChoices(param.kind);
			let input;
			if(choices !== null)
			{
				input = $('<select></select>');
				choices.forEach(function(choice) { input.append($('<option></option>').val(choice[0]).text(choice[1])); });
				input.val(value).on("change", function() { objective.params[param.key] = this.value; changed(); });
			}
			else
			{
				input = $('<input type="number" min="0">').attr("step", param.step || 1).val(value)
					.on("input", function() { objective.params[param.key] = Number(this.value); changed(); });
			}
			$('<label></label>').text(param.label + " ").append(input).appendTo(row);
		});
		$('<span class="tool">Togli</span>').appendTo(row).on("click", function() { stage.objectives.splice(i, 1); changed(); render(); });
	});
	$('<span class="tool">Aggiungi obiettivo</span>').appendTo($('<div class="row"></div>').appendTo(box)).on("click", function()
	{
		stage.objectives.push({ type: OBJECTIVES[0].type, params: defaultParams(OBJECTIVES[0].type) });
		changed();
		render();
	});
};

let renderWarnings = function()
{
	let box = $("#warnings").empty();
	if(current < 0) { return; }
	let list = warnings(missions[current].data);
	if(list.length == 0) { box.append('<div class="ok">Nessun problema trovato.</div>'); }
	list.forEach(function(text) { box.append($('<div></div>').text("⚠ " + text)); });
};

/** anteprima del sito con le rovine: quelle della mappa in grigio, quelle della missione in giallo (la scelta in bianco) */
let drawPreview = function(canvas, m, selected)
{
	let ctx = canvas.getContext("2d");
	ctx.clearRect(0, 0, canvas.width, canvas.height);
	let site = null;
	try { site = new Site(m.planetId, m.siteId); ctx.drawImage(site.getBackground(), 0, 0, canvas.width, canvas.height); } catch(e) { /* immagine non ancora caricata */ }
	let mark = function(x, y, color, size)
	{
		ctx.beginPath();
		ctx.arc(y + 0.5, 150 - x + 0.5, size, 0, Math.PI * 2);
		ctx.fillStyle = color;
		ctx.fill();
		ctx.lineWidth = 1;
		ctx.strokeStyle = "#000";
		ctx.stroke();
	};
	try { (site.getFeatures().sites || []).filter(function(f) { return f.type == "Ruins"; }).forEach(function(f) { mark(f.x, f.y, "#aaa", 2.5); }); } catch(e) { /* sito assente */ }
	(m.ruins || []).forEach(function(r, i) { mark(r.x, r.y, i === selected ? "#fff" : "#F2E07A", i === selected ? 4 : 3); });
};

let slug = function(text)
{
	return String(text).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "missione";
};

// ---------------------------------------------------------------- comandi dell'elenco

let blank = function()
{
	return Mission.normalize({ id: "nuova-missione", name: "Nuova missione", planetId: PlanetCatalog[0].id, siteId: PlanetCatalog[0].sites[0].id,
		objectives: [{ type: "happyPopulation", params: {} }] });
};

let uniqueId = function(id)
{
	let result = id, n = 2;
	while(missions.some(function(e, i) { return i != current && e.data.id == result; })) { result = id + "-" + n++; }
	return result;
};

$("#newMission").on("click", function()
{
	missions.push({ data: blank(), savedId: null, dirty: true });
	current = missions.length - 1;
	missions[current].data.id = uniqueId(missions[current].data.id);
	render();
});
$("#duplicateMission").on("click", function()
{
	if(current < 0) { return; }
	let copy = Mission.normalize(JSON.parse(JSON.stringify(missions[current].data)));
	copy.name += " (copia)";
	missions.splice(current + 1, 0, { data: copy, savedId: null, dirty: true });
	current++;
	copy.id = uniqueId(slug(copy.name));
	render();
});
$("#deleteMission").on("click", function()
{
	if(current < 0 || !window.confirm("Eliminare la missione “" + missions[current].data.name + "”? Con la cartella aperta il file viene cancellato al prossimo salvataggio.")) { return; }
	if(missions[current].savedId) { removedIds.push(missions[current].savedId); }
	missions.splice(current, 1);
	current = Math.min(current, missions.length - 1);
	render();
});
let move = function(delta)
{
	let target = current + delta;
	if(current < 0 || target < 0 || target >= missions.length) { return; }
	let item = missions.splice(current, 1)[0];
	missions.splice(target, 0, item);
	current = target;
	item.dirty = true;	// cambia l'ordine nell'indice
	render();
};
$("#moveUp").on("click", function() { move(-1); });
$("#moveDown").on("click", function() { move(1); });

// ---------------------------------------------------------------- file: cartella, esporta, importa

let readJson = async function(dir, file)
{
	let handle = await dir.getFileHandle(file);
	return JSON.parse(await (await handle.getFile()).text());
};

let writeJson = async function(dir, file, data)
{
	let handle = await dir.getFileHandle(file, { create: true });
	let stream = await handle.createWritable();
	await stream.write(JSON.stringify(data, null, "\t") + "\n");
	await stream.close();
};

$("#openFolder").on("click", async function()
{
	if(!window.showDirectoryPicker)
	{
		window.alert("Questo browser non permette di aprire le cartelle: usa Esporta e Importa (oppure Chrome o Edge).");
		return;
	}
	try
	{
		let dir = await window.showDirectoryPicker({ mode: "readwrite" });
		let index;
		try { index = await readJson(dir, "index.json"); }
		catch(e)
		{
			if(!window.confirm("La cartella non contiene index.json. Usarla comunque come cartella delle missioni?")) { return; }
			index = { missions: [] };
		}
		let loaded = [];
		for(let id of (index.missions || []))
		{
			try { loaded.push({ data: Mission.normalize(await readJson(dir, id + ".json")), savedId: id, dirty: false }); }
			catch(e) { window.alert("Impossibile leggere " + id + ".json: viene saltata."); }
		}
		folder = dir;
		missions = loaded;
		removedIds = [];
		current = missions.length ? 0 : -1;
		render();
	}
	catch(e)
	{
		if(e.name != "AbortError") { window.alert("Errore nell'apertura della cartella: " + e.message); }
	}
});

$("#saveMission").on("click", async function()
{
	if(!folder)
	{
		window.alert("Apri prima la cartella data/missions (Chrome, Edge), oppure usa Esporta.");
		return;
	}
	try
	{
		for(let entry of missions)
		{
			if(!entry.dirty) { continue; }
			await writeJson(folder, entry.data.id + ".json", entry.data);
			if(entry.savedId && entry.savedId != entry.data.id) { removedIds.push(entry.savedId); }
			entry.savedId = entry.data.id;
			entry.dirty = false;
		}
		for(let id of removedIds)
		{
			if(!missions.some(function(e) { return e.data.id == id; }))
			{
				try { await folder.removeEntry(id + ".json"); } catch(e) { /* già assente */ }
			}
		}
		removedIds = [];
		await writeJson(folder, "index.json", { missions: missions.map(function(e) { return e.data.id; }) });
		render();
		$("#folderStatus").text("Salvato: " + missions.length + " missioni e index.json.");
	}
	catch(e)
	{
		window.alert("Errore nel salvataggio: " + e.message);
	}
});

$("#exportMission").on("click", function()
{
	if(current < 0) { return; }
	let m = missions[current].data;
	let link = document.createElement("a");
	link.href = URL.createObjectURL(new Blob([JSON.stringify(m, null, "\t") + "\n"], { type: "application/json" }));
	link.download = m.id + ".json";
	link.click();
	URL.revokeObjectURL(link.href);
});

$("#importMission").on("click", function() { $("#importFile").val("").trigger("click"); });
$("#importFile").on("change", async function()
{
	let file = this.files[0];
	if(!file) { return; }
	try
	{
		let data = Mission.normalize(JSON.parse(await file.text()));
		missions.push({ data: data, savedId: null, dirty: true });
		current = missions.length - 1;
		data.id = uniqueId(data.id || slug(data.name));
		render();
	}
	catch(e)
	{
		window.alert("File non valido: " + e.message);
	}
});

$("#testMission").on("click", function()
{
	if(current < 0) { return; }
	localStorage.setItem(TEST_MISSION_KEY, JSON.stringify(missions[current].data));
	window.open("index.html?test=1", "_blank");
});

// avviso se si chiude con modifiche non salvate
window.addEventListener("beforeunload", function(e)
{
	if(folder && missions.some(function(entry) { return entry.dirty; })) { e.preventDefault(); e.returnValue = ""; }
});

// ---------------------------------------------------------------- avvio: missioni del server (sola lettura) e immagini per le anteprime

ImagesLib.initialize("imageLoader", imagesList, function()
{
	if(ImagesLib.getLoadingPercentage() == 1 && current >= 0)
	{
		drawPreview(document.getElementById("sitePreview"), missions[current].data);
	}
});
Missions.list().then(function(list)
{
	if(folder) { return; }
	missions = list.map(function(m) { return { data: m, savedId: m.id, dirty: false }; });
	current = missions.length ? 0 : -1;
	render();
});
render();

window.editor = { getMissions: function() { return missions; }, warnings: warnings };
