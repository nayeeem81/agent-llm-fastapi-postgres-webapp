// ==========================================
// 1. GLOBAL INSTANCES & STATE CONTAINERS
// ==========================================
let wsOriginal = null;
let wsModified = null;
let wsRegionsOriginal = null;
let wsRegionsModified = null;
let wordTimelineData = [];
let activeSyllableData = null;

let currentSkip = 0;
const recordsPerPage = 10;
let totalRecords = 0;

// Shared Web Audio API context & buffer cache for zero-disk-write live previews
let previewAudioCtx = null;
let activePreviewSource = null;
const wavBufferCache = new Map();

// Track active transaction contexts securely across modules
window.currentSentenceId = null;

document.addEventListener("DOMContentLoaded", () => {
    const originalContainer = document.getElementById('original-waveform');
    const modifiedContainer = document.getElementById('modified-waveform');

    if (originalContainer && modifiedContainer) {
        initWaveSurferEngines();
    } else {
        console.warn("WaveSurfer target container nodes missing in active DOM view layer.");
    }
});

// ==========================================
// 2. WAVESURFER INITIALIZATION LOGIC
// ==========================================
function initWaveSurferEngines() {
    wsOriginal = WaveSurfer.create({
        container: '#original-waveform',
        waveColor: '#4f4a85',
        progressColor: '#383351',
        height: 100
    });

    wsModified = WaveSurfer.create({
        container: '#modified-waveform',
        waveColor: '#00b4d8',
        progressColor: '#0077b6',
        height: 100
    });

    const Regions = window.WaveSurfer?.Regions || window.RegionsPlugin;
    if (Regions) {
        wsRegionsOriginal = wsOriginal.registerPlugin(Regions.create());
        wsRegionsModified = wsModified.registerPlugin(Regions.create());
    } else if (WaveSurfer.plugins?.regions) {
        wsRegionsOriginal = wsOriginal.registerPlugin(WaveSurfer.plugins.regions.create());
        wsRegionsModified = wsModified.registerPlugin(WaveSurfer.plugins.regions.create());
    } else {
        console.warn("WaveSurfer Regions plugin not loaded natively. Check script tags.");
    }

    console.log("WaveSurfer processing layers provisioned successfully.");
}

// ==========================================
// 3. WEB AUDIO LIVE PREVIEW ENGINE (NO DISK WRITE)
// ==========================================
async function previewAudioWithDSP(relativeWavPath, pitchShift = 0.0, gainDb = 0.0) {
    if (!relativeWavPath) return;

    try {
        if (!previewAudioCtx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            previewAudioCtx = new AudioCtx();
        }
        if (previewAudioCtx.state === 'suspended') {
            await previewAudioCtx.resume();
        }

        // Stop any currently playing preview snippet
        if (activePreviewSource) {
            try {
                activePreviewSource.stop();
            } catch (_) {
                // Ignore if already stopped
            }
            activePreviewSource = null;
        }

        const url = `/project/${relativeWavPath}`;
        let audioBuffer = wavBufferCache.get(url);

        if (!audioBuffer) {
            const response = await fetch(`${url}?t=${Date.now()}`);
            if (!response.ok) throw new Error(`Failed to fetch preview WAV: ${url}`);
            const arrayBuffer = await response.arrayBuffer();
            audioBuffer = await previewAudioCtx.decodeAudioData(arrayBuffer);
            wavBufferCache.set(url, audioBuffer);
        }

        const source = previewAudioCtx.createBufferSource();
        source.buffer = audioBuffer;
        // Match backend pitch formula: 2 ** shift
        source.playbackRate.value = Math.pow(2.0, Number(pitchShift) || 0.0);

        const gainNode = previewAudioCtx.createGain();
        // Convert dB to linear gain: 10 ** (dB / 20)
        gainNode.gain.value = Math.pow(10.0, (Number(gainDb) || 0.0) / 20.0);

        source.connect(gainNode);
        gainNode.connect(previewAudioCtx.destination);

        activePreviewSource = source;
        source.onended = () => {
            if (activePreviewSource === source) {
                activePreviewSource = null;
            }
        };
        source.start(0);
    } catch (err) {
        console.error("Live Web Audio preview error:", err);
    }
}

