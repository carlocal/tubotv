/*
 * Tubotì Genitori - pagina per il telefono: canali, serie, video, regole, cronologia, collegamento TV.
 * Ogni modifica viene salvata subito; la TV la vede entro un minuto.
 */
(function () {
  "use strict";

  const R = window.TuboRules;
  const I = window.TuboI18n;
  const T = (key, vars) => I.t(key, vars);
  const SAVE_DELAY_MS = 600;
  const PREVIEW_VIDEOS = 50;
  const WIDE = window.matchMedia("(min-width: 1000px)"); // PC: menu a sinistra e anteprima della TV a destra
  const AVATARS = ["🦊", "🐼", "🦁", "🐸", "🐵", "🦄", "🐯", "🐨", "🐙", "🦖", "🐰", "🐧"];

  const $ = (id) => document.getElementById(id);

  /** Crea un elemento. I testi passano sempre da textContent (niente HTML da YouTube). */
  function h(tag, props, ...children) {
    const e = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (v === undefined || v === null || v === false) return;
      if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (k === "class") e.className = v;
      else if (k in e && k !== "list") e[k] = v;
      else e.setAttribute(k, v);
    });
    children.flat().forEach((c) => {
      if (c === null || c === undefined || c === false) return;
      e.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    });
    return e;
  }

  /**
   * Le serie di un canale con quelle già abilitate in cima (nei canali enormi si perderebbero).
   * Le abilitate che YouTube non ha restituito (oltre le prime 500) si aggiungono dai dati salvati.
   */
  function seriesApprovedFirst(lists, approved) {
    const on = new Set(approved.map((s) => s.id));
    const seen = new Set(lists.map((pl) => pl.id));
    const missing = approved.filter((s) => !seen.has(s.id)).map((s) => ({ id: s.id, title: s.title, thumb: s.thumb, count: null }));
    return missing.concat(lists.filter((pl) => on.has(pl.id)), lists.filter((pl) => !on.has(pl.id)));
  }

  /** Il nome che si vede sulla TV: quello scelto dal genitore, o quello di YouTube. */
  function shownName(x) {
    return x.label || x.title;
  }

  /** Quante serie del canale compaiono in home da sole, sulla TV. */
  function homeCount(c) {
    return (c.series || []).filter((s) => s.home).length;
  }

  function toggle(checked, onChange) {
    return h("label", { class: "switch" },
      h("input", { type: "checkbox", checked, onchange: (ev) => onChange(ev.target.checked) }),
      h("span"));
  }

  class ParentApp {
    /**
     * @param {object} deps { store, storage, fetch }
     */
    constructor(deps) {
      this.store = deps.store;
      this.yt = null; // si crea con la chiave della famiglia
      this.fetch = deps.fetch;
      this.storage = deps.storage;
      this.pendingSave = false;
      this.family = null;
      this.profileId = null;
      this.tab = "channels";
      this.openChannelId = null;
      this.searchResults = null;
      this.saveTimer = null;
      // Link condiviso da un'altra famiglia: lo teniamo da parte finché si è entrati (accesso e chiave).
      let imp = window.TuboShare.fromHash(location.hash);
      try {
        if (imp) sessionStorage.setItem("tubo-import", imp); else imp = sessionStorage.getItem("tubo-import");
      } catch (e) { /* senza sessionStorage va bene lo stesso */ }
      if (window.TuboShare.fromHash(location.hash)) history.replaceState(null, "", location.pathname + location.search);
      this.pendingImport = imp || null;
      const onWide = () => { if (this.family && this.yt) this.renderSide(); };
      if (WIDE.addEventListener) WIDE.addEventListener("change", onWide); else WIDE.addListener(onWide);
    }

    // --- Accesso --- //
    /** Al primo avvio: scelta della lingua, poi si prosegue. */
    chooseLanguage() {
      const list = $("lang-list");
      list.innerHTML = "";
      I.LANGS.forEach((l) => list.appendChild(h("button", {
        class: "btn" + (l.code === I.lang() ? " primary" : ""),
        onclick: () => { I.setLang(l.code); I.apply(); $("v-lang").classList.remove("active"); this.start(); }
      }, l.name)));
      $("v-lang").classList.add("active");
    }

    showView(id) {
      ["v-lang", "v-login", "v-setup", "v-main"].forEach((v) => $(v).classList.toggle("active", v === id));
    }

    async start() {
      if (!I.chosen()) return this.chooseLanguage();
      I.apply();
      document.title = T("p.title");
      $("demo-badge").style.display = this.store.isDemo ? "" : "none";
      if (!this.store.getUser()) return this.showLogin();
      try {
        if (this.pendingSave && this.family) {
          // Rientro dopo la scadenza dell'accesso: salvo le modifiche rimaste in sospeso.
          await this.store.saveFamily(this.family);
          this.pendingSave = false;
          this.toast(T("p.saved"));
        } else {
          this.family = await this.store.loadFamily();
        }
      } catch (e) {
        if (e.status === 401 || e.status === 403) return this.showLogin(e.status === 403 ? e.message : "");
        throw e;
      }
      // La chiave YouTube della famiglia è obbligatoria: senza, si resta nella preparazione.
      if (!this.family.config.youtubeApiKey) return this.showSetup();
      this.useKey(this.family.config.youtubeApiKey);
      const saved = this.storage.getItem("titubo-parent-profile");
      this.profileId = this.family.config.profiles.some((p) => p.id === saved) ? saved : this.family.config.profiles[0].id;
      this.showView("v-main");
      this.render();
      if (this.pendingImport) this.showImport();
    }

    // --- Condividere i contenuti di un bambino (link) --- //
    async share() {
      const p = this.profile();
      let url;
      try {
        url = await window.TuboShare.link(p, location.href);
      } catch (e) {
        return this.toast(e.message, true);
      }
      const text = T("p.shareText", { name: p.name });
      // Sul telefono si apre il menu "Condividi" (WhatsApp, mail…); altrimenti si copia il link.
      if (navigator.share) {
        try { await navigator.share({ title: T("app.name"), text: text, url: url }); return; }
        catch (e) { if (e && e.name === "AbortError") return; }
      }
      try {
        await navigator.clipboard.writeText(url);
        this.toast(T("p.shareCopied"));
      } catch (e) {
        prompt(T("p.shareCopy"), url);
      }
    }

    /** Chi apre un link condiviso vede cosa contiene e lo aggiunge come nuovo bambino. */
    async showImport() {
      const code = this.pendingImport;
      this.pendingImport = null;
      try { sessionStorage.removeItem("tubo-import"); } catch (e) { /* nulla */ }
      let data;
      try {
        data = await window.TuboShare.decode(code);
      } catch (e) {
        return this.toast(T("p.importBad", { msg: e.message }), true);
      }
      const series = data.channels.reduce((n, c) => n + c.series.length, 0);
      const name = h("input", { value: data.name || T("p.defaultChild") });
      const list = h("div", { class: "list" }, data.channels.map((c) => h("div", { class: "item" },
        h("img", { class: "avatar", src: c.thumb, alt: "" }),
        h("div", { class: "grow" }, h("div", { class: "title" }, shownName(c)),
          h("div", { class: "muted small" }, c.series.map(shownName).join(" · ") || T("p.channelStats", { s: 0, v: c.videos.length }))))));
      const box = h("div", { class: "import-box" },
        h("h2", {}, T("p.importTitle")),
        h("p", {}, T("p.importInfo", { c: data.channels.length, s: series })),
        h("label", { class: "field" }, T("p.importName"), name),
        list,
        h("p", { class: "muted small" }, T("p.importNote")),
        h("div", { class: "row-between" },
          h("button", { class: "btn", onclick: () => { box.remove(); } }, T("p.cancel")),
          h("button", { class: "btn primary", onclick: () => { box.remove(); this.importProfile(data, name.value.trim()); } }, T("p.importAdd"))));
      const main = $("main");
      main.insertBefore(box, main.firstChild);
      main.scrollTop = 0;
      window.scrollTo(0, 0);
    }

    importProfile(data, name) {
      const used = this.family.config.profiles.map((x) => x.avatar);
      const avatar = AVATARS.find((a) => used.indexOf(a) < 0) || AVATARS[0];
      const p = window.TuboStore.newProfile(name || data.name || T("p.defaultChild"), avatar);
      p.channels = data.channels;
      p.blocked = data.blocked;
      if (typeof data.shortsMaxSeconds === "number") p.shortsMaxSeconds = data.shortsMaxSeconds;
      if (typeof data.endCutSec === "number") p.endCutSec = data.endCutSec;
      this.family.config.profiles.push(p);
      this.profileId = p.id;
      this.storage.setItem("titubo-parent-profile", p.id);
      this.tab = "channels";
      this.openChannelId = null;
      this.save(T("p.imported", { name: p.name }));
      this.render();
    }

    useKey(key) {
      this.yt = window.TuboYouTube.create(key, this.fetch);
    }

    showLogin(message) {
      this.showView("v-login");
      $("login-error").textContent = message || "";
    }

    async login() {
      $("login-error").textContent = "";
      try {
        await this.store.signIn();
        await this.start();
      } catch (e) {
        $("login-error").textContent = e.message;
      }
    }

    // --- Primo avvio: chiave YouTube (tappa 4) --- //
    showSetup(message) {
      this.showView("v-setup");
      this.setupMsg(message || "");
      document.querySelectorAll("#setup-steps li").forEach((li) => { li.className = ""; });
      $("btn-setup-auto").disabled = false;
    }

    setupMsg(text, isError, extra) {
      const box = $("setup-msg");
      box.innerHTML = "";
      if (text) box.appendChild(h("p", { class: isError ? "error" : "muted" }, text));
      if (extra) box.appendChild(extra);
    }

    /** Tasto 2: l'app crea progetto, API e chiave nell'account Google del genitore. */
    async setupAuto() {
      const btn = $("btn-setup-auto");
      btn.disabled = true;
      this.setupMsg("");
      let token = null;
      try {
        token = await this.store.cloudToken();
        let result;
        if (this.store.isDemo) {
          result = { key: "demo" };
          [1, 2, 3, 4].forEach((n) => this.markStep(n));
        } else {
          result = await new window.TuboKeySetup.KeySetup(token, this.fetch).run((n) => this.markStep(n));
        }
        this.markStep(5);
        await this.saveKey(result.key);
        this.toast(T("setup.done"));
        await this.start();
      } catch (e) {
        btn.disabled = false;
        this.setupError(e);
      }
      // Il token Google Cloud non viene salvato da nessuna parte e scade da solo entro un'ora.
      // Non lo "restituiamo" a Google: per Google vorrebbe dire togliere a Tubotì tutto l'accesso,
      // anche quello della TV, che andrebbe ricollegata.
      token = null;
    }

    markStep(n) {
      document.querySelectorAll("#setup-steps li").forEach((li, i) => {
        li.className = i + 1 < n ? "done" : i + 1 === n ? "doing" : "";
      });
    }

    setupError(e) {
      if (e.reason === "tos") {
        return this.setupMsg(T("setup.tos"), true, h("p", {},
          h("a", { href: "https://console.cloud.google.com/", target: "_blank", rel: "noopener" }, T("setup.tosLink"))));
      }
      if (e.reason === "api-disabled") return this.setupMsg(T("setup.apiDisabled", { msg: e.message }), true);
      if (e.reason === "project-quota") return this.setupMsg(T("setup.projectQuota"), true);
      this.setupMsg(T("setup.failed", { msg: e.message }), true);
    }

    async saveKey(key) {
      this.family.config.youtubeApiKey = key;
      await this.store.saveFamily(this.family);
    }

    /** Strada manuale: il genitore incolla la chiave creata da sé. */
    async setupManual() {
      const key = $("setup-key").value.trim();
      if (!key) return this.setupMsg(T("setup.keyEmpty"), true);
      this.setupMsg(T("setup.checking"));
      try {
        if (!this.store.isDemo) await window.TuboKeySetup.verifyKey(key, this.fetch);
        await this.saveKey(key);
        $("setup-key").value = "";
        await this.start();
      } catch (e) {
        this.setupMsg(T("setup.badKey", { msg: e.message }), true);
      }
    }

    // --- Dati --- //
    profile() {
      return this.family.config.profiles.find((p) => p.id === this.profileId);
    }

    channel(id) {
      return this.profile().channels.find((c) => c.id === id);
    }

    save(message) {
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(async () => {
        try {
          await this.store.saveFamily(this.family);
          this.toast(message || T("p.saved"));
          this.renderSide();
        } catch (e) {
          // Token scaduto (dura un'ora): si riaccede e il salvataggio riparte da solo.
          if (e.status === 401) { this.pendingSave = true; return this.showLogin(T("s.sessionExpired")); }
          this.toast(T("p.notSaved", { msg: e.message }), true);
        }
      }, SAVE_DELAY_MS);
    }

    toast(text, isError) {
      const t = $("toast");
      t.textContent = text;
      t.className = "toast visible" + (isError ? " error" : "");
      clearTimeout(t._timer);
      t._timer = setTimeout(() => { t.className = "toast"; }, isError ? 6000 : 2500);
    }

    isBlocked(id) {
      return this.profile().blocked.some((b) => b.id === id);
    }

    setBlocked(video, blocked) {
      const p = this.profile();
      p.blocked = p.blocked.filter((b) => b.id !== video.id);
      if (blocked) p.blocked.push({ id: video.id, title: video.title, thumb: video.thumb });
      this.save(T(blocked ? "p.hidden" : "p.visible"));
    }

    // --- Disegno --- //
    render() {
      this.renderProfilesBar();
      document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === this.tab));
      const main = $("main");
      main.innerHTML = "";
      main.scrollTop = 0;
      if (this.tab === "channels") main.appendChild(this.openChannelId ? this.viewChannel() : this.viewChannels());
      if (this.tab === "profile") main.appendChild(this.viewProfile());
      if (this.tab === "history") main.appendChild(this.viewHistory());
      if (this.tab === "tv") main.appendChild(this.viewTv());
      if (this.tab === "preview") main.appendChild(this.viewPreview());
      this.renderSide();
    }

    renderProfilesBar() {
      const bar = $("profiles-bar");
      bar.innerHTML = "";
      this.family.config.profiles.forEach((p) => {
        bar.appendChild(h("button", {
          class: "pchip" + (p.id === this.profileId ? " active" : ""),
          onclick: () => {
            this.profileId = p.id;
            this.storage.setItem("tubo-parent-profile", p.id);
            this.openChannelId = null;
            this.render();
          }
        }, p.avatar + " " + p.name));
      });
      bar.appendChild(h("button", { class: "pchip add", onclick: () => this.addProfile() }, T("p.addChild")));
    }

    addProfile() {
      const name = prompt(T("p.childName"));
      if (!name || !name.trim()) return;
      const avatar = AVATARS[this.family.config.profiles.length % AVATARS.length];
      const p = window.TuboStore.newProfile(name.trim(), avatar);
      this.family.config.profiles.push(p);
      this.profileId = p.id;
      this.tab = "channels";
      this.openChannelId = null;
      this.save(T("p.profileCreated"));
      this.render();
    }

    // --- Canali --- //
    viewChannels() {
      const p = this.profile();
      const series = this.searchKind === "series"; // si cercano canali (di base) o singole serie
      const input = h("input", { type: "search", placeholder: T(series ? "p.searchPhSeries" : "p.searchPh"), value: this.lastQuery || "" });
      const results = h("div", { class: "list" });
      const form = h("form", {
        class: "search", onsubmit: async (ev) => {
          ev.preventDefault();
          this.lastQuery = input.value.trim();
          if (!this.lastQuery) return;
          results.innerHTML = "";
          results.appendChild(h("p", { class: "muted" }, T("p.searching")));
          try {
            this.searchResults = series ? await this.yt.findPlaylists(this.lastQuery) : await this.yt.findChannels(this.lastQuery);
          } catch (e) {
            this.searchResults = [];
            this.toast(e.message, true);
          }
          this.fillSearchResults(results);
        }
      }, input, h("button", { class: "btn primary", type: "submit" }, T("p.search")));
      if (this.searchResults) this.fillSearchResults(results);
      const kindBtn = (kind, label) => h("button", {
        class: "seg" + ((this.searchKind || "channel") === kind ? " active" : ""),
        onclick: () => { this.searchKind = kind; this.searchResults = null; this.lastQuery = ""; this.render(); }
      }, label);
      const kinds = h("div", { class: "segmented" }, kindBtn("channel", T("p.findChannels")), kindBtn("series", T("p.findSeries")));

      const approved = h("div", { class: "list" });
      if (!p.channels.length) approved.appendChild(h("p", { class: "muted" }, T("p.noChannels")));
      p.channels.forEach((c) => {
        approved.appendChild(h("button", { class: "item", onclick: () => { this.openChannelId = c.id; this.render(); } },
          h("img", { class: "avatar", src: c.thumb, alt: "" }),
          h("div", { class: "grow" }, h("div", { class: "title" }, shownName(c)),
            h("div", { class: "muted" }, (c.series.some((s) => s.all) ? T("p.allVideosShort") + " · " : "") +
              T("p.channelStats", { s: c.series.filter((s) => !s.all).length, v: c.videos.length }) +
              (homeCount(c) ? " · " + T("p.inHomeCount", { n: homeCount(c) }) : ""))),
          h("span", { class: "chev" }, "›")));
      });

      return h("div", {},
        h("div", { class: "row-between" }, h("h2", {}, T("p.channelsOf", { name: p.name })),
          p.channels.length ? h("button", { class: "btn small", onclick: () => this.share() }, T("p.share")) : null),
        p.channels.length ? this.insideSearch(p) : null,
        approved,
        h("h3", {}, T("p.addChannel")),
        kinds,
        h("p", { class: "muted small" }, T(series ? "p.searchTipSeries" : "p.searchTip")),
        form, results);
    }

    /**
     * "Cerca nei canali": tra canali, serie e video che il bambino vede sulla TV (stesso catalogo
     * dell'app TV e dell'anteprima). Ogni video si può nascondere da qui.
     */
    insideSearch(p) {
      const input = h("input", { type: "search", placeholder: T("p.searchInsidePh"), value: this.insideQuery || "" });
      const results = h("div", { class: "inside-results" });
      let timer = null, seq = 0;
      const run = async () => {
        const q = input.value.trim();
        this.insideQuery = q;
        const my = ++seq;
        results.innerHTML = "";
        if (!q) return;
        // Canali e serie per nome (quello scelto dal genitore o quello di YouTube)
        const named = [];
        p.channels.forEach((c) => {
          named.push({ title: shownName(c), channelTitle: c.title, open: c });
          c.series.filter((s) => !s.all).forEach((s) => named.push({ title: shownName(s), channelTitle: shownName(c) + " " + s.title, open: c, series: true }));
        });
        const chans = R.searchVideos(named, q);
        if (chans.length) {
          results.appendChild(h("h4", {}, T("p.searchInsideChannels")));
          results.appendChild(h("div", { class: "list" }, chans.slice(0, 20).map((x) => h("button", {
            class: "item", onclick: () => { this.openChannelId = x.open.id; this.render(); }
          }, h("img", { class: "avatar", src: x.open.thumb, alt: "" }),
            h("div", { class: "grow" }, h("div", { class: "title" }, (x.series ? "📚 " : "") + x.title),
              x.series ? h("div", { class: "muted small" }, shownName(x.open)) : null),
            h("span", { class: "chev" }, "›")))));
        }
        // Video: dal catalogo (può servire qualche secondo la prima volta)
        const wait = h("p", { class: "muted small" }, T("p.searching"));
        results.appendChild(wait);
        let videos = [];
        try {
          const cat = await this.catalogFor(p);
          videos = R.searchVideos(cat.videos || [], q);
        } catch (e) {
          if (my === seq) wait.replaceWith(h("p", { class: "error" }, e.message));
          return;
        }
        if (my !== seq) return; // nel frattempo è stato scritto altro
        wait.remove();
        if (videos.length) {
          results.appendChild(h("h4", {}, T("p.searchInsideVideos", { n: videos.length })));
          results.appendChild(h("div", { class: "list" }, videos.slice(0, 40).map((v) => this.videoRow(v, "block"))));
        }
        if (!chans.length && !videos.length) results.appendChild(h("p", { class: "muted" }, T("p.searchInsideNone", { name: p.name })));
      };
      input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 350); });
      const form = h("form", { class: "search", onsubmit: (ev) => { ev.preventDefault(); clearTimeout(timer); run(); } },
        input, h("button", { class: "btn primary", type: "submit" }, T("p.search")));
      if (this.insideQuery) setTimeout(run, 0); // dopo un ritorno sulla scheda, ripete la ricerca
      return h("div", { class: "inside-search" },
        h("h3", {}, T("p.searchInside")),
        h("p", { class: "muted small" }, T("p.searchInsideHelp", { name: p.name })),
        form, results);
    }

    /** Catalogo del bambino come lo vede la TV (stesso costruttore dell'anteprima, con la sua cache). */
    async catalogFor(p) {
      if (!this.previewBuilder || this.previewBuilderYt !== this.yt) {
        const C = window.TuboCatalog;
        this.previewBuilder = new C.CatalogBuilder(this.yt, new C.LocalCache(this.storage, "tubo-pc:"), () => Date.now(), 3 * 3600 * 1000);
        this.previewBuilderYt = this.yt;
      }
      return this.previewBuilder.build(p);
    }

    fillSearchResults(box) {
      box.innerHTML = "";
      if (!this.searchResults.length) box.appendChild(h("p", { class: "muted" }, T("p.noneFound")));
      if (this.searchKind === "series") return this.searchResults.forEach((pl) => box.appendChild(this.seriesResult(pl)));
      this.searchResults.forEach((c) => {
        const already = !!this.channel(c.id);
        box.appendChild(h("div", { class: "item" },
          h("img", { class: "avatar", src: c.thumb, alt: "" }),
          h("div", { class: "grow" }, h("div", { class: "title" }, c.title), h("div", { class: "muted" }, c.handle || "")),
          already ? h("span", { class: "muted" }, T("p.added"))
            : h("button", { class: "btn small primary", onclick: () => this.addChannel(c) }, T("p.approve"))));
      });
    }

    async addChannel(c) {
      try {
        const full = await this.yt.getChannel(c.id);
        this.profile().channels.push({ id: full.id, title: full.title, thumb: full.thumb, uploads: full.uploads, series: [], videos: [] });
        this.save(T("p.channelApproved"));
        this.openChannelId = full.id;
        this.render();
      } catch (e) {
        this.toast(e.message, true);
      }
    }

    /** Una serie trovata con la ricerca per serie: Approva, poi "Mostra in home" (acceso di base). */
    seriesResult(pl) {
      const c = this.channel(pl.channelId);
      const approved = c && c.series.find((s) => s.id === pl.id);
      return h("div", { class: "item series-result" },
        h("img", { class: "thumb", src: pl.thumb, alt: "" }),
        h("div", { class: "grow" }, h("div", { class: "title" }, pl.title),
          h("div", { class: "muted small" }, T("p.seriesBy", { ch: pl.channelTitle || "", n: pl.count })),
          approved ? this.homeToggle(c, approved, () => this.render()) : null,
          approved ? this.logoPicker(approved, () => this.render()) : null),
        approved ? h("span", { class: "muted" }, T("p.added"))
          : h("button", { class: "btn small primary", onclick: () => this.addSeries(pl) }, T("p.approve")));
    }

    /** Approva una sola serie: il canale si aggiunge (se manca) solo come contenitore. */
    async addSeries(pl) {
      try {
        let c = this.channel(pl.channelId);
        if (!c) {
          const full = await this.yt.getChannel(pl.channelId);
          c = { id: full.id, title: full.title, thumb: full.thumb, uploads: full.uploads, series: [], videos: [] };
          this.profile().channels.push(c);
        }
        if (!c.series.some((s) => s.id === pl.id)) c.series.push({ id: pl.id, title: pl.title, thumb: pl.thumb, home: true });
        this.save(T("p.seriesApproved", { t: pl.title }));
        this.render();
      } catch (e) {
        this.toast(e.message, true);
      }
    }

    /** Il tastino "Mostra in home": la serie compare in home sulla TV con la sua immagine, invece che dentro il canale. */
    homeToggle(c, s, after) {
      return h("label", { class: "home-toggle" },
        h("input", { type: "checkbox", checked: !!s.home, onchange: (ev) => {
          s.home = ev.target.checked;
          this.save(T(s.home ? "p.homeOn" : "p.homeOff", { t: shownName(s), ch: shownName(c) }));
          if (after) after();
        } }),
        " " + T("p.showInHome"));
    }

    /** Il logo della serie in home: uno dei disegni a tema, oppure la copertina della serie. */
    logoPicker(s, after) {
      const C = window.TuboCatalog;
      const current = C.themeImage(s.theme) || s.thumb;
      const choose = (theme) => {
        if (theme) s.theme = theme; else delete s.theme;
        // Il logo si vede solo nel riquadro della serie in home: sceglierlo vuol dire mostrarla lì.
        const wasHome = !!s.home;
        s.home = true;
        this.save(T(wasHome ? "p.logoChosen" : "p.logoChosenHome", { t: shownName(s), theme: theme ? T("theme." + theme) : T("p.logoCover") }));
        after();
      };
      const option = (theme, img, label) => h("button", {
        class: "logo-opt" + ((s.theme || "") === theme ? " active" : ""), title: label, onclick: () => choose(theme)
      }, h("img", { src: img, alt: "" }), h("span", {}, label));
      return h("details", { class: "logo-pick" },
        h("summary", { class: "btn small" }, h("img", { class: "logo-now", src: current, alt: "" }),
          "🎨 " + T("p.logo") + ": " + (s.theme ? T("theme." + s.theme) : T("p.logoCover")) + " ▾"),
        h("p", { class: "muted small" }, T("p.logoHelp")),
        h("div", { class: "logo-grid" },
          option("", s.thumb, T("p.logoCover")),
          C.SERIES_THEMES.map((t) => option(t, C.themeImage(t), T("theme." + t)))));
    }

    /**
     * "Rinomina": il nome con cui canale o serie compaiono sulla TV. Vuoto = torna il nome di YouTube.
     * @param {object} x canale o serie del profilo (title = nome YouTube, label = nome scelto)
     */
    rename(x, after) {
      const v = prompt(T("p.renamePrompt", { t: x.title }), shownName(x));
      if (v === null) return;
      const name = v.trim();
      if (name && name !== x.title) x.label = name; else delete x.label;
      this.save(T("p.renamed", { t: shownName(x) }));
      if (after) after(); else this.render();
    }

    renameButton(x, after) {
      return h("button", { class: "btn small ghost", onclick: (ev) => { ev.stopPropagation(); this.rename(x, after); } }, T("p.rename"));
    }

    // --- Anteprima della TV --- //
    /**
     * Mostra, in una "TV" disegnata, quello che vede il bambino: stessi riquadri e stesse righe
     * dell'app TV (stesso catalogo, stesse regole: bloccati, Shorts, nomi scelti, serie in home).
     */
    viewPreview() {
      const p = this.profile();
      const screen = h("div", { class: "tvp-screen" }, h("p", { class: "muted tvp-msg" }, T("p.previewLoading")));
      const frame = h("div", { class: "tvp" }, screen, h("div", { class: "tvp-legs" }));
      this.buildPreview(p, screen);
      return h("div", {},
        h("h2", {}, T("p.previewTitle", { name: p.name })),
        h("p", { class: "muted small" }, T("p.previewHelp", { name: p.name })),
        frame);
    }

    /** Sul PC: anteprima fissa a destra, aggiornata dopo ogni modifica salvata. */
    renderSide() {
      const side = $("side");
      if (!side) return;
      side.innerHTML = "";
      if (!WIDE.matches || this.tab === "preview" || !this.yt) return;
      const p = this.profile();
      const screen = h("div", { class: "tvp-screen" }, h("p", { class: "muted tvp-msg" }, T("p.previewLoading")));
      side.append(h("h3", {}, T("p.previewTitle", { name: p.name })),
        h("div", { class: "tvp" }, screen, h("div", { class: "tvp-legs" })),
        h("p", { class: "muted small" }, T("p.sideHelp")));
      this.buildPreview(p, screen, true);
    }

    async buildPreview(p, screen, side) {
      let cat;
      try {
        cat = await this.catalogFor(p);
      } catch (e) {
        screen.innerHTML = "";
        screen.appendChild(h("p", { class: "error tvp-msg" }, e.message));
        return;
      }
      if ((!side && this.tab !== "preview") || this.profile() !== p || !screen.isConnected) return; // schermata cambiata nel frattempo
      this.previewHome(p, cat, screen);
    }

    previewTop(p, title, onBack) {
      return h("div", { class: "tvp-top" },
        onBack ? h("button", { class: "tvp-back", onclick: onBack }, "‹") : h("img", { class: "tvp-logo", src: "../common/logo.svg", alt: "" }),
        h("span", { class: "tvp-brand" }, title),
        h("span", { class: "tvp-spacer" }),
        onBack ? null : h("span", { class: "tvp-chip" }, "🔍"),
        onBack ? null : h("span", { class: "tvp-chip" }, (p.avatar || "🙂") + " " + p.name));
    }

    previewHome(p, cat, screen) {
      const tiles = window.TuboCatalog.homeTiles(cat.channels);
      screen.innerHTML = "";
      screen.appendChild(this.previewTop(p, T("app.name")));
      if (!tiles.length) { screen.appendChild(h("p", { class: "tvp-msg" }, T("tv.empty"))); return; }
      screen.appendChild(h("div", { class: "tvp-row-title" }, T("tv.yourChannels")));
      // Come sulla TV: canali in griglia, dall'alto verso il basso.
      screen.appendChild(h("div", { class: "tvp-grid" }, tiles.map((t) => h("button", {
        class: "tvp-tile" + (t.kind === "series" ? " series" : ""),
        onclick: () => this.previewOpen(p, cat, t, screen)
      }, t.kind === "series" ? h("b", { class: "tvp-kind" }, T("tv.seriesBadge")) : null,
        h("img", { src: t.thumb, alt: "" }), h("span", {}, t.title)))));
    }

    previewOpen(p, cat, t, screen) {
      screen.innerHTML = "";
      screen.appendChild(this.previewTop(p, t.title, () => this.previewHome(p, cat, screen)));
      const body = h("div", { class: "tvp-body" });
      const rowOf = (title, videos) => {
        body.appendChild(h("div", { class: "tvp-row-title" }, title));
        body.appendChild(h("div", { class: "tvp-row" }, videos.map((v) => h("div", { class: "tvp-card" },
          h("img", { src: v.thumb, alt: "" }), h("span", {}, v.title)))));
      };
      t.series.forEach((s) => rowOf(s.title, s.videos));
      if (t.extra.length) rowOf(T("tv.picked"), t.extra);
      screen.appendChild(body);
    }

    viewChannel() {
      const c = this.channel(this.openChannelId);
      if (!c) { this.openChannelId = null; return this.viewChannels(); }
      const seriesBox = h("div", { class: "list" }, h("p", { class: "muted" }, T("p.loadingSeries")));
      const singlesBox = h("div", { class: "list" });
      this.loadSeries(c, seriesBox);
      this.renderApprovedSingles(c, singlesBox);

      return h("div", {},
        h("button", { class: "link back", onclick: () => { this.openChannelId = null; this.render(); } }, T("p.allChannels")),
        h("div", { class: "channel-head" }, h("img", { class: "avatar big", src: c.thumb, alt: "" }),
          h("div", { class: "grow" }, h("h2", {}, shownName(c)),
            c.label ? h("div", { class: "muted small" }, T("p.originalName", { t: c.title })) : null),
          this.renameButton(c)),
        h("h3", {}, T("p.series")),
        h("p", { class: "muted small" }, T("p.seriesHelp")),
        seriesBox,
        h("h3", {}, T("p.singles")),
        h("p", { class: "muted small" }, T("p.singlesHelp")),
        this.allVideosRow(c),
        singlesBox,
        h("button", { class: "btn", onclick: (ev) => this.loadUploads(c, ev.target) }, T("p.pickUploads")),
        h("div", { id: "uploads" }),
        h("button", { class: "btn danger", onclick: () => this.removeChannel(c) }, T("p.removeChannel")));
    }

    async loadSeries(c, box) {
      let lists;
      try {
        lists = await this.yt.listPlaylists(c.id);
      } catch (e) {
        box.innerHTML = "";
        box.appendChild(h("p", { class: "error" }, e.message));
        return;
      }
      box.innerHTML = "";
      lists = seriesApprovedFirst(lists, c.series.filter((s) => !s.all));
      if (!lists.length) box.appendChild(h("p", { class: "muted" }, T("p.noSeries")));
      // "Approva tutte le serie" (o "Spegni tutte", se sono già tutte accese)
      if (lists.length > 1) {
        const allOn = lists.every((pl) => c.series.some((s) => s.id === pl.id));
        box.appendChild(h("button", { class: "btn small all-btn", onclick: () => {
          if (!allOn && lists.length > 20 && !confirm(T("p.allSeriesConfirm", { n: lists.length }))) return;
          const keep = c.series.filter((s) => s.all); // "tutti i video" resta com'è
          c.series = allOn ? keep : keep.concat(lists.map((pl) => {
            const old = c.series.find((s) => s.id === pl.id);
            return old || { id: pl.id, title: pl.title, thumb: pl.thumb, home: false };
          }));
          this.save(T(allOn ? "p.allSeriesOff" : "p.allSeriesOn", { n: lists.length }));
          this.loadSeries(c, box);
        } }, T(allOn ? "p.allSeriesOffBtn" : "p.allSeriesBtn", { n: lists.length })));
      }
      lists.forEach((pl) => {
        const on = c.series.some((s) => s.id === pl.id);
        const episodes = h("div", { class: "episodes" });
        const homeBox = h("div", { class: "home-box" });
        const titleEl = h("div", { class: "title" });
        const paintHome = () => {
          homeBox.innerHTML = "";
          const s = c.series.find((x) => x.id === pl.id);
          titleEl.textContent = s ? shownName(s) : pl.title;
          if (s) homeBox.append(this.homeToggle(c, s, paintHome), this.renameButton(s, paintHome), this.logoPicker(s, paintHome));
        };
        const rowEl = h("div", { class: "item" },
          h("img", { class: "thumb", src: pl.thumb, alt: "" }),
          h("div", { class: "grow" },
            h("button", { class: "plain", onclick: () => this.toggleEpisodes(pl, episodes) },
              titleEl, h("div", { class: "muted" }, pl.count === null ? "" : T("p.seriesCount", { n: pl.count }))),
            homeBox),
          toggle(on, (checked) => {
            const old = c.series.find((s) => s.id === pl.id);
            c.series = c.series.filter((s) => s.id !== pl.id);
            if (checked) {
              const s = { id: pl.id, title: pl.title, thumb: pl.thumb, home: !!(old && old.home) };
              if (old && old.label) s.label = old.label;
              c.series.push(s);
            }
            this.save(T(checked ? "p.seriesOn" : "p.seriesOff", { t: pl.title }));
            paintHome();
          }));
        paintHome();
        box.appendChild(rowEl);
        box.appendChild(episodes);
      });
    }

    async toggleEpisodes(pl, box) {
      if (box.childElementCount) { box.innerHTML = ""; return; }
      box.appendChild(h("p", { class: "muted" }, T("p.loadingEpisodes")));
      try {
        const ids = await this.yt.listPlaylistVideoIds(pl.id, PREVIEW_VIDEOS);
        const videos = await this.yt.getVideos(ids);
        box.innerHTML = "";
        videos.forEach((v) => box.appendChild(this.videoRow(v, "block")));
        if (pl.count > PREVIEW_VIDEOS) box.appendChild(h("p", { class: "muted small" }, T("p.firstN", { n: PREVIEW_VIDEOS })));
      } catch (e) {
        box.innerHTML = "";
        box.appendChild(h("p", { class: "error" }, e.message));
      }
    }

    /** Riga video. mode "block": nascondi/mostra. mode "approve": approva come video singolo. */
    videoRow(v, mode, channel) {
      const p = this.profile();
      const short = R.isShort(v, p.shortsMaxSeconds);
      const tags = [R.formatDuration(v.durationSec)];
      if (short) tags.push(T("p.shortTag"));
      let control;
      if (mode === "block") {
        control = h("button", {
          class: "btn small " + (this.isBlocked(v.id) ? "" : "ghost"),
          onclick: (ev) => {
            const nowBlocked = !this.isBlocked(v.id);
            this.setBlocked(v, nowBlocked);
            ev.target.textContent = T(nowBlocked ? "p.hiddenBtn" : "p.hideBtn");
            ev.target.classList.toggle("ghost", !nowBlocked);
            ev.target.closest(".item").classList.toggle("blocked", nowBlocked);
          }
        }, T(this.isBlocked(v.id) ? "p.hiddenBtn" : "p.hideBtn"));
      } else {
        control = toggle(channel.videos.some((x) => x.id === v.id), (checked) => {
          channel.videos = channel.videos.filter((x) => x.id !== v.id);
          if (checked) channel.videos.push({ id: v.id, title: v.title, thumb: v.thumb });
          this.save(T(checked ? "p.videoApproved" : "p.videoRemoved"));
          this.renderApprovedSingles(channel, document.getElementById("singles-" + channel.id));
        });
      }
      return h("div", { class: "item video" + (this.isBlocked(v.id) ? " blocked" : "") },
        h("img", { class: "thumb", src: v.thumb, alt: "" }),
        h("div", { class: "grow" }, h("div", { class: "title small" }, v.title), h("div", { class: "muted small" }, tags.join(" · "))),
        control);
    }

    /**
     * "Approva tutti i video": tutto il canale, anche i video che arriveranno. Si salva come una serie
     * speciale (la playlist "caricamenti" del canale), così sulla TV arrivano da soli i nuovi video.
     */
    allVideosRow(c) {
      const on = c.series.some((s) => s.all);
      return h("div", { class: "item all-videos" },
        h("div", { class: "grow" }, h("div", { class: "title" }, T("p.allVideos")), h("div", { class: "muted small" }, T("p.allVideosHelp"))),
        toggle(on, async (checked) => {
          c.series = c.series.filter((s) => !s.all);
          if (checked) {
            try {
              const uploads = c.uploads || (await this.yt.getChannel(c.id)).uploads;
              c.uploads = uploads;
              c.series.push({ id: uploads, title: T("p.allVideosRow"), thumb: c.thumb, all: true });
            } catch (e) {
              this.toast(e.message, true);
              return this.render();
            }
          }
          this.save(T(checked ? "p.allVideosOn" : "p.allVideosOff", { t: shownName(c) }));
        }));
    }

    renderApprovedSingles(c, box) {
      if (!box) return;
      box.id = "singles-" + c.id;
      box.innerHTML = "";
      if (!c.videos.length) box.appendChild(h("p", { class: "muted small" }, T("p.noSingles")));
      c.videos.forEach((v) => {
        box.appendChild(h("div", { class: "item video" },
          h("img", { class: "thumb", src: v.thumb, alt: "" }),
          h("div", { class: "grow title small" }, v.title),
          h("button", {
            class: "btn small ghost", onclick: () => {
              c.videos = c.videos.filter((x) => x.id !== v.id);
              this.save(T("p.videoRemoved"));
              this.renderApprovedSingles(c, box);
            }
          }, T("p.removeBtn"))));
      });
    }

    async loadUploads(c, button) {
      const box = $("uploads");
      box.innerHTML = "";
      box.appendChild(h("p", { class: "muted" }, T("p.loadingUploads")));
      try {
        const uploads = c.uploads || (await this.yt.getChannel(c.id)).uploads;
        const videos = await this.yt.getVideos(await this.yt.listPlaylistVideoIds(uploads, PREVIEW_VIDEOS));
        box.innerHTML = "";
        videos.forEach((v) => box.appendChild(this.videoRow(v, "approve", c)));
        button.style.display = "none";
      } catch (e) {
        box.innerHTML = "";
        box.appendChild(h("p", { class: "error" }, e.message));
      }
    }

    removeChannel(c) {
      if (!confirm(T("p.confirmRemoveChannel", { t: c.title, name: this.profile().name }))) return;
      const p = this.profile();
      p.channels = p.channels.filter((x) => x.id !== c.id);
      this.openChannelId = null;
      this.save(T("p.channelRemoved"));
      this.render();
    }

    // --- Regole del profilo --- //
    viewProfile() {
      const p = this.profile();
      p.limits = R.withDefaults(p).limits;
      const L = p.limits;
      const time = (obj, key) => h("input", { type: "time", value: obj[key], onchange: (ev) => { obj[key] = ev.target.value; this.save(); } });
      const blocked = h("div", { class: "list" });
      if (!p.blocked.length) blocked.appendChild(h("p", { class: "muted small" }, T("p.noBlocked")));
      p.blocked.forEach((b) => blocked.appendChild(h("div", { class: "item video" },
        b.thumb ? h("img", { class: "thumb", src: b.thumb, alt: "" }) : null,
        h("div", { class: "grow title small" }, b.title || b.id),
        h("button", { class: "btn small ghost", onclick: () => { this.setBlocked(b, false); this.render(); } }, T("p.showBtn")))));

      return h("div", {},
        h("h2", {}, T("p.rulesOf", { name: p.name })),
        h("div", { class: "card" },
          h("label", { class: "field" }, T("p.name"), h("input", { value: p.name, onchange: (ev) => { p.name = ev.target.value.trim() || p.name; this.save(); this.renderProfilesBar(); } })),
          h("div", { class: "field" }, T("p.picture"),
            h("div", { class: "avatars" }, AVATARS.map((a) => h("button", {
              class: "avatar-pick" + (a === p.avatar ? " active" : ""),
              onclick: () => { p.avatar = a; this.save(); this.render(); }
            }, a))))),
        h("div", { class: "card" },
          h("div", { class: "row-between" }, h("b", {}, T("p.limits")), toggle(L.enabled, (v) => { L.enabled = v; this.save(T(v ? "p.limitsOn" : "p.limitsOff")); })),
          h("label", { class: "field" }, T("p.minutesDay"),
            h("input", { type: "number", min: 0, max: 600, step: 5, value: L.dailyMinutes, onchange: (ev) => { L.dailyMinutes = Math.max(0, Number(ev.target.value) || 0); this.save(); } })),
          h("div", { class: "field" }, T("p.weekdays"), h("div", { class: "times" }, time(L.weekday, "from"), "—", time(L.weekday, "to"))),
          h("div", { class: "field" }, T("p.weekend"), h("div", { class: "times" }, time(L.weekend, "from"), "—", time(L.weekend, "to"))),
          h("p", { class: "muted small" }, T("p.limitsHelp"))),
        h("div", { class: "card" },
          h("b", {}, T("p.shorts")),
          h("label", { class: "field" }, T("p.shortsField"),
            h("input", { type: "number", min: 0, max: 600, value: p.shortsMaxSeconds, onchange: (ev) => { p.shortsMaxSeconds = Math.max(0, Number(ev.target.value) || 0); this.save(); } })),
          h("p", { class: "muted small" }, T("p.shortsHelp"))),
        h("div", { class: "card" },
          h("b", {}, T("p.endCut")),
          h("label", { class: "field" }, T("p.endCutField"),
            h("select", { onchange: (ev) => { p.endCutSec = Number(ev.target.value) || 0; this.save(); } },
              R.END_CUT_CHOICES.map((s) => h("option", { value: s, selected: s === R.withDefaults(p).endCutSec ? "selected" : null },
                s ? T("p.endCutSec", { n: s }) : T("p.endCutOff"))))),
          h("p", { class: "muted small" }, T("p.endCutHelp"))),
        h("h3", {}, T("p.blockedTitle")), blocked,
        this.family.config.profiles.length > 1
          ? h("button", { class: "btn danger", onclick: () => this.deleteProfile() }, T("p.deleteProfile", { name: p.name })) : null);
    }

    deleteProfile() {
      const p = this.profile();
      if (!confirm(T("p.confirmDeleteProfile", { name: p.name }))) return;
      this.family.config.profiles = this.family.config.profiles.filter((x) => x.id !== p.id);
      this.profileId = this.family.config.profiles[0].id;
      this.save(T("p.profileDeleted"));
      this.render();
    }

    // --- Cronologia --- //
    viewHistory() {
      const p = this.profile();
      const box = h("div", {}, h("h2", {}, T("p.historyOf", { name: p.name })), h("p", { class: "muted" }, T("p.loading")));
      this.store.loadActivity(null, p.id).then((act) => {
        box.innerHTML = "";
        box.appendChild(h("h2", {}, T("p.historyOf", { name: p.name })));
        const days = [];
        for (let i = 6; i >= 0; i--) {
          const d = new Date();
          d.setDate(d.getDate() - i);
          days.push({ label: d.toLocaleDateString(I.locale(), { weekday: "short" }), min: Math.round((act.usage[R.dayKey(d)] || 0) / 60) });
        }
        const max = Math.max(30, ...days.map((d) => d.min));
        box.appendChild(h("div", { class: "card" },
          h("b", {}, T("p.today", { n: days[6].min })),
          h("div", { class: "bars" }, days.map((d) => h("div", { class: "bar" },
            h("div", { class: "bar-val" }, String(d.min)),
            h("div", { class: "bar-fill", style: `height:${Math.round(100 * d.min / max)}%` }),
            h("div", { class: "bar-label" }, d.label))))));
        if (!act.history.length) box.appendChild(h("p", { class: "muted" }, T("p.noHistory")));
        act.history.slice(0, 100).forEach((it) => {
          const when = new Date(it.at).toLocaleString(I.locale(), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
          box.appendChild(h("div", { class: "item video" + (this.isBlocked(it.id) ? " blocked" : "") },
            h("img", { class: "thumb", src: it.thumb, alt: "" }),
            h("div", { class: "grow" }, h("div", { class: "title small" }, it.title),
              h("div", { class: "muted small" }, `${when} · ${it.channelTitle || ""} · ${it.sec < 60 ? it.sec + " s" : Math.round(it.sec / 60) + " min"}`)),
            h("button", {
              class: "btn small ghost", onclick: (ev) => {
                const b = !this.isBlocked(it.id);
                this.setBlocked(it, b);
                ev.target.textContent = T(b ? "p.hiddenBtn" : "p.hideBtn");
              }
            }, T(this.isBlocked(it.id) ? "p.hiddenBtn" : "p.hideBtn"))));
        });
      }).catch((e) => {
        box.innerHTML = "";
        box.appendChild(h("p", { class: "error" }, e.message));
      });
      return box;
    }

    // --- Collegamento TV --- //
    viewTv() {
      const user = this.store.getUser();
      const list = h("div", { class: "list" }, h("p", { class: "muted" }, T("p.loading")));
      this.store.listTvs().then((tvs) => {
        list.innerHTML = "";
        if (!tvs.length) list.appendChild(h("p", { class: "muted" }, T("p.noTv")));
        tvs.forEach((tv) => list.appendChild(h("div", { class: "item" },
          h("span", { class: "avatar emoji" }, "📺"),
          h("div", { class: "grow" }, h("div", { class: "title" }, tv.name || "TV"),
            h("div", { class: "muted small" }, T("p.tvSeen", { when: new Date(tv.lastSeen).toLocaleString(I.locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }))),
          h("button", {
            class: "btn small danger", onclick: async () => {
              if (!confirm(T("p.confirmUnpair"))) return;
              await this.store.unpairTv(this.family, tv.id);
              this.toast(T("p.tvUnpaired"));
              this.render();
            }
          }, T("p.unpair")))));
      }).catch((e) => {
        list.innerHTML = "";
        list.appendChild(h("p", { class: "error" }, e.message));
      });
      // In prova non c'è google.com/device: il telefono approva direttamente la TV in attesa.
      const demoApprove = this.store.isDemo && this.store.demoTvWaiting()
        ? h("button", { class: "btn primary", onclick: () => { this.store.demoApproveTv(); this.toast(T("p.tvPaired")); } }, T("p.demoApprove"))
        : null;
      return h("div", {},
        h("h2", {}, T("p.pairTitle")),
        h("ol", { class: "card steps small" },
          h("li", {}, T("p.pairStep1")),
          h("li", {}, T("p.pairStep2a"), h("a", { href: "https://www.google.com/device", target: "_blank", rel: "noopener" }, "google.com/device"), T("p.pairStep2b")),
          h("li", {}, T("p.pairStep3", { email: user ? user.email : "" }))),
        demoApprove,
        h("h3", {}, T("p.tvList")), list,
        h("h3", {}, T("p.ytKey")),
        h("div", { class: "card" },
          h("p", { class: "muted small" }, T("p.ytKeyInfo")),
          h("button", { class: "btn", onclick: () => this.showSetup() }, T("p.ytKeyChange"))),
        h("h3", {}, T("lang.label")),
        h("div", { class: "card" }, h("select", {
          onchange: (ev) => { I.setLang(ev.target.value); I.apply(); document.title = T("p.title"); this.render(); }
        }, I.LANGS.map((l) => h("option", { value: l.code, selected: l.code === I.lang() }, l.name)))),
        h("h3", {}, T("p.account")),
        h("p", { class: "muted small" }, this.store.isDemo
          ? T("p.demoInfo")
          : T("p.signedInAs", { email: user.email })),
        this.store.isDemo ? null : h("button", { class: "btn", onclick: () => { this.store.signOut(); location.reload(); } }, T("p.signout")));
    }
  }

  // --- Composizione --- //
  function main() {
    const cfg = window.TUBO_CONFIG;
    const fetchFn = window.fetch.bind(window);
    const app = new ParentApp({
      store: window.TuboStore.create(cfg, "parent", window.localStorage, fetchFn),
      fetch: fetchFn,
      storage: window.localStorage
    });
    window.tuboParent = app; // utile per le prove dalla console
    $("btn-login").addEventListener("click", () => app.login());
    $("btn-setup-auto").addEventListener("click", () => app.setupAuto());
    $("btn-setup-manual").addEventListener("click", () => app.setupManual());
    document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => {
      app.tab = b.dataset.tab;
      app.openChannelId = null;
      app.render();
    }));
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
    app.start().catch((e) => app.toast(e.message, true));
  }

  main();
})();
