// Global Error Logging to UI
window.addEventListener('error', (event) => {
  logMessage('system', `Erreur JS: ${event.message} (${event.filename.split('/').pop()}:${event.lineno})`);
});
window.addEventListener('unhandledrejection', (event) => {
  logMessage('system', `Promesse rejetée: ${event.reason}`);
});

// State Variables
let isConnected = false;
let isMicMuted = true;
let avatarState = 'idle'; // 'idle', 'connecting', 'listening', 'speaking', 'interrupted'

let ws = null;
let systemPrompt = "";
let apiKey = "AIzaSyClCGM52rFx2Nln4ZY2gd1G1_x9HW6figg";

// Audio Input Variables (Microphone)
let mediaStream = null;
let inputAudioContext = null;
let workletNode = null;
let inputAnalyser = null;
let accumulatedSamples = [];

// Audio Output Variables (Speaker)
let outputAudioContext = null;
let outputAnalyser = null;
let nextPlayTime = 0;
let activeSources = [];

// UI Elements
const btnToggleConnection = document.getElementById('btn-toggle-connection');
const btnConnectionText = document.getElementById('btn-connection-text');
const btnToggleMic = document.getElementById('btn-toggle-mic');
const btnMicIcon = document.getElementById('btn-mic-icon');
const btnMicText = document.getElementById('btn-mic-text');
const btnClearLogs = document.getElementById('btn-clear-logs');
const btnToggleKeyVisibility = document.getElementById('btn-toggle-key-visibility');
const keyVisibilityIcon = document.getElementById('key-visibility-icon');

const apiKeyInput = document.getElementById('api-key-input');
const modelSelect = document.getElementById('model-select');
const voiceSelect = document.getElementById('voice-select');

const statusDot = document.getElementById('status-dot');
const statusText = document.getElementById('status-text');

const avatarOrb = document.getElementById('avatar-orb');
const orbIcon = document.getElementById('orb-icon');
const avatarStatusTitle = document.getElementById('avatar-status-title');
const avatarStatusDesc = document.getElementById('avatar-status-desc');

const systemPromptPreview = document.getElementById('system-prompt-preview');
const liveTranscriptContainer = document.getElementById('live-transcript-container') || document.getElementById('transcription');

// Visualizer Ring Elements
const ringOuter = document.getElementById('ring-outer') || document.querySelector('.orb-ring.r1');
const ringMiddle = document.getElementById('ring-middle') || document.querySelector('.orb-ring.r2');
const ringInner = document.getElementById('ring-inner') || document.querySelector('.orb-ring.r3');

let currentBotBubble = null;

// Initialize App
window.addEventListener('DOMContentLoaded', () => {
  loadSystemPrompt();
  setupEventListeners();
  animate();
});

// Register global stop trigger for tab switching
window.stopVoiceBot = () => {
  if (isConnected) {
    disconnect();
  }
};
window.startVoiceBot = async () => {
  if (!isConnected) {
    await connect();
  }
};

// Event Listeners
function setupEventListeners() {
  if (btnToggleConnection) btnToggleConnection.addEventListener('click', toggleConnection);
  if (btnToggleMic) btnToggleMic.addEventListener('click', toggleMic);

  if (btnClearLogs) {
    btnClearLogs.addEventListener('click', () => {
      if (liveTranscriptContainer) liveTranscriptContainer.innerHTML = '';
      logMessage('system', 'Console effacée.');
    });
  }

  if (btnToggleKeyVisibility) {
    btnToggleKeyVisibility.addEventListener('click', () => {
      if (!apiKeyInput) return;
      if (apiKeyInput.type === 'password') {
        apiKeyInput.type = 'text';
        if (keyVisibilityIcon) keyVisibilityIcon.textContent = 'visibility_off';
      } else {
        apiKeyInput.type = 'password';
        if (keyVisibilityIcon) keyVisibilityIcon.textContent = 'visibility';
      }
    });
  }

  if (apiKeyInput) {
    apiKeyInput.addEventListener('input', () => {
      apiKey = apiKeyInput.value.trim();
    });
    // Set initial key if pre-filled
    if (apiKeyInput.value) {
      apiKey = apiKeyInput.value.trim();
    }
  }
}

