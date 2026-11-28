"use strict";

import { StructureTypes } from "./Enums.js";
import { visibleDeposits } from "./Orbit.js";

/**
 * Zone di atterraggio consigliate (vedi GLOSSARY.md): mostrate sulla minimappa mentre si piazza un
 * Modulo d'Atterraggio.
 *
 *   landingZones(map) -> [{ x, y, rank, distance, metal, mineral, radioactive, fumarole }]
 *
 * Per ogni giacimento di metallo visibile si cerca quello di minerali visibile più vicino: la zona è a metà
 * fra i due. Punteggio (più basso è meglio): distanza fra metallo e minerali, più metà della distanza dal
 * radioattivo più vicino e metà di quella dalla fumarola più vicina (al massimo MAX_EXTRA caselle ciascuna;
 * un tipo che non è visibile da nessuna parte non conta). Si tengono le ZONE_COUNT migliori con i cerchi
 * esterni (raggio ZONE_RADIUS) che non si sovrappongono; con edifici già costruiti si scartano le zone entro
 * COLONY_DISTANCE caselle da un edificio (zona già colonizzata).
 */
const ZONE_COUNT = 4;
const ZONE_RADIUS = 12;
const MAX_EXTRA = 30;
const COLONY_DISTANCE = 10;
const EDGE = 3;			// caselle dal bordo della mappa in cui le zone non valgono

let _distance = function(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)); };

let _nearest = function(point, list)
{
	let best = null, bestDistance = Infinity;
	list.forEach(function(p)
	{
		let d = _distance(point, p);
		if(d < bestDistance) { best = p; bestDistance = d; }
	});
	return { position: best, distance: bestDistance };
};

let landingZones = function(map)
{
	let byType = { Metal: [], Mineral: [], Radioactive: [], Fumarole: [] };
	visibleDeposits(map).forEach(function(r)
	{
		if(byType[r.getResourceType()] !== undefined) { byType[r.getResourceType()].push(r.getPosition()); }
	});
	let buildings = map.getStructure().filter(function(el) { return el.getType() == StructureTypes.Building; }).map(function(el) { return el.getPosition(); });

	let candidates = [];
	byType.Metal.forEach(function(metal)
	{
		let mineral = _nearest(metal, byType.Mineral);
		if(mineral.position === null)
		{
			return;
		}
		let center = { x: Math.round((metal.x + mineral.position.x) / 2), y: Math.round((metal.y + mineral.position.y) / 2) };
		// sul bordo il Modulo d'Atterraggio non si può piazzare
		let size = map.getSize();
		if(center.x < EDGE || center.y < EDGE || center.x >= size.x - EDGE || center.y >= size.y - EDGE)
		{
			return;
		}
		if(buildings.some(function(b) { return _distance(b, center) <= COLONY_DISTANCE; }))
		{
			return;
		}
		let zone = { x: center.x, y: center.y, distance: mineral.distance, metal: metal, mineral: mineral.position, radioactive: null, fumarole: null, score: mineral.distance };
		[["Radioactive", "radioactive"], ["Fumarole", "fumarole"]].forEach(function(pair)
		{
			if(byType[pair[0]].length > 0)
			{
				let near = _nearest(center, byType[pair[0]]);
				zone.score += Math.min(near.distance, MAX_EXTRA) / 2;
				if(near.distance <= MAX_EXTRA) { zone[pair[1]] = near.position; }
			}
		});
		candidates.push(zone);
	});
	candidates.sort(function(a, b) { return a.score - b.score; });

	let zones = [];
	candidates.forEach(function(zone)
	{
		if(zones.length < ZONE_COUNT && zones.every(function(z) { return _distance(z, zone) > ZONE_RADIUS * 2; }))
		{
			zone.rank = zones.length + 1;
			zones.push(zone);
		}
	});
	return zones;
};

export { landingZones, ZONE_RADIUS as LANDING_ZONE_RADIUS };
