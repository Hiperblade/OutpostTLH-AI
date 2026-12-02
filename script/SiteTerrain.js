"use strict";

/**
 * Terreno di un sito: la morfologia iniziale della superficie, casella per casella.
 *
 * La mappa del terreno è un'immagine size.y x size.x (300x150) letta con la stessa corrispondenza
 * della minimappa: la casella (x, y) è il pixel (y, size.x - x). Si disegna con terrain-editor.html.
 * Ogni canale ha 4 valori (0, 85, 170, 255; si legge il più vicino):
 *   rosso   morfologia: 0 pianeggiante, 85 accidentato, 170 impervio, 255 inaccessibile
 *   verde   giacimenti: 85 Metallo, 170 Minerali (cristalli), 255 Radioattivo; 0 nessuno
 *   blu     siti: 85 Rovine, 170 Nidi alieni, 255 Fumarole; 0 nessuno
 * Morfologia restituita (detriti): 1 sgombro, 2 accidentato, 4 impervio, 8 inaccessibile.
 */
function SiteTerrainConstructor()
{
	const CLEAR = 1, ROUGH = 2, IMPERVIOUS = 4, INACCESSIBLE = 8;
	const COLORS = {};
	COLORS[CLEAR] = [0, 160, 0];
	COLORS[ROUGH] = [150, 150, 0];
	COLORS[IMPERVIOUS] = [140, 0, 0];
	COLORS[INACCESSIBLE] = [0, 0, 0];

	let _pixelOf = function(size, x, y)
	{
		return { px: y, py: Math.min(size.x - 1, size.x - x) };
	};

	let _matrix = function(size, fn)
	{
		let ret = [];
		for(let x = 0; x < size.x; x++)
		{
			ret[x] = [];
			for(let y = 0; y < size.y; y++)
			{
				ret[x][y] = fn(x, y);
			}
		}
		return ret;
	};

	const MORPHOLOGY = [CLEAR, ROUGH, IMPERVIOUS, INACCESSIBLE];
	const GREEN = [null, "Metal", "Mineral", "Radioactive"];
	const BLUE = [null, "Ruins", "AlienNest", "Fumarole"];

	/** livello 0..3 di un canale (0, 85, 170, 255: il più vicino) */
	let _level = function(value)
	{
		return Math.min(3, Math.round(value / 85));
	};

	/** pixel RGBA dell'immagine alla dimensione della mappa */
	let _pixels = function(image, size)
	{
		let canvas = document.createElement("canvas");
		canvas.width = size.y;
		canvas.height = size.x;
		let ctx = canvas.getContext("2d");
		// senza interpolazione: i valori dei canali restano quelli disegnati
		ctx.imageSmoothingEnabled = false;
		ctx.drawImage(image, 0, 0, size.y, size.x);
		return ctx.getImageData(0, 0, size.y, size.x).data;
	};

	let _fromImage = function(image, size)
	{
		let data = _pixels(image, size);
		return _matrix(size, function(x, y)
		{
			let p = _pixelOf(size, x, y);
			return MORPHOLOGY[_level(data[(p.py * size.y + p.px) * 4])];
		});
	};

	/**
	 * giacimenti (verde) e siti (blu) disegnati nella mappa del terreno:
	 * { resources: [{ type, x, y }] | null, sites: [{ type, x, y }] | null }
	 * null quando il canale è vuoto (nessun pixel diverso da 0): il gioco li distribuisce a caso
	 */
	let _features = function(image, size)
	{
		let data = _pixels(image, size);
		let resources = [], sites = [];
		for(let x = 0; x < size.x; x++)
		{
			for(let y = 0; y < size.y; y++)
			{
				let p = _pixelOf(size, x, y);
				// caselle diverse possono leggere lo stesso pixel (bordo della mappa): si contano una volta
				if(x > 0 && _pixelOf(size, x - 1, y).py == p.py) { continue; }
				let i = (p.py * size.y + p.px) * 4;
				let g = _level(data[i + 1]), b = _level(data[i + 2]);
				if(g > 0) { resources.push({ type: GREEN[g], x: x, y: y }); }
				if(b > 0) { sites.push({ type: BLUE[b], x: x, y: y }); }
			}
		}
		return { resources: resources.length ? resources : null, sites: sites.length ? sites : null };
	};

	/** generatore pseudo-casuale riproducibile */
	let _random = function(seed)
	{
		let a = seed | 0;
		return function()
		{
			a = a + 0x6D2B79F5 | 0;
			let t = Math.imul(a ^ a >>> 15, 1 | a);
			t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
			return ((t ^ t >>> 14) >>> 0) / 4294967296;
		};
	};

	/** rumore a valori interpolati: zone continue invece di caselle sparse */
	let _noise = function(random, size, cell)
	{
		let gx = Math.ceil(size.x / cell) + 2, gy = Math.ceil(size.y / cell) + 2;
		let grid = [];
		for(let i = 0; i < gx * gy; i++) { grid.push(random()); }
		let smooth = function(t) { return t * t * (3 - 2 * t); };
		return function(x, y)
		{
			let fx = x / cell, fy = y / cell;
			let ix = Math.floor(fx), iy = Math.floor(fy);
			let tx = smooth(fx - ix), ty = smooth(fy - iy);
			let v = function(i, j) { return grid[i * gy + j]; };
			let top = v(ix, iy) * (1 - ty) + v(ix, iy + 1) * ty;
			let bottom = v(ix + 1, iy) * (1 - ty) + v(ix + 1, iy + 1) * ty;
			return top * (1 - tx) + bottom * tx;
		};
	};

	let _fromSeed = function(seed, size)
	{
		let random = _random(seed);
		let large = _noise(random, size, 18);
		let small = _noise(random, size, 5);
		let values = _matrix(size, function(x, y) { return 0.7 * large(x, y) + 0.3 * small(x, y); });

		// soglie per quantili: 35% sgombro, 30% accidentato, 25% impervio, 10% inaccessibile
		let sorted = [];
		values.forEach(function(row) { row.forEach(function(v) { sorted.push(v); }); });
		sorted.sort(function(a, b) { return a - b; });
		let q = function(p) { return sorted[Math.floor(p * (sorted.length - 1))]; };
		let t1 = q(0.35), t2 = q(0.65), t3 = q(0.90);
		return _matrix(size, function(x, y)
		{
			let v = values[x][y];
			return (v < t1) ? CLEAR : (v < t2) ? ROUGH : (v < t3) ? IMPERVIOUS : INACCESSIBLE;
		});
	};

	/** disegna la morfologia con i colori della mappa del terreno (per minimappa e anteprime) */
	let _render = function(morphology, size)
	{
		let canvas = document.createElement("canvas");
		canvas.width = size.y;
		canvas.height = size.x;
		let ctx = canvas.getContext("2d");
		let image = ctx.createImageData(size.y, size.x);
		for(let x = 0; x < size.x; x++)
		{
			for(let y = 0; y < size.y; y++)
			{
				let p = _pixelOf(size, x, y);
				let i = (p.py * size.y + p.px) * 4;
				let c = COLORS[morphology[x][y]];
				image.data[i] = c[0];
				image.data[i + 1] = c[1];
				image.data[i + 2] = c[2];
				image.data[i + 3] = 255;
			}
		}
		ctx.putImageData(image, 0, 0);
		return canvas;
	};

	this.fromImage = _fromImage;
	this.features = _features;
	this.fromSeed = _fromSeed;
	this.render = _render;
}

// singleton
let SiteTerrain = new SiteTerrainConstructor();

export { SiteTerrain };
