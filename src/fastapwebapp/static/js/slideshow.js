// ==========================================================================
// Global State & DOM References
// ==========================================================================
const slides = [
    document.getElementById('slide1'),
    document.getElementById('slide2'),
];

let activeSlideIdx = 0;

const audioElement = document.getElementById('audio-element');
const videoElement = document.getElementById('video-element');

// Scanned story folders & active selection state
window.scannedStoryFolders = [];
window.activeStoryName = '';

// Master Timeline Player state (drives images, videos, background audio, & subtitles)
let currentSchedule = null;
let timelineRafId = null;
let isTimelinePlaying = false;
let timelineElapsedSec = 0;
let timelineLastTickMs = 0;

let activeVisualClipId = null;
let activeAudioClipId = null;

// ==========================================================================
// Status Banner & UI Helpers
// ==========================================================================
function setProcessStatus(type, message) {
    const statusBox = document.getElementById('process-story-status');
    if (!statusBox) return;

    statusBox.className = `process-story-status is-visible status-${type}`;
    statusBox.textContent = message;
}

function setMasterPlayReady(storyName, isReady = true) {
    window.activeStoryName = storyName || '';
    const playBtn = document.getElementById('master-play-story-btn');
    if (!playBtn) return;

    playBtn.disabled = !isReady || !window.activeStoryName;
    playBtn.textContent = window.activeStoryName
        ? `▶ Play "${window.activeStoryName}"`
        : '▶ Play Story';
}

function getActiveStoryFolder() {
    const select = document.getElementById('story-selector');
    if (!select || select.value === '' || !window.scannedStoryFolders) return null;
    return window.scannedStoryFolders[parseInt(select.value, 10)] || null;
}

function updateSubtitleFooter(text) {
    const footer = document.getElementById('subtitle-footer');
    const textEl = document.getElementById('subtitle-text');
    if (!footer || !textEl) return;

    const clean = (text || '').trim();
    if (clean) {
        textEl.textContent = clean;
        footer.style.display = 'block';
    } else {
        textEl.textContent = '';
        footer.style.display = 'none';
    }
}

// ==========================================================================
// Story Dropdown & Selection Handlers (Starts Unselected & Empty)
// ==========================================================================
function populateStoryDropdown(folders, selectFolderName = '') {
    const select = document.getElementById('story-selector');
    if (!select) return;

    select.innerHTML = '<option value="" selected>-- Choose a story --</option>';
    let matchedIndex = -1;

    folders.forEach((folder, index) => {
        const imgCount = folder.Files.filter(f => f.ItemType === 'Image').length;
        const audioCount = folder.Files.filter(f => f.ItemType === 'Audio').length;
        const videoCount = folder.Files.filter(f => f.ItemType === 'Video').length;

        const option = document.createElement('option');
        option.value = index;
        option.textContent = `${folder.StoryName} (${imgCount} imgs, ${audioCount} audio, ${videoCount} video)`;
        select.appendChild(option);

        if (
            selectFolderName &&
            folder.FolderName.toLowerCase() === selectFolderName.toLowerCase()
        ) {
            matchedIndex = index;
        }
    });

    if (matchedIndex !== -1) {
        select.value = String(matchedIndex);
    } else {
        select.value = '';
    }
}

function onNewStoryInput() {
    const input = document.getElementById('target-story-name');
    const val = input ? input.value.trim() : '';
    const select = document.getElementById('story-selector');

    if (val && select) {
        select.value = '';
    }
    setMasterPlayReady(val, Boolean(val));
}

function onExistingStorySelect() {
    const folder = getActiveStoryFolder();
    const newInput = document.getElementById('target-story-name');
    if (newInput) {
        newInput.value = '';
    }

    if (!folder) {
        setMasterPlayReady('', false);
        return;
    }

    setMasterPlayReady(folder.FolderName, true);
    setProcessStatus('success', `Selected "${folder.StoryName}". Click Process, Schedule, or Play.`);
}

