const canvas = document.querySelector('#tensor-canvas');
const selectionCanvas = document.querySelector('#selection-canvas');
const context = canvas.getContext('2d', { alpha: true });
const selectionContext = selectionCanvas.getContext('2d');
const shape = document.querySelector('#shape');
const position = document.querySelector('#pixel-position');
const pixelValues = document.querySelector('#pixel-values');
const downloadButton = document.querySelector('#download-button');
const imageUpload = document.querySelector('#image-upload');
const imageName = document.querySelector('#image-name');
const operationStatus = document.querySelector('#operation-status');
const controls = [
    document.querySelector('#red-control'),
    document.querySelector('#green-control'),
    document.querySelector('#blue-control'),
];
const numberControls = [
    document.querySelector('#red-number'),
    document.querySelector('#green-number'),
    document.querySelector('#blue-number'),
];
const outputs = [
    document.querySelector('#red-value'),
    document.querySelector('#green-value'),
    document.querySelector('#blue-value'),
];
let tensor;
let originalTensor;
let tensorStack = [];
let originalTensorStack = [];
let dots = [];
let selectedPolygon = null;
let selectionSource = 'latest';
let pendingResize = null;
const floatingPanel = document.querySelector('#floating-panel');
const closePanelButton = document.querySelector('#close-panel-button');
const titleInput = document.querySelector('#title-input');
const briefInput = document.querySelector('#brief-input');
const saveMetadataButton = document.querySelector('#save-metadata-button');
const clearMetadataButton = document.querySelector('#clear-metadata-button');
const textOverlayCanvas = document.querySelector('#text-overlay-canvas');
const textOverlayContext = textOverlayCanvas.getContext('2d');

let currentMetadata = { title: '', short_brief: '' };


function clamp(value) {
    return Math.max(0, Math.min(255, value));
}

function pixelIsSelected(x, y) {
    return !selectedPolygon || isPointInPolygon({ x, y }, selectedPolygon);
}

function displayPixel(x, y) {
    const latest = tensor.pixels[y][x];
    if (!selectedPolygon || !pixelIsSelected(x, y) || selectionSource === 'latest') {
        return latest;
    }
    return originalTensor.pixels[y][x];
}

function displayAlpha(x, y) {
    if (!tensor.alpha) return 255;
    const latest = tensor.alpha[y][x];
    if (!selectedPolygon || !pixelIsSelected(x, y) || selectionSource === 'latest') {
        return latest;
    }
    return originalTensor.alpha ? originalTensor.alpha[y][x] : 255;
}

function cloneTensor(source) {
    return {
        width: source.width,
        height: source.height,
        channels: [...source.channels],
        pixels: source.pixels.map((row) => row.map((pixel) => [...pixel])),
        alpha: source.alpha
            ? source.alpha.map((row) => [...row])
            : Array.from({ length: source.height }, () => Array(source.width).fill(255)),
    };
}

function setTensorStack(initialTensor) {
    originalTensor = cloneTensor(initialTensor);
    originalTensorStack = [cloneTensor(initialTensor)];
    tensorStack = [cloneTensor(initialTensor)];
    tensor = tensorStack[0];
    updateTensorReadout();
}

function updateTensorReadout() {
    if (!tensor) return;
    shape.textContent = `${tensor.height} × ${tensor.width} × 3 uint8`;
    document.querySelector('#tensor-count').textContent = `Stack ${tensorStack.length}`;
    document.querySelector('#undo-button').disabled = tensorStack.length <= 1;
}

function displayPixel(x, y) {
    const latest = tensor.pixels[y][x];
    if (!selectedPolygon || !pixelIsSelected(x, y) || selectionSource === 'latest') {
        return latest;
    }
    return originalTensor.pixels[y][x];
}

function render() {
    const { width, height, pixels } = tensor;

    // 🔥 CRITICAL FIX: Match the overlay canvas resolution to the image data resolution
    selectionCanvas.width = width;
    selectionCanvas.height = height;

    const image = context.createImageData(width, height);
    const offsets = controls.map((control) => Number(control.value));
    outputs.forEach((output, index) => {
        output.value = offsets[index] > 0 ? `+${offsets[index]}` : offsets[index];
    });

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const source = displayPixel(x, y);
            const index = (y * width + x) * 4;
            image.data[index] = clamp(source[0] + offsets[0]);
            image.data[index + 1] = clamp(source[1] + offsets[1]);
            image.data[index + 2] = clamp(source[2] + offsets[2]);
            image.data[index + 3] = displayAlpha(x, y);
        }
    }

    context.putImageData(image, 0, 0);

    // Now this will render perfectly aligned nodes on top!
    drawSelection();
}