// ==========================================
// 4. TTS SPEECH INPUT & WORKSPACE ROUTINES
// ==========================================
function handleLiveTTS() {
    const textInput = document.getElementById('ttsText');
    const player = document.getElementById('masterPlayer');

    if (!textInput || !textInput.value.trim()) {
        alert("Please enter some text first!");
        return;
    }

    const textValue = textInput.value.trim();
    const voice = document.querySelector('input[name="ttsVoice"]:checked')?.value || 'male';
    const language = document.getElementById('ttsLanguage')?.value || 'english';
    const speed = parseFloat(document.querySelector('input[name="ttsSpeed"]:checked')?.value) || 1.0;

    if (player) {
        const query = new URLSearchParams({
            text: textValue,
            voice,
            language,
            speed: speed.toString()
        });
        player.src = `/api/agent/generate-tts?${query.toString()}`;
        player.play().catch(err => console.log("Direct audio streaming interrupted:", err));
    }

    fetch('/api/process/generate-speech-processing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            text: textValue,
            voice,
            language,
            speed
        })
    })
        .then(async response => {
            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                throw new Error(errData.detail || `HTTP transaction status error: ${response.status}`);
            }
            return response.json();
        })
        .then(data => {
            console.log("Background preparation complete:", data);
            if (data.sentence_id) {
                wavBufferCache.clear();
                loadSentenceWorkspace(data.sentence_id, 0);
            }
        })
        .catch(error => console.error("Error executing background speech compiler:", error));
}

function loadSentenceWorkspace(sentenceId, retryCount = 0) {
    if (!sentenceId) return;
    window.currentSentenceId = sentenceId;

    const targetJsonPath = `/project/generated/metadata_${sentenceId}.json?t=${Date.now()}`;

    fetch(targetJsonPath)
        .then(res => {
            if (!res.ok) {
                if (retryCount < 15) {
                    console.log(`File writing in progress... retrying connection mapping cycle (${retryCount + 1}/15)`);
                    throw new Error("building");
                }
                return fetch('/static/content/metadata.json').then(fallback => fallback.json());
            }
            return res.json();
        })
        .then(projectData => {
            if (window.currentSentenceId !== sentenceId) return;

            wordTimelineData = projectData.words_timeline || projectData;

            const sentencePitch = document.getElementById('sentencePitch');
            const sentenceVolume = document.getElementById('sentenceVolume');
            if (sentencePitch) {
                sentencePitch.value = projectData.applied_sentence_pitch_shift ?? 0;
                updateLabel('sentence-pitch-value', Number(sentencePitch.value).toFixed(1));
            }
            if (sentenceVolume) {
                sentenceVolume.value = projectData.applied_sentence_volume_db ?? 0;
                updateLabel('sentence-volume-value', `${sentenceVolume.value} dB`);
            }

            const audioUrl = `/project/generated/sentence_${sentenceId}.mp3?t=${Date.now()}`;

            if (wsOriginal) {
                wsOriginal.once('ready', () => {
                    renderWordRegions(wordTimelineData);
                });
                wsOriginal.load(audioUrl);
            }

            if (wsModified) {
                wsModified.load(audioUrl);
            }

            buildControlGrid(wordTimelineData);

            const selectedMode = document.getElementById('syllableModeSelect')?.value || 'natural';
            loadSyllablesForSentence(sentenceId, selectedMode, 0);
        })
        .catch(err => {
            if (err.message === "building" && retryCount < 15 && window.currentSentenceId === sentenceId) {
                setTimeout(() => loadSentenceWorkspace(sentenceId, retryCount + 1), 750);
            } else {
                console.error("Workspace setup failed entirely:", err);
            }
        });
}

