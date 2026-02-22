const CONFIG = {
    canvas: {
        width: 800,
        height: 500
    },
    hand: {
        maxNumHands: 1,
        modelComplexity: 1,
        minDetectionConfidence: 0.8,
        minTrackingConfidence: 0.8
    },
    drawing: {
        lineWidth: 4,
        lineCap: 'round',
        lineJoin: 'round',
        writingColor: '#10b981',
        trackingColor: '#8b5cf6',
        cursorRadius: 8
    },
    gesture: {
        smoothing: 0.7 
    }
};

const state = {
    isWriting: false,
    isInitialized: false,
    isCameraActive: false,
    lastX: 0,
    lastY: 0,
    smoothX: 0,
    smoothY: 0,
    history: [],
    historyStep: -1,
    maxHistorySteps: 20
};

const elements = {
    videoElement: document.querySelector('.input_video'),
    paintCanvas: document.getElementById('paint_layer'),
    uiCanvas: document.getElementById('ui_layer'),
    indicator: document.getElementById('gesture-indicator'),
    clearBtn: document.getElementById('clearBtn'),
    undoBtn: document.getElementById('undoBtn'),
    redoBtn: document.getElementById('redoBtn'),
    saveBtn: document.getElementById('saveBtn'),
    brushSizeInput: document.getElementById('brushSize'),
    brushColorInput: document.getElementById('brushColor'),
    statusMsg: document.getElementById('status-message')
};
const pCtx = elements.paintCanvas.getContext('2d', { willReadFrequently: true });
const uiCtx = elements.uiCanvas.getContext('2d');

function validateDOM() {
    const required = ['videoElement', 'paintCanvas', 'uiCanvas', 'indicator'];
    const missing = required.filter(key => !elements[key]);
    if (missing.length > 0) {
        throw new Error(`Missing DOM elements: ${missing.join(', ')}`);
    }
}
function setupCanvas() {
    elements.paintCanvas.width = CONFIG.canvas.width;
    elements.paintCanvas.height = CONFIG.canvas.height;
    elements.uiCanvas.width = CONFIG.canvas.width;
    elements.uiCanvas.height = CONFIG.canvas.height;
}
class DrawingManager {
    static saveState() {
      
        state.history = state.history.slice(0, state.historyStep + 1);
        
        // Save canvas state
        state.history.push(elements.paintCanvas.toDataURL());
        state.historyStep++;
        if (state.history.length > CONFIG.maxHistorySteps) {
            state.history.shift();
            state.historyStep--;
        }
    }

    static drawLine(fromX, fromY, toX, toY, color = CONFIG.drawing.writingColor, lineWidth = CONFIG.drawing.lineWidth) {
        pCtx.beginPath();
        pCtx.moveTo(fromX, fromY);
        pCtx.lineTo(toX, toY);
        pCtx.strokeStyle = color;
        pCtx.lineWidth = lineWidth;
        pCtx.lineCap = CONFIG.drawing.lineCap;
        pCtx.lineJoin = CONFIG.drawing.lineJoin;
        pCtx.stroke();
    }

    static drawCursor(x, y, isActive = false) {
        const radius = CONFIG.drawing.cursorRadius;
        const color = isActive ? CONFIG.drawing.writingColor : CONFIG.drawing.trackingColor;
    
        uiCtx.beginPath();
        uiCtx.arc(x, y, radius, 0, Math.PI * 2);
        uiCtx.fillStyle = color;
        uiCtx.fill();
        uiCtx.beginPath();
        uiCtx.arc(x, y, radius / 2, 0, Math.PI * 2);
        uiCtx.fillStyle = '#ffffff';
        uiCtx.fill();
    }

    static clear() {
        pCtx.clearRect(0, 0, elements.paintCanvas.width, elements.paintCanvas.height);
        DrawingManager.saveState();
    }

    static undo() {
        if (state.historyStep > 0) {
            state.historyStep--;
            const imageData = new Image();
            imageData.onload = () => {
                pCtx.clearRect(0, 0, elements.paintCanvas.width, elements.paintCanvas.height);
                pCtx.drawImage(imageData, 0, 0);
            };
            imageData.src = state.history[state.historyStep];
        }
    }

    static redo() {
        if (state.historyStep < state.history.length - 1) {
            state.historyStep++;
            const imageData = new Image();
            imageData.onload = () => {
                pCtx.clearRect(0, 0, elements.paintCanvas.width, elements.paintCanvas.height);
                pCtx.drawImage(imageData, 0, 0);
            };
            imageData.src = state.history[state.historyStep];
        }
    }

    static save(filename = 'handwriting.png') {
        const canvas = elements.paintCanvas;
        const link = document.createElement('a');
        link.href = canvas.toDataURL('image/png');
        link.download = filename;
        link.click();
    }
}
class GestureDetector {
    static isIndexUp(indexTip, indexJoint) {
        return indexTip.y < indexJoint.y;
    }