// ==========================================================================
// Initial Page Load (Leaves Dropdown Unselected & New Story Box Blank)
// ==========================================================================
async function loadCurrentConfig() {
    const newInput = document.getElementById('target-story-name');
    if (newInput) {
        newInput.value = '';
    }

    const folderPickerNew = document.getElementById('folder-picker');
    if (folderPickerNew) {
        folderPickerNew.webkitdirectory = true;
    }

    const folderPickerExisting = document.getElementById('folder-picker-existingstory');
    if (folderPickerExisting) {
        folderPickerExisting.webkitdirectory = true;
    }

    setMasterPlayReady('', false);

    try {
        const summaryRes = await fetch('/api/mediascanner/summary', { cache: 'no-store' });
        if (summaryRes.ok) {
            const summary = await summaryRes.json();
            if (Array.isArray(summary.folders)) {
                window.scannedStoryFolders = summary.folders;
                populateStoryDropdown(summary.folders, '');
            }
        }
    } catch (err) {
        console.error('Failed to load initial story summary:', err.message);
    }
}

// ==========================================================================
// Step 1: Media Upload (New Story or Existing Story)
// ==========================================================================
function resetUploadInputs(mode) {
    if (mode === 'existing') {
        const fp = document.getElementById('folder-picker-existingstory');
        const flp = document.getElementById('files-picker-existingstory');
        if (fp) fp.value = '';
        if (flp) flp.value = '';
    } else {
        const fp = document.getElementById('folder-picker');
        const flp = document.getElementById('files-picker');
        if (fp) fp.value = '';
        if (flp) flp.value = '';
    }
}