// ==========================================
// 5. WAVESURFER REGION MARKERS (WORDS & SYLLABLES)
// ==========================================
function clearPluginRegions(plugin) {
    if (!plugin) return;
    try {
        if (typeof plugin.clearRegions === "function") {
            plugin.clearRegions();
        } else {
            const existing = plugin.getRegions();
            if (existing && existing.length > 0) {
                existing.forEach(region => region.remove());
            }
        }
    } catch (e) {
        console.warn("Could not sweep previous regional vectors:", e);
    }
}

function renderWordRegions(words) {
    if (!wsRegionsOriginal) return;
    clearPluginRegions(wsRegionsOriginal);

    words.forEach(word => {
        wsRegionsOriginal.addRegion({
            start: parseFloat(word.start_time),
            end: parseFloat(word.end_time),
            content: word.text,
            color: 'rgba(79, 74, 133, 0.22)',
            drag: false,
            resize: false,
            id: `word-region-${word.word_index}`
        });
    });
}

function renderSyllableRegions(syllableData) {
    if (!wsRegionsModified || !syllableData) return;
    clearPluginRegions(wsRegionsModified);

    const palette = [
        'rgba(0, 180, 216, 0.25)',
        'rgba(255, 159, 28, 0.25)',
        'rgba(46, 196, 182, 0.25)',
        'rgba(231, 29, 54, 0.22)'
    ];
    let colorIdx = 0;

    const wordsList = syllableData.words || [];
    wordsList.forEach(wordObj => {
        const sylList = wordObj.syllables || [];
        sylList.forEach(syl => {
            wsRegionsModified.addRegion({
                start: parseFloat(syl.global_start_time),
                end: parseFloat(syl.global_end_time),
                content: syl.label,
                color: palette[colorIdx % palette.length],
                drag: false,
                resize: false,
                id: `syl-region-${wordObj.word_index}-${syl.syllable_index}`
            });
            colorIdx++;
        });
    });
}

