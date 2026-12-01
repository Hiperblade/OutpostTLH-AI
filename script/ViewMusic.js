"use strict";

import { TextRepository } from "./TextRepository.js";

/**
 * Comandi della musica: i pulsanti con la nota (elementi con classe musicButton, barrata in pausa, nascosti
 * se non ci sono brani) e il tasto P aprono un piccolo pannello con titolo, Pausa/Riprendi, Brano successivo
 * e volume. Esc o un clic fuori lo chiudono.
 *
 * @param {object} music               vedi Music.js
 * @param {function(): boolean} isBusy una finestra usa la tastiera: P e Esc non sono per la musica
 */
function MusicView(music, isBusy)
{
	let panel = $('<div id="musicPanel" class="musicPanel"></div>').hide().appendTo(document.body);
	let title = $('<div class="musicTitle"></div>').appendTo(panel);
	let row = $('<div class="musicRow"></div>').appendTo(panel);
	let toggle = $('<span class="creationButton musicAction"></span>').appendTo(row).on("click", function() { music.toggle(); });
	let next = $('<span class="creationButton musicAction"></span>').text(TextRepository.get("Music_next")).appendTo(row).on("click", function() { music.next(); });
	let volumeRow = $('<label class="musicRow"></label>').text(TextRepository.get("Music_volume") + " ").appendTo(panel);
	let volume = $('<input type="range" min="0" max="100" step="1">').appendTo(volumeRow)
		.on("input change", function() { music.setVolume(Number(this.value) / 100); })
		// senza il focus i tasti tornano a comandare il gioco
		.on("change", function() { this.blur(); });

	let _refresh = function()
	{
		let state = music.getState();
		$(".musicButton").toggle(state.available).toggleClass("musicOff", state.paused);
		if(!state.available)
		{
			panel.hide();
		}
		title.text("♪ " + state.title);
		// durante un pericolo il brano non si cambia
		next.toggleClass("buttonDisable", state.danger);
		toggle.text(TextRepository.get(state.paused ? "Music_resume" : "Music_pause"));
		volume.val(Math.round(state.volume * 100));
	};

	/** accanto al pulsante, dentro la finestra del browser */
	let _place = function(button)
	{
		let rect = button.getBoundingClientRect();
		let width = panel.outerWidth(), height = panel.outerHeight();
		let top = (rect.top > height + 12) ? rect.top - height - 6 : rect.bottom + 6;
		panel.css({
			left: Math.max(4, Math.min(rect.right - width, window.innerWidth - width - 4)) + "px",
			top: Math.max(4, Math.min(top, window.innerHeight - height - 4)) + "px"
		});
	};

	let _toggle = function(button)
	{
		if(panel.is(":visible"))
		{
			panel.hide();
			return;
		}
		if(button && music.getState().available)
		{
			panel.show();
			_place(button);
		}
	};

	$(".musicButton").attr("title", TextRepository.get("Music_hint")).on("click", function() { _toggle(this); });
	document.addEventListener("pointerdown", function(event)
	{
		if(panel.is(":visible") && $(event.target).closest(".musicPanel, .musicButton").length == 0)
		{
			panel.hide();
		}
	}, true);
	document.addEventListener("keydown", function(event)
	{
		let target = event.target || {};
		let typing = target.tagName == "TEXTAREA" || target.tagName == "SELECT" || (target.tagName == "INPUT" && target.type != "range" && target.type != "checkbox");
		if(typing || event.ctrlKey || event.altKey || event.metaKey || event.repeat || isBusy())
		{
			return;
		}
		if(event.key == "p" || event.key == "P")
		{
			_toggle($(".musicButton:visible")[0]);
		}
		else if(event.key == "Escape")
		{
			panel.hide();
		}
	});
	music.onChange(_refresh);
	_refresh();

	this.refresh = _refresh;
}

export { MusicView };