function syncNumberControls() {
    controls.forEach((control, index) => {
        numberControls[index].value = control.value;
    });
}

function setControlValue(index, value) {
    const control = controls[index];
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
        numberControls[index].value = control.value;
        return;
    }
    const clampedValue = Math.max(Number(control.min), Math.min(Number(control.max), numericValue));
    control.value = clampedValue;
    numberControls[index].value = clampedValue;
    render();
}

function isPointInPolygon(point, polygon) {
    let inside = false;
    for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
        const currentPoint = polygon[index];
        const previousPoint = polygon[previous];
        const crosses = currentPoint.y > point.y !== previousPoint.y > point.y;
        const intersects = point.x < (previousPoint.x - currentPoint.x) * (point.y - currentPoint.y)
            / (previousPoint.y - currentPoint.y) + currentPoint.x;
        if (crosses && intersects) inside = !inside;
    }
    return inside;
}

function drawSelection() {
    selectionContext.clearRect(0, 0, selectionCanvas.width, selectionCanvas.height);
    if (pendingResize) {
        const { left, top, width, height } = pendingResize;
        selectionContext.save();
        selectionContext.strokeStyle = '#04334a';
        selectionContext.lineWidth = 3;
        selectionContext.strokeRect(left + 0.5, top + 0.5, width - 1, height - 1);

        const label = `Width ${width} px  Height ${height} px`;
        selectionContext.font = '12px Arial';
        const labelWidth = selectionContext.measureText(label).width + 10;
        const labelHeight = 20;
        const labelX = Math.max(0, Math.min(selectionCanvas.width - labelWidth, left));
        const labelY = top >= labelHeight ? top - labelHeight : Math.min(selectionCanvas.height - labelHeight, top + 2);
        selectionContext.fillStyle = 'rgba(255, 255, 255, 0.9)';
        selectionContext.fillRect(labelX, labelY, labelWidth, labelHeight);
        selectionContext.fillStyle = '#04334a';
        selectionContext.textBaseline = 'middle';
        selectionContext.fillText(label, labelX + 5, labelY + labelHeight / 2);
        selectionContext.restore();
    }
    if (!dots.length) return;

    selectionContext.save();
    selectionContext.lineWidth = Math.max(1, tensor.width / 360);
    selectionContext.lineJoin = 'round';
    selectionContext.lineCap = 'round';
    selectionContext.strokeStyle = '#f5c451';
    selectionContext.fillStyle = 'rgba(245, 196, 81, 0.2)';
    selectionContext.beginPath();
    selectionContext.moveTo(dots[0].x, dots[0].y);
    dots.slice(1).forEach((dot) => selectionContext.lineTo(dot.x, dot.y));
    if (selectedPolygon) {
        selectionContext.closePath();
        selectionContext.fill();
    }
    selectionContext.stroke();
    dots.forEach((dot) => {
        selectionContext.beginPath();
        selectionContext.fillStyle = '#fffdf8';
        selectionContext.arc(dot.x, dot.y, Math.max(2.5, tensor.width / 180), 0, Math.PI * 2);
        selectionContext.fill();
        selectionContext.lineWidth = 2;
        selectionContext.strokeStyle = '#04334a';
        selectionContext.stroke();
    });
    selectionContext.restore();
}

function canvasPoint(event) {
    const bounds = selectionCanvas.getBoundingClientRect();

    // Use selectionCanvas.width/height instead of tensor dimensions 
    // if your canvas is already scaled to fit the tensor data.
    return {
        x: (event.clientX - bounds.left) * (selectionCanvas.width / bounds.width),
        y: (event.clientY - bounds.top) * (selectionCanvas.height / bounds.height),
    };
}

function showPixel(event) {
    const point = canvasPoint(event);
    const x = Math.min(tensor.width - 1, Math.max(0, Math.floor(point.x)));
    const y = Math.min(tensor.height - 1, Math.max(0, Math.floor(point.y)));
    const source = displayPixel(x, y);
    const adjusted = source.map((value, index) => clamp(value + Number(controls[index].value)));
    position.textContent = `x ${x} / y ${y}`;
    pixelValues.textContent = `R ${adjusted[0]}   G ${adjusted[1]}   B ${adjusted[2]}`;
}

async function loadTensor() {
    const response = await fetch('/api/tensor');
    if (!response.ok) throw new Error('Tensor request failed');
    setTensorStack(await response.json());
    canvas.width = tensor.width;
    canvas.height = tensor.height;
    selectionCanvas.width = tensor.width;
    selectionCanvas.height = tensor.height;
    render();
}