function handleMediaUpload(fileList, mode = 'new') {
    if (!fileList || fileList.length === 0) return;

    let targetFolder = '';

    if (mode === 'existing') {
        const activeFolder = getActiveStoryFolder();
        if (!activeFolder) {
            setProcessStatus('error', 'Please choose an Existing Story from the dropdown first.');
            resetUploadInputs(mode);
            return;
        }
        targetFolder = activeFolder.FolderName;
    } else {
        const folderInput = document.getElementById('target-story-name');
        targetFolder = folderInput ? folderInput.value.trim() : '';

        if (!targetFolder && fileList[0].webkitRelativePath) {
            targetFolder = fileList[0].webkitRelativePath.split('/')[0];
            if (folderInput) folderInput.value = targetFolder;
        }

        if (!targetFolder) {
            setProcessStatus('error', 'Please enter a Story Name (New) first.');
            resetUploadInputs(mode);
            return;
        }
    }

    const allowedPattern = /\.(jpg|jpeg|png|gif|bmp|webp|mp3|wav|aac|ogg|flac|m4a|mp4|mov|avi|mkv|webm|wmv|json)$/i;
    const formData = new FormData();
    let validCount = 0;

    for (const file of fileList) {
        if (allowedPattern.test(file.name)) {
            formData.append('files', file, file.name);
            validCount++;
        }
    }

    if (validCount === 0) {
        setProcessStatus('error', 'No supported image, audio, video, or metadata JSON files found.');
        resetUploadInputs(mode);
        return;
    }

    const suffix = mode === 'existing' ? 'existing' : 'new';
    const progressWrap = document.getElementById(`upload-progress-wrap-${suffix}`);
    const progressBar = document.getElementById(`upload-progress-bar-${suffix}`);
    const progressText = document.getElementById(`upload-progress-text-${suffix}`);

    if (progressWrap) progressWrap.style.display = 'block';
    if (progressBar) progressBar.value = 0;
    setProcessStatus('loading', `Uploading ${validCount} files to "${targetFolder}"...`);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/mediascanner/upload/${encodeURIComponent(targetFolder)}`, true);

    xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && progressBar && progressText) {
            const percent = Math.round((event.loaded / event.total) * 100);
            progressBar.value = percent;
            progressText.textContent = percent < 100 ? `Uploading: ${percent}%` : 'Saving & indexing...';
        }
    };

    xhr.onload = () => {
        if (progressWrap) progressWrap.style.display = 'none';
        resetUploadInputs(mode);

        try {
            const data = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300) {
                if (Array.isArray(data.folders)) {
                    window.scannedStoryFolders = data.folders;
                    populateStoryDropdown(
                        data.folders,
                        mode === 'existing' ? data.destination_folder : ''
                    );
                }
                setMasterPlayReady(data.destination_folder, true);
                setProcessStatus(
                    'success',
                    `✓ Uploaded ${data.saved_count} files into "${data.destination_folder}".`
                );
            } else {
                setProcessStatus('error', `✕ Error: ${data.detail || 'Upload failed'}`);
            }
        } catch (err) {
            setProcessStatus('error', '✕ Invalid server response.');
        }
    };
    xhr.onerror = () => {
        if (progressWrap) progressWrap.style.display = 'none';
        resetUploadInputs(mode);
        setProcessStatus('error', '✕ Network error during upload.');
    };
    xhr.send(formData);
}

// ==========================================================================
// Step 2: Process Single Folder (Updates .json Only)
// ==========================================================================
async function processStoryOnlyFolder(mode = 'new') {
    let targetFolder = '';
    let btn = null;
    if (mode === 'existing') {
        btn = document.getElementById('process-existingstory-btn');
        const activeFolder = getActiveStoryFolder();
        if (!activeFolder) {
            setProcessStatus('error', 'Please choose an Existing Story from the dropdown first.');
            return;
        }
        targetFolder = activeFolder.FolderName;
    } else {
        btn = document.getElementById('process-newstory-btn');
        const folderInput = document.getElementById('target-story-name');
        targetFolder = folderInput ? folderInput.value.trim() : '';
        if (!targetFolder) {
            setProcessStatus('error', 'Please enter a Story Name (New) first.');
            return;
        }
    }

    if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ Processing...';
    }

    setProcessStatus('loading', `Scanning "${targetFolder}" & updating ${targetFolder}.json...`);
    try {
        const response = await fetch(`/api/mediascanner/scan/${encodeURIComponent(targetFolder)}`, {
            method: 'POST',
            cache: 'no-store',
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.detail || `Failed to process "${targetFolder}".`);
        }
        const idx = window.scannedStoryFolders.findIndex(
            f => f.FolderName.toLowerCase() === data.folder.FolderName.toLowerCase()
        );

        if (idx !== -1) {
            window.scannedStoryFolders[idx] = data.folder;
        } else {
            window.scannedStoryFolders.push(data.folder);
        }
        populateStoryDropdown(
            window.scannedStoryFolders,
            mode === 'existing' ? data.folder.FolderName : ''
        );
        setMasterPlayReady(data.folder.FolderName, true);
        setProcessStatus(
            'success',
            `✓ Processed "${data.folder.FolderName}.json" (${data.total_files} files).`
        );

    } catch (error) {
        console.error('Process Single Story Error:', error);
        setProcessStatus('error', `✕ Error: ${error.message}`);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = '⚡ Process';
        }
    }
}

// ==========================================================================
// Step 3: Schedule Story (Builds _schedule.json)
// ==========================================================================
async function scheduleStory(mode = 'new') {
    const targetFolder = mode === 'existing'
        ? (getActiveStoryFolder()?.FolderName || '')
        : (document.getElementById('target-story-name')?.value.trim() || '');
    if (!targetFolder) {
        setProcessStatus(
            'error',
            mode === 'existing'
                ? 'Please choose an Existing Story first.'
                : 'Please enter a Story Name (New) first.'
        );
        return;
    }

    const btn = document.getElementById(
        mode === 'existing' ? 'schedule-existingstory-btn' : 'schedule-newstory-btn'
    );

    if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ Scheduling...';
    }

    setProcessStatus('loading', `Generating play schedule for "${targetFolder}"...`);

    try {
        const selRes = await fetch('/api/select-story', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ folder_name: targetFolder }),
        });

        if (!selRes.ok) {
            const errData = await selRes.json();
            throw new Error(errData.detail || 'Failed to select story folder.');
        }

        const schedRes = await fetch('/api/schedule?rebuild=true', { cache: 'no-store' });
        const schedule = await schedRes.json();

        if (!schedRes.ok) {
            throw new Error(schedule.detail || 'Failed to generate schedule.');
        }

        stopTimeline(true);
        currentSchedule = schedule;
        renderTimelineAt(0); // Show opening visual frame without auto-playing
        setMasterPlayReady(targetFolder, true);
        setProcessStatus(
            'success',
            `✓ Scheduled "${targetFolder}" (${schedule.visual_track.length} visuals, ${schedule.audio_track.length} audio, ${schedule.total_duration.toFixed(1)}s). Click Play!`
        );
    } catch (err) {
        console.error('Schedule Error:', err);
        setProcessStatus('error', `✕ Error: ${err.message}`);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = '📅 Schedule';
        }
    }
}
// ==========================================================================
// Step 4: Play Story & Master Timeline Engine (Runs Once, Replays on Play)
// ==========================================================================
async function playSelectedStory() {
    const targetFolder =
        window.activeStoryName ||
        getActiveStoryFolder()?.FolderName ||
        document.getElementById('target-story-name')?.value.trim();
    if (!targetFolder) {
        setProcessStatus('error', 'Please enter or select a story first.');
        return;
    }
    try {
        if (
            !currentSchedule ||
            currentSchedule.folder_name.toLowerCase() !== targetFolder.toLowerCase()
        ) {
            const selRes = await fetch('/api/select-story', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ folder_name: targetFolder }),
            });
            if (!selRes.ok) {
                const errData = await selRes.json();
                throw new Error(errData.detail || 'Failed to select story folder.');
            }
            const res = await fetch('/api/schedule', { cache: 'no-store' });
            const schedule = await res.json();
            if (!res.ok) {
                throw new Error(schedule.detail || 'Failed to load play schedule.');
            }
            currentSchedule = schedule;
        }
        const floatingPlayer = document.getElementById('floating-player');
        if (floatingPlayer) {
            floatingPlayer.style.display = 'block';
        }
        stopTimeline(true);
        playTimeline();
    } catch (err) {
        console.error('Play Story Error:', err);
        setProcessStatus('error', `✕ Error: ${err.message}`);
    }
}
function playTimeline() {
    if (!currentSchedule || currentSchedule.total_duration <= 0) return;
    // If playback already completed once, reset to 0.0s when user clicks Play again
    if (timelineElapsedSec >= currentSchedule.total_duration) {
        timelineElapsedSec = 0;
        activeVisualClipId = null;
        activeAudioClipId = null;
    }
    if (isTimelinePlaying) return;
    isTimelinePlaying = true;
    timelineLastTickMs = performance.now();
    if (audioElement && audioElement.src && audioElement.paused) {
        audioElement.play().catch(() => { });
    }
    if (videoElement && videoElement.style.display === 'block' && videoElement.paused) {
        videoElement.play().catch(() => { });
    }
    timelineRafId = requestAnimationFrame(tickTimeline);
}
function pauseTimeline() {
    isTimelinePlaying = false;
    if (timelineRafId) {
        cancelAnimationFrame(timelineRafId);
        timelineRafId = null;
    }
    if (audioElement) audioElement.pause();
    if (videoElement) videoElement.pause();
}
function stopTimeline(resetToZero = true) {
    pauseTimeline();
    if (resetToZero) {
        timelineElapsedSec = 0;
        activeVisualClipId = null;
        activeAudioClipId = null;
        if (audioElement) {
            audioElement.pause();
            audioElement.removeAttribute('src');
            audioElement.load();
        }
        if (videoElement) {
            videoElement.pause();
            videoElement.removeAttribute('src');
            videoElement.load();
            videoElement.style.display = 'none';
        }
        updateSubtitleFooter('');
        const infoEl = document.getElementById('current-track-info');
        if (infoEl) {
            infoEl.textContent = currentSchedule
                ? `Ready : ${currentSchedule.story_name} (${currentSchedule.total_duration.toFixed(1)}s)`
                : 'No track loaded';
        }
    }
}

function tickTimeline(nowMs) {
    if (!isTimelinePlaying || !currentSchedule) return;
    const deltaSec = (nowMs - timelineLastTickMs) / 1000;
    timelineLastTickMs = nowMs;
    timelineElapsedSec += deltaSec;
    // Run once: stop cleanly when reaching total_duration
    if (timelineElapsedSec >= currentSchedule.total_duration) {
        timelineElapsedSec = currentSchedule.total_duration;
        renderTimelineAt(timelineElapsedSec);
        pauseTimeline();
        if (audioElement) audioElement.pause();
        if (videoElement) videoElement.pause();
        const infoEl = document.getElementById('current-track-info');
        if (infoEl) {
            infoEl.textContent = `Finished (${currentSchedule.total_duration.toFixed(1)}s) — Click Play to replay`;
        }
        return;
    }
    renderTimelineAt(timelineElapsedSec);
    timelineRafId = requestAnimationFrame(tickTimeline);
}

function renderTimelineAt(tSec) {
    if (!currentSchedule) return;
    // 1. Visual Track (Image or Video)
    const vClip = currentSchedule.visual_track.find(
        c => tSec >= c.start_time && tSec < c.end_time
    );
    if (vClip && vClip.clip_id !== activeVisualClipId) {
        activeVisualClipId = vClip.clip_id;
        if (vClip.media_type === 'Video') {
            slides.forEach(s => s && s.classList.remove('active'));
            if (videoElement) {
                videoElement.src = `/api/video/${encodeURIComponent(vClip.file_name)}?t=${Date.now()}`;
                videoElement.muted = Boolean(vClip.mute_native_audio);
                videoElement.currentTime = Math.max(0, tSec - vClip.start_time);
                videoElement.style.display = 'block';
                if (isTimelinePlaying) {
                    videoElement.play().catch(err => console.warn('Video play blocked:', err));
                }
            }
        } else {
            if (videoElement) {
                videoElement.pause();
                videoElement.style.display = 'none';
            }
            const nextSlideIdx = 1 - activeSlideIdx;
            const imgUrl = `/api/images/${encodeURIComponent(vClip.file_name)}?t=${Date.now()}`;
            if (slides[nextSlideIdx]) {
                slides[nextSlideIdx].style.backgroundImage = `url('${imgUrl}')`;
                slides[nextSlideIdx].classList.add('active');
            }
            if (slides[activeSlideIdx]) {
                slides[activeSlideIdx].classList.remove('active');
            }
            activeSlideIdx = nextSlideIdx;
        }
}

// 2. Background Audio Track & Subtitle Footer Sync
const aClip = currentSchedule.audio_track.find(
    c => tSec >= c.start_time && tSec < c.end_time
);
if (aClip) {
    if (aClip.clip_id !== activeAudioClipId) {
        activeAudioClipId = aClip.clip_id;
        if (audioElement) {
            audioElement.src = `/api/mp3/${encodeURIComponent(aClip.file_name)}?t=${Date.now()}`;
            audioElement.volume = aClip.volume ?? 1.0;
            audioElement.currentTime = Math.max(0, tSec - aClip.start_time);
            if (isTimelinePlaying) {
                audioElement.play().catch(err => console.warn('Audio play blocked:', err));
            }
        }
        updateSubtitleFooter(aClip.transcript || '');
    }
    const infoEl = document.getElementById('current-track-info');
    if (infoEl) {
        infoEl.textContent = `${aClip.file_name} (${tSec.toFixed(1)} s / ${currentSchedule.total_duration.toFixed(1)}s)`;
    }
} else if (activeAudioClipId !== null) {
    activeAudioClipId = null;
    if (audioElement) audioElement.pause();
    updateSubtitleFooter('');
}
}
// Floating player button bindings
function playAudio() {
    if (!currentSchedule) {
        playSelectedStory();
    } else {
        playTimeline();
    }
}

function pauseAudio() {
    pauseTimeline();
}

function stopAudio() {
    stopTimeline(true);
}

// ==========================================================================
// Draggable Panels, Fullscreen & Keyboard Shortcuts
// ==========================================================================
function makeElementDraggable(panel, header) {
    if (!panel || !header) return;
    let isDragging = false;
    let offsetX = 0;
    let offsetY = 0;

    header.addEventListener('mousedown', (e) => {
        if (e.target.closest('button')) return;
        isDragging = true;
        offsetX = e.clientX - panel.offsetLeft;
        offsetY = e.clientY - panel.offsetTop;
    });

    document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        panel.style.left = `${e.clientX - offsetX}px`;
        panel.style.top = `${e.clientY - offsetY}px`;
    });

    document.addEventListener('mouseup', () => {
        isDragging = false;
    });
}

makeElementDraggable(
    document.getElementById('config-panel'),
    document.getElementById('config-header')
);


makeElementDraggable(
    document.getElementById('floating-player'),
    document.getElementById('player-header')
);

function togglePlayer(show) {
    const player = document.getElementById('floating-player');
    if (player) {
        player.style.display = show ? 'block' : 'none';
    }
}

function requestFullscreen() {
    const container = document.getElementById('canvas-container');
    const floatingPlayer = document.getElementById('floating-player');
    const configPanel = document.getElementById('config-panel');
    if (floatingPlayer) floatingPlayer.style.display = 'none';
    if (configPanel) configPanel.style.display = 'none';
    if (container.requestFullscreen) {
        container.requestFullscreen().catch(err => {
            console.error('Fullscreen request failed:', err.message);
        });
    } else if (container.webkitRequestFullscreen) {
        container.webkitRequestFullscreen();
    } else if (container.mozRequestFullScreen) {
        container.mozRequestFullScreen();
    } else if (container.msRequestFullscreen) {
        container.msRequestFullscreen();
    }
}

function exitFullscreen() {
    if (document.exitFullscreen) {
        document.exitFullscreen();
    } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
    } else if (document.mozCancelFullScreen) {
        document.mozCancelFullScreen();
    } else if (document.msExitFullscreen) {
        document.msExitFullscreen();
    }
}

document.addEventListener('fullscreenchange', updateFullscreenUI);
document.addEventListener('webkitfullscreenchange', updateFullscreenUI);
document.addEventListener('mozfullscreenchange', updateFullscreenUI);
document.addEventListener('msfullscreenchange', updateFullscreenUI);

function updateFullscreenUI() {
    const exitBtn = document.getElementById('exit-fullscreen-btn');
    const isFullscreen =
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement;
    if (exitBtn) {
        exitBtn.style.display = isFullscreen ? 'block' : 'none';
    }
    if (!isFullscreen) {
        const floatingPlayer = document.getElementById('floating-player');
        const configPanel = document.getElementById('config-panel');
        if (floatingPlayer) floatingPlayer.style.display = 'block';
        if (configPanel) configPanel.style.display = 'block';
    }
}

const exitFullscreenBtn = document.getElementById('exit-fullscreen-btn');
if (exitFullscreenBtn) {
    exitFullscreenBtn.addEventListener('click', exitFullscreen);
}

// Keyboard shortcuts: "M" toggles panels, "F" toggles fullscreen
document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const key = e.key.toLowerCase();
    if (key === 'm') {
        const configPanel = document.getElementById('config-panel');
        const playerPanel = document.getElementById('floating-player');
        if (!configPanel || !playerPanel) return;
        const isHidden = configPanel.style.display === 'none';
        configPanel.style.display = isHidden ? 'block' : 'none';
        playerPanel.style.display = isHidden ? 'block' : 'none';
    } else if (key === 'f') {
        if (!document.fullscreenElement) {
            requestFullscreen();
        } else {
            exitFullscreen();
        }
    }
});

// Initialize on page load
document.addEventListener('DOMContentLoaded', loadCurrentConfig);