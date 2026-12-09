let images = [];
let imageDurationsMs = []; // Stores exact millisecond duration per slide
let currentIdx = 0;
const slides = [document.getElementById('slide1'), document.getElementById('slide2')];
let activeSlideIdx = 0;
let slideshowTimeout = null;

// MP3 Playlist state
let mp3Playlist = [];
let currentTrackIdx = 0;
let isPlaylistMode = false;

// Scanned story folders state
window.scannedStoryFolders = [];

const audioElement = document.getElementById('audio-element');

// ==========================================================================
// Story Scanner & Dropdown Selection
// ==========================================================================
function setProcessStatus(type, message) {
    const statusBox = document.getElementById('process-story-status');
    if (!statusBox) return;

    statusBox.className = `process-story-status is-visible status-${type}`;
    statusBox.textContent = message;
}

function getActiveStoryFolder() {
    const select = document.getElementById('story-selector');
    if (!select || select.value === '' || !window.scannedStoryFolders) return null;
    return window.scannedStoryFolders[parseInt(select.value, 10)] || null;
}

function populateStoryDropdown(folders, activeFolderPath = '') {
    const group = document.getElementById('story-selector-group');
    const select = document.getElementById('story-selector');
    if (!group || !select) return;

    select.innerHTML = '<option value="">-- Choose a story --</option>';

    let matchedIndex = -1;
    const normalizedActive = activeFolderPath.replace(/\\/g, '/').toLowerCase();

    folders.forEach((folder, index) => {
        const imgCount = folder.Files.filter(f => f.ItemType === 'Image').length;
        const audioCount = folder.Files.filter(f => f.ItemType === 'Audio').length;

        const option = document.createElement('option');
        option.value = index;
        option.textContent = `${folder.StoryName} (${imgCount} imgs, ${audioCount} audio)`;
        select.appendChild(option);

        if (normalizedActive && normalizedActive.endsWith('/' + folder.FolderName.toLowerCase())) {
            matchedIndex = index;
        }
    });

    group.style.display = folders.length > 0 ? 'block' : 'none';

    if (folders.length > 0) {
        if (matchedIndex !== -1) {
            select.value = String(matchedIndex);
            initializeMedia();
        } else {
            select.value = '0';
            loadSelectedStory();
        }
    }
}

async function loadSelectedStory() {
    const folder = getActiveStoryFolder();
    if (!folder) return;

    try {
        const res = await fetch('/api/select-story', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ folder_name: folder.FolderName })
        });

        const data = await res.json();
        if (!res.ok) {
            throw new Error(data.detail || 'Failed to select story folder.');
        }

        await initializeMedia();

        const storyImages = folder.Files.filter(f => f.ItemType === 'Image');
        const storyAudios = folder.Files.filter(f => f.ItemType === 'Audio');
        const perSlideSec = imageDurationsMs.length > 0 ? (imageDurationsMs[0] / 1000).toFixed(1) : '5.0';

        setProcessStatus(
            'success',
            `Loaded "${folder.StoryName}" (${storyImages.length} imgs @ ~${perSlideSec}s/slide, ${storyAudios.length} tracks).`
        );
    } catch (err) {
        console.error('Load Story Error:', err);
        setProcessStatus('error', `✕ Error: ${err.message}`);
    }
}

async function processStoryFolders() {
    const btn = document.getElementById('process-story-btn');

    btn.disabled = true;
    btn.textContent = '⏳ Processing...';
    setProcessStatus('loading', 'Scanning Stories folder & generating JSON...');

    try {
        const response = await fetch('/api/mediascanner/scan', {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ output_filename: 'all_folders_summary.json' })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || 'Failed to process stories.');
        }

        window.scannedStoryFolders = data.folders;
        populateStoryDropdown(data.folders);

        setProcessStatus(
            'success',
            `✓ Processed ${data.total_folders} stories (${data.total_files} files).`
        );
    } catch (error) {
        console.error('Process Story Error:', error);
        setProcessStatus('error', `✕ Error: ${error.message}`);
    } finally {
        btn.disabled = false;
        btn.textContent = '⚡ Process Story';
    }
}

// Fetch saved config + pre-load existing all_folders_summary.json on page load
async function loadCurrentConfig() {

    const folderPicker = document.getElementById('folder-picker');
    if (folderPicker) {
        folderPicker.webkitdirectory = true;
    }

    try {
        const [configRes, summaryRes] = await Promise.all([
            fetch('/api/config'),
            fetch('/api/mediascanner/summary', { cache: 'no-store' })
        ]);

        const config = configRes.ok ? await configRes.json() : {};
        const summary = summaryRes.ok ? await summaryRes.json() : { folders: [] };

        if (summary.folders && summary.folders.length > 0) {
            window.scannedStoryFolders = summary.folders;
            populateStoryDropdown(summary.folders, config.image_folder || '');
        } else if (config.image_folder || config.mp3_folder_path) {
            await initializeMedia();
        }
    } catch (err) {
        console.error('Failed to load initial config or summary:', err.message);
    }
}