// Load System Prompt from prompt.txt via backend API
async function loadSystemPrompt() {
  try {
    const response = await fetch('/api/prompt');
    const data = await response.json();
    if (data.prompt) {
      systemPrompt = data.prompt;
      systemPromptPreview.textContent = data.prompt;
    } else {
      throw new Error(data.error || 'Aucun prompt retourné');
    }
  } catch (error) {
    console.error('Error fetching prompt:', error);
    systemPromptPreview.innerHTML = `<span style="color: var(--accent-rose)">Erreur de chargement du prompt : ${error.message}</span>`;
  }
}

// Connect/Disconnect voice bot
async function toggleConnection() {
  if (isConnected) {
    disconnect();
  } else {
    await connect();
  }
}

// Connect to Gemini Live API via WebSockets
async function connect() {
  if (!apiKey) {
    alert("Veuillez saisir une clé API Gemini valide.");
    return;
  }

  setAvatarState('connecting');
  logMessage('system', 'Connexion en cours à l\'API Gemini Live...');

  const model = modelSelect ? modelSelect.value : 'models/gemini-3.1-flash-live-preview';
  const voice = voiceSelect ? voiceSelect.value : 'Puck';
  // Use v1beta — v1alpha no longer supports live audio models
  const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    // 1. Initialize audio contexts
    initAudio();

    // 2. Open WebSocket
    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      console.log("🟢 1. WebSocket opened successfully. Connecting to URL:", wsUrl.replace(apiKey, "HIDDEN_API_KEY"));
      logMessage('system', 'Connexion WebSocket établie. Envoi du Setup...');

      // Send setup message (including tools registration for RAG Fallback)
      const setupMsg = {
        setup: {
          model: model,
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: voice
                }
              }
            }
          },
          generation_config: {
            response_modalities: ["AUDIO"],
            speech_config: {
              voice_config: {
                prebuilt_voice_config: {
                  voice_name: voice
                }
              }
            }
          },
          systemInstruction: {
            parts: [{ text: systemPrompt }]
          },
          system_instruction: {
            parts: [{ text: systemPrompt }]
          },
          tools: [
            {
              functionDeclarations: [
                {
                  name: "query_rag_fallback",
                  description: "Recherche des consignes de premiers secours ou informations médicales dans les documents de référence du RAG lorsque la question de l'utilisateur n'est pas traitée dans la base de connaissances initiale.",
                  parameters: {
                    type: "OBJECT",
                    properties: {
                      question: {
                        type: "STRING",
                        description: "La question médicale ou la situation d'urgence à rechercher."
                      }
                    },
                    required: ["question"]
                  }
                }
              ]
            }
          ],
          realtimeInputConfig: {
            automaticActivityDetection: {
              disabled: false
            }
          },
          realtime_input_config: {
            automatic_activity_detection: {
              disabled: false
            }
          }
        }
      };

      console.log("MODEL SENT:");
      console.log(model);
      console.log("SETUP PAYLOAD:");
      console.log(JSON.stringify(setupMsg, null, 2));
      ws.send(JSON.stringify(setupMsg));
    };

    ws.onmessage = async (event) => {
      try {
        let textData = "";
        if (event.data instanceof Blob) {
          textData = await event.data.text();
        } else if (event.data instanceof ArrayBuffer) {
          textData = new TextDecoder().decode(event.data);
        } else if (typeof event.data === 'string') {
          textData = event.data;
        } else {
          console.error("Unknown message data type:", typeof event.data);
          return;
        }

        let message;
        try {
          message = JSON.parse(textData);
        } catch (parseError) {
          console.error("❌ Failed to parse JSON. Server returned:", textData);
          logMessage('system', 'Erreur de communication avec le serveur (XML/HTML inattendu). Regardez la console (F12).');
          return;
        }

        // Log keys for debugging
        const keys = Object.keys(message);
        console.log("📥 6. Message received from Gemini. Keys:", keys);

        if (message.setupComplete || message.setup_complete) {
          console.log("✅ 3. Setup complete received from Gemini!");
          logMessage('system', 'Doc-AI est connecté. Prêt à vous écouter...');
          sendGreetingTrigger();
        }

        // Handle Tool Calls (RAG Fallback)
        const toolCall = message.toolCall || message.tool_call;
        if (toolCall && toolCall.functionCalls) {
          for (const call of toolCall.functionCalls) {
            if (call.name === "query_rag_fallback") {
              const question = call.args.question;
              const callId = call.id;

              logMessage('system', `🔍 [Fallback RAG] Recherche de documents pour: "${question}"...`);

              try {
                const response = await fetch(`/api/rag?question=${encodeURIComponent(question)}`);
                const data = await response.json();
                const ragText = data.response || "Aucun document médical pertinent trouvé.";

                logMessage('system', `📄 [Fallback RAG] Documents récupérés. Envoi à Gemini...`);

                const responseMsg = {
                  toolResponse: {
                    functionResponses: [
                      {
                        response: {
                          output: {
                            rag_result: ragText
                          }
                        },
                        id: callId
                      }
                    ]
                  }
                };
                ws.send(JSON.stringify(responseMsg));
              } catch (err) {
                console.error("Failed to query RAG fallback:", err);
                logMessage('system', `❌ Erreur de communication RAG.`);
                
                const errorMsg = {
                  toolResponse: {
                    functionResponses: [
                      {
                        response: {
                          output: {
                            error: "Erreur technique lors de la recherche RAG."
                          }
                        },
                        id: callId
                      }
                    ]
                  }
                };
                ws.send(JSON.stringify(errorMsg));
              }
            }
          }
        }

        handleServerMessage(message);
      } catch (err) {
        console.error('Error parsing server message:', err);
      }
    };

    ws.onerror = (error) => {
      console.error("❌ 11. WebSocket error:", error);
      logMessage('system', 'Erreur de connexion WebSocket.');
    };

    ws.onclose = (event) => {
      console.log("🛑 10. WebSocket closed. Code:", event.code, "Reason:", event.reason);
      const reasonStr = event.reason ? `: ${event.reason}` : '';
      logMessage('system', `Connexion fermée${reasonStr}`);
      disconnect();
    };

    // 3. Start microphone capturing
    await startMic();

    isConnected = true;
    updateConnectionUI();

  } catch (error) {
    console.error('Connection failed:', error);
    logMessage('system', `Échec de connexion : ${error.message}`);
    disconnect();
  }
}

