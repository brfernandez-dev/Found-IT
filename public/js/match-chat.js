// public/js/match-chat.js - live chat + voice recorder for /matches/:id
(function () {
  var root = document.getElementById("match-chat");
  if (!root) return;

  var matchId = root.getAttribute("data-match-id");
  var lastId = Number(root.getAttribute("data-last-id")) || 0;
  var canSend = root.getAttribute("data-can-send") === "1";
  var MAX_SECONDS = Number(root.getAttribute("data-max-seconds")) || 120;

  var list = document.getElementById("match-list");
  var empty = document.getElementById("match-empty");
  var form = document.getElementById("match-form");

  function scrollDown() {
    if (list) list.scrollTop = list.scrollHeight;
  }
  scrollDown();

  // ---------- show new messages ----------
  function fmt(sec) {
    sec = Math.max(0, Math.round(sec));
    return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0");
  }

  function renderMessage(m) {
    if (list.querySelector('[data-id="' + m.id + '"]')) return;

    var li = document.createElement("li");
    li.className = "cm-msg " + (m.mine ? "is-mine" : "is-theirs") + (m.is_staff ? " is-staff" : "");
    li.setAttribute("data-id", m.id);

    var meta = document.createElement("div");
    meta.className = "cm-meta";
    var name = document.createElement("strong");
    name.textContent = m.mine ? "You" : m.sender_name;
    meta.appendChild(name);
    if (m.role_label) {
      var role = document.createElement("span");
      role.className = "cm-role";
      role.textContent = m.role_label;
      meta.appendChild(role);
    }
    li.appendChild(meta);

    if (m.body) {
      var p = document.createElement("p");
      p.textContent = m.body; // textContent: walang HTML injection
      li.appendChild(p);
    }

    if (m.has_voice) {
      var audio = document.createElement("audio");
      audio.className = "match-audio";
      audio.controls = true;
      audio.preload = "none";
      audio.src = "/matches/" + matchId + "/voice/" + m.id;
      li.appendChild(audio);
      if (m.audio_seconds) {
        var len = document.createElement("span");
        len.className = "match-audio-len";
        len.textContent = "🎤 " + fmt(m.audio_seconds);
        li.appendChild(len);
      }
    }

    var time = document.createElement("time");
    time.setAttribute("datetime", m.created_at);
    time.textContent = m.time_label;
    li.appendChild(time);

    list.appendChild(li);
    if (empty) empty.hidden = true;
    if (m.id > lastId) lastId = m.id;
  }

  var polling = false;
  function poll() {
    if (polling || !list) return Promise.resolve();
    polling = true;
    return fetch("/matches/" + matchId + "/messages.json?after=" + lastId, {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data) return;
        var nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
        data.messages.forEach(renderMessage);
        if (data.messages.length && nearBottom) scrollDown();
        if (data.closed && canSend) window.location.reload(); // nag-sarado ang usapan
      })
      .catch(function () {})
      .then(function () { polling = false; });
  }
  setInterval(function () { if (!document.hidden) poll(); }, 6000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) poll(); });

  if (!form || !canSend) return;

  // ---------- voice recorder ----------
  var body = document.getElementById("match-body");
  var duration = document.getElementById("match-duration");
  var voiceBox = document.getElementById("match-voice");
  var recBtn = document.getElementById("voice-record");
  var stopBtn = document.getElementById("voice-stop");
  var timerEl = document.getElementById("voice-timer");
  var preview = document.getElementById("voice-preview");
  var previewAudio = document.getElementById("voice-audio");
  var discardBtn = document.getElementById("voice-discard");
  var hint = document.getElementById("voice-hint");
  var sendBtn = document.getElementById("match-send");
  var defaultHint = hint ? hint.textContent : "";

  var recorder = null, stream = null, chunks = [], ticker = null, startedAt = 0;
  var voiceBlob = null, voiceExt = "webm";

  function setHint(text, isError) {
    if (!hint) return;
    hint.textContent = text || defaultHint;
    hint.classList.toggle("is-error", Boolean(isError));
  }

  var supported = voiceBox && window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
  if (supported) voiceBox.hidden = false;

  function pickMime() {
    var options = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
    for (var i = 0; i < options.length; i++) {
      if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(options[i])) return options[i];
    }
    return "";
  }

  function stopTracks() {
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null;
  }

  function resetVoice() {
    voiceBlob = null;
    chunks = [];
    if (previewAudio && previewAudio.src) { URL.revokeObjectURL(previewAudio.src); previewAudio.removeAttribute("src"); }
    if (preview) preview.hidden = true;
    if (recBtn) recBtn.hidden = false;
    if (duration) duration.value = "0";
    setHint("");
  }

  function finishRecording() {
    clearInterval(ticker);
    stopTracks();
    if (timerEl) timerEl.hidden = true;
    if (stopBtn) stopBtn.hidden = true;

    var type = (recorder && recorder.mimeType) || "audio/webm";
    voiceExt = /mp4/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : "webm";
    voiceBlob = new Blob(chunks, { type: type });

    if (!voiceBlob.size) { resetVoice(); setHint("Walang naitala. Subukan ulit.", true); return; }

    duration.value = String(Math.round((Date.now() - startedAt) / 1000));
    previewAudio.src = URL.createObjectURL(voiceBlob);
    preview.hidden = false;
    recBtn.hidden = true;
    setHint("Pakinggan muna, tapos pindutin ang Send.");
  }

  if (supported) {
    recBtn.addEventListener("click", function () {
      resetVoice();
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
        stream = s;
        var mime = pickMime();
        try {
          recorder = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
        } catch (e) {
          stopTracks();
          setHint("Hindi suportado ng browser mo ang pag-record.", true);
          return;
        }
        chunks = [];
        recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        recorder.onstop = finishRecording;
        recorder.start();
        startedAt = Date.now();
        recBtn.hidden = true;
        stopBtn.hidden = false;
        timerEl.hidden = false;
        ticker = setInterval(function () {
          var s2 = (Date.now() - startedAt) / 1000;
          timerEl.textContent = "● " + fmt(s2);
          if (s2 >= MAX_SECONDS && recorder.state === "recording") recorder.stop();
        }, 250);
      }).catch(function () {
        setHint("Kailangan ang pahintulot sa microphone para mag-record.", true);
      });
    });

    stopBtn.addEventListener("click", function () {
      if (recorder && recorder.state === "recording") recorder.stop();
    });

    discardBtn.addEventListener("click", resetVoice);
  }

  // ---------- send (text and/or voice) without reloading ----------
  form.addEventListener("submit", function (e) {
    if (!window.fetch || !window.FormData) return; // lumang browser: normal form POST
    if (recorder && recorder.state === "recording") { e.preventDefault(); setHint("I-stop muna ang recording.", true); return; }

    var text = body.value.trim();
    if (!text && !voiceBlob) { e.preventDefault(); setHint("Mag-type ng mensahe o mag-record ng voice.", true); return; }

    e.preventDefault();
    var data = new FormData(form);
    if (voiceBlob) data.append("voice", voiceBlob, "voice." + voiceExt);

    sendBtn.disabled = true;
    fetch(form.action, {
      method: "POST",
      body: data,
      credentials: "same-origin",
      headers: { "X-Requested-With": "fetch", Accept: "application/json" },
    })
      .then(function (r) { return r.json().catch(function () { return { ok: false, message: "Hindi naipadala." }; }); })
      .then(function (res) {
        if (!res.ok) { setHint(res.message || "Hindi naipadala.", true); return; }
        body.value = "";
        resetVoice();
        return poll().then(scrollDown);
      })
      .catch(function () { setHint("Walang koneksyon. Subukan ulit.", true); })
      .then(function () { sendBtn.disabled = false; });
  });
})();