// ==========================================
// 6. WORD CONTROL GRID & LIVE PREVIEW BUTTONS
// ==========================================
function buildControlGrid(words) {
    const grid = document.getElementById('control-grid');
    if (!grid) return;

    grid.innerHTML = '';

    words.forEach(word => {
        const pitchVal = Number(word.applied_frequency_shift_hz || 0.0);
        const volVal = Number(word.applied_amplitude_db || 0.0);
        const idx = word.word_index;

        const card = document.createElement('div');
        card.className = 'word-card';

        const headerDiv = document.createElement('div');
        headerDiv.style.display = 'flex';
        headerDiv.style.justifyContent = 'space-between';
        headerDiv.style.alignItems = 'center';
        headerDiv.style.marginBottom = '8px';
        headerDiv.style.gap = '6px';

        const titleEl = document.createElement('strong');
        titleEl.className = 'word-title';
        titleEl.style.fontSize = '1.1em';
        titleEl.textContent = `"${word.text}"`;

        const btnGroup = document.createElement('div');
        btnGroup.style.display = 'flex';
        btnGroup.style.gap = '4px';

        const origBtn = document.createElement('button');
        origBtn.type = 'button';
        origBtn.className = 'btn btn-sm btn-secondary';
        origBtn.title = 'Play Original Word';
        origBtn.textContent = '▶ Orig';
        origBtn.onclick = () => previewWordRaw(idx);

        const updBtn = document.createElement('button');
        updBtn.type = 'button';
        updBtn.className = 'btn btn-sm btn-info';
        updBtn.title = 'Preview Updated Tone/Volume (No Save)';
        updBtn.textContent = '🔊 Updated';
        updBtn.onclick = () => previewWordUpdated(idx);

        btnGroup.appendChild(origBtn);
        btnGroup.appendChild(updBtn);
        headerDiv.appendChild(titleEl);
        headerDiv.appendChild(btnGroup);
        card.appendChild(headerDiv);

        const sliderGroup = document.createElement('div');
        sliderGroup.className = 'slider-group';

        // Pitch Slider
        const pitchItem = document.createElement('div');
        pitchItem.className = 'slider-item';
        const pitchLabel = document.createElement('label');
        pitchLabel.style.fontSize = '0.85em';
        pitchLabel.style.color = '#aaa';
        pitchLabel.textContent = 'Tone (Pitch Shift)';

        const pitchInput = document.createElement('input');
        pitchInput.type = 'range';
        pitchInput.min = '-1.0';
        pitchInput.max = '1.0';
        pitchInput.step = '0.1';
        pitchInput.value = pitchVal;
        pitchInput.id = `pitch-${idx}`;
        pitchInput.oninput = function () {
            updateLabel(`p-val-${idx}`, Number(this.value).toFixed(1));
        };

        const pitchSpan = document.createElement('span');
        pitchSpan.id = `p-val-${idx}`;
        pitchSpan.style.fontSize = '0.85em';
        pitchSpan.style.fontWeight = 'bold';
        pitchSpan.style.marginLeft = '5px';
        pitchSpan.textContent = pitchVal.toFixed(1);

        pitchItem.appendChild(pitchLabel);
        pitchItem.appendChild(pitchInput);
        pitchItem.appendChild(pitchSpan);

        // Volume Slider
        const volItem = document.createElement('div');
        volItem.className = 'slider-item';
        volItem.style.marginTop = '5px';
        const volLabel = document.createElement('label');
        volLabel.style.fontSize = '0.85em';
        volLabel.style.color = '#aaa';
        volLabel.textContent = 'Amplitude (Volume dB)';

        const volInput = document.createElement('input');
        volInput.type = 'range';
        volInput.min = '-20.0';
        volInput.max = '20.0';
        volInput.step = '1';
        volInput.value = volVal;
        volInput.id = `vol-${idx}`;
        volInput.oninput = function () {
            updateLabel(`v-val-${idx}`, `${this.value} dB`);
        };

        const volSpan = document.createElement('span');
        volSpan.id = `v-val-${idx}`;
        volSpan.style.fontSize = '0.85em';
        volSpan.style.fontWeight = 'bold';
        volSpan.style.marginLeft = '5px';
        volSpan.textContent = `${volVal} dB`;

        volItem.appendChild(volLabel);
        volItem.appendChild(volInput);
        volItem.appendChild(volSpan);

        sliderGroup.appendChild(pitchItem);
        sliderGroup.appendChild(volItem);
        card.appendChild(sliderGroup);
        grid.appendChild(card);
    });
}

function previewWordRaw(wordIndex) {
    const wordObj = wordTimelineData.find(w => w.word_index === wordIndex);
    if (!wordObj || !wordObj.segment_file) return;
    previewAudioWithDSP(wordObj.segment_file, 0.0, 0.0);
}

function previewWordUpdated(wordIndex) {
    const wordObj = wordTimelineData.find(w => w.word_index === wordIndex);
    if (!wordObj || !wordObj.segment_file) return;

    const pitchVal = parseFloat(document.getElementById(`pitch-${wordIndex}`)?.value || '0');
    const volVal = parseFloat(document.getElementById(`vol-${wordIndex}`)?.value || '0');
    previewAudioWithDSP(wordObj.segment_file, pitchVal, volVal);
}

function updateLabel(elementId, value) {
    const label = document.getElementById(elementId);
    if (label) {
        label.innerText = value;
    }
}