// Close connection and clean up resources
function disconnect() {
  isConnected = false;

  if (ws) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.close();
    }
    ws = null;
  }

  stopMic();
  closeOutputAudio();
  accumulatedSamples = [];
  setAvatarState('idle');
  updateConnectionUI();
}

// Send a text prompt to force the bot to greet the user in Darija
function sendGreetingTrigger() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    const greetingMsg = {
      clientContent: {
        turns: [
          {
            role: "user",
            parts: [
              {
                text: "Bonjour, Doc-AI. Salue-moi chaleureusement en Darija Marocain (arabe dialectal marocain) et présente-toi brièvement comme un assistant d'urgence."
              }
            ]
          }
        ],
        turnComplete: true,
        turn_complete: true
      }
    };
    ws.send(JSON.stringify(greetingMsg));
  }
}

// Handle server responses (audio playback + transcripts)
function handleServerMessage(message) {
  const serverContent = message.serverContent || message.server_content;
  if (serverContent) {
    // Handle user interruption / barge-in
    if (serverContent.interrupted) {
      logMessage('system', 'Interrompu.');
      stopAllAudio();
      setAvatarState('interrupted');
      setTimeout(() => {
        if (isConnected && avatarState === 'interrupted') {
          setAvatarState('listening');
        }
      }, 800);
      return;
    }

    // Process output content parts
    const modelTurn = serverContent.modelTurn || serverContent.model_turn;
    if (modelTurn && modelTurn.parts) {
      for (const part of modelTurn.parts) {
        // Play audio data
        const inlineData = part.inlineData || part.inline_data;
        if (inlineData && inlineData.data) {
          console.log("🔊 7. Audio data received from Gemini (base64 length:", inlineData.data.length, ")");
          playAudioChunk(inlineData.data);
        }
        // Display transcript text
        if (part.text) {
          logMessage('bot', part.text);
        }
      }
    }
  }
}

