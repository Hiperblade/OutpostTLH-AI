"use strict";

/**
 * Musica di sottofondo: i brani elencati in music/index.json, in ordine casuale (gli MP3 non sono versionati:
 * quelli mancanti si saltano, e senza brani la musica non c'è).
 *
 *   Music.start()           legge l'elenco e comincia (o riprende dal brano e dal punto di prima, se la pagina
 *                           è stata ricaricata e il server permette di spostarsi nel brano)
 *   Music.getState()        { available, title, paused, volume } (volume da 0 a 1)
 *   Music.toggle(), Music.next(), Music.setVolume(volume)
 *   Music.onChange(fn)      avvisa quando cambia qualcosa di getState
 *
 * Volume e pausa restano nel browser; brano e punto solo finché la scheda resta aperta. La musica si ferma
 * quando la pagina non è visibile. Se il browser blocca l'avvio, parte al primo clic o tasto.
 */
const BASE_PATH = "music/";
const OPTIONS_KEY = "outposttlh-music";
const POSITION_KEY = "outposttlh-music-position";
const DEFAULT_VOLUME = 0.4;
const FADE_TIME = 2000;			// millisecondi per arrivare al volume scelto
const FADE_STEP = 50;
const GAP_TIME = 3000;			// silenzio tra un brano e l'altro
const SAVE_STEP = 5;			// secondi di musica tra un salvataggio del punto e l'altro

/** elenco mescolato; se si può, non comincia con "last" (il brano appena suonato) */
let shuffled = function(list, last)
{
	let result = list.slice();
	for(let i = result.length - 1; i > 0; i--)
	{
		let j = Math.floor(Math.random() * (i + 1));
		[result[i], result[j]] = [result[j], result[i]];
	}
	if(result.length > 1 && result[0] === last)
	{
		result.push(result.shift());
	}
	return result;
};

/** accesso vero al browser; i test ne usano uno finto */
let _browser = {
	createAudio: function() { return new Audio(); },
	options: function() { return window.localStorage; },
	position: function() { return window.sessionStorage; },
	loadList: function()
	{
		return fetch(BASE_PATH + "index.json", { cache: "no-store" })
			.then(function(response) { return response.ok ? response.json() : { tracks: [] }; })
			.then(function(index) { return index.tracks || []; });
	},
	/** il file c'è? (senza scaricarlo); se il server non sa dirlo si prova a suonarlo, e un errore lo toglie */
	exists: function(url)
	{
		return fetch(url, { method: "HEAD" }).then(function(response) { return response.status != 404; }).catch(function() { return true; });
	},
	isHidden: function() { return document.hidden; },
	onVisibility: function(callback) { document.addEventListener("visibilitychange", callback); },
	onLeave: function(callback) { window.addEventListener("pagehide", callback); },
	/** al primo clic o tasto, una volta sola */
	onGesture: function(callback)
	{
		let events = ["pointerdown", "keydown"];
		let once = function()
		{
			events.forEach(function(name) { document.removeEventListener(name, once, true); });
			callback();
		};
		events.forEach(function(name) { document.addEventListener(name, once, true); });
	}
};