// ==========================================
// 7. DSP CONSOLIDATION POST TRANSFERS (WORDS)
// ==========================================
// ==========================================
// 7. DSP CONSOLIDATION POST TRANSFERS (WORDS + SYLLABLES)
// ==========================================
function compileNewAudio() {
    if (!window.currentSentenceId || !Array.isArray(wordTimelineData) || wordTimelineData.length === 0) {
        alert("Operation denied: No active sentence payload context is currently loaded.");
        return;
    }

    const submitBtn = document.querySelector('.submit-row button');
    if (submitBtn) submitBtn.disabled = true;

    const selectedMode = document.getElementById('syllableModeSelect')?.value || 'natural';
    const sentencePitch = parseFloat(document.getElementById('sentencePitch')?.value || '0');
    const sentenceVolume = parseFloat(document.getElementById('sentenceVolume')?.value || '0');

    // 1. Collect Word-level slider adjustments
    const wordAdjustments = wordTimelineData.map(word => {
        const pitchEl = document.getElementById(`pitch-${word.word_index}`);
        const volEl = document.getElementById(`vol-${word.word_index}`);

        return {
            word_index: word.word_index,
            pitch_shift: pitchEl ? parseFloat(pitchEl.value) : 0.0,
            volume_db: volEl ? parseFloat(volEl.value) : 0.0
        };
    });

    // 2. Collect Syllable-level slider adjustments + inherit parent Word pitch/volume
    const combinedSyllableAdjustments = [];
    const hasSyllableData = activeSyllableData && Array.isArray(activeSyllableData.words) && activeSyllableData.words.length > 0;

    if (hasSyllableData) {
        activeSyllableData.words.forEach(wordObj => {
            const wIdx = wordObj.word_index;
            const wordPitch = parseFloat(document.getElementById(`pitch-${wIdx}`)?.value || '0');
            const wordVol = parseFloat(document.getElementById(`vol-${wIdx}`)?.value || '0');

            (wordObj.syllables || []).forEach(syl => {
                const sIdx = syl.syllable_index;
                const sylPitch = parseFloat(document.getElementById(`syl-pitch-${selectedMode}-${wIdx}-${sIdx}`)?.value || '0');
                const sylVol = parseFloat(document.getElementById(`syl-vol-${selectedMode}-${wIdx}-${sIdx}`)?.value || '0');

                combinedSyllableAdjustments.push({
                    word_index: wIdx,
                    syllable_index: sIdx,
                    pitch_shift: wordPitch + sylPitch,
                    volume_db: wordVol + sylVol
                });
            });
        });
    }

    // 3. Use syllable consolidation whenever syllable data is active; fallback to word consolidation otherwise
    const endpoint = hasSyllableData
        ? '/api/syllables/consolidate-modifications'
        : '/api/words/consolidate-modifications';

    const requestPayload = hasSyllableData
        ? {
            sentence_id: parseInt(window.currentSentenceId, 10),
            mode: selectedMode,
            sentence_pitch_shift: sentencePitch,
            sentence_volume_db: sentenceVolume,
            syllable_adjustments: combinedSyllableAdjustments
        }
        : {
            sentence_id: parseInt(window.currentSentenceId, 10),
            sentence_pitch_shift: sentencePitch,
            sentence_volume_db: sentenceVolume,
            adjustments: wordAdjustments
        };

    fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestPayload)
    })
        .then(async res => {
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.detail || `Server returned error status: ${res.status}`);
            }
            return res.json();
        })
        .then(data => {
            if (data.status === 'success' || data.database_sync === 'complete') {
                const modTag = data.data?.mod_tag || 'modified';
                alert(`New custom track (${modTag}) synchronized & rendered without overwriting originals!`);

                const relativeModMp3 = data.data?.assets?.master_mp3 || `generated/sentence_${window.currentSentenceId}.mp3`;
                const freshTrackUrl = `/project/${relativeModMp3}`;

                if (wsModified) {
                    wsModified.load(`${freshTrackUrl}?t=${Date.now()}`);
                }
            } else {
                alert("Error running background audio mixing pipelines.");
            }
        })
        .catch(err => {
            console.error("DSP Pipeline processing failure error logs:", err);
            alert(`Consolidation failed: ${err.message}`);
        })
        .finally(() => {
            if (submitBtn) submitBtn.disabled = false;
        });
}