// ==========================================================================
// Dynamic Slide Duration Calculation & Slideshow Engine
// ==========================================================================
function computeSlideTiming(imageFilenames, activeFolder) {
    const DEFAULT_MS = 5000;
    const MIN_SLIDE_MS = 2000;

    if (!activeFolder || !Array.isArray(activeFolder.Files) || imageFilenames.length === 0) {
        return imageFilenames.map(() => DEFAULT_MS);
    }

    // Sum total audio StoryPlayDuration (fallback to Duration) across the story
    const audioFiles = activeFolder.Files.filter(f => f.ItemType === 'Audio');
    const totalAudioSec = audioFiles.reduce((sum, item) => {
        const sec = Number(item.StoryPlayDuration) > 0 ? Number(item.StoryPlayDuration) : Number(item.Duration) || 0;
        return sum + sec;
    }, 0);

    // Evenly distribute total story audio duration across all slides
    const evenSplitMs = totalAudioSec > 0
        ? Math.max(MIN_SLIDE_MS, Math.round((totalAudioSec / imageFilenames.length) * 1000))
        : DEFAULT_MS;

    // Map each image to its explicit StoryPlayDuration if set, otherwise use evenSplitMs
    const imageMetaMap = new Map();
    activeFolder.Files
        .filter(f => f.ItemType === 'Image')
        .forEach(item => imageMetaMap.set(item.FileName, item));

    return imageFilenames.map(filename => {
        const meta = imageMetaMap.get(filename);
        if (meta && Number(meta.StoryPlayDuration) > 0) {
            return Math.max(MIN_SLIDE_MS, Math.round(Number(meta.StoryPlayDuration) * 1000));
        }
        return evenSplitMs;
    });
}

async function initializeMedia() {
    // Clear any pending slide transition timer
    if (slideshowTimeout) {
        clearTimeout(slideshowTimeout);
        slideshowTimeout = null;
    }

    // Stop audio playback
    audioElement.pause();
    audioElement.src = '';

    // 1. Boot up Audio Player and load playlist
    document.getElementById('floating-player').style.display = 'block';
    await loadMp3Playlist();

    // 2. Fetch images and calculate dynamic per-slide durations
    try {
        const response = await fetch('/api/images');
        const data = await response.json();
        const fetchedImages = data.images || [];
        const activeFolder = getActiveStoryFolder();

        if (fetchedImages.length > 0) {
            // Sort by StoryOrder if defined (> 0), otherwise preserve alphabetical order
            if (activeFolder && Array.isArray(activeFolder.Files)) {
                const orderMap = new Map();
                activeFolder.Files
                    .filter(f => f.ItemType === 'Image')
                    .forEach(item => orderMap.set(item.FileName, Number(item.StoryOrder) || 0));

                const hasCustomOrder = Array.from(orderMap.values()).some(v => v > 0);
                if (hasCustomOrder) {
                    fetchedImages.sort((a, b) => (orderMap.get(a) || 9999) - (orderMap.get(b) || 9999));
                }
            }

            images = fetchedImages;
            imageDurationsMs = computeSlideTiming(images, activeFolder);
            currentIdx = 0;

            scheduleNextSlide();
        } else {
            images = [];
            imageDurationsMs = [];
            slides.forEach(s => {
                s.style.backgroundImage = '';
                s.classList.remove('active');
            });
        }
    } catch (err) {
        console.error('Error loading images:', err.message);
    }
}

function scheduleNextSlide() {
    if (images.length === 0) return;

    // Capture duration for the slide being displayed right now before advancing index
    const currentSlideDuration = imageDurationsMs[currentIdx] || 5000;
    changeImage();

    // Only schedule a timer if there is more than 1 image
    if (images.length > 1) {
        slideshowTimeout = setTimeout(scheduleNextSlide, currentSlideDuration);
    }
}

function changeImage() {
    if (images.length === 0) return;
    const nextSlideIdx = 1 - activeSlideIdx;
    const imgUrl = `/api/images/${encodeURIComponent(images[currentIdx])}?t=${new Date().getTime()}`;

    slides[nextSlideIdx].style.backgroundImage = `url('${imgUrl}')`;
    slides[nextSlideIdx].classList.add('active');
    slides[activeSlideIdx].classList.remove('active');
    activeSlideIdx = nextSlideIdx;
    currentIdx = (currentIdx + 1) % images.length;
}
// ==========================================================================
// MP3 Playlist & Audio Controls
// ==========================================================================
async function loadMp3Playlist() {
    try {
        const response = await fetch('/api/mp3-files');
        const data = await response.json();
        mp3Playlist = data.files || [];
        isPlaylistMode = mp3Playlist.length > 0;
        currentTrackIdx = 0;
        if (isPlaylistMode) {
            loadNextTrack();
            updateTrackInfo();
        } else {
            document.getElementById('current-track-info').textContent = 'No audio files found';
        }
    } catch (err) {
        console.error('Error loading MP3 playlist:', err.message);
        document.getElementById('current-track-info').textContent = 'Failed to load playlist';
    }
}
function loadNextTrack() {
    if (!isPlaylistMode || mp3Playlist.length === 0) return;
    const filename = mp3Playlist[currentTrackIdx];
    audioElement.src = `/api/mp3/${encodeURIComponent(filename)}?t=${new Date().getTime()}`;
    updateTrackInfo();
}