function readImageAsTensor(file) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        const objectUrl = URL.createObjectURL(file);
        image.onload = () => {
            const sourceCanvas = document.createElement('canvas');
            const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
            sourceCanvas.width = image.naturalWidth;
            sourceCanvas.height = image.naturalHeight;
            sourceContext.drawImage(image, 0, 0);
            const pixels = sourceContext.getImageData(0, 0, image.naturalWidth, image.naturalHeight).data;
            const tensorPixels = [];
            const tensorAlpha = [];

            for (let y = 0; y < image.naturalHeight; y += 1) {
                const row = [];
                const alphaRow = [];
                for (let x = 0; x < image.naturalWidth; x += 1) {
                    const index = (y * image.naturalWidth + x) * 4;
                    row.push([pixels[index], pixels[index + 1], pixels[index + 2]]);
                    alphaRow.push(pixels[index + 3]);
                }
                tensorPixels.push(row);
                tensorAlpha.push(alphaRow);
            }
            URL.revokeObjectURL(objectUrl);
            resolve({ width: image.naturalWidth, height: image.naturalHeight, channels: ['r', 'g', 'b'], pixels: tensorPixels, alpha: tensorAlpha });
        };
        image.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('The selected file is not a readable image'));
        };
        image.src = objectUrl;
    });
}

controls.forEach((control, index) => control.addEventListener('input', () => {
    numberControls[index].value = control.value;
    render();
}));

numberControls.forEach((control, index) => control.addEventListener('change', () => {
    setControlValue(index, control.value);
}));

selectionCanvas.addEventListener('pointermove', showPixel);

selectionCanvas.addEventListener('click', (event) => {
    console.log("Canvas clicked! Current selectedPolygon state:", selectedPolygon);

    if (selectedPolygon) {
        console.warn("Click blocked because selectedPolygon is true.");
        return;
    }

    const point = canvasPoint(event);
    console.log("Calculated point coordinates:", point);

    dots.push(point);
    console.log("Current dots array length:", dots.length);

    drawSelection();
});


document.querySelector('#upload-button').addEventListener('click', () => imageUpload.click());
imageUpload.addEventListener('change', async () => {
    const [file] = imageUpload.files;
    if (!file) return;
    try {
        setTensorStack(await readImageAsTensor(file));
        canvas.width = tensor.width;
        canvas.height = tensor.height;
        selectionCanvas.width = tensor.width;
        selectionCanvas.height = tensor.height;
        dots = [];
        selectedPolygon = null;
        pendingResize = null;
        selectionSource = 'latest';
        imageName.textContent = file.name;
        render();
    } catch (error) {
        imageName.textContent = error.message;
    }
});

document.querySelector('#create-selection-button').addEventListener('click', () => {
    if (dots.length < 3) return;
    selectedPolygon = [...dots];
    selectionSource = 'latest';
    render();
});

document.querySelector('#create-original-selection-button').addEventListener('click', () => {
    if (dots.length < 3) return;
    selectedPolygon = [...dots];
    selectionSource = 'original';
    render();
});

document.querySelector('#clear-selection-button').addEventListener('click', () => {
    dots = [];
    selectedPolygon = null;
    pendingResize = null;
    selectionSource = 'latest';
    render();
});

document.querySelector('#resize-button').addEventListener('click', () => {
    if (!tensor || !selectedPolygon || selectedPolygon.length < 3) {
        alert('Select an image and create a polygon selection before resizing.');
        return;
    }

    const left = Math.max(0, Math.floor(Math.min(...selectedPolygon.map((point) => point.x))));
    const top = Math.max(0, Math.floor(Math.min(...selectedPolygon.map((point) => point.y))));
    const right = Math.min(tensor.width - 1, Math.ceil(Math.max(...selectedPolygon.map((point) => point.x))));
    const bottom = Math.min(tensor.height - 1, Math.ceil(Math.max(...selectedPolygon.map((point) => point.y))));
    const width = right - left + 1;
    const height = bottom - top + 1;

    if (width <= 0 || height <= 0) {
        alert('The selected polygon is outside the image bounds.');
        return;
    }

    pendingResize = { left, top, width, height };
    render();
});

