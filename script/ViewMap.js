"use strict";

import { StructureTypes } from "./Enums.js";
import { LANDING_ZONE_RADIUS, landingZones } from "./LandingZones.js";
import { visibleDeposits } from "./Orbit.js";
import { TextRepository } from "./TextRepository.js";

/** segnalatori delle risorse: forma e colore per tipo (la forma aiuta chi distingue male i colori) */
const RESOURCE_MARKERS = {
	Metal: { shape: "circle", color: "#1EA7FF" },
	Mineral: { shape: "diamond", color: "#FF3EDB" },
	Radioactive: { shape: "triangle", color: "#7CFF00" },
	Fumarole: { shape: "square", color: "#FF8C00" },
	AlienNest: { shape: "cross", color: "#FF2020" },
	Ruins: { shape: "star", color: "#F2E07A" }
};
const MARKER_SIZE = 4;
const OPTIONS_KEY = "outposttlh-minimap";

/**
 * Minimappa: foto del sito, edifici, segnalatori dei giacimenti e area visibile.
 * Si vedono i giacimenti conosciuti e quelli rilevati dai satelliti in orbita (vedi visibleDeposits).
 * Il pulsante accanto alla minimappa mostra o nasconde i segnalatori (la scelta resta nel browser).
 * Mentre si piazza un Modulo d'Atterraggio compaiono le zone di atterraggio consigliate (setLandingZones).
 * @param {CanvasImageSource} backgroundImage immagine del sito
 */
