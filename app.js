(() => {
  const RATES_STORAGE_KEY = "cambioya_rates_v1";
  const CUSTOM_RATE_KEY = "cambioya_custom_rate_v1";
  const PM_STORAGE_KEY = "cambioya_pago_movil_v1";

  const FALLBACK_RATES = {
    USD: 50,
    EUR: 54,
    USDT: 52
  };

  const BANK_PORTALS = {
    bdv: { name: "Banco de Venezuela", url: "https://bdvenlinea.banvenez.com/" },
    mercantil: { name: "Mercantil", url: "https://www30.mercantilbanco.com/" },
    bancamiga: { name: "Bancamiga", url: "https://online.bancamiga.com/" }
  };

  const SYMBOLS = {
    USD: "$",
    EUR: "€",
    USDT: "₮",
    CUSTOM: "★"
  };

  const LABELS = {
    USD: "USD",
    EUR: "EUR",
    USDT: "USDT",
    CUSTOM: "MI TASA"
  };

  let activeConverter = "USD";
  let rates = { ...FALLBACK_RATES };
  let customRate = 0;
  let userInteracted = false;

  const splashOverlay = document.getElementById("splash-overlay");
  const appShell = document.getElementById("app-shell");
  const amountInput = document.getElementById("amount-input");
  const currencySymbol = document.getElementById("currency-symbol");
  const rateLabel = document.getElementById("rate-label");
  const resultValue = document.getElementById("result-value");
  const statusMessage = document.getElementById("status-message");
  const customRatePanel = document.getElementById("custom-rate-panel");
  const customRateInput = document.getElementById("custom-rate-input");

  function markUserInteraction() {
    userInteracted = true;
  }

  function playAlertSound() {
    if (!userInteracted) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.value = 0.04;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } catch (_) {}
  }

  function setStatus(msg, type = "info") {
    if (!statusMessage) return;
    statusMessage.textContent = msg;
    statusMessage.classList.toggle("is-error", type === "error");
  }

  function parseNumber(raw) {
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
    const cleaned = String(raw || "")
      .trim()
      .replace(/\s+/g, "")
      .replace(/\.(?=\d{3}(?:,|$))/g, "")
      .replace(",", ".");
    const val = Number(cleaned);
    return Number.isFinite(val) ? val : 0;
  }

  function formatBs(num) {
    return num.toLocaleString("es-VE", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function getActiveRate() {
    if (activeConverter === "CUSTOM") return customRate;
    return rates[activeConverter] || FALLBACK_RATES[activeConverter] || 0;
  }

  function updateConversion() {
    const amount = parseNumber(amountInput && amountInput.value);
    const rate = getActiveRate();
    const total = amount * rate;

    if (currencySymbol) {
      currencySymbol.textContent = SYMBOLS[activeConverter] || "$";
    }
    if (rateLabel) {
      rateLabel.textContent = rate > 0
        ? `Cambio de ${LABELS[activeConverter]} a BS: ${formatBs(rate)}`
        : `Cambio de ${LABELS[activeConverter]} a BS: Configura tu tasa`;
    }
    if (resultValue) {
      resultValue.textContent = `Bs ${formatBs(total)}`;
    }
  }

  function loadStoredRates() {
    try {
      const saved = JSON.parse(localStorage.getItem(RATES_STORAGE_KEY) || "null");
      if (saved && saved.USD && saved.EUR && saved.USDT) {
        rates = { ...FALLBACK_RATES, ...saved };
      }
      const savedCustom = parseNumber(localStorage.getItem(CUSTOM_RATE_KEY));
      if (savedCustom > 0) {
        customRate = savedCustom;
        if (customRateInput) customRateInput.value = formatBs(customRate);
      }
    } catch (_) {}
  }

  async function fetchRates(notifyOnChange = false) {
    try {
      const res = await fetch("https://ve.dolarapi.com/v1/dolares", { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP");
      const data = await res.json();
      const next = { ...rates };

      if (Array.isArray(data)) {
        const oficial = data.find((x) => x.fuente === "oficial");
        const paralelo = data.find((x) => x.fuente === "paralelo");
        if (oficial && oficial.promedio) next.USD = Number(oficial.promedio);
        if (paralelo && paralelo.promedio) next.USDT = Number(paralelo.promedio);
      }

      try {
        const eurRes = await fetch("https://ve.dolarapi.com/v1/euros", { cache: "no-store" });
        if (eurRes.ok) {
          const eurData = await eurRes.json();
          const eurObj = Array.isArray(eurData)
            ? eurData.find((x) => x.fuente === "oficial") || eurData[0]
            : eurData;
          if (eurObj && eurObj.promedio) next.EUR = Number(eurObj.promedio);
        }
      } catch (_) {}

      const changed =
        Math.abs(next.USD - rates.USD) > 0.001 ||
        Math.abs(next.EUR - rates.EUR) > 0.001 ||
        Math.abs(next.USDT - rates.USDT) > 0.001;

      rates = next;
      localStorage.setItem(RATES_STORAGE_KEY, JSON.stringify(rates));
      updateConversion();
      setStatus("Tasas actualizadas", "success");

      if (notifyOnChange && changed) {
        playAlertSound();
        if ("Notification" in window && Notification.permission === "granted") {
          new Notification("CambioYa", { body: "Se detectó una actualización en las tasas." });
        }
      }
    } catch (_) {
      updateConversion();
      setStatus("Usando respaldo local", "error");
    }
  }

  function runSplash() {
    if (!splashOverlay || !appShell) return;
    splashOverlay.classList.remove("is-done");
    appShell.classList.add("is-blurred");
    setTimeout(() => {
      splashOverlay.classList.add("is-done");
      appShell.classList.remove("is-blurred");
    }, 900);
  }

  document.querySelectorAll(".mode-btn[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      markUserInteraction();
      document.querySelectorAll(".mode-btn[data-mode]").forEach((b) => b.classList.remove("is-active"));
      btn.classList.add("is-active");
      document.documentElement.dataset.viewMode = btn.dataset.mode || "auto";
    });
  });

  document.querySelectorAll(".tab-btn[data-converter]").forEach((tab) => {
    tab.addEventListener("click", () => {
      markUserInteraction();
      activeConverter = tab.dataset.converter || "USD";
      document.querySelectorAll(".tab-btn[data-converter]").forEach((t) => {
        const isActive = t === tab;
        t.classList.toggle("is-active", isActive);
        t.setAttribute("aria-selected", String(isActive));
      });
      if (customRatePanel) {
        customRatePanel.classList.toggle("is-hidden", activeConverter !== "CUSTOM");
      }
      updateConversion();
    });
  });

  if (amountInput) {
    amountInput.addEventListener("input", () => {
      markUserInteraction();
      updateConversion();
    });
  }

  if (customRateInput) {
    customRateInput.addEventListener("input", () => {
      markUserInteraction();
      customRate = parseNumber(customRateInput.value);
      localStorage.setItem(CUSTOM_RATE_KEY, String(customRate));
      updateConversion();
    });
  }

  const btnClear = document.getElementById("btn-clear");
  if (btnClear && amountInput) {
    btnClear.addEventListener("click", () => {
      markUserInteraction();
      amountInput.value = "";
      amountInput.focus();
      updateConversion();
    });
  }

  const btnCopy = document.getElementById("btn-copy");
  if (btnCopy) {
    btnCopy.addEventListener("click", async () => {
      markUserInteraction();
      const pureNumber = formatBs(parseNumber(amountInput && amountInput.value) * getActiveRate());
      try {
        await navigator.clipboard.writeText(pureNumber);
        setStatus("Copiado", "success");
      } catch (_) {
        setStatus("No se pudo copiar", "error");
      }
    });
  }

  const btnRefresh = document.getElementById("btn-refresh");
  if (btnRefresh) {
    btnRefresh.addEventListener("click", () => {
      markUserInteraction();
      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
      setStatus("Actualizando...", "info");
      fetchRates(false);
    });
  }

  const btnShare = document.getElementById("btn-share");
  if (btnShare) {
    btnShare.addEventListener("click", async () => {
      markUserInteraction();
      const pureNumber = formatBs(parseNumber(amountInput && amountInput.value) * getActiveRate());
      if (navigator.share) {
        try {
          await navigator.share({ text: pureNumber });
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }
      try {
        await navigator.clipboard.writeText(pureNumber);
        setStatus("Copiado para compartir", "success");
      } catch (_) {
        setStatus("No se pudo compartir", "error");
      }
    });
  }

  const replayBtn = document.getElementById("replay-intro-btn");
  if (replayBtn) {
    replayBtn.addEventListener("click", () => {
      markUserInteraction();
      runSplash();
    });
  }

  document.querySelectorAll(".bank-btn[data-bank]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const bank = BANK_PORTALS[btn.dataset.bank];
      if (!bank) return;
      markUserInteraction();
      setStatus(`Abriendo ${bank.name}...`, "info");
      window.open(bank.url, "_blank", "noopener,noreferrer");
    });
  });

  const pmEls = {
    bank: document.getElementById("pm-bank"),
    phone: document.getElementById("pm-phone"),
    id: document.getElementById("pm-id"),
    btnShare: document.getElementById("btn-pm-share"),
    btnQr: document.getElementById("btn-pm-qr"),
    qrBox: document.getElementById("pm-qr-box"),
    qrCanvas: document.getElementById("pm-qr-canvas"),
    qrSummary: document.getElementById("pm-qr-summary"),
    btnQrDownload: document.getElementById("btn-pm-qr-download"),
    btnQrClose: document.getElementById("btn-pm-qr-close")
  };

  function loadPaymentDetails() {
    if (!pmEls.bank || !pmEls.phone || !pmEls.id) return;
    try {
      const saved = JSON.parse(localStorage.getItem(PM_STORAGE_KEY) || "{}");
      pmEls.bank.value = saved.bank || "";
      pmEls.phone.value = saved.phone || "";
      pmEls.id.value = saved.id || "";
    } catch (_) {}
  }

  function savePaymentDetails() {
    if (!pmEls.bank || !pmEls.phone || !pmEls.id) return { bank: "", phone: "", id: "" };
    const payload = {
      bank: pmEls.bank.value.trim(),
      phone: pmEls.phone.value.trim(),
      id: pmEls.id.value.trim()
    };
    try {
      localStorage.setItem(PM_STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {}
    return payload;
  }

  function buildPaymentText() {
    const { bank, phone, id } = savePaymentDetails();
    if (!bank && !phone && !id) return "";
    return [
      "Datos Pago Móvil",
      bank ? `Banco: ${bank}` : null,
      phone ? `Teléfono: ${phone}` : null,
      id ? `Cédula: ${id}` : null
    ].filter(Boolean).join("\n");
  }

  function buildQrMatrix(text) {
    const bytes = new TextEncoder().encode(text);
    const specs = [
      { ver: 1, size: 21, total: 26, ec: 7, cap: 17 },
      { ver: 2, size: 25, total: 44, ec: 10, cap: 32 },
      { ver: 3, size: 29, total: 70, ec: 15, cap: 53 },
      { ver: 4, size: 33, total: 100, ec: 20, cap: 78 }
    ];
    const spec = specs.find((s) => bytes.length <= s.cap);
    if (!spec) return null;

    const dataCodewords = spec.total - spec.ec;
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    bytes.forEach((b) => pushBits(b, 8));
    pushBits(0, Math.min(4, dataCodewords * 8 - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      data.push(byte);
    }
    const pads = [0xec, 0x11];
    let pIdx = 0;
    while (data.length < dataCodewords) {
      data.push(pads[pIdx % 2]);
      pIdx++;
    }

    const exp = new Array(256);
    const log = new Array(256);
    let x = 1;
    for (let i = 0; i < 255; i++) {
      exp[i] = x;
      log[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : exp[(log[a] + log[b]) % 255]);

    let gen = [1];
    for (let i = 0; i < spec.ec; i++) {
      const next = new Array(gen.length + 1).fill(0);
      for (let j = 0; j < gen.length; j++) {
        next[j] ^= gen[j];
        next[j + 1] ^= gfMul(gen[j], exp[i]);
      }
      gen = next;
    }

    const ecc = new Array(spec.ec).fill(0);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ ecc[0];
      ecc.shift();
      ecc.push(0);
      for (let j = 0; j < spec.ec; j++) {
        ecc[j] ^= gfMul(gen[j + 1], factor);
      }
    }

    const cw = data.concat(ecc);
    const size = spec.size;
    const grid = Array.from({ length: size }, () => Array(size).fill(null));
    const reserved = Array.from({ length: size }, () => Array(size).fill(false));

    const placeFinder = (r, c) => {
      for (let dy = -1; dy <= 7; dy++) {
        for (let dx = -1; dx <= 7; dx++) {
          const rr = r + dy;
          const cc = c + dx;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          const isBorder = dy === -1 || dy === 7 || dx === -1 || dx === 7;
          const isOuter = dy === 0 || dy === 6 || dx === 0 || dx === 6;
          const isCenter = dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4;
          grid[rr][cc] = !isBorder && (isOuter || isCenter);
          reserved[rr][cc] = true;
        }
      }
    };

    placeFinder(0, 0);
    placeFinder(0, size - 7);
    placeFinder(size - 7, 0);

    if (spec.ver >= 2) {
      const pos = size - 7;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const rr = pos + dy;
          const cc = pos + dx;
          grid[rr][cc] = Math.max(Math.abs(dy), Math.abs(dx)) !== 1;
          reserved[rr][cc] = true;
        }
      }
    }

    for (let i = 8; i < size - 8; i++) {
      const val = i % 2 === 0;
      if (!reserved[6][i]) { grid[6][i] = val; reserved[6][i] = true; }
      if (!reserved[i][6]) { grid[i][6] = val; reserved[i][6] = true; }
    }
    grid[size - 8][8] = true;
    reserved[size - 8][8] = true;

    for (let i = 0; i < 9; i++) {
      if (i < size) { reserved[8][i] = true; reserved[i][8] = true; }
      if (i < 8) { reserved[8][size - 1 - i] = true; reserved[size - 1 - i][8] = true; }
    }

    let bitIdx = 0;
    const totalBits = cw.length * 8;
    let dir = -1;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let rowOffset = 0; rowOffset < size; rowOffset++) {
        const r = dir === -1 ? size - 1 - rowOffset : rowOffset;
        for (let cOffset = 0; cOffset < 2; cOffset++) {
          const c = col - cOffset;
          if (reserved[r][c]) continue;
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((cw[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx++;
          }
          if ((r + c) % 2 === 0) dark = !dark;
          grid[r][c] = dark;
        }
      }
      dir *= -1;
    }

    const fmtBits = [1,1,1,0,1,1,1,1,1,0,0,0,1,0,0];
    for (let i = 0; i < 6; i++) grid[8][i] = fmtBits[i] === 1;
    grid[8][7] = fmtBits[6] === 1;
    grid[8][8] = fmtBits[7] === 1;
    grid[7][8] = fmtBits[8] === 1;
    for (let i = 9; i < 15; i++) grid[14 - i][8] = fmtBits[i] === 1;
    for (let i = 0; i < 8; i++) grid[size - 1 - i][8] = fmtBits[i] === 1;
    for (let i = 8; i < 15; i++) grid[8][size - 15 + i] = fmtBits[i] === 1;

    return grid;
  }

  function renderPaymentQr(text) {
    if (!pmEls.qrCanvas || !pmEls.qrBox || !pmEls.qrSummary) return false;
    const matrix = buildQrMatrix(text);
    if (!matrix) return false;

    const ctx = pmEls.qrCanvas.getContext("2d");
    const canvasSize = pmEls.qrCanvas.width;
    const quiet = 2;
    const total = matrix.length + quiet * 2;
    const cell = canvasSize / total;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvasSize, canvasSize);
    ctx.fillStyle = "#0f172a";

    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix.length; c++) {
        if (matrix[r][c]) {
          ctx.fillRect(
            Math.floor((c + quiet) * cell),
            Math.floor((r + quiet) * cell),
            Math.ceil(cell),
            Math.ceil(cell)
          );
        }
      }
    }

    pmEls.qrSummary.textContent = text;
    pmEls.qrBox.classList.remove("is-hidden");
    return true;
  }

  loadPaymentDetails();

  [pmEls.bank, pmEls.phone, pmEls.id].forEach((input) => {
    if (!input) return;
    input.addEventListener("input", savePaymentDetails);
  });

  if (pmEls.btnShare) {
    pmEls.btnShare.addEventListener("click", async () => {
      markUserInteraction();
      const text = buildPaymentText();
      if (!text) {
        setStatus("Ingresa al menos banco, teléfono o cédula.", "error");
        return;
      }

      if (navigator.share) {
        try {
          await navigator.share({ title: "Datos Pago Móvil", text });
          setStatus("Datos bancarios compartidos", "success");
          return;
        } catch (err) {
          if (err && err.name === "AbortError") return;
        }
      }

      try {
        await navigator.clipboard.writeText(text);
        setStatus("Datos copiados para compartir", "success");
      } catch (_) {
        setStatus("No se pudieron compartir los datos", "error");
      }
    });
  }

  if (pmEls.btnQr) {
    pmEls.btnQr.addEventListener("click", () => {
      markUserInteraction();
      const text = buildPaymentText();
      if (!text) {
        setStatus("Completa los datos para generar el QR.", "error");
        return;
      }
      if (!renderPaymentQr(text)) {
        setStatus("Texto demasiado largo para el QR; usa Compartir.", "error");
        return;
      }
      setStatus("Código QR listo para escanear", "success");
    });
  }

  if (pmEls.btnQrDownload && pmEls.qrCanvas) {
    pmEls.btnQrDownload.addEventListener("click", () => {
      markUserInteraction();
      if (!pmEls.qrBox || pmEls.qrBox.classList.contains("is-hidden")) {
        setStatus("Primero genera el código QR.", "error");
        return;
      }

      try {
        const link = document.createElement("a");
        link.download = "cambioya-pago-movil-qr.png";
        link.href = pmEls.qrCanvas.toDataURL("image/png");
        document.body.appendChild(link);
        link.click();
        link.remove();
        setStatus("QR descargado en PNG", "success");
      } catch (_) {
        setStatus("No se pudo descargar el QR en este navegador", "error");
      }
    });
  }

  if (pmEls.btnQrClose && pmEls.qrBox) {
    pmEls.btnQrClose.addEventListener("click", () => {
      pmEls.qrBox.classList.add("is-hidden");
    });
  }

  loadStoredRates();
  updateConversion();
  runSplash();
  fetchRates(false);

  setInterval(() => {
    if (!document.hidden) fetchRates(true);
  }, 15 * 60 * 1000);
})();