// ==========================================
// 8. DUAL-SYLLABLE DROPDOWN, REGIONS & SLIDERS
// ==========================================
async function loadSyllablesForSentence(sentenceId, mode = null, retryCount = 0) {
    if (!sentenceId || window.currentSentenceId !== sentenceId) return;

    const selectedMode = mode || document.getElementById('syllableModeSelect')?.value || 'natural';
    const statusBadge = document.getElementById('syllableStatusBadge');
    const modeLabel = document.getElementById('activeSyllableModeLabel');

    if (modeLabel) {
        modeLabel.textContent = selectedMode === 'natural' ? 'Natural RMS' : 'Count / Length';
    }
    if (statusBadge && retryCount === 0) {
        statusBadge.textContent = `Slicing ${selectedMode} syllables in background...`;
    }

    try {
        const res = await fetch(`/api/syllables/${sentenceId}?mode=${selectedMode}&t=${Date.now()}`);
        if (res.ok) {
            const syllableData = await res.json();
            if (window.currentSentenceId !== sentenceId) return;

            if (syllableData.ready) {
                activeSyllableData = syllableData;
                renderSyllableGrid(syllableData, selectedMode);

                if (wsModified && wsModified.getDuration() > 0) {
                    renderSyllableRegions(syllableData);
                } else if (wsModified) {
                    wsModified.once('ready', () => renderSyllableRegions(syllableData));
                }

                if (statusBadge) {
                    statusBadge.textContent = `Ready (${selectedMode.toUpperCase()} mode)`;
                }
                return;
            }
        }

        if (retryCount < 35) {
            setTimeout(() => loadSyllablesForSentence(sentenceId, selectedMode, retryCount + 1), 800);
        } else if (statusBadge) {
            statusBadge.textContent = `Syllable generation timed out (${selectedMode}). Check server logs.`;
        }
    } catch (err) {
        if (retryCount < 35) {
            setTimeout(() => loadSyllablesForSentence(sentenceId, selectedMode, retryCount + 1), 800);
        } else {
            console.error("Failed to fetch syllable metadata:", err);
        }
    }
}


function handleSyllableModeChange() {
    if (!window.currentSentenceId) return;
    const selectedMode = document.getElementById('syllableModeSelect')?.value || 'natural';
    loadSyllablesForSentence(window.currentSentenceId, selectedMode, 0);
}

