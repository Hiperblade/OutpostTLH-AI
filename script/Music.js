"use strict";

/**
 * Musica di sottofondo: i brani elencati in music/index.json, in ordine casuale (gli MP3 non sono versionati:
 * quelli mancanti si saltano, e senza brani la musica non c'è). Durante un pericolo suona invece, in continuo, il
 * brano "danger" dell'elenco; poi il sottofondo riprende da dove era. Senza quel brano il sottofondo continua.
 *
 *   Music.start()           legge l'elenco e comincia (o riprende dal brano e dal punto di prima, se la pagina
 *                           è stata ricaricata e il server permette di spostarsi nel brano)
 *   Music.getState()        { available, title, paused, volume, danger } (volume da 0 a 1; danger: suona il
 *                           brano del pericolo)
 *   Music.toggle(), Music.next(), Music.setVolume(volume)     durante il pericolo next non fa nulla
 *   Music.setDanger(on)     comincia o finisce un pericolo (anche prima che l'elenco sia caricato)
 *   Music.onChange(fn)      avvisa quando cambia qualcosa di getState
 *
 * Volume e pausa restano nel browser; brano e punto solo finché la scheda resta aperta. La musica si ferma
 * quando la pagina non è visibile. Se il browser blocca l'avvio, parte al primo clic o tasto.
 */