// Initialize both input and output audio contexts
function initAudio() {
  if (!outputAudioContext) {
    outputAudioContext = new (window.AudioContext || window.webkitAudioContext)();
    outputAnalyser = outputAudioContext.createAnalyser();
    outputAnalyser.fftSize = 256;
    outputAnalyser.connect(outputAudioContext.destination);
    nextPlayTime = outputAudioContext.currentTime;
  }
  if (outputAudioContext.state === 'suspended') {
    outputAudioContext.resume();
  }

  if (!inputAudioContext) {
    inputAudioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (inputAudioContext.state === 'suspended') {
    inputAudioContext.resume();
  }
}

// Play received 24kHz audio chunk
function playAudioChunk(base64Data) {
  if (!outputAudioContext) return;

  try {
    const binary = atob(base64Data);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const pcm16 = new Int16Array(bytes.buffer);
    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 32768.0;
    }

    const audioBuffer = outputAudioContext.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = outputAudioContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(outputAnalyser);

    if (nextPlayTime < outputAudioContext.currentTime) {
      nextPlayTime = outputAudioContext.currentTime;
    }

    source.start(nextPlayTime);
    console.log("▶️ 8. Audio playback scheduled/started");
    activeSources.push(source);

    source.onended = () => {
      console.log("⏹️ 9. Audio playback finished");
      activeSources = activeSources.filter(s => s !== source);
    };

    nextPlayTime += audioBuffer.duration;
  } catch (error) {
    console.error('Error playing audio chunk:', error);
  }
}

// Cancel playing and scheduled audio
function stopAllAudio() {
  activeSources.forEach(source => {
    try {
      source.stop();
    } catch (e) { }
  });
  activeSources = [];
  if (outputAudioContext) {
    nextPlayTime = outputAudioContext.currentTime;
  }
}

// Close playback audio context
function closeOutputAudio() {
  stopAllAudio();
  if (outputAudioContext) {
    outputAudioContext.close();
    outputAudioContext = null;
  }
  outputAnalyser = null;
}

// Start user mic capturing at 16kHz PCM
async function startMic() {
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });

    if (!inputAudioContext) {
      inputAudioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (inputAudioContext.state === 'suspended') {
      await inputAudioContext.resume();
    }
    const source = inputAudioContext.createMediaStreamSource(mediaStream);

    // Dynamic compilation of AudioWorklet via Blob URL
    const workletCode = `
      class AudioProcessor extends AudioWorkletProcessor {
        process(inputs, outputs, parameters) {
          const input = inputs[0];
          if (input && input[0]) {
            this.port.postMessage(input[0]);
          }
          return true;
        }
      }
      registerProcessor('audio-processor', AudioProcessor);
    `;
    const blob = new Blob([workletCode], { type: 'application/javascript' });
    const workletUrl = URL.createObjectURL(blob);
    await inputAudioContext.audioWorklet.addModule(workletUrl);

    workletNode = new AudioWorkletNode(inputAudioContext, 'audio-processor');
    let firstChunkSent = false;
    workletNode.port.onmessage = (event) => {
      if (ws && ws.readyState === WebSocket.OPEN && isConnected && !isMicMuted) {
        const float32 = event.data;
        const resampled = resample(float32, inputAudioContext.sampleRate, 16000);

        for (let i = 0; i < resampled.length; i++) {
          accumulatedSamples.push(resampled[i]);
        }

        const chunkSize = 2048;
        while (accumulatedSamples.length >= chunkSize) {
          const chunk = accumulatedSamples.slice(0, chunkSize);
          accumulatedSamples = accumulatedSamples.slice(chunkSize);

          const float32Array = new Float32Array(chunk);
          const pcm16 = floatTo16BitPCM(float32Array);
          const base64 = base64ArrayBuffer(pcm16);
          if (!firstChunkSent) {
            console.log("🎵 5. First audio chunk sent to Gemini");
            firstChunkSent = true;
          }
          sendRealtimeInput(base64);
        }
      }
    };

    inputAnalyser = inputAudioContext.createAnalyser();
    inputAnalyser.fftSize = 256;

    source.connect(inputAnalyser);
    source.connect(workletNode);

    const silenceGain = inputAudioContext.createGain();
    silenceGain.gain.value = 0;
    workletNode.connect(silenceGain);
    silenceGain.connect(inputAudioContext.destination);

    isMicMuted = false;
    updateMicButtonUI();
    console.log("🎤 4. Microphone started successfully");
  } catch (error) {
    console.error('Error starting mic:', error);
    logMessage('system', `Erreur micro : ${error.message}. Assurez-vous d'autoriser l'accès au microphone.`);
    throw error;
  }
}