function renderSyllableGrid(syllableData, mode) {
    const grid = document.getElementById('syllable-control-grid');
    if (!grid) return;
    grid.innerHTML = '';

    const wordsList = syllableData.words || [];
    wordsList.forEach(wordObj => {
        const wordCard = document.createElement('div');
        wordCard.className = 'word-card syllable-word-group';
        wordCard.style.marginBottom = '16px';

        const title = document.createElement('strong');
        title.className = 'word-title';
        title.style.fontSize = '1.1em';
        title.style.display = 'block';
        title.style.marginBottom = '10px';
        title.textContent = `Word ${wordObj.word_index}: "${wordObj.original_word}" (${wordObj.syllable_count} syllables)`;
        wordCard.appendChild(title);

        const sylRow = document.createElement('div');
        sylRow.style.display = 'flex';
        sylRow.style.flexWrap = 'wrap';
        sylRow.style.gap = '12px';

        const syllablesList = wordObj.syllables || [];
        syllablesList.forEach(syl => {
            const pitchVal = Number(syl.applied_frequency_shift_hz || 0.0);
            const volVal = Number(syl.applied_amplitude_db || 0.0);
            const wIdx = wordObj.word_index;
            const sIdx = syl.syllable_index;
            const pitchId = `syl-pitch-${mode}-${wIdx}-${sIdx}`;
            const volId = `syl-vol-${mode}-${wIdx}-${sIdx}`;

            const box = document.createElement('div');
            box.className = 'syllable-control-box';
            box.style.padding = '10px';
            box.style.border = '1px solid rgba(255, 255, 255, 0.12)';
            box.style.borderRadius = '6px';
            box.style.minWidth = '220px';
            box.style.flex = '1 1 220px';

            // Header with label + Orig / Updated preview buttons
            const topRow = document.createElement('div');
            topRow.style.display = 'flex';
            topRow.style.justifyContent = 'space-between';
            topRow.style.alignItems = 'center';
            topRow.style.gap = '6px';

            const sylLabel = document.createElement('strong');
            sylLabel.className = 'syl-label';
            sylLabel.style.fontSize = '0.95em';
            sylLabel.textContent = syl.label;

            const btnWrap = document.createElement('div');
            btnWrap.style.display = 'flex';
            btnWrap.style.gap = '4px';

            const origBtn = document.createElement('button');
            origBtn.type = 'button';
            origBtn.className = 'btn btn-sm btn-secondary';
            origBtn.title = 'Play Original Syllable WAV';
            origBtn.textContent = '▶ Orig';
            origBtn.onclick = () => previewSyllableRaw(wIdx, sIdx);

            const updBtn = document.createElement('button');
            updBtn.type = 'button';
            updBtn.className = 'btn btn-sm btn-info';
            updBtn.title = 'Preview Updated Pitch/Volume (No Save)';
            updBtn.textContent = '🔊 Updated';
            updBtn.onclick = () => previewSyllableUpdated(mode, wIdx, sIdx);

            btnWrap.appendChild(origBtn);
            btnWrap.appendChild(updBtn);
            topRow.appendChild(sylLabel);
            topRow.appendChild(btnWrap);

            const timeSub = document.createElement('div');
            timeSub.style.fontSize = '0.8em';
            timeSub.style.color = '#aaa';
            timeSub.style.marginBottom = '8px';
            timeSub.textContent = `${syl.local_start_time}s – ${syl.local_end_time}s`;

            // Pitch slider
            const pitchRow = document.createElement('div');
            pitchRow.className = 'slider-item';
            const pitchLbl = document.createElement('label');
            pitchLbl.style.fontSize = '0.85em';
            pitchLbl.style.color = '#aaa';
            pitchLbl.textContent = 'Tone (Pitch Shift)';

            const pitchInput = document.createElement('input');
            pitchInput.id = pitchId;
            pitchInput.type = 'range';
            pitchInput.min = '-1.0';
            pitchInput.max = '1.0';
            pitchInput.step = '0.1';
            pitchInput.value = pitchVal;
            pitchInput.oninput = function () {
                updateLabel(`${pitchId}-val`, Number(this.value).toFixed(1));
            };
            pitchInput.onchange = function () {
                updateSyllableSlider(syllableData.sentence_id, mode, wIdx, sIdx);
            };

            const pitchValSpan = document.createElement('span');
            pitchValSpan.id = `${pitchId}-val`;
            pitchValSpan.style.fontSize = '0.85em';
            pitchValSpan.style.fontWeight = 'bold';
            pitchValSpan.style.marginLeft = '5px';
            pitchValSpan.textContent = pitchVal.toFixed(1);

            pitchRow.appendChild(pitchLbl);
            pitchRow.appendChild(pitchInput);

            pitchRow.appendChild(pitchValSpan);

            // Volume slider
            const volRow = document.createElement('div');
            volRow.className = 'slider-item';
            volRow.style.marginTop = '5px';
            const volLbl = document.createElement('label');
            volLbl.style.fontSize = '0.85em';
            volLbl.style.color = '#aaa';
            volLbl.textContent = 'Amplitude (Volume dB)';

            const volInput = document.createElement('input');
            volInput.id = volId;
            volInput.type = 'range';
            volInput.min = '-20';
            volInput.max = '20';
            volInput.step = '1';
            volInput.value = volVal;
            volInput.oninput = function () {
                updateLabel(`${volId}-val`, `${this.value} dB`);
            };
            volInput.onchange = function () {
                updateSyllableSlider(syllableData.sentence_id, mode, wIdx, sIdx);
            };

            const volValSpan = document.createElement('span');
            volValSpan.id = `${volId}-val`;
            volValSpan.style.fontSize = '0.85em';
            volValSpan.style.fontWeight = 'bold';
            volValSpan.style.marginLeft = '5px';
            volValSpan.textContent = `${volVal} dB`;

            volRow.appendChild(volLbl);
            volRow.appendChild(volInput);
            volRow.appendChild(volValSpan);

            box.appendChild(topRow);
            box.appendChild(timeSub);
            box.appendChild(pitchRow);
            box.appendChild(volRow);
            sylRow.appendChild(box);
        });

        wordCard.appendChild(sylRow);
        grid.appendChild(wordCard);
    });
}