    static isMiddleTucked(middleTip, middleJoint) {
        return middleTip.y >= middleJoint.y;
    }

    static shouldWrite(indexTip, indexJoint, middleTip, middleJoint) {
        return this.isIndexUp(indexTip, indexJoint) && this.isMiddleTucked(middleTip, middleJoint);
    }

    static applySmoothing(currentX, currentY, lastX, lastY, smoothingFactor) {
        const smoothedX = lastX + (currentX - lastX) * smoothingFactor;
        const smoothedY = lastY + (currentY - lastY) * smoothingFactor;
        return { x: smoothedX, y: smoothedY };
    }
}

function onResults(results) {
    // Clear UI canvas
    uiCtx.clearRect(0, 0, elements.uiCanvas.width, elements.uiCanvas.height);

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
        updateStatus('Searching...', '#9ca3af');
        state.isWriting = false;
        return;
    }

    try {
        const hand = results.multiHandLandmarks[0];
        const indexTip = hand[8];
        const indexJoint = hand[6];
        const middleTip = hand[12];
        const middleJoint = hand[10];
        let x = indexTip.x * elements.paintCanvas.width;
        let y = indexTip.y * elements.paintCanvas.height;
        const smoothed = GestureDetector.applySmoothing(
            x, y,
            state.smoothX, state.smoothY,
            CONFIG.gesture.smoothing
        );
        x = smoothed.x;
        y = smoothed.y;
        const shouldWrite = GestureDetector.shouldWrite(indexTip, indexJoint, middleTip, middleJoint);

        if (shouldWrite) {
            updateStatus('Writing...', CONFIG.drawing.writingColor);

            if (state.isWriting) {
                const brushColor = elements.brushColorInput?.value || CONFIG.drawing.writingColor;
                const brushWidth = elements.brushSizeInput?.value || CONFIG.drawing.lineWidth;

                DrawingManager.drawLine(
                    state.lastX,
                    state.lastY,
                    x,
                    y,
                    brushColor,
                    parseInt(brushWidth)
                );
            } else {
                DrawingManager.saveState();
                state.isWriting = true;
            }
        } else {
            updateStatus('Tracking...', CONFIG.drawing.trackingColor);
            state.isWriting = false;
        }

        DrawingManager.drawCursor(x, y, state.isWriting);
        state.lastX = x;
        state.lastY = y;
        state.smoothX = x;
        state.smoothY = y;

    } catch (error) {
        console.error('Error processing hand landmarks:', error);
        updateStatus('Error processing hand data', '#ef4444');
    }
}
function updateStatus(message, color = '#ffffff') {
    elements.indicator.innerText = message;
    elements.indicator.style.color = color;
}

async function initializeMediaPipe() {
    try {
        updateStatus('Initializing...', '#f59e0b');

        const hands = new Hands({
            locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
        });

        hands.setOptions(CONFIG.hand);
        hands.onResults(onResults);

        if (!elements.videoElement) {
            throw new Error('Video element not found');
        }

        const camera = new Camera(elements.videoElement, {
            onFrame: async () => {
                await hands.send({ image: elements.videoElement });
            },
            width: CONFIG.canvas.width,
            height: CONFIG.canvas.height
        });

        await camera.start();

        state.isCameraActive = true;
        state.isInitialized = true;
        DrawingManager.saveState();
        updateStatus('Ready!', '#10b981');

        return { hands, camera };

    } catch (error) {
        console.error('Failed to initialize MediaPipe:', error);
        updateStatus(`Error: ${error.message}`, '#ef4444');
        throw error;
    }
}

function setupEventListeners() {
    if (elements.clearBtn) {
        elements.clearBtn.addEventListener('click', () => {
            DrawingManager.clear();
            updateStatus('Canvas cleared', '#10b981');
        });
    }

    if (elements.undoBtn) {
        elements.undoBtn.addEventListener('click', () => {
            DrawingManager.undo();
        });
    }

    if (elements.redoBtn) {
        elements.redoBtn.addEventListener('click', () => {
            DrawingManager.redo();
        });
    }

    if (elements.saveBtn) {
        elements.saveBtn.addEventListener('click', () => {
            DrawingManager.save();
            updateStatus('Drawing saved!', '#10b981');
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey) {
            if (e.key === 'z') {
                e.preventDefault();
                DrawingManager.undo();
            } else if (e.key === 'y') {
                e.preventDefault();
                DrawingManager.redo();
            }
        }
    });
}

async function startup() {
    try {
        validateDOM();
        setupCanvas();
        setupEventListeners();
        await initializeMediaPipe();
    } catch (error) {
        console.error('Startup failed:', error);
        updateStatus('Failed to start app', '#ef4444');
    }
}


if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startup);
} else {
    startup();
}


window.addEventListener('beforeunload', () => {
    if (state.isCameraActive) {
        console.log('Cleaning up resources...');
        
    }
});