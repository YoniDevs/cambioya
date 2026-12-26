(() => {
  const STORAGE_KEYS = {
    rates: "cambioya_rates_cache_v1",
    customRate: "cambioya_custom_rate_v1",
    viewMode: "cambioya_view_mode_v1",
    splashSeen: "cambioya_splash_seen_v1"
  };

  const AUTO_REFRESH_MS = 15 * 60 * 1000; // 15 minutos
  const RATE_EPSILON = 0.0001;

  const CURRENCY_META = {
    USD: { symbol: "$", label: "USD" },
    EUR: { symbol: "€", label: "EUROS" },
    USDT: { symbol: "₮", label: "USDT" },
    CUSTOM: { symbol: "★", label: "MI TASA" }
  };

  // Respaldo local por si no hay conexión o la API tarda
  const FALLBACK_RATES = {
    USD: 50.0,
    EUR: 52.5,
    USDT: 61.0,
    updatedAt: "Respaldo local",
    hasLiveBaseline: false
  };

  const state = {
    converter: "USD",
    amountText: "1,00",
    customRateText: "62,50",
    viewMode: "auto",
    rates: { ...FALLBACK_RATES },
    isLoadingRates: false,
    autoRefreshTimer: null,
    userInteracted: false,
    audioCtx: null,
    toastTimer: null
  };

  const els = {
    html: document.documentElement,
    splash: document.getElementById("splash-overlay"),
    shell: document.getElementById("app-shell"),
    replayIntroBtn: document.getElementById("replay-intro-btn"),
    modeButtons: Array.from(document.querySelectorAll(".mode-btn")),
    tabButtons: Array.from(document.querySelectorAll(".tab-btn")),
    symbol: document.getElementById("currency-symbol"),
    amountInput: document.getElementById("amount-input"),
    rateLabel: document.getElementById("rate-label"),
    customRatePanel: document.getElementById("custom-rate-panel"),
    customRateInput: document.getElementById("custom-rate-input"),
    resultValue: document.getElementById("result-value"),
    statusMessage: document.getElementById("status-message"),
    btnClear: document.getElementById("btn-clear"),
    btnCopy: document.getElementById("btn-copy"),
    btnRefresh: document.getElementById("btn-refresh"),
    btnShare: document.getElementById("btn-share"),
    alertBanner: null,
    alertText: null
  };

  function ensureAlertBanner() {
    if (els.alertBanner) return;

    const banner = document.createElement("div");
    banner.id = "rate-alert-banner";
    banner.setAttribute("role", "alert");
    banner.setAttribute("aria-live", "assertive");
    banner.style.cssText = [
      "position:fixed",
      "top:16px",
      "left:50%",
      "transform:translate(-50%,-140%)",
      "z-index:10000",
      "width:min(92vw,460px)",
      "padding:14px 16px",
      "border-radius:18px",
      "background:rgba(24,24,27,0.94)",
      "color:#ffffff",
      "backdrop-filter:blur(16px)",
      "-webkit-backdrop-filter:blur(16px)",
      "box-shadow:0 18px 40px rgba(0,0,0,0.28)",
      "border:1px solid rgba(255,255,255,0.16)",
      "display:flex",
      "align-items:center",
      "justify-content:space-between",
      "gap:12px",
      "font-size:0.88rem",
      "font-weight:600",
      "transition:transform 0.35s cubic-bezier(0.22,1,0.36,1),opacity 0.35s ease",
      "opacity:0"
    ].join(";");

    const text = document.createElement("span");
    text.id = "rate-alert-text";
    text.style.lineHeight = "1.35";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "Cerrar";
    closeBtn.style.cssText = [
      "border:none",
      "background:rgba(255,255,255,0.16)",
      "color:#ffffff",
      "font-family:inherit",
      "font-size:0.76rem",
      "font-weight:700",
      "padding:6px 10px",
      "border-radius:999px",
      "cursor:pointer",
      "flex-shrink:0"
    ].join(";");

    closeBtn.addEventListener("click", hideRateAlert);

    banner.appendChild(text);
    banner.appendChild(closeBtn);
    document.body.appendChild(banner);

    els.alertBanner = banner;
    els.alertText = text;
  }

  function hideRateAlert() {
    if (!els.alertBanner) return;
    els.alertBanner.style.transform = "translate(-50%,-140%)";
    els.alertBanner.style.opacity = "0";
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
      state.toastTimer = null;
    }
  }

  function playAlertSound(direction = "up") {
    if (!state.userInteracted) return;

    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;

      if (!state.audioCtx) {
        state.audioCtx = new AudioContextClass();
      }
      if (state.audioCtx.state === "suspended") {
        state.audioCtx.resume();
      }

      const now = state.audioCtx.currentTime;
      const notes = direction === "down" ? [740, 554.37] : [587.33, 880];

      notes.forEach((freq, idx) => {
        const osc = state.audioCtx.createOscillator();
        const gain = state.audioCtx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);

        gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.14 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.28);

        osc.connect(gain);
        gain.connect(state.audioCtx.destination);

        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.3);
      });
    } catch (_) {}
  }

  function triggerSystemNotification(title, body) {
    if (!("Notification" in window)) return;

    if (Notification.permission === "granted") {
      try {
        new Notification(title, { body, silent: false });
      } catch (_) {}
    } else if (Notification.permission === "default" && state.userInteracted) {
      Notification.requestPermission().then((perm) => {
        if (perm === "granted") {
          try {
            new Notification(title, { body, silent: false });
          } catch (_) {}
        }
      }).catch(() => {});
    }
  }

  function notifyRateChanges(changes) {
    if (!changes.length) return;

    ensureAlertBanner();
    const parts = changes.map((c) => {
      const arrow = c.diff > 0 ? "subió" : "bajó";
      return `${c.key} ${arrow} de ${formatRate(c.prev)} a ${formatRate(c.next)}`;
    });

    const summary = `CambioYa: ${parts.join(" • ")}`;
    els.alertText.textContent = summary;
    els.alertBanner.style.opacity = "1";
    els.alertBanner.style.transform = "translate(-50%,0)";

    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(hideRateAlert, 8000);

    setStatus(summary, "info");

    const mainChange = changes.find((c) => c.key === "USD") || changes[0];
    playAlertSound(mainChange.diff >= 0 ? "up" : "down");
    triggerSystemNotification("CambioYa — Tasa actualizada", parts.join(" | "));
  }

  function parseDecimal(raw) {
    if (typeof raw !== "string") return 0;
    const cleaned = raw.trim().replace(/\s+/g, "");
    if (!cleaned) return 0;

    // Soporta coma o punto decimal sin romper miles
    let normalized = cleaned;
    if (cleaned.includes(",") && cleaned.includes(".")) {
      normalized =
        cleaned.lastIndexOf(",") > cleaned.lastIndexOf(".")
          ? cleaned.replace(/\./g, "").replace(",", ".")
          : cleaned.replace(/,/g, "");
    } else if (cleaned.includes(",")) {
      normalized = cleaned.replace(",", ".");
    }

    const num = Number(normalized);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }

  function formatNumber(value) {
    const safe = Number.isFinite(value) ? value : 0;
    return safe.toLocaleString("es-VE", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function formatBs(value) {
    return "Bs " + formatNumber(value);
  }

  function formatRate(value) {
    const safe = Number.isFinite(value) ? value : 0;
    return safe.toLocaleString("es-VE", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4
    });
  }

  function setStatus(msg, tone = "info") {
    els.statusMessage.textContent = msg;
    if (tone === "success") {
      els.statusMessage.style.color = "#16a34a";
    } else if (tone === "error") {
      els.statusMessage.style.color = "#dc2626";
    } else {
      els.statusMessage.style.color = "#007aff";
    }
  }

  function getActiveRate() {
    if (state.converter === "CUSTOM") {
      return parseDecimal(state.customRateText);
    }
    return Number(state.rates[state.converter]) || 0;
  }

  function updateUI() {
    const meta = CURRENCY_META[state.converter];
    els.symbol.textContent = meta.symbol;

    els.tabButtons.forEach((btn) => {
      const active = btn.dataset.converter === state.converter;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    els.customRatePanel.classList.toggle("is-hidden", state.converter !== "CUSTOM");

    const amount = parseDecimal(state.amountText);
    const rate = getActiveRate();
    const totalBs = amount * rate;

    if (state.converter === "USD") {
      els.rateLabel.textContent = `Cambio de USD a BS: Bs ${formatRate(rate)}`;
    } else if (state.converter === "EUR") {
      els.rateLabel.textContent = `Cambio de EUROS a BS: Bs ${formatRate(rate)}`;
    } else if (state.converter === "USDT") {
      els.rateLabel.textContent = `Cambio de USDT a BS: Bs ${formatRate(rate)}`;
    } else {
      els.rateLabel.textContent = `Tu tasa personalizada: Bs ${formatRate(rate)}`;
    }

    els.resultValue.textContent = formatBs(totalBs);
  }

  function applyViewMode(mode) {
    state.viewMode = ["auto", "phone", "pc"].includes(mode) ? mode : "auto";
    els.html.setAttribute("data-view-mode", state.viewMode);

    els.modeButtons.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.mode === state.viewMode);
    });

    try {
      localStorage.setItem(STORAGE_KEYS.viewMode, state.viewMode);
    } catch (_) {}
  }

  function loadSavedState() {
    try {
      const savedMode = localStorage.getItem(STORAGE_KEYS.viewMode);
      if (savedMode) state.viewMode = savedMode;

      const savedCustom = localStorage.getItem(STORAGE_KEYS.customRate);
      if (savedCustom !== null) state.customRateText = savedCustom;

      const savedRates = localStorage.getItem(STORAGE_KEYS.rates);
      if (savedRates) {
        const parsed = JSON.parse(savedRates);
        state.rates = {
          USD: Number(parsed.USD) || FALLBACK_RATES.USD,
          EUR: Number(parsed.EUR) || FALLBACK_RATES.EUR,
          USDT: Number(parsed.USDT) || FALLBACK_RATES.USDT,
          updatedAt: parsed.updatedAt || FALLBACK_RATES.updatedAt,
          hasLiveBaseline: Boolean(parsed.hasLiveBaseline)
        };
      }
    } catch (_) {}

    els.customRateInput.value = state.customRateText;
    applyViewMode(state.viewMode);
  }

  async function fetchRates(showFeedback = false) {
    if (state.isLoadingRates) return;
    state.isLoadingRates = true;
    if (showFeedback) setStatus("Actualizando tasas...", "info");

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 7000);

      const res = await fetch("https://ve.dolarapi.com/v1/dolares", {
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!res.ok) throw new Error("Respuesta HTTP no válida");
      const data = await res.json();

      const oficial = Array.isArray(data)
        ? data.find((item) => item.fuente === "oficial")
        : null;
      const paralelo = Array.isArray(data)
        ? data.find((item) => item.fuente === "paralelo")
        : null;

      let eurRate = state.rates.EUR || FALLBACK_RATES.EUR;
      try {
        const eurRes = await fetch("https://ve.dolarapi.com/v1/euros");
        if (eurRes.ok) {
          const eurData = await eurRes.json();
          const eurOficial = Array.isArray(eurData)
            ? eurData.find((item) => item.fuente === "oficial")
            : eurData;
          if (eurOficial && Number(eurOficial.promedio) > 0) {
            eurRate = Number(eurOficial.promedio);
          }
        }
      } catch (_) {}

      const prevRates = { ...state.rates };
      const nextRates = {
        USD: oficial && Number(oficial.promedio) > 0 ? Number(oficial.promedio) : state.rates.USD,
        EUR: eurRate,
        USDT: paralelo && Number(paralelo.promedio) > 0 ? Number(paralelo.promedio) : state.rates.USDT,
        updatedAt: new Date().toLocaleTimeString("es-VE", {
          hour: "2-digit",
          minute: "2-digit"
        }),
        hasLiveBaseline: true
      };

      const changes = [];
      if (prevRates.hasLiveBaseline) {
        ["USD", "EUR", "USDT"].forEach((key) => {
          const diff = nextRates[key] - prevRates[key];
          if (Math.abs(diff) >= RATE_EPSILON) {
            changes.push({ key, prev: prevRates[key], next: nextRates[key], diff });
          }
        });
      }

      state.rates = nextRates;
      try {
        localStorage.setItem(STORAGE_KEYS.rates, JSON.stringify(nextRates));
      } catch (_) {}

      updateUI();

      if (changes.length > 0) {
        notifyRateChanges(changes);
      } else if (showFeedback) {
        setStatus(`Tasas sin cambios (${nextRates.updatedAt})`, "success");
      }
    } catch (_) {
      updateUI();
      if (showFeedback) {
        setStatus("Sin conexión a API; usando última tasa guardada.", "error");
      }
    } finally {
      state.isLoadingRates = false;
    }
  }

  function startAutoRefresh() {
    stopAutoRefresh();
    state.autoRefreshTimer = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchRates(false);
      }
    }, AUTO_REFRESH_MS);
  }

  function stopAutoRefresh() {
    if (state.autoRefreshTimer !== null) {
      clearInterval(state.autoRefreshTimer);
      state.autoRefreshTimer = null;
    }
  }

  function runSplashIntro(force = false) {
    let alreadySeen = false;
    try {
      alreadySeen = sessionStorage.getItem(STORAGE_KEYS.splashSeen) === "1";
    } catch (_) {}

    if (alreadySeen && !force) {
      els.splash.classList.add("is-hidden");
      els.shell.classList.remove("is-blurred");
      return;
    }

    els.shell.classList.add("is-blurred");
    els.splash.classList.remove("is-hidden");

    const bloom = els.splash.querySelector(".splash-bloom");
    const brand = els.splash.querySelector(".splash-brand");
    [bloom, brand].forEach((node) => {
      if (!node) return;
      node.style.animation = "none";
      void node.offsetHeight;
      node.style.animation = "";
    });

    setTimeout(() => {
      els.splash.classList.add("is-hidden");
      els.shell.classList.remove("is-blurred");
      try {
        sessionStorage.setItem(STORAGE_KEYS.splashSeen, "1");
      } catch (_) {}
    }, 1750);
  }

  function markUserInteraction() {
    if (state.userInteracted) return;
    state.userInteracted = true;
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
  }

  function bindEvents() {
    ["pointerdown", "keydown", "touchstart"].forEach((evt) => {
      document.addEventListener(evt, markUserInteraction, { once: true, passive: true });
    });

    els.modeButtons.forEach((btn) => {
      btn.addEventListener("click", () => applyViewMode(btn.dataset.mode));
    });

    els.tabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        state.converter = btn.dataset.converter;
        setStatus("");
        updateUI();
      });
    });

    els.amountInput.addEventListener("input", (e) => {
      state.amountText = e.target.value;
      updateUI();
    });

    els.customRateInput.addEventListener("input", (e) => {
      state.customRateText = e.target.value;
      try {
        localStorage.setItem(STORAGE_KEYS.customRate, state.customRateText);
      } catch (_) {}
      updateUI();
    });

    els.btnClear.addEventListener("click", () => {
      state.amountText = "";
      els.amountInput.value = "";
      els.amountInput.focus();
      setStatus("Campo borrado", "info");
      updateUI();
    });

    els.btnCopy.addEventListener("click", async () => {
      const amount = parseDecimal(state.amountText);
      const onlyNumber = formatNumber(amount * getActiveRate());

      try {
        await navigator.clipboard.writeText(onlyNumber);
        setStatus(`Copiado: ${onlyNumber}`, "success");
      } catch (_) {
        setStatus("No se pudo copiar automáticamente", "error");
      }
    });

    els.btnRefresh.addEventListener("click", () => {
      fetchRates(true);
    });

    els.btnShare.addEventListener("click", async () => {
      const amount = parseDecimal(state.amountText);
      const onlyNumber = formatNumber(amount * getActiveRate());

      if (navigator.share) {
        try {
          await navigator.share({
            title: "CambioYa",
            text: onlyNumber
          });
          setStatus(`Compartido: ${onlyNumber}`, "success");
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }

      try {
        await navigator.clipboard.writeText(onlyNumber);
        setStatus(`Copiado para compartir: ${onlyNumber}`, "success");
      } catch (_) {
        setStatus("Compartir no disponible en este navegador", "error");
      }
    });

    els.replayIntroBtn.addEventListener("click", () => {
      runSplashIntro(true);
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        fetchRates(false);
      }
    });
  }

  loadSavedState();
  bindEvents();
  updateUI();
  runSplashIntro(false);
  fetchRates(false);
  startAutoRefresh();
})();