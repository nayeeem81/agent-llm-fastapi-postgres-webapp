const shape = document.querySelector('#textipy-shape');
const position = document.querySelector('#textipy-pixel-position');
const pixelValues = document.querySelector('#textipy-pixel-values');
const downloadButton = document.querySelector('#textipy-download-button');
const imageInput = document.querySelector('#imageInput');
const imageName = document.querySelector('#textipy-image-name');
const statusText = document.querySelector('#status');

const floatingPanel = document.querySelector('#textipy-floating-panel');
const floatingPanelHeader = floatingPanel ? floatingPanel.querySelector('.floating-panel-header') : null;
const closePanelButton = document.querySelector('#textipy-close-panel-button');
const titleInput = document.querySelector('#textipy-title-input');
const briefInput = document.querySelector('#textipy-brief-input');
const titleColorInput = document.querySelector('#textipy-title-color');
const briefColorInput = document.querySelector('#textipy-brief-color');
const saveMetadataButton = document.querySelector('#textipy-save-metadata-button');
const clearMetadataButton = document.querySelector('#textipy-clear-metadata-button');

const applyButton = document.querySelector('#textipy-update-button');
const undoButton = document.querySelector('#textipy-undo-button');
let currentMetadata = { title: '', short_brief: '' };

let tensor;
let tensorStack = [];

function clamp(value) {
    return Math.max(0, Math.min(255, value));
}

function cloneTensor(source) {
    return {
        width: source.width,
        height: source.height,
        channels: Array.isArray(source.channels) ? [...source.channels] : [],
        pixels: source.pixels.map((row) => row.map((pixel) => [...pixel])),
    };
}

function setTensorStack(tensornew) {
    tensorStack = [cloneTensor(tensornew)];
    tensor = tensorStack[tensorStack.length - 1];
    updateTensorReadout();
}

function updateTensorReadout() {
    if (!tensor) return;
    if (shape) {
        shape.textContent = `${tensor.height} × ${tensor.width} × 3 uint8`;
    }
    const stackCounter = document.querySelector('#textipy-tensor-count');
    if (stackCounter) {
        stackCounter.textContent = `Stack: ${tensorStack.length}`;
    }
    if (undoButton) {
        undoButton.disabled = tensorStack.length <= 1;
    }
}

function render() {
    if (!tensor) return;
    const { width, height, pixels } = tensor;
    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = width;
    sourceCanvas.height = height;
    const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
    const image = sourceContext.createImageData(width, height);

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const pixel = pixels[y][x];
            const index = (y * width + x) * 4;
            image.data[index] = clamp(pixel[0]);     // R
            image.data[index + 1] = clamp(pixel[1]); // G
            image.data[index + 2] = clamp(pixel[2]); // B
            image.data[index + 3] = 255;             // Alpha
        }
    }

    sourceContext.putImageData(image, 0, 0);
    const imgElement = document.getElementById('sessionImage');
    if (imgElement) {
        imgElement.src = sourceCanvas.toDataURL('image/png');
    }
}

// Convert loaded <img> element into an initial tensor for Undo & Download
function extractTensorFromImageElement(imgElement) {
    const width = imgElement.naturalWidth;
    const height = imgElement.naturalHeight;
    if (!width || !height) return;

    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = width;
    tempCanvas.height = height;
    const ctx = tempCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(imgElement, 0, 0);
    const imgData = ctx.getImageData(0, 0, width, height).data;

    const pixels = [];
    for (let y = 0; y < height; y++) {
        const row = [];
        for (let x = 0; x < width; x++) {
            const idx = (y * width + x) * 4;
            row.push([imgData[idx], imgData[idx + 1], imgData[idx + 2]]);
        }
        pixels.push(row);
    }
    setTensorStack({ width, height, channels: [], pixels });

}

// ==========================================================================
// IMAGE UPLOAD HANDLER -> MATCHES POST /api/upload-image
// ==========================================================================

async function uploadImage() {
    if (!imageInput || !imageInput.files || imageInput.files.length === 0) {
        if (statusText) statusText.textContent = 'Please select an image first.';
        return;
    }

    const file = imageInput.files[0];
    const formData = new FormData();
    formData.append('file', file);

    try {
        if (statusText) statusText.textContent = 'Uploading...';

        const response = await fetch('/api/upload-image', {
            method: 'POST',
            credentials: 'include',
            body: formData
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.detail || `Upload failed: ${response.status}`);
        }

        const data = await response.json();

        // Load the uploaded session image from GET /api/my-session-image
        const imgElement = document.getElementById('sessionImage');
        if (imgElement) {
            imgElement.onload = () => {
                extractTensorFromImageElement(imgElement);
                imgElement.onload = null; // Prevent re-running when render() updates src
            };
            imgElement.src = `/api/my-session-image?t=${Date.now()}`;
        }

        if (imageName) imageName.textContent = file.name;
        if (statusText) statusText.textContent = data.message || 'Uploaded!';
    } catch (error) {
        console.error('Image upload error:', error);
        if (statusText) statusText.textContent = `Error: ${error.message}`;
    }
}

window.uploadImage = uploadImage;

// ==========================================================================
// UNDO & FLOATING PANEL ('T' TOGGLE + DRAG-AND-MOVE)
// ==========================================================================

if (undoButton) {
    undoButton.addEventListener('click', () => {
        if (tensorStack.length <= 1) return;
        tensorStack.pop();
        tensor = tensorStack[tensorStack.length - 1];
        updateTensorReadout();
        render();
    });
}

document.addEventListener('keydown', (event) => {
    const activeEl = document.activeElement;
    const isTyping = activeEl && (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeEl.tagName) || activeEl.isContentEditable);
    const key = event.key ? event.key.toLowerCase() : '';
    if (key === 't' && !isTyping && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        if (floatingPanel) {
            floatingPanel.classList.toggle('hidden');
        }
    }
});