function MapView(map, canvasId, backgroundImage, areaSize, onChangePosition)
{
	let canvasMap = document.getElementById(canvasId);
	let ctx = canvasMap.getContext("2d");
	let position = { x: 0, y: 0 };
	let deposits = [];	// giacimenti visibili sulla minimappa
	let options = { markers: true };
	let showLandingZones = false;

	let _initialize = function()
	{
		canvasMap.width = 300;
		canvasMap.height = 150;
		canvasMap.addEventListener("mousedown", _doMouseDown, false);
		try { options = Object.assign(options, JSON.parse(window.localStorage.getItem(OPTIONS_KEY)) || {}); } catch(e) { /* predefinite */ }
		_bindTools();
	};

	/** pulsanti accanto alla minimappa */
	let _bindTools = function()
	{
		let markers = document.getElementById("mapMarkers");
		if(markers == null)
		{
			return;
		}
		let legend = Object.keys(RESOURCE_MARKERS).map(function(type)
		{
			return { circle: "\u25CF", diamond: "\u25C6", triangle: "\u25B2", square: "\u25A0", cross: "\u2716", star: "\u2605" }[RESOURCE_MARKERS[type].shape] + " " + TextRepository.get("Resource_" + type);
		}).join("\n");
		markers.title = TextRepository.get("MapMarkersHint") + "\n\n" + legend;
		markers.onclick = function() { options.markers = !options.markers; _saveOptions(); _redraw(); };
		_refreshTools();
	};

	let _refreshTools = function()
	{
		let markers = document.getElementById("mapMarkers");
		if(markers) { markers.classList.toggle("mapToolOn", options.markers); }
	};

	let _saveOptions = function()
	{
		try { window.localStorage.setItem(OPTIONS_KEY, JSON.stringify(options)); } catch(e) { /* archivio non disponibile */ }
		_refreshTools();
	};

	let _doMouseDown = function(e)
	{
		if(onChangePosition != null)
		{
			let newPosition = _fromScreenPosition({ x: e.pageX, y: e.pageY });
			onChangePosition(newPosition);
		}
	};

	let _redraw = function()
	{
		deposits = visibleDeposits(map);

		ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

		ctx.beginPath();
		ctx.drawImage(backgroundImage, 0, 0, ctx.canvas.width, ctx.canvas.height);
		ctx.closePath();
		ctx.fill();

		let structure = map.getStructure();
		for(let i = 0; i < structure.length; i++)
		{
			if(structure[i].getType() == StructureTypes.Building)
			{
				_drawBuilding(structure[i].getPosition(), structure[i]);
			}
		}
		if(showLandingZones)
		{
			_drawLandingZones();
		}
		if(options.markers)
		{
			deposits.forEach(function(el) { _drawResource(el.getPosition(), el); });
		}

		_drawActiveArea();
		_refreshTools();
	};

	let _setPosition = function(point)
	{
		position = point;
		_redraw();
	};

	let _drawActiveArea = function()
	{
		let point = _toScreenPosition(position);
		ctx.lineWidth = 1;
		ctx.strokeStyle = "lime";
		ctx.strokeRect(point.x - 1, point.y - areaSize.x - 1, areaSize.y + 2, areaSize.x + 2);
	};

	/** segnalatore pieno con contorno scuro, per i giacimenti dello strato visualizzato */
	let _drawResource = function(position, resource)
	{
		if(resource.getLayer() != map.getLayer())
		{
			return;
		}
		if(map.findBuilding(position, resource.getLayer()) != null)
		{
			return;
		}
		let style = RESOURCE_MARKERS[resource.getResourceType()] || { shape: "circle", color: resource.getColor() };
		let p = _toScreenPosition(position);
		let r = MARKER_SIZE;
		ctx.beginPath();
		switch(style.shape)
		{
			case "diamond":
				ctx.moveTo(p.x, p.y - r - 1); ctx.lineTo(p.x + r + 1, p.y); ctx.lineTo(p.x, p.y + r + 1); ctx.lineTo(p.x - r - 1, p.y);
				break;
			case "triangle":
				ctx.moveTo(p.x, p.y - r - 1); ctx.lineTo(p.x + r + 1, p.y + r); ctx.lineTo(p.x - r - 1, p.y + r);
				break;
			case "square":
				ctx.rect(p.x - r, p.y - r, r * 2, r * 2);
				break;
			case "star":
				for(let k = 0; k < 10; k++)
				{
					let radius = (k % 2 == 0) ? r + 3 : r;
					let angle = -Math.PI / 2 + k * Math.PI / 5;
					ctx[k == 0 ? "moveTo" : "lineTo"](p.x + radius * Math.cos(angle), p.y + radius * Math.sin(angle));
				}
				break;
			case "cross":
				ctx.moveTo(p.x - r, p.y - r - 1); ctx.lineTo(p.x + r + 1, p.y + r); ctx.lineTo(p.x + r, p.y + r + 1); ctx.lineTo(p.x - r - 1, p.y - r);
				ctx.moveTo(p.x + r, p.y - r - 1); ctx.lineTo(p.x + r + 1, p.y - r); ctx.lineTo(p.x - r, p.y + r + 1); ctx.lineTo(p.x - r - 1, p.y + r);
				break;
			default:
				ctx.arc(p.x, p.y, r, 0, Math.PI * 2, false);
		}
		ctx.closePath();
		ctx.fillStyle = style.color;
		ctx.fill();
		// la stella è sottile: un contorno largo la coprirebbe
		ctx.lineWidth = (style.shape == "star") ? 1 : 2;
		ctx.strokeStyle = "#000";
		ctx.stroke();
	};

	/** zone di atterraggio consigliate: cerchio fisso con il numero, cerchio interno sulla coppia metallo-minerali */
	let _drawLandingZones = function()
	{
		let ring = function(p, radius, width)
		{
			ctx.beginPath();
			ctx.arc(p.x, p.y, radius, 0, Math.PI * 2, false);
			ctx.lineWidth = width + 2;
			ctx.strokeStyle = "rgba(255,255,255,0.6)";	// alone per le foto scure
			ctx.stroke();
			ctx.lineWidth = width;
			ctx.strokeStyle = "#000";
			ctx.stroke();
		};
		landingZones(map).forEach(function(zone)
		{
			let p = _toScreenPosition(zone);
			ring(p, LANDING_ZONE_RADIUS, 2);
			ring(p, Math.max(2, zone.distance / 2 + 1), 1);
			// radioattivo e fumarola che hanno contato nel punteggio
			[[zone.radioactive, "Radioactive"], [zone.fumarole, "Fumarole"]].forEach(function(pair)
			{
				if(pair[0] === null) { return; }
				let q = _toScreenPosition(pair[0]);
				ctx.beginPath();
				ctx.moveTo(p.x, p.y);
				ctx.lineTo(q.x, q.y);
				ctx.lineWidth = 1;
				ctx.strokeStyle = RESOURCE_MARKERS[pair[1]].color;
				ctx.stroke();
			});
			// numero in alto a destra del cerchio, dentro la minimappa anche per le zone vicine al bordo
			let label = {
				x: (p.x + LANDING_ZONE_RADIUS + 6 > ctx.canvas.width) ? p.x - LANDING_ZONE_RADIUS + 2 : p.x + LANDING_ZONE_RADIUS - 2,
				y: (p.y - LANDING_ZONE_RADIUS - 6 < 0) ? p.y + LANDING_ZONE_RADIUS - 2 : p.y - LANDING_ZONE_RADIUS + 2
			};
			label.x = Math.min(ctx.canvas.width - 6, Math.max(6, label.x));
			label.y = Math.min(ctx.canvas.height - 7, Math.max(7, label.y));
			ctx.font = "bold 13px sans-serif";
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.lineWidth = 3;
			ctx.strokeStyle = "#000";
			ctx.strokeText(String(zone.rank), label.x, label.y);
			ctx.fillStyle = "#FFF";
			ctx.fillText(String(zone.rank), label.x, label.y);
		});
	};

	let _drawBuilding = function(position, building)
	{
		if(building.getLayer() == map.getLayer()
			/*&& building.isPipe()*/)
		{
			let point = _toScreenPosition(position);
			ctx.lineWidth = 1;
			ctx.strokeStyle = "#00FFFF";
			ctx.strokeRect(point.x, point.y, 1, 1);
		}
	};

	let _fromScreenPosition = function(point)
	{
		let currentLeft = 0, currentTop = 0;
		let obj = ctx.canvas;
		if (obj.offsetParent)
		{
			do
			{
				currentLeft += obj.offsetLeft;
				currentTop += obj.offsetTop;
			}
			while (obj = obj.offsetParent);
		}
		return { x: 150 - (point.y - currentTop), y: point.x - currentLeft };
	};

	let _toScreenPosition = function(point)
	{
		return { x: 0 + point.y, y: 150 - point.x };
	};

	_initialize();

	//-----------------------------------------

	this.getPosition = function(){ return position; };
	/** mostra o nasconde le zone di atterraggio consigliate */
	this.setLandingZones = function(value) { if(showLandingZones != !!value) { showLandingZones = !!value; _redraw(); } };

	this.setPosition = _setPosition;
	this.redraw = _redraw;
	this.fromScreenPosition = _fromScreenPosition;

	//-----------------------------------------
}

export { MapView };