const BASE_PATH = "music/";
const OPTIONS_KEY = "outposttlh-music";
const POSITION_KEY = "outposttlh-music-position";
const DEFAULT_VOLUME = 0.4;
const FADE_TIME = 2000;			// millisecondi per arrivare al volume scelto o al silenzio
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
	/** -> { tracks: [{ file, title }], danger: { file, title } } */
	loadList: function()
	{
		return fetch(BASE_PATH + "index.json", { cache: "no-store" })
			.then(function(response) { return response.ok ? response.json() : {}; });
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
	let dangerTrack = null;	// brano del pericolo, se c'è
	let dangerWanted = false;
	let order = [];			// file nell'ordine di ascolto
	let index = 0;
	// due canali, così il sottofondo conserva il suo punto: elemento audio, se suona, dissolvenza da 0 a 1
	let background = { audio: null, playing: false, fade: 0, timer: null };
	let danger = { audio: null, playing: false, fade: 0, timer: null };
	let loaded = null;		// file caricato nel sottofondo
	let resumeAt = 0;		// punto da cui riprendere, appena si conosce la durata
	let savedAt = 0;
	let options = { volume: DEFAULT_VOLUME, paused: false };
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
			let time = (background.audio !== null && loaded === order[index] && resumeAt == 0) ? background.audio.currentTime || 0 : resumeAt;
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

	let _wanted = function() { return started && !options.paused && !env.isHidden(); };
	let _isDanger = function() { return dangerWanted && dangerTrack !== null; };

	let _applyVolume = function(channel)
	{
		if(channel.audio !== null)
		{
			channel.audio.volume = Math.min(1, Math.max(0, options.volume * channel.fade));
		}
	};

	let _stopFade = function(channel)
	{
		if(channel.timer !== null)
		{
			clearInterval(channel.timer);
			channel.timer = null;
		}
	};

	/** porta gradualmente il canale a target (0 o 1), dal volume che ha adesso */
	let _fadeTo = function(channel, target, onDone)
	{
		_stopFade(channel);
		_applyVolume(channel);
		channel.timer = setInterval(function()
		{
			let step = FADE_STEP / FADE_TIME;
			channel.fade = (target > channel.fade) ? Math.min(target, channel.fade + step) : Math.max(target, channel.fade - step);
			_applyVolume(channel);
			if(channel.fade == target)
			{
				_stopFade(channel);
				if(onDone) { onDone(); }
			}
		}, FADE_STEP);
	};

	/** ferma subito il canale; il brano del pericolo, finito il pericolo, la prossima volta riparte dall'inizio */
	let _halt = function(channel)
	{
		_stopFade(channel);
		channel.playing = false;
		channel.fade = 0;
		if(channel.audio !== null)
		{
			channel.audio.pause();
			if(channel === danger && !_isDanger())
			{
				channel.audio.currentTime = 0;
			}
		}
	};

	let _fadeOut = function(channel)
	{
		if(channel.playing)
		{
			_fadeTo(channel, 0, function() { _halt(channel); });
		}
		else
		{
			_halt(channel);
		}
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

	let _createBackground = function()
	{
		let audio = env.createAudio();
		background.audio = audio;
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
			_halt(background);
			_advance();
			if(_wanted() && !_isDanger())
			{
				gapTimer = setTimeout(function() { gapTimer = null; _play(); }, GAP_TIME);
			}
		});
		audio.addEventListener("error", function()
		{
			if(loaded !== null)
			{
				_halt(background);
				_drop(loaded);
			}
		});
	};

	let _createDanger = function()
	{
		danger.audio = env.createAudio();
		danger.audio.preload = "none";
		danger.audio.loop = true;
		danger.audio.addEventListener("error", function()
		{
			// non si può suonare: torna il sottofondo
			if(dangerTrack !== null)
			{
				dangerTrack = null;
				_halt(danger);
				_changed();
				_play();
			}
		});
		danger.audio.src = BASE_PATH + encodeURIComponent(dangerTrack.file);
	};

	/** avvia il canale, o ne annulla lo spegnimento se suona ancora */
	let _playChannel = function(channel)
	{
		if(channel.playing)
		{
			_fadeTo(channel, 1);
			return;
		}
		channel.playing = true;
		channel.fade = 0;
		_fadeTo(channel, 1);
		let result = channel.audio.play();
		if(result && result.catch)
		{
			result.catch(function(error)
			{
				// avvio bloccato: si riprova al primo clic o tasto (gli altri errori arrivano con l'evento "error")
				if(error && error.name == "NotAllowedError")
				{
					_halt(channel);
					if(!waitingGesture)
					{
						waitingGesture = true;
						env.onGesture(function()
						{
							waitingGesture = false;
							_play();
						});
					}
				}
			});
		}
	};

	/** fa suonare ciò che serve adesso: il brano del pericolo oppure il sottofondo */
	let _play = function()
	{
		_stopGap();
		if(!_wanted())
		{
			return;
		}
		if(_isDanger())
		{
			if(danger.audio === null)
			{
				_createDanger();
			}
			_playChannel(danger);
			return;
		}
		if(tracks.length == 0)
		{
			return;
		}
		if(background.audio === null)
		{
			_createBackground();
		}
		if(loaded !== order[index])
		{
			loaded = order[index];
			background.audio.src = BASE_PATH + encodeURIComponent(loaded);
		}
		_playChannel(background);
	};

	let _stop = function()
	{
		_stopGap();
		_halt(background);
		_halt(danger);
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
		return env.loadList().then(function(data)
		{
			let first = (data.danger && data.danger.file) ? data.danger : null;
			// il brano del pericolo non fa parte del sottofondo, nemmeno se è anche nell'elenco
			let list = (data.tracks || []).filter(function(track, i, all)
			{
				return track && track.file && (first === null || track.file !== first.file) &&
					all.findIndex(function(other) { return other && other.file === track.file; }) == i;
			});
			return Promise.all([first].concat(list).map(function(track)
			{
				return track === null ? false : env.exists(BASE_PATH + encodeURIComponent(track.file));
			})).then(function(found)
			{
				return { danger: found[0] ? first : null, tracks: list.filter(function(track, i) { return found[i + 1]; }) };
			});
		}).catch(function() { return { danger: null, tracks: [] }; }).then(function(data)
		{
			let named = function(track) { return { file: track.file, title: track.title || track.file }; };
			tracks = data.tracks.map(named);
			dangerTrack = (data.danger !== null) ? named(data.danger) : null;
			if(tracks.length > 0)
			{
				_restore();
			}
			if(tracks.length > 0 || dangerTrack !== null)
			{
				env.onVisibility(function() { if(env.isHidden()) { _stop(); } else { _play(); } });
				env.onLeave(_savePosition);
			}
			_changed();
			_play();
		});
	};

	this.getState = function()
	{
		let track = _isDanger() ? dangerTrack : tracks.find(function(entry) { return entry.file === order[index]; });
		return { available: track !== undefined, title: track ? track.title : "", paused: options.paused, volume: options.volume, danger: _isDanger() };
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
		if(tracks.length == 0 || _isDanger())
		{
			return;
		}
		_stopGap();
		_halt(background);
		_advance();
		_play();
	};

	this.setDanger = function(on)
	{
		if(dangerWanted === !!on)
		{
			return;
		}
		dangerWanted = !!on;
		if(dangerTrack === null)
		{
			return;
		}
		_fadeOut(dangerWanted ? background : danger);
		_savePosition();
		_changed();
		_play();
	};

	this.setVolume = function(volume)
	{
		options.volume = Math.min(1, Math.max(0, Number(volume) || 0));
		_saveOptions();
		_applyVolume(background);
		_applyVolume(danger);
		_changed();
	};

	this.onChange = function(listener) { listeners.push(listener); };
}

// singleton
let Music = new MusicConstructor(_browser);

export { Music, MusicConstructor, shuffled };
