// Small progressive enhancements. The site works without JavaScript except the Turnstile check.
(() => {
	const $ = (sel, root = document) => root.querySelector(sel);
	const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

	// The human check's auto-submit (onHumanCheck) is defined inline on that page,
	// so it exists before Turnstile's async script renders the widget.

	document.addEventListener("DOMContentLoaded", () => {
		// Mobile menu
		const menuBtn = $("[data-menu-toggle]");
		const menu = $("[data-mobile-menu]");
		if (menuBtn && menu) {
			menuBtn.addEventListener("click", () => {
				const open = menu.hidden;
				menuBtn.setAttribute("aria-expanded", String(open));
				menu.hidden = !open;
			});
		}

		// Dropdowns (account menu, currency picker): one open at a time
		const closeDropdown = (d) => {
			d.classList.remove("is-open");
			$("[data-dropdown-toggle]", d)?.setAttribute("aria-expanded", "false");
		};
		$$("[data-dropdown]").forEach((dd) => {
			const toggle = $("[data-dropdown-toggle]", dd);
			toggle?.addEventListener("click", (e) => {
				e.stopPropagation();
				const open = !dd.classList.contains("is-open");
				$$("[data-dropdown].is-open").forEach((d) => d !== dd && closeDropdown(d));
				dd.classList.toggle("is-open", open);
				toggle.setAttribute("aria-expanded", String(open));
				if (!open) return;
				const filter = $("[data-cur-filter]", dd);
				if (filter) {
					filter.value = "";
					filter.dispatchEvent(new Event("input"));
					if (window.matchMedia("(pointer: fine)").matches) filter.focus({ preventScroll: true });
				}
				// Show the current currency without scrolling the page
				const list = $(".cur-list", dd);
				const current = $(".cur-item.is-current", dd);
				if (list && current) list.scrollTop = current.offsetTop - list.offsetTop - 60;
			});
			// Clicks inside the menu (like the search box) keep it open; links still go
			$(".dropdown-menu", dd)?.addEventListener("click", (e) => {
				if (!e.target.closest("a, button")) e.stopPropagation();
			});
		});

		// Discount codes on the pricing page: Apply shows what the code takes off (checkout checks it again)
		$$("[data-code-box]").forEach((box) => {
			const input = $("[data-code-input]", box);
			const msg = $("[data-code-msg]", box);
			const planId = box.dataset.plan;
			const terms = $$(`input[name="term_${planId}"]`);
			const termOf = () => terms.find((r) => r.checked)?.value || terms[0]?.value || "";
			const show = (text, ok) => {
				msg.hidden = false;
				msg.textContent = text;
				msg.classList.toggle("is-ok", ok);
				msg.classList.toggle("is-err", !ok);
			};
			const apply = async () => {
				const code = input.value.trim();
				if (!code) {
					msg.hidden = true;
					return;
				}
				show("Checking the code…", true);
				try {
					const q = new URLSearchParams({ code, plan: planId, term: termOf() });
					const res = await fetch(`/api/discount?${q}`, { headers: { Accept: "application/json" } });
					const d = await res.json();
					if (d.ok) {
						input.value = d.code;
						show(`${d.code}: ${d.label}. You pay ${d.price} instead of ${d.was}.`, true);
					} else {
						show(d.error || "That code didn't work.", false);
					}
				} catch {
					show("Couldn't check the code right now. It's checked again when you pay.", false);
				}
			};
			$("[data-code-apply]", box)?.addEventListener("click", apply);
			input.addEventListener("keydown", (e) => {
				if (e.key !== "Enter") return;
				e.preventDefault();
				apply();
			});
			// The price depends on the length, so check again when it changes
			terms.forEach((r) => r.addEventListener("change", () => input.value.trim() && apply()));
		});

		// Currency search: filters as you type, Enter picks the first match
		$$("[data-cur-filter]").forEach((input) => {
			const menu = input.closest(".cur-menu");
			const items = $$(".cur-item", menu);
			const none = $(".cur-none", menu);
			input.addEventListener("input", () => {
				const q = input.value.trim().toLowerCase();
				let shown = 0;
				for (const it of items) {
					const hit = !q || it.dataset.cur.includes(q);
					it.hidden = !hit;
					if (hit) shown++;
				}
				if (none) none.hidden = shown > 0;
			});
			input.addEventListener("keydown", (e) => {
				if (e.key === "Enter") {
					e.preventDefault();
					items.find((it) => !it.hidden)?.click();
				} else if (e.key === "ArrowDown") {
					e.preventDefault();
					items.find((it) => !it.hidden)?.focus();
				}
			});
			// Up and down move through the list; up from the top goes back to the search box
			menu.addEventListener("keydown", (e) => {
				if (e.target === input || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
				const shown = items.filter((it) => !it.hidden);
				const at = shown.indexOf(e.target);
				if (at < 0) return;
				e.preventDefault();
				const next = shown[at + (e.key === "ArrowDown" ? 1 : -1)];
				(next ?? (e.key === "ArrowUp" ? input : shown[at])).focus();
			});
		});
		document.addEventListener("click", () => $$("[data-dropdown].is-open").forEach(closeDropdown));
		document.addEventListener("keydown", (e) => {
			if (e.key === "Escape") $$("[data-dropdown].is-open").forEach(closeDropdown);
		});

		// Menu preview tabs
		$$("[data-tabs]").forEach((root) => {
			$$("[data-tab]", root).forEach((tab) =>
				tab.addEventListener("click", () => {
					$$("[data-tab]", root).forEach((t) => t.classList.toggle("is-active", t === tab));
					$$("[data-panel]", root).forEach((p) => {
						p.hidden = p.dataset.panel !== tab.dataset.tab;
					});
				}),
			);
		});

		// YouTube: thumbnail first, player on click
		$$("[data-yt]").forEach((btn) => {
			const img = $("img", btn);
			img?.addEventListener("error", () => {
				if (img.dataset.fallback && img.src !== img.dataset.fallback) img.src = img.dataset.fallback;
			});
			img?.addEventListener("load", () => {
				// maxresdefault returns a tiny grey placeholder when it doesn't exist
				if (img.naturalWidth && img.naturalWidth < 200 && img.dataset.fallback && img.src !== img.dataset.fallback) img.src = img.dataset.fallback;
			});
			btn.addEventListener("click", () => {
				const id = btn.dataset.yt;
				if (!/^[\w-]{11}$/.test(id)) return;
				const frame = document.createElement("iframe");
				frame.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
				frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
				frame.allowFullscreen = true;
				frame.title = btn.getAttribute("aria-label") || "Video";
				btn.replaceChildren(frame);
				btn.style.cursor = "default";
			});
		});

		// Copy buttons
		$$("[data-copy]").forEach((btn) =>
			btn.addEventListener("click", async () => {
				try {
					await navigator.clipboard.writeText(btn.dataset.copy);
					btn.classList.add("is-copied");
					btn.setAttribute("aria-label", "Copied");
					setTimeout(() => btn.classList.remove("is-copied"), 1500);
				} catch {}
			}),
		);

		// Ask before destructive admin actions
		$$("form[data-confirm]").forEach((form) =>
			form.addEventListener("submit", (e) => {
				if (!window.confirm(form.dataset.confirm)) e.preventDefault();
			}),
		);

		// Keep the Discord counts fresh
		const card = $("[data-discord]");
		if (card) {
			const refresh = async () => {
				try {
					const res = await fetch("/api/discord", { headers: { Accept: "application/json" } });
					if (!res.ok) return;
					const d = await res.json();
					if (!d) return;
					// The counts show in the band and under the headline
					$$("[data-online]").forEach((el) => (el.textContent = Number(d.online).toLocaleString("en-US")));
					$$("[data-members]").forEach((el) => (el.textContent = Number(d.members).toLocaleString("en-US")));
				} catch {}
			};
			setInterval(refresh, 180000);
		}

		// Selects that apply as soon as you pick (the currency picker)
		$$("select[data-autosubmit]").forEach((sel) => sel.addEventListener("change", () => sel.form?.submit()));

		// Ticket page: wait for the bot, then show the result (the page renders each state itself)
		const ticketWait = document.querySelector("[data-ticket-wait]");
		if (ticketWait) {
			const started = Date.now();
			const check = async () => {
				try {
					const res = await fetch(ticketWait.dataset.ticketWait, { cache: "no-store", credentials: "same-origin" });
					const data = await res.json();
					if (data.status && data.status !== "pending") return location.reload();
				} catch {}
				if (Date.now() - started < 120000) setTimeout(check, 1500);
				else location.reload();
			};
			setTimeout(check, 1200);
		}

		menuPreview();
		voidParallax();
		termPills();
	});

	// ------------------------------------------------------------ the white pill in the length switch sits exactly under the picked length
	// (CSS alone assumes equal widths, and "3 Months -28%" is wider than "1 Month")
	function termPills() {
		const rows = $$(".terms");
		if (!rows.length) return;
		const place = (row, animate) => {
			const pill = $(".terms-pill", row);
			const span = $("input:checked", row)?.nextElementSibling;
			if (!pill || !span) return;
			if (!animate) pill.style.transition = "none";
			pill.style.width = `${span.offsetWidth}px`;
			// the span sits inside its label, which is what the row measures from
			pill.style.translate = `${span.parentElement.offsetLeft + span.offsetLeft - pill.offsetLeft}px 0`;
			if (!animate) {
				void pill.offsetWidth;
				pill.style.transition = "";
			}
		};
		for (const row of rows) {
			place(row, false);
			row.addEventListener("change", () => place(row, true));
		}
		let timer = 0;
		window.addEventListener("resize", () => {
			clearTimeout(timer);
			timer = setTimeout(() => rows.forEach((r) => place(r, false)), 100);
		});
	}

	// ------------------------------------------------------------ the menu preview
	// The menu preview: pages, tabs, switches, sliders, keybinds, dropdowns and configs all work. Nothing is saved.
	function menuPreview() {
		const menus = $$("[data-vm]");
		if (!menus.length) return;
		const MODES = ["Hold", "Toggle", "Always"];
		const MOUSE = ["Mouse 1", "Mouse 3", "Mouse 2", "Mouse 4", "Mouse 5"];
		const KEYS = {
			Space: "Space", Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\",
			Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", CapsLock: "Caps", Tab: "Tab", Enter: "Enter",
			Backspace: "Backspace", Insert: "Insert", Delete: "Delete", Home: "Home", End: "End", PageUp: "Page Up",
			PageDown: "Page Down", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
			ShiftLeft: "L Shift", ShiftRight: "R Shift", ControlLeft: "L Ctrl", ControlRight: "R Ctrl",
			AltLeft: "L Alt", AltRight: "R Alt", MetaLeft: "Win", MetaRight: "Win",
		};
		const keyName = (e) => {
			const c = e.code || "";
			if (KEYS[c]) return KEYS[c];
			if (/^Key[A-Z]$/.test(c)) return c.slice(3);
			if (/^Digit\d$/.test(c)) return c.slice(5);
			if (/^Numpad/.test(c)) return "Num " + c.slice(6);
			if (/^F\d{1,2}$/.test(c)) return c;
			return e.key && e.key.length === 1 ? e.key.toUpperCase() : e.key || "?";
		};

		// Binding a key: the next key or mouse button pressed becomes the key; Esc keeps the old one
		let listening = null;
		let leftover = 0; // until when the binding press's own click still has to be ignored
		const finish = (name) => {
			if (!listening) return;
			listening.btn.textContent = name ?? listening.old;
			listening.btn.classList.remove("is-listening");
			listening = null;
		};
		document.addEventListener(
			"keydown",
			(e) => {
				if (!listening) return;
				e.preventDefault();
				e.stopPropagation();
				finish(e.code === "Escape" ? null : keyName(e));
			},
			true,
		);
		document.addEventListener(
			"mousedown",
			(e) => {
				if (!listening) return;
				e.preventDefault();
				e.stopPropagation();
				leftover = performance.now() + 1000;
				finish(MOUSE[e.button] ?? `Mouse ${e.button + 1}`);
			},
			true,
		);
		// The press that set the key shouldn't also click what was under it, open the right-click menu,
		// or go back/forward (mouse 4 and 5). Only that one press is ignored.
		const swallow = (e) => {
			if (performance.now() > leftover) return;
			e.preventDefault();
			e.stopPropagation();
			if (e.type === "click" || e.type === "auxclick") leftover = 0;
		};
		for (const type of ["mouseup", "contextmenu", "click", "auxclick"]) document.addEventListener(type, swallow, true);

		const closeSelects = (root = document) =>
			$$(".vm-select.is-open", root).forEach((sel) => {
				sel.classList.remove("is-open");
				$(".vm-select-btn", sel)?.setAttribute("aria-expanded", "false");
			});
		document.addEventListener("click", (e) => {
			if (!e.target.closest?.(".vm-select")) closeSelects();
		});
		document.addEventListener("keydown", (e) => {
			if (e.key === "Escape") closeSelects();
		});

		for (const vm of menus) {
			const pages = $$("[data-vm-page-panel]", vm);
			const navs = $$("[data-vm-page]", vm);
			for (const btn of navs) {
				btn.addEventListener("click", () => {
					navs.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
					pages.forEach((p) => (p.hidden = p.dataset.vmPagePanel !== btn.dataset.vmPage));
					closeSelects(vm);
				});
			}
			for (const page of pages) {
				const tabs = $$("[data-vm-tab]", page);
				const panes = $$("[data-vm-tab-panel]", page);
				const body = $(".vm-body", page);
				for (const tab of tabs) {
					tab.addEventListener("click", () => {
						tabs.forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
						panes.forEach((p) => (p.hidden = p.dataset.vmTabPanel !== tab.dataset.vmTab));
						if (body) body.scrollTop = 0;
						closeSelects(vm);
					});
				}
			}
			for (const range of $$('input[type="range"]', vm)) {
				const wrap = range.closest(".vm-slider");
				const out = $("output", wrap);
				const unit = range.dataset.vmUnit || "";
				range.addEventListener("input", () => {
					const min = Number(range.min);
					const p = (Number(range.value) - min) / (Number(range.max) - min);
					wrap.style.setProperty("--p", p.toFixed(4));
					out.textContent = range.value + unit;
				});
			}
			vm.addEventListener("click", (e) => {
				const t = e.target.closest("button");
				if (!t || !vm.contains(t)) return;
				if (t.matches(".vm-switch")) {
					t.setAttribute("aria-checked", String(t.getAttribute("aria-checked") !== "true"));
				} else if (t.matches("[data-vm-mode]")) {
					t.textContent = MODES[(MODES.indexOf(t.textContent.trim()) + 1) % MODES.length];
				} else if (t.matches("[data-vm-key]")) {
					finish(null);
					listening = { btn: t, old: t.textContent };
					t.textContent = "Press a key";
					t.classList.add("is-listening");
				} else if (t.matches(".vm-select-btn")) {
					const sel = t.parentElement;
					const open = !sel.classList.contains("is-open");
					closeSelects();
					sel.classList.toggle("is-open", open);
					t.setAttribute("aria-expanded", String(open));
					if (open) $('[aria-selected="true"]', sel)?.focus({ preventScroll: true });
					e.stopPropagation();
				} else if (t.matches('[role="option"]')) {
					const sel = t.closest(".vm-select");
					$$('[role="option"]', sel).forEach((o) => o.setAttribute("aria-selected", String(o === t)));
					$(".vm-select-btn span", sel).textContent = t.textContent;
					closeSelects();
					$(".vm-select-btn", sel)?.focus({ preventScroll: true });
				} else if (t.matches("[data-vm-load]")) {
					$$("[data-vm-load]", vm).forEach((b) => {
						const on = b === t;
						b.classList.toggle("is-loaded", on);
						b.textContent = on ? "Loaded" : "Load";
					});
				}
			});
		}
	}
	// ------------------------------------------------------------ the stars lean away from the mouse a little
	// Only sets two numbers on the starfield (CSS turns them into a shift), eased over a few frames and only
	// while the mouse moves, so it costs next to nothing.
	function voidParallax() {
		const bg = document.querySelector(".void-bg");
		if (!bg || !window.matchMedia("(pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		let x = 0;
		let y = 0;
		let tx = 0;
		let ty = 0;
		let raf = 0;
		const step = () => {
			x += (tx - x) * 0.08;
			y += (ty - y) * 0.08;
			bg.style.setProperty("--px", x.toFixed(4));
			bg.style.setProperty("--py", y.toFixed(4));
			raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.0005 ? requestAnimationFrame(step) : 0;
		};
		window.addEventListener(
			"pointermove",
			(e) => {
				tx = e.clientX / window.innerWidth - 0.5;
				ty = e.clientY / window.innerHeight - 0.5;
				if (!raf) raf = requestAnimationFrame(step);
			},
			{ passive: true },
		);
	}
})();