document.querySelector('#update-button').addEventListener('click', async () => {
    if (!tensor) return;
    const offsets = controls.map((control) => Number(control.value));

    if (pendingResize && selectedPolygon) {
        const { left, top, width, height } = pendingResize;
        const sourceTensor = selectionSource === 'original' ? originalTensor : tensor;
        try {
            const response = await fetch('/api/tensor/apply', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    width: tensor.width,
                    height: tensor.height,
                    pixels: sourceTensor.pixels,
                    alpha: sourceTensor.alpha,
                    polygon: selectedPolygon,
                    resize: true,
                    offsets,
                    image_name: imageName.textContent || 'uploaded-image.png',
                }),
            });
            const resizedTensor = await response.json();
            if (!response.ok) throw new Error(resizedTensor.detail || 'Resize request failed');

            const nextTensor = {
                ...resizedTensor,
                channels: [...resizedTensor.channels],
            };
            tensorStack.push(nextTensor);
            originalTensorStack.push(cloneTensor(nextTensor));
            tensor = nextTensor;
            originalTensor = cloneTensor(nextTensor);
            operationStatus.textContent = `Saved operation ${resizedTensor.sequence}`;
        } catch (error) {
            alert(`Could not resize image: ${error.message}`);
            return;
        }

        canvas.width = tensor.width;
        canvas.height = tensor.height;
        selectionCanvas.width = tensor.width;
        selectionCanvas.height = tensor.height;
        pendingResize = null;
        dots = [];
        selectedPolygon = null;
        selectionSource = 'latest';
        updateTensorReadout();
        controls.forEach((control) => { control.value = 0; });
        syncNumberControls();
        render();
        return;
    }

    try {
        const sourceTensor = selectionSource === 'original' ? originalTensor : tensor;
        const response = await fetch('/api/tensor/apply', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                width: tensor.width,
                height: tensor.height,
                pixels: sourceTensor.pixels,
                alpha: sourceTensor.alpha,
                polygon: selectedPolygon,
                resize: false,
                offsets,
                image_name: imageName.textContent || 'uploaded-image.png',
            }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.detail || 'Apply request failed');

        const nextTensor = { ...result, channels: [...tensor.channels] };
        tensorStack.push(nextTensor);
        originalTensorStack.push(cloneTensor(originalTensor));
        tensor = nextTensor;
        operationStatus.textContent = `Saved operation ${result.sequence}`;
        updateTensorReadout();
        controls.forEach((control) => { control.value = 0; });
        syncNumberControls();
        dots = [];
        selectedPolygon = null;
        selectionSource = 'latest';
        render();
    } catch (error) {
        alert(`Could not apply changes: ${error.message}`);
    }
});

document.querySelector('#undo-button').addEventListener('click', () => {
    if (tensorStack.length <= 1) return;
    pendingResize = null;
    tensorStack.pop();
    originalTensorStack.pop();
    tensor = tensorStack[tensorStack.length - 1];
    originalTensor = originalTensorStack[originalTensorStack.length - 1];
    controls.forEach((control) => { control.value = 0; });
    syncNumberControls();
    dots = [];
    selectedPolygon = null;
    selectionSource = 'latest';
    updateTensorReadout();
    render();
});

document.querySelector('#reset-button').addEventListener('click', () => {
    controls.forEach((control) => { control.value = 0; });
    syncNumberControls();
    render();
});

loadTensor().catch((error) => {
    shape.textContent = 'Tensor unavailable';
    position.textContent = error.message;
});



// Close panel button
closePanelButton.addEventListener('click', () => {
    floatingPanel.style.display = 'none';
});

// Save metadata button
//saveMetadataButton.addEventsaveMetadataListener('click', );

// Clear metadata button
clearMetadataButton.addEventListener('click', async () => {
    if (confirm('Are you sure you want to clear all text?')) {
        await clearMetadata();
    }
});

downloadButton.addEventListener('click', async () => {
    const requestedName = prompt('Enter a filename for the image:', 'magiclens-image.png');
    if (requestedName === null) return;
    if (!tensor) {
        alert('There is no image to save.');
        return;
    }
    if (!requestedName.trim()) {
        alert('Enter a filename to save the image.');
        return;
    }

    try {
        const compositeCanvas = document.createElement('canvas');
        compositeCanvas.width = canvas.width;
        compositeCanvas.height = canvas.height;
        const compositeCtx = compositeCanvas.getContext('2d');

        compositeCtx.drawImage(canvas, 0, 0);
        compositeCtx.drawImage(textOverlayCanvas, 0, 0);
        const blob = await new Promise((resolve, reject) => {
            compositeCanvas.toBlob((result) => result ? resolve(result) : reject(new Error('PNG encoding failed')), 'image/png');
        });
        const formData = new FormData();
        formData.append('filename', requestedName);
        formData.append('image', blob, 'image.png');
        const response = await fetch('/api/tensor/save', { method: 'POST', body: formData });
        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.detail || 'Image save failed');
        }
        const result = await response.json();
        alert(`Image saved to ${result.path}`);
    } catch (error) {
        console.error('Download error:', error);
        alert('Error saving image: ' + error.message);
    }
});
