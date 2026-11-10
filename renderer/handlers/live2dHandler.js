import { appContext } from '../appContext.js';

let app = null;
let currentLive2DModel = null;
let live2dMouthValue = 0;
let isControlsInitialized = false;

let connectedAudioElements = new WeakSet();

let initAttempts = 0;
const MAX_INIT_ATTEMPTS = 5;

let audioContext = null;
let analyser = null;
let dataArray = null;
let userGestureListenersAttached = false;

function ensureAudioContextRunning() {
    if (!audioContext || audioContext.state === 'closed') {
        return;
    }

    if (audioContext.state === 'running') {
        return;
    }

    if (audioContext.state === 'suspended') {
        audioContext.resume().catch((err) => {
            console.debug("[Live2D WebAudio] Immediate resume awaiting user interaction:", err.message);
        });

        if (!userGestureListenersAttached) {
            userGestureListenersAttached = true;
            const gestureEvents = ['click', 'keydown', 'pointerdown', 'touchstart'];

            const onUserGesture = async () => {
                gestureEvents.forEach(evt => window.removeEventListener(evt, onUserGesture, true));
                userGestureListenersAttached = false;
                if (audioContext && audioContext.state === 'suspended') {
                    try {
                        await audioContext.resume();
                        console.log("[Live2D WebAudio] AudioContext successfully resumed after user gesture.");
                    } catch (e) {
                        console.warn("[Live2D WebAudio] AudioContext resume on gesture failed:", e.message);
                    }
                }
            };

            gestureEvents.forEach(evt => window.addEventListener(evt, onUserGesture, { capture: true, once: true }));
        }
    }
}

async function validateModelSettings(url) {
    if (!url || typeof url !== 'string' || url.trim().length === 0) {
        return false;
    }

    try {
        const response = await fetch(url, { method: 'GET' });
        if (!response.ok) {
            return false;
        }

        const json = await response.json();
        if (!json || typeof json !== 'object') {
            return false;
        }

        const isCubism4 = Boolean(
            json.FileReferences &&
            typeof json.FileReferences.Moc === 'string' &&
            Array.isArray(json.FileReferences.Textures) &&
            json.FileReferences.Textures.length > 0 &&
            json.FileReferences.Textures.every(t => typeof t === 'string' && t.trim().length > 0)
        );

        const isCubism2 = Boolean(
            typeof json.model === 'string' &&
            json.model.trim().length > 0 &&
            Array.isArray(json.textures) &&
            json.textures.length > 0 &&
            json.textures.every(t => typeof t === 'string' && t.trim().length > 0)
        );

        if (!isCubism4 && !isCubism2) {
            return false;
        }

        const lastSlashIndex = url.lastIndexOf('/');
        const baseUrl = lastSlashIndex !== -1 ? url.substring(0, lastSlashIndex + 1) : '';
        const mocRelative = isCubism4 ? json.FileReferences.Moc : json.model;
        const mocUrl = `${baseUrl}${mocRelative}`;

        try {
            const mocCheck = await fetch(mocUrl, { method: 'HEAD' });
            if (!mocCheck.ok && mocCheck.status === 404) {
                return false;
            }
        } catch (networkErr) {
            return false;
        }

        return true;
    } catch (err) {
        return false;
    }
}

function showFallbackAvatar(container, canvas) {
    if (canvas) {
        canvas.style.display = 'none';
    }
    let placeholder = document.getElementById('live2d-placeholder');
    if (!placeholder) {
        placeholder = document.createElement('div');
        placeholder.id = 'live2d-placeholder';
        placeholder.className = 'live2d-placeholder';
        placeholder.style.cssText = 'display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; min-height: 220px; color: var(--text-muted, #8e9297); text-align: center; user-select: none; pointer-events: none; padding: 12px; box-sizing: border-box;';
        placeholder.innerHTML = `
            <div class="live2d-avatar-fallback" style="display: flex; flex-direction: column; align-items: center; justify-content: center;">
                <div class="live2d-fallback-icon" id="live2d-fallback-icon" style="font-size: 56px; margin-bottom: 8px; filter: drop-shadow(0 4px 12px rgba(0,0,0,0.4)); transition: transform 0.08s ease;">✨</div>
                <div class="live2d-fallback-label" style="font-size: 13px; font-weight: 600; color: var(--text-normal, #dcddde); margin-bottom: 4px;">AI Companion</div>
                <div class="live2d-fallback-sub" style="font-size: 11px; opacity: 0.7;">Offline Mode</div>
            </div>
        `;
        container.appendChild(placeholder);
    } else {
        placeholder.style.display = 'flex';
    }
}

function hideFallbackAvatar(canvas) {
    const placeholder = document.getElementById('live2d-placeholder');
    if (placeholder) {
        placeholder.style.display = 'none';
    }
    if (canvas) {
        canvas.style.display = 'block';
    }
}