if (closePanelButton) {
    closePanelButton.addEventListener('click', () => {
        if (floatingPanel) {
            floatingPanel.classList.add('hidden');
        }
    });
}

if (floatingPanel && floatingPanelHeader) {
    let isDragging = false;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    floatingPanelHeader.addEventListener('mousedown', (event) => {
        if (event.target.closest('#textipy-close-panel-button')) return;

        isDragging = true;
        const rect = floatingPanel.getBoundingClientRect();
        dragOffsetX = event.clientX - rect.left;
        dragOffsetY = event.clientY - rect.top;
    });

    document.addEventListener('mousemove', (event) => {
        if (!isDragging) return;

        let newLeft = event.clientX - dragOffsetX;
        let newTop = event.clientY - dragOffsetY;

        const maxLeft = Math.max(0, window.innerWidth - floatingPanel.offsetWidth);
        const maxTop = Math.max(0, window.innerHeight - floatingPanel.offsetHeight);

        newLeft = Math.max(0, Math.min(newLeft, maxLeft));
        newTop = Math.max(0, Math.min(newTop, maxTop));

        floatingPanel.style.left = `${newLeft}px`;
        floatingPanel.style.top = `${newTop}px`;
    });

    document.addEventListener('mouseup', () => {
        isDragging = false;
    });
}

// ==========================================================================
// METADATA & TENSOR ACTIONS
// ==========================================================================

async function saveMetadata() {
    if (!titleInput || !briefInput) return;

    const title = titleInput.value.trim();
    const short_brief = briefInput.value.trim();

    try {
        const response = await fetch('/api/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ title, short_brief })
        });

        if (response.ok) {
            const data = await response.json();
            currentMetadata = { title: data.title, short_brief: data.short_brief };
            console.log('Metadata saved successfully');
        } else {
            alert('Failed to save metadata');
        }
    } catch (error) {
        console.error('Metadata save error:', error);
        alert('Error saving metadata: ' + error.message);
    }
}

async function clearMetadata() {
    try {
        const response = await fetch('/api/clear', {
            method: 'POST',
            credentials: 'include'
        });

        if (response.ok) {
            currentMetadata = { title: '', short_brief: '' };
            if (titleInput) titleInput.value = '';
            if (briefInput) briefInput.value = '';
            if (titleColorInput) titleColorInput.value = '#f5c451';
            if (briefColorInput) briefColorInput.value = '#ffffff';
            console.log('Metadata cleared');
        } else {
            alert('Failed to clear metadata');
        }
    } catch (error) {
        console.error('Metadata clear error:', error);
        alert('Error clearing metadata: ' + error.message);
    }
}

if (saveMetadataButton) {
    saveMetadataButton.addEventListener('click', saveMetadata);
}
if (clearMetadataButton) {
    clearMetadataButton.addEventListener('click', clearMetadata);
}
if (applyButton) {
    applyButton.addEventListener('click', async () => {
        try {
            const originalText = applyButton.innerHTML;
            applyButton.disabled = true;
            applyButton.innerHTML = '⚡ Baking Tensor...';
            const title = titleInput ? titleInput.value.trim() : '';
            const short_brief = briefInput ? briefInput.value.trim() : '';
            const response = await fetch('/api/bake-text', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
            body: JSON.stringify({
                title,
                short_brief,
                title_color: titleColorInput ? titleColorInput.value : '#f5c451',
                brief_color: briefColorInput ? briefColorInput.value : '#ffffff',
            })
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                console.error('FastAPI Error Detail:', errorData.detail);
                throw new Error(errorData.detail || `Server error: ${response.status}`);
            }

            const updatedTensorData = await response.json();
            tensorStack.push(cloneTensor(updatedTensorData));
            tensor = tensorStack[tensorStack.length - 1];
            currentMetadata = { title: '', short_brief: '' };
            updateTensorReadout();
            render();
            applyButton.disabled = false;
            applyButton.innerHTML = originalText;
            console.log('Tensor updated from backend engine cleanly.');
            //if (titleInput) titleInput.value = '';
            //if (briefInput) briefInput.value = '';
        } catch (error) {
            console.error('Tensor apply modification error:', error);
            alert('Error updating image tensor from backend: ' + error.message);
            applyButton.disabled = false;
            applyButton.innerHTML = '⚡ Apply';
        }
    });
}
if (downloadButton) {
    downloadButton.addEventListener('click', async () => {
        const requestedName = prompt('Enter a filename for the image:', 'textipy-image.png');
        if (requestedName === null) return;
        if (!requestedName.trim()) {
            alert('Enter a filename to save the image.');
            return;
        }
        if (!tensor) {
            alert('There is no image to save.');
            return;
        }

        const outputCanvas = document.createElement('canvas');
        outputCanvas.width = tensor.width;
        outputCanvas.height = tensor.height;
        const outputContext = outputCanvas.getContext('2d', { alpha: true });
        const image = outputContext.createImageData(tensor.width, tensor.height);
        for (let y = 0; y < tensor.height; y++) {
            for (let x = 0; x < tensor.width; x++) {
                const pixel = tensor.pixels[y][x];
                const index = (y * tensor.width + x) * 4;
                image.data[index] = clamp(pixel[0]);     // R
                image.data[index + 1] = clamp(pixel[1]); // G
                image.data[index + 2] = clamp(pixel[2]); // B
                image.data[index + 3] = 255;             // Alpha
            }
        }
        outputContext.putImageData(image, 0, 0);
        const link = document.createElement('a');
        link.download = 'textipy-image.png';
        link.href = outputCanvas.toDataURL('image/png');
        link.click();
    });
}