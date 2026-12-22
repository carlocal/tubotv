/*
 * Tubotì - l'app dei bambini. Nessun PIN e nessuna gestione dei canali:
 * mostra solo quello che il genitore ha approvato dal telefono.
 */
(function () {
  "use strict";

  var R = window.TuboRules;
  var I = window.TuboI18n;
  function T(key, vars) { return I.t(key, vars); }
  var SAVE_EVERY_MS = 30 * 1000;
  var LIMIT_CHECK_MS = 30 * 1000;
  var HISTORY_MAX = 300;
  var WARN_BEFORE_END_SEC = 120;
  var RESUME_MIN_SEC = 20;                  // sotto i 20 s si ricomincia da capo
  var SEARCH_MAX_RESULTS = 40;
  var KEYBOARD = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("").concat(["␣", "⌫", "🗑"]);

  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // --- Schede (card) --- //
  function videoCard(video, rowKey, progress, onEnter) {
    var card = el("div", "card focusable");
    card.setAttribute("data-key", "v:" + rowKey + ":" + video.id);
    var thumb = el("div", "thumb");
    var img = el("img");
    img.src = video.thumb;
    img.alt = "";
    thumb.appendChild(img);
    if (video.durationSec) thumb.appendChild(el("span", "dur", R.formatDuration(video.durationSec)));
    if (progress && progress.d) {
      var bar = el("div", "prog"), fill = el("div");
      fill.style.width = Math.min(100, 100 * progress.t / progress.d) + "%";
      bar.appendChild(fill);
      thumb.appendChild(bar);
    }
    card.appendChild(thumb);
    card.appendChild(el("div", "title", video.title));
    card._onEnter = onEnter;
    return card;
  }

  /**
   * Disegna un codice QR dentro `box` (vuoto se manca l'indirizzo o la libreria non è caricata).
   * Usa la libreria qrcode-generator (common/qrcode.min.js, licenza MIT).
   */
  function fillQr(box, url) {
    box.innerHTML = "";
    if (!url || typeof window.qrcode !== "function") return;
    try {
      var qr = window.qrcode(0, "M");
      qr.addData(url);
      qr.make();
      box.innerHTML = qr.createSvgTag(4, 0);
      box.appendChild(el("div", "qr-hint", T("tv.scanQr")));
    } catch (e) {
      box.innerHTML = ""; // indirizzo troppo lungo o libreria diversa: niente QR
    }
  }

  /**
   * Aperta dentro il "guscio" di un'app TV (Samsung o Google TV) che la carica da GitHub Pages?
   * Il guscio aggiunge ?shell=... all'indirizzo e si occupa di tasti speciali e chiusura.
   */
  function inShell() {
    return window.parent !== window && /[?&]shell=/.test(window.location.search);
  }

  /** Solo in questi due casi la TV deve rifare il collegamento (non per un errore qualsiasi di Drive). */
  function mustRepair(e) {
    return e && (e.reason === "unpaired" || e.reason === "revoked");
  }

  /** Una riga che scorre in orizzontale, oppure (grid) una griglia che va a capo e scende. */
  function row(title, cards, extraClass, grid) {
    var section = el("section", "row" + (extraClass ? " " + extraClass : ""));
    section.appendChild(el("h2", "", title));
    var items = el("div", grid ? "row-items grid" : "row-items hscroll");
    cards.forEach(function (c) { items.appendChild(c); });
    section.appendChild(items);
    return section;
  }

  // --- Applicazione --- //
  /**
   * @param {object} deps { store, builder, config, nav, storage }
   */
  function TvApp(deps) {
    this.store = deps.store;
    this.builder = deps.builder;
    this.config = deps.config;
    this.nav = deps.nav;
    this.storage = deps.storage;
    this.tb = { reached: false, stats: null, covered: 0 }; // modulo TizenBrew (Samsung)
    this.lastKeyAt = Date.now();  // per il salvaschermo dei piccioni
    this.pigeonShow = false;
    this.screen = null;
    this.family = null;
    this.familyId = null;
    this.profile = null;
    this.activity = null;
    this.catalog = null;
    this.player = null;
    this.returnTo = null;
    this.channel = null;
    this.query = "";
    this.dirty = false;
    this.needsRebuild = false;
    this.overlayTimer = null;
    this.pairTimer = null;
  }

  TvApp.prototype.playerUrl = function () {
    var c = this.config;
    if (c.playerUrl) return c.playerUrl;
    // Aperta da un sito (computer, prove): il lettore è accanto. Sulla TV (file://) serve quello HTTPS.
    // Sulla TV (file://) va indicato in config.tv.js il lettore pubblicato in HTTPS.
    return "../player.html";
  };

  TvApp.prototype.show = function (name, focusKey, fallbackKey) {
    var sections = document.querySelectorAll(".screen");
    for (var i = 0; i < sections.length; i++) sections[i].classList.remove("active");
    $("s-" + name).classList.add("active");
    document.body.classList.toggle("is-end", name === "end");
    this.screen = name;
    if (this.nav.current) this.nav.current.classList.remove("focused");
    this.nav.current = null;
    this.nav.focusKey(focusKey || null, fallbackKey || null);
  };

  TvApp.prototype.toast = function (text, ms) {
    var t = $(this.screen === "player" ? "player-toast" : "toast");
    t.textContent = text;
    t.classList.add("visible");
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove("visible"); }, ms || 3000);
  };

  /** @param {string} [qrUrl] se c'è, sotto il messaggio compare un QR da inquadrare col telefono */
  TvApp.prototype.loading = function (msg, qrUrl) {
    $("loading-msg").textContent = msg;
    fillQr($("loading-qr"), qrUrl);
    this.show("loading");
  };

  /** Indirizzo della pagina del genitore (per i QR): config.parentUrl o accanto al lettore. */
  TvApp.prototype.parentUrl = function () {
    var c = this.config;
    if (c.parentUrl) return c.parentUrl;
    if (/^https:/.test(c.playerUrl || "")) return c.playerUrl.replace(/player\.html.*$/, "genitore/");
    if (/^https?:$/.test(window.location.protocol)) return new URL("../genitore/", window.location.href).href;
    return "";
  };

  // --- Avvio e collegamento --- //
  // --- Lingua --- //
  /** Al primo avvio (o dal tasto 🌐): elenco delle lingue; then = cosa fare dopo la scelta. */
  TvApp.prototype.chooseLanguage = function (then) {
    var self = this, box = $("langs");
    box.innerHTML = "";
    I.LANGS.forEach(function (l) {
      var tile = el("div", "profile focusable");
      tile.setAttribute("data-key", "lang:" + l.code);
      tile.appendChild(el("div", "avatar", l.code.toUpperCase()));
      tile.appendChild(el("div", "name", l.name));
      tile._onEnter = function () {
        I.setLang(l.code);
        I.apply();
        then();
      };
      box.appendChild(tile);
    });
    this.show("lang", "lang:" + I.lang());
  };

  TvApp.prototype.start = async function () {
    if (!I.chosen()) { var self0 = this; return this.chooseLanguage(function () { self0.start(); }); }
    I.apply();
    if (!this.store.tvSignedIn()) return this.startPairing();
    this.loading(T("tv.loading"));
    var self = this;
    try {
      this.family = await this.store.loadFamilyAsTv();
    } catch (e) {
      if (mustRepair(e)) {
        this.store.tvForget();
        this.startPairing();
        return this.toast(T("tv.repair"), 10000);
      }
      // 404 = il telefono non ha ancora finito la preparazione; altrimenti problema di rete o di Drive.
      if (e.status === 404) this.loading(T("tv.waitPhone"), this.parentUrl());
      else if (e.status) this.loading(T("tv.driveError", { msg: e.message }));
      else this.loading(T("tv.offline"));
      setTimeout(function () { self.start(); }, e.status === 404 ? 20000 : 10000);
      return;
    }
    if (!this.family.config.youtubeApiKey) {
      this.loading(T("tv.waitPhone"), this.parentUrl());
      setTimeout(function () { self.start(); }, 20000);
      return;
    }
    this.useKey(this.family.config.youtubeApiKey);
    this.heartbeat();
    this.chooseProfile();
  };

  /** Il catalogo usa la chiave YouTube della famiglia (e il feed gratuito per i controlli). */
  TvApp.prototype.useKey = function (key) {
    if (this.builder && this.builderKey === key) return;
    this.builder = this.makeBuilder(key);
    this.builderKey = key;
    this.needsRebuild = true;
  };

  /** Fa sapere al telefono che questa TV è collegata (scheda TV del genitore). */
  TvApp.prototype.heartbeat = function () {
    var name = (window.tizen ? "Samsung TV" : /Android/i.test(navigator.userAgent) ? "Google TV" : "TV") ;
    this.store.tvHeartbeat(name).catch(function () { /* riproveremo */ });
  };

  TvApp.prototype.startPairing = async function () {
    var self = this;
    clearTimeout(this.pairTimer);
    this.show("pair");
    $("pair-code").textContent = "····-····";
    $("pair-url").textContent = "google.com/device";
    $("pair-status").textContent = T("tv.pairPreparing");
    var login;
    try {
      login = await this.store.tvStartLogin();
    } catch (e) {
      $("pair-status").textContent = T("tv.pairError", { msg: e.message });
      this.pairTimer = setTimeout(function () { self.startPairing(); }, 10000);
      return;
    }
    $("pair-code").textContent = login.userCode;
    $("pair-url").textContent = String(login.url).replace(/^https?:\/\/(www\.)?/, "");
    // Il QR apre la pagina di Google; il codice si scrive comunque (Google non lo precompila sempre).
    var deviceUrl = /^https?:/.test(login.url) ? login.url : "https://" + login.url;
    fillQr($("pair-qr"), deviceUrl + (deviceUrl.indexOf("?") < 0 ? "?" : "&") + "user_code=" + encodeURIComponent(login.userCode));
    $("pair-status").textContent = T("tv.pairWaiting");
    var wait = login.intervalMs;
    var poll = async function () {
      if (self.screen !== "pair") return;
      try {
        var r = await self.store.tvPollLogin();
        if (r === "ok") {
          $("pair-status").textContent = T("tv.paired");
          return self.start();
        }
        if (r === "expired") return self.startPairing();
        if (r === "denied") $("pair-status").textContent = T("tv.pairDenied");
        if (r === "slow") wait += 5000;
      } catch (e) {
        $("pair-status").textContent = T("tv.pairNet", { msg: e.message });
      }
      self.pairTimer = setTimeout(poll, wait);
    };
    this.pairTimer = setTimeout(poll, wait);
  };

  // --- Profili --- //
  TvApp.prototype.profiles = function () {
    return (this.family && this.family.config.profiles) || [];
  };

  TvApp.prototype.chooseProfile = function () {
    var self = this, list = this.profiles();
    if (list.length === 1) return this.selectProfile(list[0]);
    var box = $("profiles");
    box.innerHTML = "";
    list.forEach(function (p) {
      var tile = el("div", "profile focusable");
      tile.setAttribute("data-key", "prof:" + p.id);
      tile.appendChild(el("div", "avatar", p.avatar || "🙂"));
      tile.appendChild(el("div", "name", p.name));
      tile._onEnter = function () { self.selectProfile(p); };
      box.appendChild(tile);
    });
    if (!list.length) box.appendChild(el("p", "msg", T("tv.noProfiles")));
    this.show("profiles", this.profile ? "prof:" + this.profile.id : null);
  };

  TvApp.prototype.selectProfile = async function (p) {
    if (this.profile && this.dirty) await this.saveActivity();
    this.profile = R.withDefaults(p);
    this.loading(T("tv.loadingFor", { name: p.name }));
    await this.loadActivity();
    await this.rebuild();
    this.goHome();
  };

  // --- Attività: cronologia, minuti, progressi, preferiti --- //
  TvApp.prototype.loadActivity = async function () {
    var key = "tubo-act:" + this.profile.id;
    var local = JSON.parse(this.storage.getItem(key) || "null");
    var remote = null;
    try {
      remote = await this.store.loadActivity(this.familyId, this.profile.id);
    } catch (e) {
      remote = null; // senza rete usiamo la copia sulla TV
    }
    var pick = local;
    if (remote && (!local || (remote.savedAt || 0) > (local.savedAt || 0))) pick = remote;
    this.activity = Object.assign(window.TuboStore.emptyActivity(), pick || {});
  };

  TvApp.prototype.saveActivity = async function () {
    if (!this.activity || !this.profile) return;
    this.activity.savedAt = Date.now();
    this.storage.setItem("tubo-act:" + this.profile.id, JSON.stringify(this.activity));
    try {
      await this.store.saveActivity(this.familyId, this.profile.id, this.activity);
      this.dirty = false;
    } catch (e) {
      this.dirty = true; // riproviamo al prossimo giro
    }
  };

  TvApp.prototype.usedToday = function () {
    return this.activity.usage[R.dayKey(new Date())] || 0;
  };

  TvApp.prototype.watchCheck = function () {
    return R.checkWatchAllowed(this.profile.limits, this.usedToday(), new Date());
  };

  TvApp.prototype.isFavorite = function (id) {
    return this.activity.favorites.some(function (f) { return f.id === id; });
  };

  // --- Catalogo --- //
  TvApp.prototype.rebuild = async function () {
    this.catalog = await this.builder.build(this.profile);
    this.otherCatalogs = {}; // quelli degli altri bambini (per la ricerca) si rifanno quando servono
    this.needsRebuild = false;
    if (this.catalog.errors.length && window.console) console.warn("Catalogo:", this.catalog.errors);
  };

  TvApp.prototype.findVideo = function (id) {
    var list = this.catalog ? this.catalog.videos : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  };

  // --- Home --- //
  TvApp.prototype.goHome = function (focusKey) {
    var check = this.watchCheck();
    if (!check.allowed) return this.showStop(check);
    this.renderHome();
    var first = this.homeTiles()[0];
    // Di partenza il focus va sul primo canale, non sui pulsanti in alto.
    this.show("home", focusKey, first ? "ch:" + first.id : null);
    // Ogni tanto, alla prima apertura della home, i piccioni a tutto schermo per un giro.
    if (!this.introDone) {
      this.introDone = true;
      if (Math.random() < INTRO_CHANCE || /[?&]pigeons=1/.test(window.location.search)) this.showPigeons(INTRO_MS);
    }
  };

  TvApp.prototype.renderHome = function () {
    var self = this, body = $("home-body");
    body.innerHTML = "";
    $("btn-profile").textContent = (this.profile.avatar || "🙂") + " " + this.profile.name;
    var chans = this.homeTiles().map(function (c) {
      var tile = el("div", "tile focusable" + (c.kind === "series" ? " series-tile" : ""));
      tile.setAttribute("data-key", "ch:" + c.id);
      // Canali e serie hanno lo stesso cerchio; sulle serie c'è la scritta "SERIE" e il logo a tema (o la copertina).
      if (c.kind === "series") tile.appendChild(el("div", "kind", T("tv.seriesBadge")));
      var img = el("img", "round");
      img.src = c.thumb;
      img.alt = "";
      tile.appendChild(img);
      tile.appendChild(el("div", "name", c.title));
      tile._onEnter = function () { self.openChannel(c); };
      return tile;
    });
    // Tutti i canali e le serie in una griglia che scende dall'alto verso il basso. Niente riga
    // "Continua a guardare": la home non richiama i video lasciati a metà (si riprendono comunque
    // dal punto giusto aprendoli dal canale).
    if (chans.length) body.appendChild(row(T("tv.yourChannels"), chans, "channels", true));
    else {
      var empty = el("div", "msg empty", T("tv.empty"));
      var qr = el("div", "qr-box");
      fillQr(qr, this.parentUrl());
      empty.appendChild(qr);
      body.appendChild(empty);
    }

    var prog = this.activity.progress;
    var favs = this.activity.favorites.filter(function (f) { return self.findVideo(f.id); }).map(function (f) {
      var v = self.findVideo(f.id);
      return videoCard(v, "fav", prog[v.id], function () { self.play(v); });
    });
    if (favs.length) body.appendChild(row(T("tv.favorites"), favs));
  };

  // --- Canale --- //
  TvApp.prototype.openChannel = function (c, focusKey) {
    var self = this;
    this.channel = c;
    $("channel-title").textContent = c.title;
    $("channel-avatar").src = c.thumb;
    var body = $("channel-body");
    body.innerHTML = "";
    var prog = this.activity.progress;
    c.series.forEach(function (s) {
      body.appendChild(row(s.title, s.videos.map(function (v) {
        return videoCard(v, s.id, prog[v.id], function () { self.play(v); });
      })));
    });
    if (c.extra.length) {
      body.appendChild(row(T("tv.picked"), c.extra.map(function (v) {
        return videoCard(v, "extra", prog[v.id], function () { self.play(v); });
      })));
    }
    this.show("channel", focusKey);
  };

  // --- Ricerca --- //
  TvApp.prototype.openSearch = function () {
    var self = this, kb = $("keyboard");
    if (!kb.children.length) {
      KEYBOARD.forEach(function (k) {
        var key = el("div", "key focusable" + (k.length > 1 || /[␣⌫🗑]/.test(k) ? " special" : ""), k);
        key.setAttribute("data-key", "k:" + k);
        key._onEnter = function () { self.typeKey(k); };
        kb.appendChild(key);
      });
    }
    this.searchWho = {}; // all'inizio si cerca nei video di tutti i bambini
    this.profiles().forEach(function (p) { self.searchWho[p.id] = true; });
    this.renderSearchWho();
    this.loadOtherCatalogs();
    this.renderSearch();
    this.show("search", "k:A");
  };

  /** Le spunte dei bambini (solo se sono più di uno): OK toglie o rimette un bambino dalla ricerca. */
  TvApp.prototype.renderSearchWho = function () {
    var self = this, box = $("search-who"), list = this.profiles();
    box.innerHTML = "";
    if (list.length < 2) return;
    box.appendChild(el("div", "who-label", T("tv.searchWho")));
    list.forEach(function (p) {
      var chip = el("div", "chip who focusable");
      chip.setAttribute("data-key", "who:" + p.id);
      var paint = function () {
        var on = !!self.searchWho[p.id];
        chip.classList.toggle("on", on);
        chip.textContent = "";
        chip.appendChild(el("span", "tick", on ? "✓" : ""));
        chip.appendChild(document.createTextNode((p.avatar || "🙂") + " " + p.name));
      };
      chip._onEnter = function () {
        self.searchWho[p.id] = !self.searchWho[p.id];
        paint();
        self.renderSearch();
      };
      paint();
      box.appendChild(chip);
    });
  };

  /** I cataloghi degli altri bambini, per la ricerca: si preparano in sottofondo e restano in memoria. */
  TvApp.prototype.loadOtherCatalogs = function () {
    var self = this;
    this.otherCatalogs = this.otherCatalogs || {};
    this.profiles().forEach(function (p) {
      if (p.id === self.profile.id || self.otherCatalogs[p.id]) return;
      self.otherCatalogs[p.id] = { videos: [] };
      self.builder.build(R.withDefaults(p)).then(function (cat) {
        self.otherCatalogs[p.id] = cat;
        if (self.screen === "search") self.renderSearch();
      }).catch(function () { delete self.otherCatalogs[p.id]; });
    });
  };

  /** I video dei bambini spuntati, senza doppioni. */
  TvApp.prototype.searchPool = function () {
    var self = this, seen = {}, out = [];
    this.profiles().forEach(function (p) {
      if (self.searchWho && self.searchWho[p.id] === false) return;
      var cat = p.id === self.profile.id ? self.catalog : (self.otherCatalogs || {})[p.id];
      ((cat && cat.videos) || []).forEach(function (v) {
        if (!seen[v.id]) { seen[v.id] = true; out.push(v); }
      });
    });
    return out;
  };

  TvApp.prototype.typeKey = function (k) {
    if (k === "⌫") this.query = this.query.slice(0, -1);
    else if (k === "🗑") this.query = "";
    else if (k === "␣") this.query += " ";
    else this.query += k.toLowerCase();
    this.renderSearch();
  };

  TvApp.prototype.renderSearch = function () {
    var self = this, q = $("search-query"), res = $("search-results");
    q.innerHTML = "";
    if (this.query) q.textContent = this.query.toUpperCase();
    else q.appendChild(el("span", "placeholder", T("tv.searchPlaceholder")));
    res.innerHTML = "";
    if (!this.query.trim()) return;
    var found = R.searchVideos(this.searchPool(), this.query).slice(0, SEARCH_MAX_RESULTS);
    if (!found.length) res.appendChild(el("p", "msg", T("tv.noResults")));
    found.forEach(function (v) {
      res.appendChild(videoCard(v, "search", self.activity.progress[v.id], function () { self.play(v); }));
    });
  };

  // --- Lettore --- //
  TvApp.prototype.play = function (video) {
    var check = this.watchCheck();
    if (!check.allowed) return this.showStop(check);
    this.returnTo = { screen: this.screen, key: this.nav.currentKey() };
    var p = this.activity.progress[video.id];
    var start = p && p.t >= RESUME_MIN_SEC && p.t < (p.d || video.durationSec) - 30 ? Math.floor(p.t) : 0;
    this.player = { video: video, state: "loading", time: start, duration: video.durationSec, warned: false };
    this.activity.history.unshift({ id: video.id, title: video.title, thumb: video.thumb,
      channelTitle: video.channelTitle, at: Date.now(), sec: 0 });
    this.activity.history = this.activity.history.slice(0, HISTORY_MAX);
    this.dirty = true;
    $("player-title").textContent = video.title;
    $("player-fill").style.width = "0";
    this.updateFavButton();
    this.player.speed = 1;
    this.updatePlayerOptions();
    $("player-frame").src = this.playerUrl() + "?v=" + encodeURIComponent(video.id) + "&start=" + start +
      "&cc=" + (this.captionsOn() ? 1 : 0) + "&hl=" + I.lang() +
      (this.config.build ? "&b=" + encodeURIComponent(this.config.build) : ""); // lettore sempre aggiornato
    this.show("player");
    this.showOverlay(false, 4000);
  };

  var END_FADE_SEC = 2.5; // durata della dissolvenza prima del taglio finale (come la transizione CSS)

  /** Toglie subito la dissolvenza, senza animazione, così il video seguente parte pulito. */
  function resetFade() {
    var fade = $("player-fade");
    fade.style.transition = "none";
    fade.classList.remove("on");
    void fade.offsetWidth;
    fade.style.transition = "";
  }

  TvApp.prototype.sendPlayer = function (msg) {
    msg.tubo = true;
    var w = $("player-frame").contentWindow;
    if (w) w.postMessage(msg, "*");
  };

  TvApp.prototype.onPlayerMessage = function (e) {
    var d = e.data;
    if (!d || !d.tubo || !this.player || e.source !== $("player-frame").contentWindow) return;
    var pl = this.player;
    if (d.type === "tb") return this.onTizenBrew(d);
    // Durante una pubblicità i tempi del lettore non sono quelli del video: non li usiamo
    // (niente taglio finale per errore, niente minuti contati).
    if (pl.ad && d.type !== "error") return;
    if (d.type === "error") {
      this.toast(T("tv.cantPlay"), 4000);
      var self = this;
      setTimeout(function () { if (self.player === pl) self.closePlayer(); }, 4000);
      return;
    }
    if (d.state) pl.state = d.state;
    if (typeof d.time === "number") pl.time = d.time;
    if (d.duration) pl.duration = d.duration;
    if (pl.duration) {
      $("player-fill").style.width = Math.min(100, 100 * pl.time / pl.duration) + "%";
      this.activity.progress[pl.video.id] = { t: Math.floor(pl.time), d: Math.floor(pl.duration), at: Date.now() };
    }
    // Negli ultimi secondi YouTube mostra le schede con altri video: la TV sfuma e chiude prima
    // (quanti secondi lo sceglie il genitore nelle Regole).
    var cutAt = R.endCutAt(pl.duration, this.profile.endCutSec);
    if (cutAt !== null && pl.state !== "ended") {
      if (pl.time >= cutAt) pl.state = "ended";
      else $("player-fade").classList.toggle("on", pl.time >= cutAt - END_FADE_SEC);
    }
    if (pl.state === "ended") {
      // Fine del video: niente riproduzione automatica e niente suggerimenti di YouTube.
      // Il lettore sparisce subito e si passa alla schermata di fine (vedi showEnd).
      delete this.activity.progress[pl.video.id];
      this.closePlayer(true);
      this.showEnd();
    }
  };

  // --- Samsung con TizenBrew: il modulo (cartella tizenbrew/ del repository) lavora dentro il
  // lettore di YouTube e avvisa quando c'è una pubblicità. Noi la copriamo con la nostra schermata. --- //
  var AD_MAX_MS = 3 * 60 * 1000; // per sicurezza: una copertura non resta accesa più di così

  TvApp.prototype.onTizenBrew = function (d) {
    var pl = this.player, tb = this.tb;
    tb.reached = true;
    if (d.stats) tb.stats = d.stats;
    if (d.kind === "ad" && pl) this.setAdCover(!!d.on);
    this.renderTbDebug();
  };

  // Scenette del piccione sulla pubblicità (web/common/ad/, generate da tools/make-ad-scenes.js):
  // una a caso ogni volta, mai la stessa due volte di fila.
  var AD_SCENES = ["venditori", "auto", "palazzi", "animali", "furgone", "dirigibile"];
  var lastAdScene = -1;
  function pickAdScene() {
    var i = Math.floor(Math.random() * AD_SCENES.length);
    if (i === lastAdScene) i = (i + 1) % AD_SCENES.length;
    lastAdScene = i;
    return "../common/ad/" + AD_SCENES[i] + ".svg";
  }

  TvApp.prototype.setAdCover = function (on) {
    var pl = this.player;
    if (on && pl && !pl.ad) { pl.adSince = Date.now(); this.tb.covered++; $("ad-scene").src = pickAdScene(); }
    if (pl) pl.ad = on;
    $("ad-cover").classList.toggle("on", on);
  };

  /** Solo per le prove (indirizzo con tbdebug=1): cosa vede il modulo TizenBrew. */
  TvApp.prototype.renderTbDebug = function () {
    if (!/[?&]tbdebug=1/.test(window.location.search)) return;
    var tb = this.tb, s = tb.stats || {}, box = $("tb-debug");
    box.style.display = "block";
    box.textContent = "Modulo " + (window.TUBOTI_TIZENBREW ? "✓ " + window.TUBOTI_TIZENBREW : "✗") +
      " · lettore " + (tb.reached ? "✓" : "–") +
      " · tolte " + (s.stripped || 0) + " · partite " + (s.ads || 0) +
      " · coperte " + tb.covered + " · avanti " + (s.jumps || 0) + " · salta " + (s.skips || 0);
  };

  /**
   * Schermata di fine video: il piccione spegne la TV rossa del logo e vola via.
   * È una pausa voluta tra un video e il successivo: per tornare alla home serve un'azione
   * (il pulsante, attivo solo dopo l'animazione, oppure Indietro).
   */
  var END_GARDEN_MS = 4000;  // TV spenta e piccione volato via: arriva il giardino dei giochi
  var END_READY_MS = 5600;   // poi compare "oppure torna alla home"
  TvApp.prototype.showEnd = function () {
    var self = this, section = $("s-end"), stage = $("end-stage");
    section.classList.remove("ready", "garden");
    stage.classList.remove("play");
    void stage.offsetWidth; // riparte l'animazione anche se era già stata mostrata
    this.show("end");
    if (this.nav.current) { this.nav.current.classList.remove("focused"); this.nav.current = null; }
    stage.classList.add("play");
    clearTimeout(this.endTimer);
    clearTimeout(this.endTimer2);
    this.endTimer = setTimeout(function () {
      if (self.screen === "end") section.classList.add("garden");
    }, END_GARDEN_MS);
    this.endTimer2 = setTimeout(function () {
      if (self.screen !== "end") return;
      section.classList.add("ready");
      self.nav.focusKey("end:home");
    }, END_READY_MS);
  };

  TvApp.prototype.leaveEnd = function () {
    clearTimeout(this.endTimer);
    clearTimeout(this.endTimer2);
    this.goHome();
  };

  /** Ogni secondo: conta il tempo di visione e ferma tutto quando finisce. */
  TvApp.prototype.tick = function () {
    if (this.player && this.player.ad && Date.now() - this.player.adSince > AD_MAX_MS) this.setAdCover(false);
    if (!this.pigeonShow && SAVER_SCREENS[this.screen] && Date.now() - this.lastKeyAt > SAVER_IDLE_MS) this.showPigeons(0);
    if (this.screen !== "player" || !this.player || this.player.state !== "playing" || this.player.ad) return;
    var day = R.dayKey(new Date());
    this.activity.usage[day] = (this.activity.usage[day] || 0) + 1;
    if (this.activity.history[0]) this.activity.history[0].sec += 1;
    this.dirty = true;
    var check = this.watchCheck();
    if (!check.allowed) {
      this.closePlayer(true);
      this.showStop(check);
    } else if (check.remainingSec <= WARN_BEFORE_END_SEC && !this.player.warned) {
      this.player.warned = true;
      this.toast(T("tv.minutesLeft", { n: Math.ceil(check.remainingSec / 60) }), 6000);
    }
  };

  TvApp.prototype.closePlayer = function (silent) {
    $("player-frame").src = "about:blank";
    resetFade();
    $("ad-cover").classList.remove("on");
    this.hideOverlay();
    this.player = null;
    this.saveActivity();
    if (silent) return;
    var back = this.returnTo || { screen: "home" };
    if (this.needsRebuild) return this.refreshAfterChange();
    if (back.screen === "channel" && this.channel) this.openChannel(this.findChannel(this.channel.id) || this.channel, back.key);
    else if (back.screen === "search") { this.renderSearch(); this.show("search", back.key); }
    else this.goHome(back.key);
  };

  /** Riquadri della home: canali e serie mostrate da sole (scelta del genitore). */
  TvApp.prototype.homeTiles = function () {
    return window.TuboCatalog.homeTiles(this.catalog ? this.catalog.channels : []);
  };

  TvApp.prototype.findChannel = function (id) {
    var list = this.homeTiles();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  };

  TvApp.prototype.updateFavButton = function () {
    var fav = this.player && this.isFavorite(this.player.video.id);
    $("btn-fav").textContent = fav ? T("tv.favOn") : T("tv.favOff");
  };

  TvApp.prototype.toggleFavorite = function () {
    var v = this.player.video;
    if (this.isFavorite(v.id)) {
      this.activity.favorites = this.activity.favorites.filter(function (f) { return f.id !== v.id; });
      this.toast(T("tv.favRemoved"));
    } else {
      this.activity.favorites.unshift({ id: v.id, title: v.title, thumb: v.thumb });
      this.toast(T("tv.favAdded"));
    }
    this.dirty = true;
    this.updateFavButton();
  };

  // Sottotitoli e velocità: il menu del lettore YouTube (rotellina) non si raggiunge col
  // telecomando, quindi le stesse scelte sono nel nostro menu. I sottotitoli si ricordano.
  var SPEEDS = [1, 0.75, 1.25];
  var SPEED_LABELS = { 1: "tv.speedNormal", 0.75: "tv.speedSlow", 1.25: "tv.speedFast" };

  TvApp.prototype.captionsOn = function () {
    try { return window.localStorage.getItem("tubo-cc") === "1"; } catch (e) { return false; }
  };

  TvApp.prototype.toggleCaptions = function () {
    var on = !this.captionsOn();
    try { window.localStorage.setItem("tubo-cc", on ? "1" : "0"); } catch (e) { /* solo per questa volta */ }
    this.sendPlayer({ cmd: "captions", on: on });
    this.updatePlayerOptions();
    this.toast(T(on ? "tv.ccOn" : "tv.ccOff"));
  };

  TvApp.prototype.nextSpeed = function () {
    var i = SPEEDS.indexOf(this.player.speed || 1);
    this.player.speed = SPEEDS[(i + 1) % SPEEDS.length];
    this.sendPlayer({ cmd: "speed", rate: this.player.speed });
    this.updatePlayerOptions();
  };

  TvApp.prototype.updatePlayerOptions = function () {
    $("btn-cc").textContent = T("tv.cc", { v: T(this.captionsOn() ? "tv.yes" : "tv.no") });
    var sp = (this.player && this.player.speed) || 1;
    $("btn-speed").textContent = (sp < 1 ? "🐢" : sp > 1 ? "🐇" : "▶") + " " + T("tv.speed", { v: T(SPEED_LABELS[sp]) });
  };

  TvApp.prototype.showOverlay = function (menu, ms) {
    var ov = $("player-overlay"), self = this;
    ov.classList.add("visible");
    ov.classList.toggle("menu", !!menu);
    if (menu && !ov.contains(this.nav.current)) this.nav.focusKey("p:toggle");
    clearTimeout(this.overlayTimer);
    this.overlayTimer = setTimeout(function () { self.hideOverlay(); }, ms || 5000);
  };

  TvApp.prototype.hideOverlay = function () {
    var ov = $("player-overlay");
    ov.classList.remove("visible", "menu");
    if (this.nav.current && ov.contains(this.nav.current)) {
      this.nav.current.classList.remove("focused");
      this.nav.current = null;
    }
  };

  TvApp.prototype.menuOpen = function () {
    return $("player-overlay").classList.contains("menu");
  };

  TvApp.prototype.playerKey = function (k) {
    var menu = this.menuOpen();
    if (k === "back") return menu ? this.hideOverlay() : this.closePlayer();
    if (k === "stop") return this.closePlayer();
    if (menu && (k === "left" || k === "right")) { this.nav.move(k); return this.showOverlay(true); }
    if (menu && k === "enter") {
      var action = this.nav.current ? this.nav.current.getAttribute("data-action") : "";
      if (action === "exit") return this.closePlayer();
      if (action === "fav") this.toggleFavorite();
      if (action === "cc") this.toggleCaptions();
      if (action === "speed") this.nextSpeed();
      if (action === "pointer" && window.TituboAndroid) {
        // L'app Android disegna una freccia: frecce = muovi, OK = tocco vero (es. su "Salta").
        this.hideOverlay();
        window.TituboAndroid.pointer();
        return;
      }
      if (action === "toggle") this.sendPlayer({ cmd: "toggle" });
      return this.showOverlay(true);
    }
    if (k === "up" || k === "down") return this.showOverlay(true);
    if (k === "enter" || k === "playpause" || k === "play" || k === "pause") {
      this.sendPlayer({ cmd: "toggle" });
      return this.showOverlay(false, 2500);
    }
    var seek = { left: -10, right: 10, rw: -30, ff: 30 }[k];
    if (seek) {
      this.sendPlayer({ cmd: "seek", delta: seek });
      this.showOverlay(false, 2500);
    }
  };

  // --- Tempo finito / fuori orario --- //
  TvApp.prototype.showStop = function (check) {
    if (check.reason === "schedule") {
      $("stop-emoji").textContent = "⏰";
      $("stop-title").textContent = T("tv.restTitle");
      $("stop-msg").textContent = check.opensAt ? T("tv.opensAt", { t: check.opensAt }) : T("tv.seeYou");
    } else {
      $("stop-emoji").textContent = "🌙";
      $("stop-title").textContent = T("tv.enoughTitle");
      $("stop-msg").textContent = T("tv.enoughMsg");
    }
    this.show("stop");
  };

  // --- Aggiornamenti dal telefono --- //
  TvApp.prototype.pollConfig = async function () {
    if (!this.family) return;
    var fam;
    try {
      fam = await this.store.loadFamilyAsTv();
    } catch (e) {
      if (mustRepair(e)) {
        // Il genitore ha scollegato questa TV, o l'accesso a Google è stato ritirato.
        this.store.tvForget();
        this.family = null;
        this.profile = null;
        if (this.player) this.closePlayer(true);
        this.startPairing();
        this.toast(T("tv.repair"), 10000);
      }
      return; // altri errori (rete, Drive): si riprova al prossimo controllo
    }
    if (fam.updatedAt === this.family.updatedAt) return;
    this.family = fam;
    if (fam.config.youtubeApiKey) this.useKey(fam.config.youtubeApiKey);
    this.needsRebuild = true;
    if (this.screen !== "player") await this.refreshAfterChange();
  };

  TvApp.prototype.refreshAfterChange = async function () {
    var self = this;
    var p = this.profiles().filter(function (x) { return self.profile && x.id === self.profile.id; })[0];
    if (!p) { this.profile = null; return this.chooseProfile(); }
    this.profile = R.withDefaults(p);
    var key = this.nav.currentKey();
    await this.rebuild();
    if (this.screen === "channel" && this.channel) {
      var c = this.findChannel(this.channel.id);
      return c ? this.openChannel(c, key) : this.goHome();
    }
    if (this.screen === "search") return this.renderSearch();
    if (this.screen === "home" || this.screen === "stop" || this.screen === "player" || this.screen === "loading") this.goHome(key);
  };

  TvApp.prototype.periodicCheck = function () {
    if (!this.profile) return;
    if (this.dirty) this.saveActivity();
    var check = this.watchCheck();
    if (this.screen === "stop" && check.allowed) this.goHome();
    else if (!check.allowed && (this.screen === "home" || this.screen === "channel" || this.screen === "search" || this.screen === "end")) this.showStop(check);
  };

  // --- Telecomando --- //
  TvApp.prototype.exitApp = function () {
    this.saveActivity();
    if (window.tizen && tizen.application) tizen.application.getCurrentApplication().exit();
    else if (window.TituboAndroid) window.TituboAndroid.exit();              // app Android TV
    else if (inShell()) window.parent.postMessage({ titubo: "exit" }, "*"); // il guscio chiude l'app
  };

  // --- Piccioni a tutto schermo (web/common/show/, generate da tools/make-pigeon-show.js) --- //
  // Salvaschermo dopo un po' senza tasti, e ogni tanto all'avvio. Un tasto qualsiasi la chiude.
  var PIGEON_SHOWS = ["strada", "parco", "spiaggia", "fermata"];
  var SAVER_IDLE_MS = 3 * 60 * 1000;
  var SAVER_SCREENS = { home: 1, channel: 1, search: 1, end: 1 };
  var INTRO_CHANCE = 1 / 3;
  var INTRO_MS = 7500;  // un giro della scena (7 s)
  var lastShow = -1;

  TvApp.prototype.showPigeons = function (ms) {
    var i = Math.floor(Math.random() * PIGEON_SHOWS.length);
    if (i === lastShow) i = (i + 1) % PIGEON_SHOWS.length;
    lastShow = i;
    $("pigeon-show-img").src = "../common/show/" + PIGEON_SHOWS[i] + ".svg";
    $("pigeon-show").classList.add("on");
    this.pigeonShow = true;
    var self = this;
    clearTimeout(this.pigeonTimer);
    if (ms) this.pigeonTimer = setTimeout(function () { self.hidePigeons(); }, ms);
  };

  TvApp.prototype.hidePigeons = function () {
    clearTimeout(this.pigeonTimer);
    $("pigeon-show").classList.remove("on");
    this.pigeonShow = false;
    this.lastKeyAt = Date.now();
  };

  TvApp.prototype.onKey = function (e) {
    this.lastKeyAt = Date.now();
    if (this.pigeonShow) { if (e.preventDefault) e.preventDefault(); return this.hidePigeons(); } // il tasto chiude e basta
    // Sul computer: lettere della tastiera nella ricerca.
    if (this.screen === "search" && !e.ctrlKey && !e.altKey) {
      if (e.key && /^[a-z0-9 ]$/i.test(e.key)) { this.typeKey(e.key === " " ? "␣" : e.key.toUpperCase()); e.preventDefault(); return; }
      if (e.keyCode === 8) { this.typeKey("⌫"); e.preventDefault(); return; }
    }
    var k = window.TuboNav.keyName(e);
    if (!k) return;
    e.preventDefault();
    if (this.screen === "player") return this.playerKey(k);
    if (k === "back") return this.goBack();
    if (k === "enter") {
      var cur = this.nav.current;
      if (cur && cur._onEnter) cur._onEnter();
      return;
    }
    if (k === "left" || k === "right" || k === "up" || k === "down") this.nav.move(k);
  };

  /**
   * Messaggi dal guscio: un tasto arrivato a lui invece che a noi, oppure l'app va in secondo piano.
   * Per i tasti: keyCode (Samsung) oppure name ("back", Google TV).
   */
  TvApp.prototype.onShellMessage = function (m) {
    if (m.titubo === "key") {
      var fake = { keyCode: m.keyCode || 0, key: m.key || "", ctrlKey: false, altKey: false, preventDefault: function () {} };
      // Tasti "con nome" dall'app Android: codici uguali a quelli dei telecomandi Samsung.
      var byName = { back: 10009, playpause: 10252, ff: 417, rw: 412, stop: 413 };
      if (byName[m.name]) fake.keyCode = byName[m.name];
      return this.onKey(fake);
    }
    if (m.titubo === "hidden") {
      if (this.player) this.sendPlayer({ cmd: "pause" });
      this.saveActivity();
    }
  };

  TvApp.prototype.goBack = function () {
    var s = this.screen;
    if (s === "lang") return this.profile ? this.goHome("btn:lang") : this.exitApp();
    if (s === "end") return this.leaveEnd();
    if (s === "channel") return this.goHome("ch:" + this.channel.id);
    if (s === "search") return this.goHome("btn:search");
    if ((s === "home" || s === "stop") && this.profiles().length > 1) return this.chooseProfile();
    if (s === "home" || s === "stop" || s === "profiles" || s === "pair") return this.exitApp();
  };

  // --- Composizione --- //
  function registerRemoteKeys() {
    if (!window.tizen || !tizen.tvinputdevice) return;
    ["MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop", "MediaFastForward", "MediaRewind"].forEach(function (k) {
      try { tizen.tvinputdevice.registerKey(k); } catch (e) { /* tasto non presente su questo modello */ }
    });
  }

  function scaleToScreen() {
    // Tutto è disegnato per 1920 px di larghezza; sul computer si rimpicciolisce in proporzione.
    document.documentElement.style.fontSize = (window.innerWidth / 1920 * 16) + "px";
  }

  function main() {
    var cfg = window.TUBO_CONFIG;
    var fetchFn = window.fetch.bind(window);
    var cache = new window.TuboCatalog.LocalCache(window.localStorage, "tubo-c:");
    var app = new TvApp({
      store: window.TuboStore.create(cfg, "tv", window.localStorage, fetchFn),
      builder: null, // si crea con la chiave della famiglia (useKey)
      config: cfg,
      nav: null,
      storage: window.localStorage
    });
    app.makeBuilder = function (key) {
      var yt = window.TuboYouTube.create(key, fetchFn);
      return new window.TuboCatalog.CatalogBuilder(yt, cache, Date.now,
        (cfg.catalogRefreshMinutes || 180) * 60 * 1000, window.TuboYouTube.feedFor(yt, fetchFn));
    };
    setInterval(function () { if (app.family) app.heartbeat(); }, 6 * 3600 * 1000);
    app.nav = new window.TuboNav.FocusNavigator(function () {
      var s = document.querySelector(".screen.active");
      if (s && s.id === "s-player") return app.menuOpen() ? $("player-overlay") : null;
      return s;
    });
    window.tuboApp = app; // utile per le prove dalla console

    scaleToScreen();
    window.addEventListener("resize", scaleToScreen);
    registerRemoteKeys();
    document.addEventListener("keydown", function (e) { app.onKey(e); });
    window.addEventListener("message", function (e) {
      if (inShell() && e.source === window.parent && e.data && e.data.titubo) return app.onShellMessage(e.data);
      app.onPlayerMessage(e);
    });
    // Per l'app Android: tasti con nome ("back", "playpause"...) e app in secondo piano ("hidden").
    window.tuboShellKey = function (name) {
      app.onShellMessage(name === "hidden" ? { titubo: "hidden" } : { titubo: "key", name: name });
    };
    if (window.TituboAndroid) document.documentElement.classList.add("has-android");
    if (inShell()) window.parent.postMessage({ titubo: "ready" }, "*");
    // Mouse (prove sul computer): clic = focus + OK.
    document.addEventListener("click", function (e) {
      var t = e.target;
      while (t && !(t.classList && t.classList.contains("focusable"))) t = t.parentElement;
      if (!t) return;
      app.nav.focus(t);
      if (app.screen === "player") app.playerKey("enter");
      else if (t._onEnter) t._onEnter();
    });
    $("btn-search")._onEnter = function () { app.openSearch(); };
    $("pigeon-show").addEventListener("click", function (ev) { ev.stopPropagation(); app.hidePigeons(); });
    $("btn-lang")._onEnter = function () { app.chooseLanguage(function () { app.goHome("btn:lang"); }); };
    $("end-home")._onEnter = function () {
      if ($("s-end").classList.contains("ready")) app.leaveEnd(); // prima della fine dell'animazione OK non fa nulla
    };
    $("btn-profile")._onEnter = function () {
      if (app.profiles().length > 1) app.chooseProfile();
      else app.toast(T("tv.oneProfile"));
    };
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) {
        if (app.player) app.sendPlayer({ cmd: "pause" });
        app.saveActivity();
      }
    });
    setInterval(function () { app.tick(); }, 1000);
    app.renderTbDebug();
    setInterval(function () { app.renderTbDebug(); }, 2000); // il modulo può arrivare dopo l'avvio
    setInterval(function () { app.periodicCheck(); }, Math.min(SAVE_EVERY_MS, LIMIT_CHECK_MS));
    setInterval(function () { app.pollConfig(); }, (cfg.configPollSeconds || 60) * 1000);
    setInterval(function () { app.needsRebuild = true; if (app.screen === "home") app.refreshAfterChange(); },
      (cfg.catalogRefreshMinutes || 180) * 60 * 1000);
    app.start();
  }

  window.TuboTv = { TvApp: TvApp };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", main);
  else main();
})();