function setupControlsAndDragging(container) {
    if (isControlsInitialized) return;
    isControlsInitialized = true;

    const toggleBtn = document.getElementById('live2d-toggle-btn');
    if (toggleBtn) {
        toggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            ensureAudioContextRunning();
            const isCollapsed = container.classList.toggle('collapsed');
            toggleBtn.textContent = isCollapsed ? '➕' : '➖';
            if (!isCollapsed && currentLive2DModel) {
                const delay = appContext.getProjectConstants()?.live2d?.transitionDelayMs || 310;
                setTimeout(adjustModelScaleAndPosition, delay);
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
}

function handleVisibilityChange() {
    if (!document.hidden && app && currentLive2DModel) {
        adjustModelScaleAndPosition();
        if (app.renderer) {
            try {
                app.renderer.render(app.stage);
            } catch (renderErr) {
                console.debug("[Live2D] Re-render on visibility change failed:", renderErr.message);
            }
        }
    }
}

export async function initLive2D() {
    const container = document.getElementById('live2d-container');
    const canvas = document.getElementById('live2d-canvas');
    if (!container || !canvas) return;

    if (!window.PIXI || !window.PIXI.live2d) {
        initAttempts++;
        if (initAttempts > MAX_INIT_ATTEMPTS) {
            console.warn("[Live2D] PIXI hoặc pixi-live2d-display không thể nạp sau nhiều lần thử. Kích hoạt fallback avatar.");
            showFallbackAvatar(container, canvas);
            setupControlsAndDragging(container);
            registerFallbackHooks();
            return;
        }
        console.warn(`[Live2D] PIXI hoặc pixi-live2d-display chưa sẵn sàng (Lần thử ${initAttempts}/${MAX_INIT_ATTEMPTS}). Đang thử lại sau...`);
        const constants = appContext.getProjectConstants();
        const delay = constants?.live2d?.initDelayMs || 1000;
        setTimeout(initLive2D, delay);
        return;
    }

    const { Live2DModel } = window.PIXI.live2d;

    try {
        if (!app) {
            app = new window.PIXI.Application({
                view: canvas,
                autoStart: true,
                backgroundAlpha: 0,
                resizeTo: container
            });
        }

        const constants = appContext.getProjectConstants();
        const localModelUrl = constants?.live2d?.localModelUrl || '../data/live2d/model.json';
        const fallbackCdnUrl = constants?.live2d?.fallbackCdnUrl || '';

        let modelLoaded = false;
        const isLocalModelReady = await validateModelSettings(localModelUrl);

        if (isLocalModelReady) {
            try {
                currentLive2DModel = await Live2DModel.from(localModelUrl, { autoInteract: true });
                console.log("[Live2D] Đã nạp thành công mô hình cục bộ.");
                modelLoaded = true;
            } catch (localError) {
                console.info("[Live2D] Không nạp được mô hình cục bộ, chuyển sang phương án dự phòng:", localError.message);
            }
        } else {
            console.info("[Live2D] Mô hình cục bộ chưa sẵn sàng hoặc thiếu tài nguyên tệp nhị phân. Bỏ qua nạp cục bộ.");
        }

        if (!modelLoaded && fallbackCdnUrl && typeof fallbackCdnUrl === 'string' && fallbackCdnUrl.trim().length > 0) {
            try {
                console.log("[Live2D] Đang chuyển sang nạp từ CDN fallback...");
                currentLive2DModel = await Live2DModel.from(fallbackCdnUrl, { autoInteract: true });
                console.log("[Live2D] Đã nạp thành công mô hình từ CDN fallback.");
                modelLoaded = true;
            } catch (cdnError) {
                console.info("[Live2D] Không thể tải mô hình từ CDN fallback (offline hoặc lỗi mạng):", cdnError.message);
            }
        }

        if (modelLoaded && currentLive2DModel) {
            hideFallbackAvatar(canvas);
            app.stage.addChild(currentLive2DModel);
            adjustModelScaleAndPosition();

            window.removeEventListener('resize', adjustModelScaleAndPosition);
            window.addEventListener('resize', adjustModelScaleAndPosition);

            document.removeEventListener('visibilitychange', handleVisibilityChange);
            document.addEventListener('visibilitychange', handleVisibilityChange);

            currentLive2DModel.on('update', () => {
                if (currentLive2DModel.internalModel && currentLive2DModel.internalModel.coreModel) {
                    const mouthVal = live2dMouthValue || 0;
                    if (currentLive2DModel.internalModel.coreModel.setParameterValueById) {
                        currentLive2DModel.internalModel.coreModel.setParameterValueById('ParamMouthOpenY', mouthVal);
                    } else if (currentLive2DModel.internalModel.coreModel.setParamFloat) {
                        currentLive2DModel.internalModel.coreModel.setParamFloat('PARAM_MOUTH_OPEN_Y', mouthVal);
                    }
                }
            });
        } else {
            console.log("[Live2D] Kích hoạt avatar tĩnh dự phòng (Graceful Offline Degradation).");
            showFallbackAvatar(container, canvas);
        }

        appContext.registerLive2dHooks({
            mouthSync: registerAudioForLipSync,
            triggerEmotion: triggerLive2DEmotion
        });

        setupControlsAndDragging(container);

    } catch (err) {
        console.error("[Live2D] Gặp sự cố khi khởi tạo Live2D Application:", err);
        showFallbackAvatar(container, canvas);
        setupControlsAndDragging(container);
        registerFallbackHooks();
    }
}

function registerFallbackHooks() {
    appContext.registerLive2dHooks({
        mouthSync: registerAudioForLipSync,
        triggerEmotion: (tone) => {
            console.debug(`[Live2D Offline] Emotion '${tone}' received.`);
        }
    });
}

function adjustModelScaleAndPosition() {
    if (!currentLive2DModel || !app) return;

    const container = document.getElementById('live2d-container');
    if (!container) return;
    const width = container.clientWidth;
    const height = container.clientHeight;

    const scaleX = width / currentLive2DModel.width;
    const scaleY = height / currentLive2DModel.height;

    const multiplier = appContext.getProjectConstants()?.live2d?.scaleMultiplier || 0.85;
    const scale = Math.min(scaleX, scaleY) * multiplier;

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
        e.preventDefault();
        ensureAudioContextRunning();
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

export function registerAudioForLipSync(audioElement) {
    if (!audioElement) return;

    try {
        if (!audioContext || audioContext.state === 'closed') {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) {
                console.warn("[Live2D LipSync] Web Audio API không được hỗ trợ trong môi trường này.");
                return;
            }
            audioContext = new AudioContextClass();
            analyser = audioContext.createAnalyser();
            analyser.fftSize = 256;
            const bufferLength = analyser.frequencyBinCount;
            dataArray = new Uint8Array(bufferLength);
            connectedAudioElements = new WeakSet();
        }

        ensureAudioContextRunning();

        let animationFrameId = null;

        if (!connectedAudioElements.has(audioElement)) {
            let source = null;
            try {
                source = audioContext.createMediaElementSource(audioElement);
                source.connect(analyser);
                analyser.connect(audioContext.destination);
                connectedAudioElements.add(audioElement);
            } catch (sourceErr) {
                console.debug("[Live2D LipSync] MediaElementSource creation skipped/failed:", sourceErr.message);
                return;
            }

            const cleanupConnection = () => {
                if (animationFrameId) {
                    cancelAnimationFrame(animationFrameId);
                    animationFrameId = null;
                }
                try {
                    source.disconnect();
                } catch (e) {
                    console.debug("[Live2D LipSync] Source already disconnected:", e.message);
                }
                live2dMouthValue = 0;
                const fallbackIcon = document.getElementById('live2d-fallback-icon');
                if (fallbackIcon) {
                    fallbackIcon.style.transform = 'scale(1)';
                }
            };

            const handleAudioEndOrError = () => {
                cleanupConnection();
                if (audioElement.src && audioElement.src.startsWith('blob:')) {
                    URL.revokeObjectURL(audioElement.src);
                }
            };

            audioElement.addEventListener('ended', handleAudioEndOrError);
            audioElement.addEventListener('error', handleAudioEndOrError);

            audioElement.addEventListener('pause', () => {
                cleanupConnection();
            });

            audioElement.addEventListener('play', () => {
                ensureAudioContextRunning();
                try {
                    source.connect(analyser);
                } catch (e) {
                    console.debug("[Live2D LipSync] Source reconnect status:", e.message);
                }
                startLipsAnimation();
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

                const divider = appContext.getProjectConstants()?.live2d?.amplitudeDivider || 65.0;
                live2dMouthValue = Math.min(1.0, (average / divider));

                const fallbackIcon = document.getElementById('live2d-fallback-icon');
                if (fallbackIcon) {
                    const scale = 1 + live2dMouthValue * 0.2;
                    fallbackIcon.style.transform = `scale(${scale})`;
                }

                animationFrameId = requestAnimationFrame(updateLips);
            } else {
                live2dMouthValue = 0;
                const fallbackIcon = document.getElementById('live2d-fallback-icon');
                if (fallbackIcon) {
                    fallbackIcon.style.transform = 'scale(1)';
                }
                animationFrameId = null;
            }
        }

        function startLipsAnimation() {
            if (animationFrameId) {
                cancelAnimationFrame(animationFrameId);
                animationFrameId = null;
            }
            updateLips();
        }

        if (!audioElement.paused) {
            startLipsAnimation();
        }

    } catch (err) {
        console.error("[Live2D LipSync] Không thể tạo node phân tích Web Audio:", err);
    }
}

export function triggerLive2DEmotion(tone) {
    if (!currentLive2DModel) return;

    try {
        const constants = appContext.getProjectConstants();
        const expressionMap = constants?.live2d?.expressionMap;
        const motionMap = constants?.live2d?.motionMap;

        const effectiveTone = tone || 'neutral';
        const expName = expressionMap ? (expressionMap[effectiveTone] || expressionMap['neutral'] || effectiveTone) : effectiveTone;

        if (currentLive2DModel.expressionManager) {
            const expDefinitions = currentLive2DModel.expressionManager.definitions;
            let targetExp = expName;

            if (Array.isArray(expDefinitions) && expDefinitions.length > 0) {
                const exists = expDefinitions.some((def, index) => {
                    if (typeof def === 'string') return def === expName;
                    if (typeof def === 'object' && def !== null) {
                        return def.name === expName || def.Name === expName || def.id === expName || def.file === expName || String(index) === String(expName);
                    }
                    return false;
                });

                if (!exists) {
                    const fallbackExpName = expressionMap?.['neutral'] || 'neutral';
                    const fallbackExists = expDefinitions.some((def, index) => {
                        if (typeof def === 'string') return def === fallbackExpName;
                        if (typeof def === 'object' && def !== null) {
                            return def.name === fallbackExpName || def.Name === fallbackExpName || def.id === fallbackExpName || def.file === fallbackExpName;
                        }
                        return false;
                    });
                    targetExp = fallbackExists ? fallbackExpName : (expDefinitions[0]?.name || expDefinitions[0]?.Name || 0);
                }
            }

            currentLive2DModel.expressionManager.setExpression(targetExp)
                .catch(() => {
                    const fallbackIndices = constants?.live2d?.expressionFallbackMap;
                    if (fallbackIndices && fallbackIndices[effectiveTone] !== undefined) {
                        try {
                            currentLive2DModel.expression(fallbackIndices[effectiveTone]);
                        } catch (e) {
                            console.debug("[Live2D] Expression index fallback failed:", e.message);
                        }
                    } else if (fallbackIndices && fallbackIndices['neutral'] !== undefined) {
                        try {
                            currentLive2DModel.expression(fallbackIndices['neutral']);
                        } catch (e) {
                            console.debug("[Live2D] Neutral expression fallback failed:", e.message);
                        }
                    }
                });
        }

        const motionManager = currentLive2DModel.internalModel?.motionManager;
        if (motionManager) {
            const motionDefinitions = motionManager.definitions;
            let targetMotionGroup = motionMap ? (motionMap[effectiveTone] || motionMap['neutral']) : null;

            if (motionDefinitions && targetMotionGroup) {
                const groupExists = Array.isArray(motionDefinitions[targetMotionGroup])
                    ? motionDefinitions[targetMotionGroup].length > 0
                    : Boolean(motionDefinitions[targetMotionGroup]);

                if (!groupExists) {
                    const defaultGroup = motionMap?.['neutral'] || constants?.live2d?.defaultMotionGroup || 'idle';
                    const defaultExists = Array.isArray(motionDefinitions[defaultGroup])
                        ? motionDefinitions[defaultGroup].length > 0
                        : Boolean(motionDefinitions[defaultGroup]);
                    targetMotionGroup = defaultExists ? defaultGroup : null;
                }
            }

            if (targetMotionGroup) {
                try {
                    currentLive2DModel.motion(targetMotionGroup);
                } catch (motionErr) {
                    console.debug("[Live2D] Motion execution fallback failed:", motionErr.message);
                }
            }
        }
    } catch (err) {
        console.debug("[Live2D] triggerLive2DEmotion error suppressed:", err.message);
    }
}

export function cleanupLive2D() {
    window.removeEventListener('resize', adjustModelScaleAndPosition);
    document.removeEventListener('visibilitychange', handleVisibilityChange);

    if (app) {
        try {
            app.destroy(true, { children: true, texture: true, baseTexture: true });
        } catch (e) {
            console.debug("[Live2D] Error during PIXI app teardown:", e.message);
        }
        app = null;
    }
    currentLive2DModel = null;
    if (audioContext && audioContext.state !== 'closed') {
        try {
            audioContext.close();
        } catch (e) {
            console.debug("[Live2D] AudioContext close status:", e.message);
        }
        audioContext = null;
    }
    analyser = null;
    dataArray = null;
    connectedAudioElements = new WeakSet();
    userGestureListenersAttached = false;
    isControlsInitialized = false;
    initAttempts = 0;
}