function findSyllableItem(wordIndex, syllableIndex) {
    if (!activeSyllableData || !Array.isArray(activeSyllableData.words)) return null;
    const wordObj = activeSyllableData.words.find(w => w.word_index === wordIndex);
    if (!wordObj || !Array.isArray(wordObj.syllables)) return null;
    return wordObj.syllables.find(s => s.syllable_index === syllableIndex) || null;
}

function previewSyllableRaw(wordIndex, syllableIndex) {
    const syl = findSyllableItem(wordIndex, syllableIndex);
    if (!syl || !syl.syllable_file) return;
    previewAudioWithDSP(syl.syllable_file, 0.0, 0.0);
}

function previewSyllableUpdated(mode, wordIndex, syllableIndex) {
    const syl = findSyllableItem(wordIndex, syllableIndex);
    if (!syl || !syl.syllable_file) return;

    const wordPitch = parseFloat(document.getElementById(`pitch-${wordIndex}`)?.value || '0');
    const wordVol = parseFloat(document.getElementById(`vol-${wordIndex}`)?.value || '0');

    const sylPitch = parseFloat(document.getElementById(`syl-pitch-${mode}-${wordIndex}-${syllableIndex}`)?.value || '0');
    const sylVol = parseFloat(document.getElementById(`syl-vol-${mode}-${wordIndex}-${syllableIndex}`)?.value || '0');

    previewAudioWithDSP(syl.syllable_file, wordPitch + sylPitch, wordVol + sylVol);
}


async function updateSyllableSlider(sentenceId, mode, wordIndex, syllableIndex) {
    const pitchEl = document.getElementById(`syl-pitch-${mode}-${wordIndex}-${syllableIndex}`);
    const volEl = document.getElementById(`syl-vol-${mode}-${wordIndex}-${syllableIndex}`);
    if (!pitchEl || !volEl) return;

    const statusBadge = document.getElementById('syllableStatusBadge');
    if (statusBadge) statusBadge.textContent = 'Rendering syllable adjustment...';

    const payload = {
        sentence_id: sentenceId,
        mode: mode,
        word_index: wordIndex,
        syllable_index: syllableIndex,
        new_frequency_shift: parseFloat(pitchEl.value),
        new_amplitude_db: parseFloat(volEl.value)
    };

    try {
        const res = await fetch('/api/syllables/update-slider', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.detail || 'Failed to update syllable slider');
        }

        const result = await res.json();
        if (wsModified && result.mp3_relative_path) {
            wsModified.load(`/project/${result.mp3_relative_path}?t=${Date.now()}`);
            wsModified.once('ready', () => {
                if (activeSyllableData) renderSyllableRegions(activeSyllableData);
            });
        }
        if (statusBadge) {
            statusBadge.textContent = `Synced (${mode.toUpperCase()} mode)`;
        }
    } catch (err) {
        console.error('Syllable slider update failed:', err);
        if (statusBadge) statusBadge.textContent = 'Syllable sync failed.';
    }
}
