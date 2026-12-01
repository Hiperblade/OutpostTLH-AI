"use strict";

import { objectiveProgress } from "./ObjectiveProgress.js";
import { stageTitle } from "./ObjectiveText.js";
import { TextRepository } from "./TextRepository.js";

/**
 * Riquadro degli obiettivi, a sinistra sotto la Barra della colonia: tappa in corso, avanzamento degli
 * obiettivi e turni rimasti della missione. Si aggiorna insieme alla barra.
 *
 * È compatto: i requisiti raggiunti e quelli futuri occupano una riga, quelli in corso sono aperti; degli
 * studi si vedono quelli in coda o disponibili, e quelli bloccati stanno nella riga "poi". Se il riquadro
 * è più alto dello spazio disponibile, i requisiti aperti si chiudono partendo dal basso (il dettaglio resta nel report).
 * Non compare se non ha nulla da mostrare né dopo la vittoria.
 *
 * L'icona in alto a destra comprime il riquadro al solo titolo (e ai turni rimasti, quando sono in rosso);
 * la scelta resta nel browser tra una partita e l'altra.
 */
const WARNING_TURNS = 20;	// turni rimasti da cui il limite si scrive in rosso
const OPTIONS_KEY = "outposttlh-objectives";

let _escape = function(text) { return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); };

let _line = function(level, className, label, value, note)
{
	return '<div class="objectiveLine objectiveLevel' + level + ' ' + className + '"><span class="objectiveLabel">' + _escape(label) + '</span>' +
		'<span class="objectiveValue">' + _escape(value) + '</span></div>' +
		(note ? '<div class="objectiveNote objectiveLevel' + level + ' colorError">' + _escape(note) + '</div>' : '');
};

/** voci di un nodo aperto: degli studi solo quelli su cui si può lavorare, gli altri in una riga */
let _items = function(node, level)
{
	if(node.kind != "studies")
	{
		return node.children.map(function(child) { return _line(level, "objective_" + child.status, child.label, child.value, child.note); }).join("");
	}
	let text = node.children.filter(function(child) { return child.status == "active"; })
		.map(function(child) { return _line(level, "objective_active", child.label, child.value, child.note); }).join("");
	let later = node.children.filter(function(child) { return child.status == "future"; });
	if(later.length > 0)
	{
		text += _line(level, "objective_future", TextRepository.get("Progress_later").replace("%s", function() { return later.map(function(child) { return child.label; }).join(", "); }), "");
	}
	return text;
};

/**
 * Testo del riquadro; "" se non c'è niente da mostrare.
 * @param {TerrainMap} map
 * @param {number} [closed] quanti requisiti aperti chiudere, partendo dal basso
 * @param {boolean} [collapsed] riquadro compresso dal giocatore
 * @return {{html: string, open: number}} open: requisiti che si possono chiudere
 */
let objectivesBox = function(map, closed, collapsed)
{
	let state = map.getState();
	if(state.isWon())
	{
		return { html: "", open: 0 };
	}
	let stages = state.getStages();
	let index = state.getStageIndex();
	let nodes = objectiveProgress(map);
	let titled = stages.length > 1 || !!stages[index].title;
	let html = "";
	if(titled || nodes.length > 0)
	{
		html += '<div class="objectivesHead"><div class="summaryTitle">' +
			_escape(titled ? stageTitle(stages, index) : TextRepository.get("Summary_objectives")) + '</div>' +
			'<div class="objectivesToggle" role="button" title="' + _escape(TextRepository.get(collapsed ? "Objectives_expand" : "Objectives_collapse")) + '">' +
			(collapsed ? "\u25BC" : "\u25B2") + '</div></div>';
	}
	let left = state.getTurnsLeft();
	let urgent = left !== null && left <= WARNING_TURNS;
	let turns = (left === null) ? "" : _line(0, urgent ? "colorError" : "objective_active", TextRepository.get("TurnsLeft"), left, "");
	// senza titolo non c'è l'icona, quindi nemmeno qualcosa da comprimere
	if(collapsed && html)
	{
		return { html: html + (urgent ? turns : ""), open: 0 };
	}

	// requisiti aperti, dall'alto al basso: gli ultimi "closed" si chiudono
	let opened = [];
	nodes.forEach(function(node)
	{
		if(node.status == "done") { return; }
		if(node.kind == "studies") { opened.push(node); return; }
		node.children.forEach(function(child) { if(child.status == "active" && child.children.length > 0) { opened.push(child); } });
	});
	let visible = opened.slice(0, Math.max(0, opened.length - (closed || 0)));

	nodes.forEach(function(node)
	{
		html += _line(0, "objective_" + node.status, (node.status == "done" ? "✓ " : "") + node.label, node.value, node.note);
		if(node.status == "done")
		{
			return;
		}
		if(node.kind == "studies")
		{
			if(visible.indexOf(node) >= 0) { html += _items(node, 1); }
			return;
		}
		node.children.forEach(function(child)
		{
			let mark = { done: "✓ ", active: "▸ ", future: "" }[child.status];
			html += _line(1, "objective_" + child.status, mark + child.label, child.value, child.note);
			if(visible.indexOf(child) >= 0) { html += _items(child, 2); }
		});
	});

	return { html: html + turns, open: opened.length };
};

/**
 * @param {function(number): number} getMaxHeight altezza oltre la quale i requisiti si chiudono, data la
 *                                                posizione del bordo superiore nella schermata di gioco
 */
function ObjectivesView(elementId, map, getMaxHeight)
{
	let element = document.getElementById(elementId);
	let collapsed = false;
	try { collapsed = window.localStorage.getItem(OPTIONS_KEY) === "collapsed"; } catch(e) { /* aperto */ }

	let _redraw = function()
	{
		let box = objectivesBox(map, 0, collapsed);
		element.style.display = box.html ? "block" : "none";
		element.innerHTML = box.html;
		let parent = element.offsetParent;
		let maxHeight = getMaxHeight(element.offsetTop + (parent ? parent.offsetTop : 0));
		for(let closed = 1; closed <= box.open && element.offsetHeight > maxHeight; closed++)
		{
			element.innerHTML = objectivesBox(map, closed, collapsed).html;
		}
	};

	// l'icona si ridisegna con il riquadro: il clic si raccoglie qui
	element.onclick = function(event)
	{
		if(event.target.className != "objectivesToggle")
		{
			return;
		}
		collapsed = !collapsed;
		try { window.localStorage.setItem(OPTIONS_KEY, collapsed ? "collapsed" : "open"); } catch(e) { /* archivio non disponibile */ }
		_redraw();
	};

	this.redraw = _redraw;
}

export { ObjectivesView, objectivesBox };