// Stop microphone capturing
function stopMic() {
  if (mediaStream) {
    mediaStream.getTracks().forEach(track => track.stop());
    mediaStream = null;
  }
  if (workletNode) {
    workletNode.disconnect();
    workletNode = null;
  }
  if (inputAudioContext) {
    inputAudioContext.close();
    inputAudioContext = null;
  }
  inputAnalyser = null;
  isMicMuted = true;
  updateMicButtonUI();
}

// Toggle microphone mute/unmute
function toggleMic() {
  if (!isConnected) return;
  isMicMuted = !isMicMuted;
  updateMicButtonUI();

  if (isMicMuted) {
    logMessage('system', 'Microphone désactivé (Muet).');
  } else {
    logMessage('system', 'Microphone activé.');
  }
}

// Send base64 audio chunk to WebSocket
function sendRealtimeInput(base64Audio) {
  const msg = {
    realtimeInput: {
      audio: {
        mimeType: "audio/pcm;rate=16000",
        data: base64Audio
      }
    }
  };
  ws.send(JSON.stringify(msg));
}

// Helpers: Float32Array to 16-bit signed PCM ArrayBuffer
function floatTo16BitPCM(float32Array) {
  const buffer = new ArrayBuffer(float32Array.length * 2);
  const view = new DataView(buffer);
  let offset = 0;
  for (let i = 0; i < float32Array.length; i++, offset += 2) {
    let s = Math.max(-1, Math.min(1, float32Array[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
  }
  return buffer;
}

// Helpers: ArrayBuffer to Base64 String
function base64ArrayBuffer(arrayBuffer) {
  let binary = '';
  const bytes = new Uint8Array(arrayBuffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

// Measure current microphone volume (0 to 255)
function getMicVolume() {
  if (!inputAnalyser || isMicMuted) return 0;
  const dataArray = new Uint8Array(inputAnalyser.frequencyBinCount);
  inputAnalyser.getByteFrequencyData(dataArray);
  let sum = 0;
  for (let i = 0; i < dataArray.length; i++) {
    sum += dataArray[i];
  }
  return sum / dataArray.length;
}

// Measure current speaker volume (0 to 255)
function getBotVolume() {
  if (!outputAnalyser || activeSources.length === 0) return 0;
  const dataArray = new Uint8Array(outputAnalyser.frequencyBinCount);
  outputAnalyser.getByteFrequencyData(dataArray);
  let sum = 0;
  for (let i = 0; i < dataArray.length; i++) {
    sum += dataArray[i];
  }
  return sum / dataArray.length;
}

// Manage visual avatar state transitions
function setAvatarState(state) {
  avatarState = state;

  // Guard: avatarOrb
  if (avatarOrb) avatarOrb.className = `avatar-orb ${state}`;

  switch (state) {
    case 'idle':
      if (orbIcon) orbIcon.textContent = 'support_agent';
      if (avatarStatusTitle) avatarStatusTitle.textContent = "Doc-AI en attente";
      if (avatarStatusDesc) avatarStatusDesc.textContent = "Activez l'assistant pour commencer à parler";
      break;
    case 'connecting':
      if (orbIcon) orbIcon.textContent = 'sync';
      if (avatarStatusTitle) avatarStatusTitle.textContent = "Connexion...";
      if (avatarStatusDesc) avatarStatusDesc.textContent = "Configuration de la session en cours";
      break;
    case 'listening':
      if (orbIcon) orbIcon.textContent = 'settings_voice';
      if (avatarStatusTitle) avatarStatusTitle.textContent = "Doc-AI vous écoute";
      if (avatarStatusDesc) avatarStatusDesc.textContent = "Parlez en darija, il répondra instantanément";
      break;
    case 'speaking':
      if (orbIcon) orbIcon.textContent = 'volume_up';
      if (avatarStatusTitle) avatarStatusTitle.textContent = "Doc-AI répond";
      if (avatarStatusDesc) avatarStatusDesc.textContent = "Écoutez les instructions d'urgence";
      break;
    case 'interrupted':
      if (orbIcon) orbIcon.textContent = 'pause';
      if (avatarStatusTitle) avatarStatusTitle.textContent = "Interrompu";
      if (avatarStatusDesc) avatarStatusDesc.textContent = "Doc-AI s'est arrêté pour vous écouter";
      break;
  }

  // Guard: statusDot & statusText
  if (statusDot) {
    statusDot.className = `status-dot ${state}`;
    if (state === 'idle') {
      statusDot.className = 'status-dot disconnected';
    } else if (state === 'listening') {
      statusDot.className = 'status-dot listening';
    } else if (state === 'speaking') {
      statusDot.className = 'status-dot speaking';
    }
  }
  if (statusText) {
    if (state === 'idle')        statusText.textContent = 'Déconnecté';
    else if (state === 'connecting')  statusText.textContent = 'Connexion...';
    else if (state === 'listening')   statusText.textContent = 'À l\'écoute';
    else if (state === 'speaking')    statusText.textContent = 'Parle...';
    else if (state === 'interrupted') statusText.textContent = 'Interrompu';
  }
}

// Update UI depending on connection state
function updateConnectionUI() {
  if (isConnected) {
    if (btnToggleConnection) btnToggleConnection.className = "btn btn-primary connected";
    if (btnConnectionText) btnConnectionText.textContent = "Déconnecter";
    if (btnToggleMic) btnToggleMic.disabled = false;
    if (apiKeyInput) apiKeyInput.disabled = true;
    if (modelSelect) modelSelect.disabled = true;
    if (voiceSelect) voiceSelect.disabled = true;
    setAvatarState('listening');
  } else {
    if (btnToggleConnection) btnToggleConnection.className = "btn btn-primary";
    if (btnConnectionText) btnConnectionText.textContent = "Démarrer l'Assistant";
    if (btnToggleMic) btnToggleMic.disabled = true;
    if (apiKeyInput) apiKeyInput.disabled = false;
    if (modelSelect) modelSelect.disabled = false;
    if (voiceSelect) voiceSelect.disabled = false;
    setAvatarState('idle');
  }
}

// Update microphone button styling and icon
function updateMicButtonUI() {
  if (isMicMuted) {
    if (btnToggleMic) btnToggleMic.className = "btn btn-secondary";
    if (btnMicIcon) btnMicIcon.textContent = "mic_off";
    if (btnMicText) btnMicText.textContent = "Micro Désactivé";
  } else {
    if (btnToggleMic) btnToggleMic.className = "btn btn-secondary active-mic";
    if (btnMicIcon) btnMicIcon.textContent = "mic";
    if (btnMicText) btnMicText.textContent = "Micro Activé";
  }
}

// Log messages in real-time console transcript window
function logMessage(sender, text) {
  if (!liveTranscriptContainer) return;
  const time = new Date().toLocaleTimeString();

  // Clear "Waiting…" placeholder if it exists
  if (liveTranscriptContainer.innerHTML.includes('Waiting')) {
      liveTranscriptContainer.innerHTML = '';
  }

  if (sender === 'bot') {
    if (!currentBotBubble) {
      currentBotBubble = document.createElement('div');
      currentBotBubble.className = 'transcript-msg bot';
      currentBotBubble.innerHTML = `<span class="sender">Doc-AI</span><div class="text"></div>`;
      liveTranscriptContainer.appendChild(currentBotBubble);
    }
    const textDiv = currentBotBubble.querySelector('.text');
    textDiv.textContent += text;
  } else if (sender === 'user') {
    const userDiv = document.createElement('div');
    userDiv.className = 'transcript-msg user';
    userDiv.innerHTML = `<span class="sender">Vous</span><div class="text"></div>`;
    userDiv.querySelector('.text').textContent = text;
    liveTranscriptContainer.appendChild(userDiv);
    currentBotBubble = null;
  } else if (sender === 'system') {
    const sysDiv = document.createElement('div');
    sysDiv.className = 'system-message';
    sysDiv.textContent = `[${time}] ${text}`;
    liveTranscriptContainer.appendChild(sysDiv);
    currentBotBubble = null;
  }

  liveTranscriptContainer.scrollTop = liveTranscriptContainer.scrollHeight;
}

// 60 FPS Animation loop for the glowing rings
function animate() {
  requestAnimationFrame(animate);

  if (isConnected && avatarState !== 'connecting' && avatarState !== 'interrupted') {
    const isCurrentlyPlaying = outputAudioContext && (nextPlayTime > outputAudioContext.currentTime);
    if (isCurrentlyPlaying) {
      if (avatarState !== 'speaking') {
        setAvatarState('speaking');
      }
    } else {
      if (avatarState !== 'listening') {
        setAvatarState('listening');
        currentBotBubble = null; 
      }
    }
  }

  let volume = 0;
  if (isConnected) {
    if (avatarState === 'speaking') {
      volume = getBotVolume();
    } else if (avatarState === 'listening') {
      volume = getMicVolume();
    }
  }

  const normVol = volume / 255;

  if (isConnected) {
    if (avatarState === 'speaking') {
      if (ringOuter) {
        ringOuter.style.transform = `scale(${1 + normVol * 0.8})`;
        ringOuter.style.borderColor = `rgba(6, 182, 212, ${0.15 + normVol * 0.5})`;
        ringOuter.style.boxShadow = `0 0 ${20 + normVol * 60}px rgba(6, 182, 212, ${0.15 + normVol * 0.4})`;
      }
      if (ringMiddle) {
        ringMiddle.style.transform = `scale(${1 + normVol * 0.4})`;
        ringMiddle.style.borderColor = `rgba(139, 92, 246, ${0.2 + normVol * 0.3})`;
      }
      if (ringInner) ringInner.style.transform = `scale(${1 + normVol * 0.15})`;
    } else if (avatarState === 'listening') {
      if (ringOuter) {
        ringOuter.style.transform = `scale(${1 + normVol * 0.6})`;
        ringOuter.style.borderColor = `rgba(139, 92, 246, ${0.15 + normVol * 0.4})`;
        ringOuter.style.boxShadow = `0 0 ${15 + normVol * 45}px rgba(139, 92, 246, ${0.1 + normVol * 0.3})`;
      }
      if (ringMiddle) {
        ringMiddle.style.transform = `scale(${1 + normVol * 0.3})`;
        ringMiddle.style.borderColor = `rgba(6, 182, 212, ${0.2 + normVol * 0.2})`;
      }
      if (ringInner) ringInner.style.transform = `scale(${1 + normVol * 0.1})`;
    } else if (avatarState === 'connecting') {
      const t = Date.now() / 250;
      const wave = Math.sin(t) * 0.05;
      if (ringOuter) ringOuter.style.transform = `scale(${1 + wave})`;
      if (ringMiddle) ringMiddle.style.transform = `scale(${1 - wave})`;
      if (ringInner) ringInner.style.transform = 'scale(1)';
    } else if (avatarState === 'interrupted') {
      if (ringOuter) {
        ringOuter.style.transform = 'scale(1.1)';
        ringOuter.style.borderColor = 'rgba(244, 63, 94, 0.4)';
        ringOuter.style.boxShadow = '0 0 25px rgba(244, 63, 94, 0.3)';
      }
    }
  } else {
    if (ringOuter) {
      ringOuter.style.transform = 'scale(1)';
      ringOuter.style.borderColor = 'rgba(139, 92, 246, 0.15)';
      ringOuter.style.boxShadow = 'none';
    }
    if (ringMiddle) {
      ringMiddle.style.transform = 'scale(1)';
      ringMiddle.style.borderColor = 'rgba(6, 182, 212, 0.2)';
    }
    if (ringInner) ringInner.style.transform = 'scale(1)';
  }
}

// Helpers: Linear Resampler
function resample(inputBuffer, inputSampleRate, outputSampleRate) {
  if (inputSampleRate === outputSampleRate) {
    return inputBuffer;
  }
  const ratio = inputSampleRate / outputSampleRate;
  const newLength = Math.round(inputBuffer.length / ratio);
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const position = i * ratio;
    const index = Math.floor(position);
    const fraction = position - index;
    if (index + 1 < inputBuffer.length) {
      result[i] = inputBuffer[index] * (1 - fraction) + inputBuffer[index + 1] * fraction;
    } else {
      result[i] = inputBuffer[index] || 0;
    }
  }
  return result;
}
