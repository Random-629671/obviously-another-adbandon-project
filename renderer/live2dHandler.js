/**
 * renderer/live2dHandler.js
 * Quản lý và kết xuất mô hình nhân vật Live2D thông qua PIXI.js,
 * đồng thời phân tích Web Audio API từ TTS Audio Element để hỗ trợ đồng bộ chuyển động môi (Lip-sync).
 */

let app = null;
let currentLive2DModel = null;
window.live2dMouthValue = 0;

// Tập hợp theo dõi để ngăn lỗi liên kết nhiều lần của Web Audio API (InvalidStateError)
const connectedAudioElements = new WeakSet();

let initAttempts = 0;
const MAX_INIT_ATTEMPTS = 5;

export async function initLive2D() {
    const container = document.getElementById('live2d-container');
    const canvas = document.getElementById('live2d-canvas');
    if (!container || !canvas) return;

    if (!window.PIXI || !window.PIXI.live2d) {
        initAttempts++;
        if (initAttempts > MAX_INIT_ATTEMPTS) {
            console.error("[Live2D] PIXI hoặc pixi-live2d-display không thể nạp sau nhiều lần thử.");
            container.style.display = 'none';
            return;
        }
        console.warn(`[Live2D] PIXI hoặc pixi-live2d-display chưa sẵn sàng (Lần thử ${initAttempts}/${MAX_INIT_ATTEMPTS}). Đang thử lại sau...`);
        const delay = window.projectConstants?.live2d?.initDelayMs;
        if (delay === undefined) {
            console.debug("[live2dHandler.js] Centralized initDelayMs constant is missing.");
        }
        setTimeout(initLive2D, delay || 1000);
        return;
    }

    const { Live2DModel } = window.PIXI.live2d;

    try {
        app = new window.PIXI.Application({
            view: canvas,
            autoStart: true,
            backgroundAlpha: 0, 
            resizeTo: container
        });

        const localModelUrl = window.projectConstants?.live2d?.localModelUrl;
        const fallbackCdnUrl = window.projectConstants?.live2d?.fallbackCdnUrl;

        if (!localModelUrl || !fallbackCdnUrl) {
            console.debug("[live2dHandler.js] Centralized model URLs are missing.");
        }

        try {
            currentLive2DModel = await Live2DModel.from(localModelUrl || '../data/live2d/model.json', { autoInteract: true });
            console.log("[Live2D] Đã nạp thành công mô hình cục bộ.");
        } catch (localError) {
            console.warn("[Live2D] Không tìm thấy mô hình cục bộ. Đang chuyển sang nạp từ CDN...");
            currentLive2DModel = await Live2DModel.from(fallbackCdnUrl || '', { autoInteract: true });
        }

        app.stage.addChild(currentLive2DModel);

        adjustModelScaleAndPosition();

        window.addEventListener('resize', adjustModelScaleAndPosition);

        currentLive2DModel.on('update', () => {
            if (currentLive2DModel.internalModel && currentLive2DModel.internalModel.coreModel) {
                const mouthVal = window.live2dMouthValue || 0;
                if (currentLive2DModel.internalModel.coreModel.setParameterValueById) {
                    currentLive2DModel.internalModel.coreModel.setParameterValueById('ParamMouthOpenY', mouthVal);
                } else if (currentLive2DModel.internalModel.coreModel.setParamFloat) {
                    currentLive2DModel.internalModel.coreModel.setParamFloat('PARAM_MOUTH_OPEN_Y', mouthVal);
                }
            }
        });

        window.live2dMouthSync = registerAudioForLipSync;

        const toggleBtn = document.getElementById('live2d-toggle-btn');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const isCollapsed = container.classList.toggle('collapsed');
                toggleBtn.textContent = isCollapsed ? '➕' : '➖';
                if (!isCollapsed) {
                    const delay = window.projectConstants?.live2d?.transitionDelayMs;
                    if (delay === undefined) {
                        console.debug("[live2dHandler.js] Centralized transitionDelayMs constant is missing.");
                    }
                    setTimeout(adjustModelScaleAndPosition, delay || 310);
                }
            });
        }

        const closeBtn = document.getElementById('live2d-close-btn');
        if (closeBtn) {
            closeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                container.style.display = 'none';
            });
        }

        setupDraggableWidget(container);

    } catch (err) {
        console.error("[Live2D] Gặp sự cố nghiêm trọng khi khởi tạo Live2D Application:", err);
        if (container) {
            container.style.display = 'none';
        }
    }
}

function adjustModelScaleAndPosition() {
    if (!currentLive2DModel || !app) return;

    const container = document.getElementById('live2d-container');
    const width = container.clientWidth;
    const height = container.clientHeight;

    const scaleX = width / currentLive2DModel.width;
    const scaleY = height / currentLive2DModel.height;
    
    const multiplier = window.projectConstants?.live2d?.scaleMultiplier;
    if (multiplier === undefined) {
        console.debug("[live2dHandler.js] Centralized scaleMultiplier constant is missing.");
    }
    const scale = Math.min(scaleX, scaleY) * (multiplier || 0.85); 

    currentLive2DModel.scale.set(scale);

    currentLive2DModel.x = (width - currentLive2DModel.width * scale) / 2;
    currentLive2DModel.y = (height - currentLive2DModel.height * scale) / 2;
}

