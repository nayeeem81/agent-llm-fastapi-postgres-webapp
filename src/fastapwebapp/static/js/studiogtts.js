// ==========================================
// 1. GLOBAL INSTANCES & STATE CONTAINERS
// ==========================================
let wsOriginal = null;
let wsModified = null;
let wsRegionsOriginal = null;
let wordTimelineData = [];
// ==========================================
// 6. Text Editor & DSP State Management
// ==========================================
// 🛠️ ADD THESE LINES AT THE VERY TOP OF THE FILE:
let currentSkip = 0;
const recordsPerPage = 10;
let totalRecords = 0;

// Track active transaction contexts securely across modules
window.currentSentenceId = null;

// Initialize layout elements as soon as the DOM loads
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
    // Primary Pristine Audio Wave Viewport
    wsOriginal = WaveSurfer.create({
        container: '#original-waveform',
        waveColor: '#4f4a85',
        progressColor: '#383351',
        height: 100
    });

    // Modern WaveSurfer v7+ Regions Plugin Initialization
    const Regions = window.WaveSurfer?.Regions || window.RegionsPlugin;
    if (Regions) {
        wsRegionsOriginal = wsOriginal.registerPlugin(Regions.create());
    } else if (WaveSurfer.plugins?.regions) {
        wsRegionsOriginal = wsOriginal.registerPlugin(WaveSurfer.plugins.regions.create());
    } else {
        console.warn("WaveSurfer Regions plugin not loaded natively. Check script tags.");
    }

    // Modified Real-Time Processing Audio Output Viewport
    wsModified = WaveSurfer.create({
        container: '#modified-waveform',
        waveColor: '#00b4d8',
        progressColor: '#0077b6',
        height: 100
    });

    console.log("WaveSurfer processing layers provisioned successfully.");
}

// ==========================================
// 3. TTS SPEECH INPUT & WORKSPACE ROUTINES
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
                loadSentenceWorkspace(data.sentence_id, 0);
            }
        })
        .catch(error => console.error("Error executing background speech compiler:", error));
}

function loadSentenceWorkspace(sentenceId, retryCount = 0) {
    if (!sentenceId) return;
    window.currentSentenceId = sentenceId;

    // Cache-bust JSON fetch so retries or reloads never hit a stale 404/partial file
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
            // Abort if the user already started loading a different sentence during retries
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
                // Render regions ONLY after WaveSurfer finishes decoding the audio duration
                wsOriginal.once('ready', () => {
                    if (typeof renderWordRegions === "function") {
                        renderWordRegions(wordTimelineData);
                    }
                });
                wsOriginal.load(audioUrl);
            }

            if (wsModified) {
                wsModified.load(audioUrl);
            }

            if (typeof buildControlGrid === "function") {
                buildControlGrid(wordTimelineData);
            }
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
// 4. UI ELEMENT LAYOUT BUILDERS & UTILITIES
// ==========================================
function renderWordRegions(words) {
    if (!wsRegionsOriginal) return;

    // WaveSurfer v7 native clearRegions() with safe fallback to region.remove()
    try {
        if (typeof wsRegionsOriginal.clearRegions === "function") {
            wsRegionsOriginal.clearRegions();
        } else {
            const existingRegions = wsRegionsOriginal.getRegions();
            if (existingRegions && existingRegions.length > 0) {
                existingRegions.forEach(region => region.remove());
            }
        }
    } catch (e) {
        console.warn("Could not sweep previous regional vectors:", e);
    }

    words.forEach(word => {
        wsRegionsOriginal.addRegion({
            start: parseFloat(word.start_time),
            end: parseFloat(word.end_time),
            content: word.text,
            color: 'rgba(79, 74, 133, 0.2)',
            drag: false,
            resize: false,
            id: `region-${word.word_index}`
        });
    });
    console.log(`Rendered ${words.length} timeline word markers.`);
}

function buildControlGrid(words) {
    const grid = document.getElementById('control-grid');
    if (!grid) return;

    grid.innerHTML = '';

    words.forEach(word => {
        const pitchVal = Number(word.applied_frequency_shift_hz || 0.0);
        const volVal = Number(word.applied_amplitude_db || 0.0);

        const card = document.createElement('div');
        card.className = 'word-card';
        card.innerHTML = `
            <strong class="word-title" style="font-size: 1.1em; display: inline-block; margin-bottom: 8px;"></strong>
            <div class="slider-group">
                <div class="slider-item">
                    <label style="font-size: 0.85em; color: #aaa;">Tone (Pitch Shift)</label>
                    <input type="range" min="-1.0" max="1.0" step="0.1" 
                           value="${pitchVal}" 
                           id="pitch-${word.word_index}" 
                           oninput="updateLabel('p-val-${word.word_index}', Number(this.value).toFixed(1))">
                    <span id="p-val-${word.word_index}" style="font-size: 0.85em; font-weight: bold; margin-left: 5px;">
                        ${pitchVal.toFixed(1)}
                    </span>
                </div>
                <div class="slider-item" style="margin-top: 5px;">
                    <label style="font-size: 0.85em; color: #aaa;">Amplitude (Volume dB)</label>
                    <input type="range" min="-20.0" max="20.0" step="1" 
                           value="${volVal}" 
                           id="vol-${word.word_index}" 
                           oninput="updateLabel('v-val-${word.word_index}', this.value + ' dB')">
                    <span id="v-val-${word.word_index}" style="font-size: 0.85em; font-weight: bold; margin-left: 5px;">
                        ${volVal} dB
                    </span>
                </div>
            </div>
        `;

        // Safely assign textContent so quotes or special characters in Bangla/English never break HTML
        card.querySelector('.word-title').textContent = `"${word.text}"`;
        grid.appendChild(card);
    });
}

// Helper function to update slider numerical value labels dynamically
function updateLabel(elementId, value) {
    const label = document.getElementById(elementId);
    if (label) {
        label.innerText = value;
    }
}

// ==========================================
// 5. DSP CONSOLIDATION POST TRANSFERS
// ==========================================
function compileNewAudio() {
    if (!window.currentSentenceId || !Array.isArray(wordTimelineData) || wordTimelineData.length === 0) {
        alert("Operation denied: No active sentence payload context is currently loaded.");
        return;
    }

    const submitBtn = document.querySelector('.submit-row button');
    if (submitBtn) submitBtn.disabled = true;

    // Map matching parameters out of current grid configuration elements
    const adjustments = wordTimelineData.map(word => {
        const pitchEl = document.getElementById(`pitch-${word.word_index}`);
        const volEl = document.getElementById(`vol-${word.word_index}`);

        return {
            word_index: word.word_index,
            pitch_shift: pitchEl ? parseFloat(pitchEl.value) : 0.0,
            volume_db: volEl ? parseFloat(volEl.value) : 0.0
        };
    });

    const requestPayload = {
        sentence_id: parseInt(window.currentSentenceId, 10),
        sentence_pitch_shift: parseFloat(document.getElementById('sentencePitch')?.value || '0'),
        sentence_volume_db: parseFloat(document.getElementById('sentenceVolume')?.value || '0'),
        adjustments: adjustments
    };

    fetch('/api/words/consolidate-modifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestPayload)
    })
        .then(async res => {
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.detail || `Database transaction operations returned error status: ${res.status}`);
            }
            return res.json();
        })
        .then(data => {
            if (data.status === 'success' || data.database_sync === 'complete') {
                const modTag = data.data?.mod_tag || 'modified';
                alert(`New custom processing track (${modTag}) synchronized & rendered inside database successfully!`);

                // Load the newly created versioned MP3 (e.g., sentence_1_mod_001.mp3) into wsModified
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