function MusicConstructor(env)
{
	let tracks = [];		// brani disponibili: { file, title }
	let order = [];			// file nell'ordine di ascolto
	let index = 0;
	let audio = null;
	let loaded = null;		// file caricato in audio
	let resumeAt = 0;		// punto da cui riprendere, appena si conosce la durata
	let savedAt = 0;
	let options = { volume: DEFAULT_VOLUME, paused: false };
	let fade = 0;			// da 0 a 1
	let fadeTimer = null;
	let gapTimer = null;
	let waitingGesture = false;
	let started = false;
	let listeners = [];

	let _changed = function() { listeners.forEach(function(listener) { listener(); }); };

	//-----------------------------------------
	// scelte del giocatore e punto di ascolto

	let _read = function(storage, key)
	{
		try { return JSON.parse(storage().getItem(key)) || {}; } catch(e) { return {}; }
	};

	let _write = function(storage, key, value)
	{
		try { storage().setItem(key, JSON.stringify(value)); } catch(e) { /* archivio non disponibile */ }
	};

	let _saveOptions = function() { _write(env.options, OPTIONS_KEY, options); };

	let _savePosition = function()
	{
		if(order.length > 0)
		{
			// un brano non ancora avviato conserva il punto da cui doveva riprendere
			let time = (audio !== null && loaded === order[index] && resumeAt == 0) ? audio.currentTime || 0 : resumeAt;
			savedAt = time;
			_write(env.position, POSITION_KEY, { order: order, index: index, time: time });
		}
	};

	/** ordine e punto di prima, senza i brani che non ci sono più e con quelli nuovi in fondo */
	let _restore = function()
	{
		let files = tracks.map(function(track) { return track.file; });
		let saved = _read(env.position, POSITION_KEY);
		let old = Array.isArray(saved.order) ? saved.order : [];
		let current = old[saved.index];
		if(files.indexOf(current) < 0)
		{
			order = shuffled(files);
			index = 0;
			resumeAt = 0;
			return;
		}
		order = old.filter(function(file, i) { return files.indexOf(file) >= 0 && old.indexOf(file) == i; });
		order = order.concat(shuffled(files.filter(function(file) { return order.indexOf(file) < 0; })));
		index = order.indexOf(current);
		resumeAt = (saved.time > 0) ? saved.time : 0;
	};

	//-----------------------------------------
	// riproduzione

	let _wanted = function() { return started && tracks.length > 0 && !options.paused && !env.isHidden(); };

	let _applyVolume = function() { if(audio !== null) { audio.volume = Math.min(1, Math.max(0, options.volume * fade)); } };

	let _stopFade = function()
	{
		if(fadeTimer !== null)
		{
			clearInterval(fadeTimer);
			fadeTimer = null;
		}
	};

	let _fadeIn = function()
	{
		_stopFade();
		fade = 0;
		_applyVolume();
		fadeTimer = setInterval(function()
		{
			fade = Math.min(1, fade + FADE_STEP / FADE_TIME);
			_applyVolume();
			if(fade >= 1)
			{
				_stopFade();
			}
		}, FADE_STEP);
	};

	let _stopGap = function()
	{
		if(gapTimer !== null)
		{
			clearTimeout(gapTimer);
			gapTimer = null;
		}
	};

	/** passa al brano successivo; finiti tutti, si mescolano di nuovo */
	let _advance = function()
	{
		let last = order[index];
		index++;
		if(index >= order.length)
		{
			order = shuffled(tracks.map(function(track) { return track.file; }), last);
			index = 0;
		}
		resumeAt = 0;
		loaded = null;
		_savePosition();
		_changed();
	};

	/** il brano non si può suonare: si toglie e si passa al successivo */
	let _drop = function(file)
	{
		tracks = tracks.filter(function(track) { return track.file !== file; });
		let position = order.indexOf(file);
		order = order.filter(function(other) { return other !== file; });
		if(position >= 0 && position < index)
		{
			index--;
		}
		loaded = null;
		resumeAt = 0;
		if(tracks.length > 0 && index >= order.length)
		{
			order = shuffled(tracks.map(function(track) { return track.file; }));
			index = 0;
		}
		_changed();
		_play();
	};

	let _createAudio = function()
	{
		audio = env.createAudio();
		audio.preload = "none";
		audio.addEventListener("loadedmetadata", function()
		{
			// alcuni server (come quello locale) non permettono di spostarsi nel brano: riparte dall'inizio
			let target = resumeAt;
			resumeAt = 0;
			let seekable = audio.seekable;
			if(target > 0 && target < audio.duration - 1 && seekable && seekable.length > 0 && seekable.end(seekable.length - 1) >= target)
			{
				audio.currentTime = target;
			}
		});
		audio.addEventListener("timeupdate", function()
		{
			if(Math.abs(audio.currentTime - savedAt) >= SAVE_STEP)
			{
				_savePosition();
			}
		});
		audio.addEventListener("ended", function()
		{
			_advance();
			_stopFade();
			if(_wanted())
			{
				gapTimer = setTimeout(function() { gapTimer = null; _play(); }, GAP_TIME);
			}
		});
		audio.addEventListener("error", function()
		{
			if(loaded !== null)
			{
				_drop(loaded);
			}
		});
	};

	let _play = function()
	{
		_stopGap();
		if(!_wanted())
		{
			return;
		}
		if(audio === null)
		{
			_createAudio();
		}
		if(loaded !== order[index])
		{
			loaded = order[index];
			audio.src = BASE_PATH + encodeURIComponent(loaded);
		}
		_fadeIn();
		let result = audio.play();
		if(result && result.catch)
		{
			result.catch(function(error)
			{
				// avvio bloccato: si riprova al primo clic o tasto (gli altri errori arrivano con l'evento "error")
				if(error && error.name == "NotAllowedError" && !waitingGesture)
				{
					waitingGesture = true;
					_stopFade();
					env.onGesture(function()
					{
						waitingGesture = false;
						_play();
					});
				}
			});
		}
	};

	let _stop = function()
	{
		_stopGap();
		_stopFade();
		if(audio !== null)
		{
			audio.pause();
		}
		_savePosition();
	};

	//-----------------------------------------

	this.start = function()
	{
		if(started)
		{
			return Promise.resolve();
		}
		started = true;
		let saved = _read(env.options, OPTIONS_KEY);
		options.paused = saved.paused === true;
		options.volume = (typeof saved.volume == "number" && saved.volume >= 0 && saved.volume <= 1) ? saved.volume : DEFAULT_VOLUME;
		return env.loadList().then(function(list)
		{
			list = list.filter(function(track, i)
			{
				return track && track.file && list.findIndex(function(other) { return other && other.file === track.file; }) == i;
			});
			return Promise.all(list.map(function(track) { return env.exists(BASE_PATH + encodeURIComponent(track.file)); }))
				.then(function(found) { return list.filter(function(track, i) { return found[i]; }); });
		}).catch(function() { return []; }).then(function(list)
		{
			tracks = list.map(function(track) { return { file: track.file, title: track.title || track.file }; });
			if(tracks.length > 0)
			{
				_restore();
				env.onVisibility(function() { if(env.isHidden()) { _stop(); } else { _play(); } });
				env.onLeave(_savePosition);
			}
			_changed();
			_play();
		});
	};

	this.getState = function()
	{
		let track = tracks.find(function(entry) { return entry.file === order[index]; });
		return { available: track !== undefined, title: track ? track.title : "", paused: options.paused, volume: options.volume };
	};

	this.toggle = function()
	{
		options.paused = !options.paused;
		_saveOptions();
		if(options.paused) { _stop(); } else { _play(); }
		_changed();
	};

	/** con la musica in pausa cambia solo il brano da cui riprendere */
	this.next = function()
	{
		if(tracks.length == 0)
		{
			return;
		}
		_stopGap();
		if(audio !== null)
		{
			audio.pause();
		}
		_advance();
		_play();
	};

	this.setVolume = function(volume)
	{
		options.volume = Math.min(1, Math.max(0, Number(volume) || 0));
		_saveOptions();
		_applyVolume();
		_changed();
	};

	this.onChange = function(listener) { listeners.push(listener); };
}

// singleton
let Music = new MusicConstructor(_browser);

export { Music, MusicConstructor, shuffled };