function setupDraggableWidget(container) {
    let isDragging = false;
    let startX, startY;
    let initialLeft, initialTop;

    const dragHandle = document.getElementById('live2d-drag-handle') || container;

    dragHandle.addEventListener('mousedown', (e) => {
        if (e.target.tagName === 'BUTTON') return; 
        e.preventDefault(); // [FIX] Ngăn native drag/selection can thiệp phá hỏng sự kiện mousemove
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;

        const rect = container.getBoundingClientRect();
        initialLeft = rect.left;
        initialTop = rect.top;

        container.style.bottom = 'auto';
        container.style.right = 'auto';
        container.style.left = `${initialLeft}px`;
        container.style.top = `${initialTop}px`;

        document.addEventListener('mousemove', dragMove);
        document.addEventListener('mouseup', dragEnd);
    });

    function dragMove(e) {
        if (!isDragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;

        container.style.left = `${initialLeft + dx}px`;
        container.style.top = `${initialTop + dy}px`;
    }

    function dragEnd() {
        isDragging = false;
        document.removeEventListener('mousemove', dragMove);
        document.removeEventListener('mouseup', dragEnd);
    }
}

let audioContext = null;
let analyser = null;
let dataArray = null;

export function registerAudioForLipSync(audioElement) {
    try {
        if (!audioContext) {
            audioContext = new (window.AudioContext || window.webkitAudioContext)();
            analyser = audioContext.createAnalyser();
            analyser.fftSize = 256;
            const bufferLength = analyser.frequencyBinCount;
            dataArray = new Uint8Array(bufferLength);
        }

        if (audioContext.state === 'suspended') {
            audioContext.resume();
        }

        // Kiểm tra phòng thủ: Tránh lỗi liên kết nhiều lần trên cùng một phần tử Audio (Web Audio API limitation)
        if (!connectedAudioElements.has(audioElement)) {
            const source = audioContext.createMediaElementSource(audioElement);
            source.connect(analyser);
            analyser.connect(audioContext.destination);
            connectedAudioElements.add(audioElement);

            // Xử lý ngắt kết nối an toàn để giải phóng rác tham chiếu mạnh trong Web Audio API graph
            const cleanupConnection = () => {
                try {
                    source.disconnect();
                } catch (e) {
                    console.debug("[Live2D LipSync] Source already disconnected.");
                }
            };

            audioElement.addEventListener('ended', () => {
                window.live2dMouthValue = 0;
                cleanupConnection();
            });

            audioElement.addEventListener('pause', () => {
                window.live2dMouthValue = 0;
                cleanupConnection();
            });

            audioElement.addEventListener('play', () => {
                if (audioContext.state === 'suspended') {
                    audioContext.resume();
                }
                try {
                    source.connect(analyser);
                } catch (e) {}
                updateLips();
            });
        }

        function updateLips() {
            if (!audioElement.paused && !audioElement.ended) {
                analyser.getByteFrequencyData(dataArray);
                let total = 0;
                for (let i = 0; i < dataArray.length; i++) {
                    total += dataArray[i];
                }
                const average = total / dataArray.length;
                
                const divider = window.projectConstants?.live2d?.amplitudeDivider;
                if (divider === undefined) {
                    console.debug("[live2dHandler.js] Centralized amplitudeDivider constant is missing.");
                }
                window.live2dMouthValue = Math.min(1.0, (average / (divider || 65.0)));
                
                requestAnimationFrame(updateLips);
            } else {
                window.live2dMouthValue = 0;
            }
        }

        if (!audioElement.paused) {
            updateLips();
        }

    } catch (err) {
        console.error("[Live2D LipSync] Không thể tạo node phân tích Web Audio:", err);
    }
}

export function triggerLive2DEmotion(tone) {
    if (!currentLive2DModel) return;

    const expressionMap = window.projectConstants?.live2d?.expressionMap;
    const motionMap = window.projectConstants?.live2d?.motionMap;

    if (!expressionMap || !motionMap) {
        console.debug("[live2dHandler.js] Centralized emotion/motion mappings are missing.");
        return;
    }

    const expName = expressionMap[tone] || tone;
    if (currentLive2DModel.expressionManager) {
        currentLive2DModel.expressionManager.setExpression(expName)
            .catch(() => {
                const fallbackIndices = window.projectConstants?.live2d?.expressionFallbackMap;
                if (fallbackIndices && fallbackIndices[tone] !== undefined) {
                    currentLive2DModel.expression(fallbackIndices[tone]);
                }
            });
    }

    const motionGroup = motionMap[tone];
    if (motionGroup && currentLive2DModel.internalModel && currentLive2DModel.internalModel.motionManager) {
        currentLive2DModel.motion(motionGroup);
    }
}

window.triggerLive2DEmotion = triggerLive2DEmotion;