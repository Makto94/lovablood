(() => {
  const TARGET_RATE = 16000;
  const MAX_SECONDS = 30;
  const CSRF_HEADER = "x-phonema-demo";
  const CT_RAW_PCM = "application/x-phonema-pcm-f32";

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

  let selectedFile = null;
  let preparedPayload = null; // { body: ArrayBuffer, contentType: string, summary: string }
  let busy = false;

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

  function updateButton() {
    transcribeBtn.disabled = busy || !preparedPayload;
    transcribeBtn.textContent = busy ? "Transcribing locally…" : "Transcribe locally";
  }

  async function refreshStatus() {
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      const data = await res.json();
      if (data.ready) {
        badge.className = "badge badge-ok";
        badgeText.textContent = `Model ready · ${data.model_name} (${formatMiB(data.model_bytes)})`;
        missingBox.hidden = true;
      } else {
        badge.className = "badge badge-missing";
        badgeText.textContent = "No model loaded";
        missingHint.textContent = "";
        renderHint(missingHint, data.missing_hint || "Start the demo with --model PATH to transcribe clips.");
        missingBox.hidden = false;
      }
    } catch {
      badge.className = "badge badge-missing";
      badgeText.textContent = "Local server unreachable";
      setStatus("Could not reach the local server on 127.0.0.1.", "error");
    }
  }

  async function decodeInBrowser(file) {
    const rawBuf = await file.arrayBuffer();
    if (rawBuf.byteLength === 0) {
      throw new Error("The selected file is empty.");
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;

    if (AudioCtx && OfflineCtx) {
      const ctx = new AudioCtx();
      try {
        const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
        if (decoded.duration > MAX_SECONDS + 0.05) {
          throw new Error(`Clip is ${decoded.duration.toFixed(1)} s long; the limit is ${MAX_SECONDS} s.`);
        }
        const targetFrames = Math.max(1, Math.round(decoded.duration * TARGET_RATE));
        const offline = new OfflineCtx(1, targetFrames, TARGET_RATE);
        const src = offline.createBufferSource();
        src.buffer = decoded;
        src.connect(offline.destination);
        src.start(0);
        const rendered = await offline.startRendering();
        const mono = rendered.getChannelData(0);
        const copy = new Float32Array(mono.length);
        copy.set(mono);
        return {
          body: copy.buffer,
          contentType: CT_RAW_PCM,
          summary: `${decoded.duration.toFixed(2)}\u00a0s · resampled in browser to 16\u00a0kHz mono`,
        };
      } catch (err) {
        if (err && typeof err.message === "string" && err.message.includes("limit is")) {
          throw err;
        }
        // Fall back to sending raw bytes so the local Blood server can decode WAV or return a structured 400.
      } finally {
        await ctx.close().catch(() => {});
      }
    }

    const lower = (file.name || "").toLowerCase();
    const contentType = file.type || (lower.endsWith(".wav") ? "audio/wav" : "application/octet-stream");
    return {
      body: rawBuf,
      contentType,
      summary: `${(rawBuf.byteLength / 1024).toFixed(1)}\u00a0KB · ready to decode locally`,
    };
  }

  async function handleFile(file) {
    if (!file) return;
    selectedFile = file;
    preparedPayload = null;
    updateButton();
    dzTitle.textContent = file.name;
    dzSub.textContent = "Decoding locally in your browser…";
    setStatus("Decoding clip in memory…");

    try {
      preparedPayload = await decodeInBrowser(file);
      dzSub.textContent = preparedPayload.summary;
      setStatus("Ready. Click “Transcribe locally” to turn this clip into editable text.");
    } catch (err) {
      preparedPayload = null;
      dzSub.textContent = "Pick another clip (up to 30 s)";
      setStatus(err instanceof Error ? err.message : "Could not read that audio file.", "error");
    }
    updateButton();
  }

  async function runTranscribe() {
    if (!preparedPayload || busy) return;
    busy = true;
    updateButton();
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
      });
      const data = await res.json();
      if (!res.ok) {
        const detail = data.hint ? `${data.error} ${data.hint}` : (data.error || `Server returned ${res.status}`);
        setStatus(detail, "error");
        return;
      }

      const words = (data.text || "").trim();
      if (appendMode.checked && promptBox.value.trim().length > 0) {
        promptBox.value = words ? `${promptBox.value.trim()} ${words}` : promptBox.value;
      } else {
        promptBox.value = words;
      }
      promptBox.focus();

      statLang.textContent = data.detected_lang || "—";
      statClip.textContent = formatMs(data.duration_ms || 0);
      statTime.textContent = formatMs(data.transcribe_ms || 0);
      statModel.textContent = data.model_name || "—";
      runStats.hidden = false;

      setStatus(
        words.length > 0
          ? `Done in ${formatMs(data.transcribe_ms || 0)}. Review and edit the text below.`
          : "Finished, but Phonema returned empty text for this clip.",
        "ok",
      );
    } catch {
      setStatus("Could not reach the local server on 127.0.0.1.", "error");
    } finally {
      busy = false;
      updateButton();
    }
  }

  clipInput.addEventListener("change", () => {
    const file = clipInput.files && clipInput.files[0];
    if (file) handleFile(file);
  });

  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("is-over");
  });

  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("is-over");
  });

  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("is-over");
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  transcribeBtn.addEventListener("click", runTranscribe);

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

  clearBtn.addEventListener("click", () => {
    promptBox.value = "";
    promptBox.focus();
    setStatus("Cleared.");
  });

  refreshStatus();
})();