function updateTrackInfo() {
    if (!isPlaylistMode) return;
    const filename = mp3Playlist[currentTrackIdx];
    const info = `Track ${currentTrackIdx + 1}/${mp3Playlist.length}: ${filename}`;
    document.getElementById('current-track-info').textContent = info;
}

function playAudio() {
    if (isPlaylistMode && audioElement.src === '') {
        loadNextTrack();
    }
    audioElement.play().catch(err => console.error('Play error:', err));
}

function pauseAudio() {
    audioElement.pause();
}

function stopAudio() {
    audioElement.pause();
    audioElement.currentTime = 0;
}

audioElement.addEventListener('ended', () => {
    if (isPlaylistMode) {
        currentTrackIdx = (currentTrackIdx + 1) % mp3Playlist.length;
        loadNextTrack();
        playAudio();
    }
});

// ==========================================================================
// Draggable Panels, Fullscreen & Keyboard Shortcuts
// ==========================================================================
function makeElementDraggable(panel, header) {
    let isDragging = false, offsetX = 0, offsetY = 0;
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

    document.addEventListener('mouseup', () => isDragging = false);
}

makeElementDraggable(document.getElementById('config-panel'), document.getElementById('config-header'));
makeElementDraggable(document.getElementById('floating-player'), document.getElementById('player-header'));
function togglePlayer(show) {
    document.getElementById('floating-player').style.display = show ? 'block' : 'none';
}

function requestFullscreen() {
    const container = document.getElementById('canvas-container');
    document.getElementById('floating-player').style.display = 'none';
    document.getElementById('config-panel').style.display = 'none';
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
    const isFullscreen = document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.mozFullScreenElement ||
        document.msFullscreenElement;
    exitBtn.style.display = isFullscreen ? 'block' : 'none';
    if (!isFullscreen) {
        document.getElementById('floating-player').style.display = 'block';
        document.getElementById('config-panel').style.display = 'block';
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

function handleMediaUpload(fileList) {
    if (!fileList || fileList.length === 0) return;

    const folderInput = document.getElementById('target-story-name');
    let targetFolder = folderInput ? folderInput.value.trim() : '';

    // If user didn't type a folder name, auto-detect it from the selected folder's name
    if (!targetFolder && fileList[0].webkitRelativePath) {
        targetFolder = fileList[0].webkitRelativePath.split('/')[0];
        if (folderInput) folderInput.value = targetFolder;
    }

    if (!targetFolder) {
        setProcessStatus('error', 'Please enter a Destination Story Folder Name first.');
        return;
    }

    // Filter supported media on the client before sending over the network
    const allowedPattern = /\.(jpg|jpeg|png|gif|bmp|webp|mp3|wav|aac|ogg|flac|m4a|mp4|mov|avi|mkv|webm|wmv)$/i;
    const formData = new FormData();
    let validCount = 0;

    for (const file of fileList) {
        if (allowedPattern.test(file.name)) {
            formData.append('files', file, file.name);
            validCount++;
        }
    }

    if (validCount === 0) {
        setProcessStatus('error', 'No supported audio, video, or image files found.');
        return;
    }

    const progressWrap = document.getElementById('upload-progress-wrap');
    const progressBar = document.getElementById('upload-progress-bar');
    const progressText = document.getElementById('upload-progress-text');

    progressWrap.style.display = 'block';
    progressBar.value = 0;
    setProcessStatus('loading', `Uploading ${validCount} media files to "${targetFolder}"...`);

    // Use XMLHttpRequest for real-time upload progress percentage
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/mediascanner/upload/${encodeURIComponent(targetFolder)}`, true);

    xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
            const percent = Math.round((event.loaded / event.total) * 100);
            progressBar.value = percent;
            progressText.textContent = percent < 100 ? `Uploading: ${percent}%` : 'Processing media durations...';
        }
    };

    xhr.onload = () => {
        progressWrap.style.display = 'none';
        // Reset file inputs so selecting the same folder again triggers onchange
        document.getElementById('folder-picker').value = '';
        document.getElementById('files-picker').value = '';

        try {
            const data = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300) {
                window.scannedStoryFolders = data.folders;
                populateStoryDropdown(data.folders, targetFolder);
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
        progressWrap.style.display = 'none';
        setProcessStatus('error', '✕ Network error during upload.');
    };

    xhr.send(formData);
}


// Initialize on page load
document.addEventListener('DOMContentLoaded', loadCurrentConfig);