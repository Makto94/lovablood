(() => {
  const TARGET_RATE = 16000;
  const MAX_SECONDS = 30;
  const MAX_SAMPLES = TARGET_RATE * MAX_SECONDS;
  const MAX_CLIP_BYTES = 12000000;
  const CSRF_HEADER = "x-phonema-demo";
  const CT_RAW_PCM = "application/x-phonema-pcm-f32";
  const COMMON_LANGS = ["en", "he", "it", "es", "fr", "de", "ar", "pt", "ru", "uk", "hi", "ja", "zh", "ko"];
  const SPACELESS_LANGS = new Set(["zh", "ja", "th", "lo", "km", "my", "bo"]);
  const TRANSCRIBE_TIMEOUT_MS = 120000;

  const badge = document.getElementById("model-badge");
  const badgeText = document.getElementById("model-badge-text");
  const missingBox = document.getElementById("missing-box");
  const missingHint = document.getElementById("missing-hint");
  const dropzone = document.getElementById("dropzone");
  const clipInput = document.getElementById("clip-input");
  const dzTitle = document.getElementById("dropzone-title");
  const dzSub = document.getElementById("dropzone-sub");
  const langSelect = document.getElementById("lang-select");
  const transcribeBtn = document.getElementById("transcribe-btn");
  const cancelBtn = document.getElementById("cancel-btn");
  const statusLine = document.getElementById("status-line");
  const promptBox = document.getElementById("prompt-box");
  const appendMode = document.getElementById("append-mode");
  const copyBtn = document.getElementById("copy-btn");
  const clearBtn = document.getElementById("clear-btn");
  const runStats = document.getElementById("run-stats");
  const statLang = document.getElementById("stat-lang");
  const statClip = document.getElementById("stat-clip");
  const statTime = document.getElementById("stat-time");
  const statModel = document.getElementById("stat-model");

  let preparedPayload = null; // { body: ArrayBuffer, contentType: string, summary: string }
  let modelReady = false;
  let busy = false;
  let decodeSeq = 0;
  let activeController = null;
  let timedOut = false;
  let hasUserEdits = false;
  let lastPureAutoValue = ""; // string when box holds only auto-filled transcripts; null once user edits are preserved
  const langNames = new Map();

  function setStatus(message, kind = "") {
    statusLine.textContent = message;
    statusLine.className = kind ? `status-line is-${kind}` : "status-line";
  }

  function formatMiB(bytes) {
    return `${(bytes / (1024 * 1024)).toFixed(1)}\u00a0MiB`;
  }

  function renderHint(el, text) {
    el.textContent = "";
    const parts = text.split(/(--model PATH|PHONEMA_MODEL=PATH|\.\/experiments\/phonema\/download-model\.sh)/g);
    for (const part of parts) {
      if (part === "--model PATH" || part === "PHONEMA_MODEL=PATH" || part === "./experiments/phonema/download-model.sh") {
        const code = document.createElement("code");
        code.textContent = part;
        el.appendChild(code);
      } else if (part.length > 0) {
        el.appendChild(document.createTextNode(part));
      }
    }
  }

  function formatMs(ms) {
    if (ms < 1000) return `${ms} ms`;
    return `${(ms / 1000).toFixed(2)} s`;
  }

  function isRiffWave(buf) {
    if (buf.byteLength < 12) return false;
    const v = new Uint8Array(buf, 0, 12);
    return v[0] === 0x52 && v[1] === 0x49 && v[2] === 0x46 && v[3] === 0x46
      && v[8] === 0x57 && v[9] === 0x41 && v[10] === 0x56 && v[11] === 0x45;
  }

  function formatLangLabel(code) {
    if (!code) return "—";
    const name = langNames.get(code);
    return name ? `${name} (${code})` : code;
  }

  function populateLanguages(langs) {
    if (!Array.isArray(langs) || langs.length === 0) return;
    langNames.clear();
    for (const item of langs) {
      if (item && item.code && item.name) {
        langNames.set(item.code, item.name);
      }
    }
    const prev = langSelect.value || "auto";
    langSelect.textContent = "";

    const autoOpt = document.createElement("option");
    autoOpt.value = "auto";
    autoOpt.textContent = "Auto-detect";
    langSelect.appendChild(autoOpt);

    if (langs.length === 1) {
      const opt = document.createElement("option");
      opt.value = langs[0].code;
      opt.textContent = `${langs[0].name} (${langs[0].code})`;
      langSelect.appendChild(opt);
      langSelect.value = prev === langs[0].code ? prev : "auto";
      return;
    }

    const byCode = new Map(langs.map((l) => [l.code, l]));
    const commonGroup = document.createElement("optgroup");
    commonGroup.label = "Common";
    for (const code of COMMON_LANGS) {
      const item = byCode.get(code);
      if (!item) continue;
      const opt = document.createElement("option");
      opt.value = item.code;
      opt.textContent = `${item.name} (${item.code})`;
      commonGroup.appendChild(opt);
    }
    if (commonGroup.childElementCount > 0) {
      langSelect.appendChild(commonGroup);
    }

    const allGroup = document.createElement("optgroup");
    allGroup.label = `All Whisper languages (${langs.length})`;
    const sorted = [...langs].sort((a, b) => a.name.localeCompare(b.name));
    for (const item of sorted) {
      const opt = document.createElement("option");
      opt.value = item.code;
      opt.textContent = `${item.name} (${item.code})`;
      allGroup.appendChild(opt);
    }
    langSelect.appendChild(allGroup);

    langSelect.value = byCode.has(prev) ? prev : "auto";
  }

  function updateControls() {
    transcribeBtn.disabled = busy || !preparedPayload;
    transcribeBtn.textContent = busy ? "Transcribing locally…" : "Transcribe locally";
    transcribeBtn.setAttribute("aria-busy", busy ? "true" : "false");
    cancelBtn.hidden = !busy;
    cancelBtn.disabled = !busy;
    promptBox.setAttribute("aria-busy", busy ? "true" : "false");
    clipInput.disabled = busy;
    langSelect.disabled = busy;
  }

  async function refreshStatus() {
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      const data = await res.json();
      populateLanguages(data.languages);
      modelReady = Boolean(data.ready);
      if (modelReady) {
        badge.className = "badge badge-ok";
        badgeText.textContent = `Model ready · ${data.model_name} (${formatMiB(data.model_bytes)})`;
        missingBox.hidden = true;
      } else {
        badge.className = "badge badge-missing";
        badgeText.textContent = "No model loaded";
        renderHint(missingHint, data.missing_hint || "Start the demo with --model PATH to transcribe clips.");
        missingBox.hidden = false;
      }
    } catch {
      modelReady = false;
      badge.className = "badge badge-missing";
      badgeText.textContent = "Local server unreachable";
      setStatus("Could not reach the local server on 127.0.0.1.", "error");
    }
  }

  async function decodeInBrowser(file) {
    if (file.size === 0) {
      throw new Error("The selected file is empty.");
    }
    if (file.size > MAX_CLIP_BYTES * 4) {
      throw new Error("File is too large for a short 30 s clip.");
    }
    const rawBuf = await file.arrayBuffer();
    if (rawBuf.byteLength === 0) {
      throw new Error("The selected file is empty.");
    }

    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;

    if (OfflineCtx) {
      try {
        // Decode directly at 16 kHz to avoid double-resampling (e.g. 16 kHz -> 48 kHz -> 16 kHz).
        const decodeCtx = new OfflineCtx(1, 1, TARGET_RATE);
        const decoded = await decodeCtx.decodeAudioData(rawBuf.slice(0));
        if (!(decoded.duration > 0)) {
          throw new Error("The audio clip is empty.");
        }
        const targetFrames = Math.round(decoded.duration * TARGET_RATE);
        if (targetFrames > MAX_SAMPLES) {
          const shown = (Math.ceil(decoded.duration * 100) / 100).toFixed(2);
          throw new Error(`Clip is ${shown} s long; the limit is ${MAX_SECONDS} s.`);
        }
        let mono;
        if (decoded.sampleRate === TARGET_RATE && decoded.numberOfChannels === 1) {
          mono = decoded.getChannelData(0);
        } else {
          const offline = new OfflineCtx(1, Math.max(1, targetFrames), TARGET_RATE);
          const src = offline.createBufferSource();
          src.buffer = decoded;
          src.connect(offline.destination);
          src.start(0);
          const rendered = await offline.startRendering();
          mono = rendered.getChannelData(0);
        }
        const copy = new Float32Array(mono.length);
        copy.set(mono);
        return {
          body: copy.buffer,
          contentType: CT_RAW_PCM,
          summary: `${decoded.duration.toFixed(2)}\u00a0s · decoded in browser to 16\u00a0kHz mono`,
        };
      } catch (err) {
        if (err && typeof err.message === "string" && (err.message.includes("limit is") || err.message.includes("empty"))) {
          throw err;
        }
        // Only fall back to sending raw bytes if the file is a RIFF/WAVE clip within the upload cap.
      }
    }

    if (isRiffWave(rawBuf)) {
      if (rawBuf.byteLength > MAX_CLIP_BYTES) {
        throw new Error(`WAV file exceeds the ${MAX_CLIP_BYTES / 1000000} MB in-memory upload limit.`);
      }
      return {
        body: rawBuf,
        contentType: "audio/wav",
        summary: `${(rawBuf.byteLength / 1024).toFixed(1)}\u00a0KB WAV · ready to decode locally`,
      };
    }

    throw new Error("Unsupported or unreadable audio file. Pick a short WAV, MP3, OGG, FLAC, M4A, or WebM clip.");
  }

  async function handleFile(file) {
    if (!file || busy) return;
    const seq = ++decodeSeq;
    preparedPayload = null;
    updateControls();
    dzTitle.textContent = file.name;
    dzSub.textContent = "Decoding locally in your browser…";
    setStatus("Decoding clip in memory…");

    try {
      const payload = await decodeInBrowser(file);
      if (seq !== decodeSeq) return;
      preparedPayload = payload;
      dzSub.textContent = payload.summary;
      setStatus(
        modelReady
          ? "Ready. Click “Transcribe locally” to turn this clip into editable text."
          : "Clip decoded locally. Start the server with --model PATH to transcribe.",
      );
    } catch (err) {
      if (seq !== decodeSeq) return;
      preparedPayload = null;
      dzSub.textContent = "Pick another clip (up to 30 s)";
      setStatus(err instanceof Error ? err.message : "Could not read that audio file.", "error");
    }
    updateControls();
  }

  async function runTranscribe() {
    if (!preparedPayload || busy) return;
    const controller = new AbortController();
    activeController = controller;
    timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, TRANSCRIBE_TIMEOUT_MS);
    busy = true;
    updateControls();
    setStatus("Transcribing locally on your CPU…");

    try {
      const lang = encodeURIComponent(langSelect.value || "auto");
      const res = await fetch(`/api/transcribe?lang=${lang}`, {
        method: "POST",
        headers: {
          "content-type": preparedPayload.contentType,
          [CSRF_HEADER]: "1",
        },
        body: preparedPayload.body,
        signal: controller.signal,
      });
      const rawText = await res.text();
      let data = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!res.ok) {
        const detail = data
          ? (data.hint || data.error || `Server returned ${res.status}.`)
          : `Server returned HTTP ${res.status}${rawText ? `: ${rawText.slice(0, 120)}` : "."}`;
        setStatus(detail, "error");
        return;
      }

      const words = ((data && data.text) || "").trim();
      const effectiveLang = (data && data.detected_lang) || langSelect.value || "";
      const currentBox = promptBox.value;
      const existingTrimmed = currentBox.trim();
      if (lastPureAutoValue === null && existingTrimmed.length > 0) {
        hasUserEdits = true;
      } else if (lastPureAutoValue !== null && currentBox !== lastPureAutoValue && existingTrimmed.length > 0) {
        hasUserEdits = true;
      }
      const preservedEdits = !appendMode.checked && hasUserEdits && existingTrimmed.length > 0;
      const shouldAppend = (appendMode.checked || hasUserEdits) && existingTrimmed.length > 0;
      if (shouldAppend) {
        if (words) {
          const prevChar = existingTrimmed[existingTrimmed.length - 1] || "";
          const prevIsAscii = /^[\x00-\x7F]$/.test(prevChar);
          const needNoSpace = SPACELESS_LANGS.has(effectiveLang) && !prevIsAscii;
          const sepToUse = /\s$/.test(currentBox) ? "" : (needNoSpace ? "" : " ");
          if (typeof promptBox.setRangeText === "function") {
            promptBox.setRangeText(`${sepToUse}${words}`, currentBox.length, currentBox.length, "preserve");
          } else {
            promptBox.value = `${currentBox}${sepToUse}${words}`;
          }
        }
        lastPureAutoValue = hasUserEdits ? null : promptBox.value;
      } else {
        promptBox.value = words;
        hasUserEdits = false;
        lastPureAutoValue = promptBox.value;
      }
      if (document.activeElement !== promptBox) {
        promptBox.focus();
      }

      statLang.textContent = formatLangLabel(data && data.detected_lang);
      statClip.textContent = formatMs((data && data.duration_ms) || 0);
      statTime.textContent = formatMs((data && data.transcribe_ms) || 0);
      statModel.textContent = (data && data.model_name) || "—";
      runStats.hidden = false;

      if (words.length === 0) {
        setStatus(
          shouldAppend
            ? "Finished with empty text; kept your existing text in the box."
            : "Finished, but Phonema returned empty text for this clip.",
          "ok",
        );
      } else if (preservedEdits) {
        setStatus(
          `Done in ${formatMs((data && data.transcribe_ms) || 0)}. Kept your edits and appended the new transcript.`,
          "ok",
        );
      } else {
        setStatus(
          `Done in ${formatMs((data && data.transcribe_ms) || 0)}. Review and edit the text below.`,
          "ok",
        );
      }
    } catch (err) {
      if (err && err.name === "AbortError") {
        if (timedOut) {
          setStatus("Transcription timed out after 120 s.", "error");
        } else {
          setStatus("Stopped waiting in this browser. The server may still be finishing the previous clip, so a new run may wait behind it.");
        }
      } else {
        setStatus("Could not reach the local server on 127.0.0.1.", "error");
      }
    } finally {
      clearTimeout(timer);
      activeController = null;
      timedOut = false;
      busy = false;
      updateControls();
    }
  }

  clipInput.addEventListener("change", () => {
    const file = clipInput.files && clipInput.files[0];
    clipInput.value = "";
    if (file) handleFile(file);
  });

  dropzone.addEventListener("dragover", (e) => {
    if (busy) return;
    e.preventDefault();
    dropzone.classList.add("is-over");
  });

  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("is-over");
  });

  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("is-over");
    if (busy) return;
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  transcribeBtn.addEventListener("click", runTranscribe);

  cancelBtn.addEventListener("click", () => {
    if (activeController) activeController.abort();
  });

  copyBtn.addEventListener("click", async () => {
    if (!promptBox.value) return;
    try {
      await navigator.clipboard.writeText(promptBox.value);
      setStatus("Copied prompt text to clipboard.", "ok");
    } catch {
      promptBox.select();
      setStatus("Selected text — press Ctrl/Cmd+C to copy.");
    }
  });

  promptBox.addEventListener("input", () => {
    const val = promptBox.value;
    if (val.trim().length === 0) {
      hasUserEdits = false;
      lastPureAutoValue = "";
    } else if (lastPureAutoValue !== null && val === lastPureAutoValue) {
      hasUserEdits = false;
    } else {
      hasUserEdits = true;
    }
  });

  clearBtn.addEventListener("click", () => {
    promptBox.value = "";
    hasUserEdits = false;
    lastPureAutoValue = "";
    promptBox.focus();
    setStatus("Cleared.");
  });

  refreshStatus();
})();
