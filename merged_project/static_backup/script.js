const chatBox = document.getElementById('chat-box');
const userInput = document.getElementById('user-input');
const sendBtn = document.getElementById('send-btn');
const emergencyAlert = document.getElementById('emergency-alert');
const hospitalList = document.getElementById('hospital-list');

let currentSessionId = null;
const sidebar = document.getElementById('sidebar');
const chatHistoryList = document.getElementById('chat-history-list');
const newChatBtn = document.getElementById('new-chat-btn');

// Image Upload UI
const uploadImageBtn = document.getElementById('upload-image-btn');
const imageInput = document.getElementById('image-input');
const imagePreviewContainer = document.getElementById('image-preview-container');
const imagePreview = document.getElementById('image-preview');
const removeImageBtn = document.getElementById('remove-image-btn');

let currentBase64Image = null;

// =========================
// TABS
// =========================

const tabChat = document.getElementById('tab-chat');
const tabVoice = document.getElementById('tab-voice');
const chatContainer = document.getElementById('chat-container');
const voiceContainer = document.getElementById('voice-container');

tabChat.onclick = () => {
    tabChat.classList.add('active');
    tabVoice.classList.remove('active');

    chatContainer.classList.add('active');
    voiceContainer.classList.remove('active');

    // Disconnect Voice Bot if it's currently running
    if (window.stopVoiceBot) {
        window.stopVoiceBot();
    }
};

tabVoice.onclick = () => {
    tabVoice.classList.add('active');
    tabChat.classList.remove('active');

    voiceContainer.classList.add('active');
    chatContainer.classList.remove('active');
};

// =========================
// AUTO SCROLL
// =========================

function scrollToBottom() {
    setTimeout(() => {
        chatBox.scrollTop = chatBox.scrollHeight;
    }, 100);
}

// =========================
// APPEND MESSAGE
// =========================

function appendMessage(role, text, imageUrl = null, isHtml = false, htmlContent = '') {

    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${role}`;

    if (imageUrl) {
        const img = document.createElement('img');
        img.src = imageUrl;
        img.style.maxWidth = '100%';
        img.style.borderRadius = '8px';
        img.style.marginBottom = '8px';
        msgDiv.appendChild(img);
    }

    if (isHtml && htmlContent) {
        const textSpan = document.createElement('span');
        // On utilise marked.parse si la librairie est incluse, sinon juste innerHTML (on assume que le backend a généré du markdown propre mais pour la démo on peut juste insérer le html)
        // Note: pour un vrai rendu markdown il faut une lib comme "marked", sinon le format Markdown brut sera affiché.
        textSpan.innerHTML = htmlContent; 
        msgDiv.appendChild(textSpan);
    } else if (text) {
        const textSpan = document.createElement('span');
        textSpan.innerText = text;
        msgDiv.appendChild(textSpan);
    }

    chatBox.appendChild(msgDiv);
    scrollToBottom();
}

// =========================
// IMAGE HANDLING
// =========================

if (uploadImageBtn) {
    uploadImageBtn.onclick = () => {
        imageInput.click();
    };

    imageInput.addEventListener('change', (event) => {
        const file = event.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (e) => {
                currentBase64Image = e.target.result;
                imagePreview.src = currentBase64Image;
                imagePreviewContainer.style.display = 'flex';
            };
            reader.readAsDataURL(file);
        }
    });

    removeImageBtn.onclick = () => {
        currentBase64Image = null;
        imagePreview.src = '';
        imagePreviewContainer.style.display = 'none';
        imageInput.value = '';
    };
}

// =========================
// CHAT LOGIC
// =========================

async function sendMessage(message, imageUrl = null) {

    if (!message.trim() && !imageUrl) return;

    // message utilisateur
    appendMessage('user', message, imageUrl);

    userInput.value = '';
    
    // Clear image after sending
    currentBase64Image = null;
    if (imagePreviewContainer) {
        imagePreview.src = '';
        imagePreviewContainer.style.display = 'none';
        imageInput.value = '';
    }
    
    const token = localStorage.getItem('access_token');
    const headers = { 'Content-Type': 'application/json' };
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    try {

        const response = await fetch('/agent', {

            method: 'POST',

            headers: headers,

            body: JSON.stringify({
                message: message,
                session_id: currentSessionId,
                image_data: imageUrl,
                nearest_hospitals: window.nearestHospitalsList
            })
        });

        // erreur serveur
        if (!response.ok) {
            throw new Error("Erreur serveur");
        }

        const data = await response.json();

        if (data.session_id) {
            currentSessionId = data.session_id;
            loadConversations();
        }

        const botResponse = data.response;

        // urgence
        if (data.state && data.state.emergency && data.state.emergency !== 'none') {
            // Uniquement afficher la grande bannière si la sévérité est élevée ou critique, ou si la sévérité n'est pas précisée (ancien système)
            if (data.vision_meta && data.vision_meta.severity) {
                if (data.vision_meta.severity === 'élevé' || data.vision_meta.severity === 'critique') {
                    emergencyAlert.style.display = 'block';
                } else {
                    emergencyAlert.style.display = 'none';
                }
            } else {
                emergencyAlert.style.display = 'block';
            }
        } else {
            emergencyAlert.style.display = 'none';
        }
        
        // badges visuels
        if (data.vision_meta && data.vision_meta.severity) {
            let color = 'gray';
            if (data.vision_meta.severity === 'faible') color = 'green';
            if (data.vision_meta.severity === 'moyen') color = 'orange';
            if (data.vision_meta.severity === 'élevé') color = 'red';
            if (data.vision_meta.severity === 'critique') color = 'darkred';
            
            const badgeHtml = `<div style="background-color: ${color}; color: white; padding: 4px 8px; border-radius: 4px; display: inline-block; font-size: 0.8em; margin-bottom: 8px; font-weight: bold;">⚠️ Urgence: ${data.vision_meta.severity.toUpperCase()}</div><br>`;
            appendMessage('bot', '', null, true, badgeHtml + botResponse);
        } else {
            // réponse bot classique
            appendMessage('bot', botResponse);
        }

        // action map
        if (data.vision_meta && data.vision_meta.recommended_hospital) {
            const h = data.vision_meta.recommended_hospital;
            if (h.lat && h.lon) {
                map.setView([h.lat, h.lon], 16);
                L.popup().setLatLng([h.lat, h.lon])
                 .setContent(`<b>Recommandation IA</b><br>${h.name}`)
                 .openOn(map);
            }
        }

    } catch (error) {

        console.error(error);

        appendMessage(
            'bot',
            "Erreur de connexion au serveur."
        );
    }
}

// =========================
// SEND EVENTS
// =========================

sendBtn.onclick = () => {
    sendMessage(userInput.value, currentBase64Image);
};

userInput.addEventListener('keypress', function (e) {

    if (e.key === 'Enter') {
        sendMessage(userInput.value, currentBase64Image);
    }
});

// Voice Bot is managed in voice_app.js

// =========================
// MAP
// =========================

window.nearestHospitalsList = [];

const map = L.map('map').setView(
    [33.5731, -7.5898],
    13
);

L.tileLayer(
    'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    {
        attribution: '© OpenStreetMap contributors'
    }
).addTo(map);

function findHospitals(lat, lon) {

    const query = `
        [out:json];
        (
          node["amenity"="hospital"](around:5000, ${lat}, ${lon});
        );
        out;
    `;

    const url =
        "https://overpass-api.de/api/interpreter?data="
        + encodeURIComponent(query);

    fetch(url)
        .then(res => res.json())
        .then(data => {

            hospitalList.innerHTML = '';
            window.nearestHospitalsList = [];

            data.elements.forEach(element => {
                
                // Store globally for backend
                window.nearestHospitalsList.push({
                    name: element.tags.name || "Hôpital",
                    phone: element.tags.phone || "N/A",
                    lat: element.lat,
                    lon: element.lon
                });

                const name =
                    element.tags.name ||
                    "Hôpital";

                const phone =
                    element.tags.phone ||
                    "N/A";

                const hLat = element.lat;
                const hLon = element.lon;

                L.marker([hLat, hLon])
                    .addTo(map)
                    .bindPopup(name);

                const item =
                    document.createElement('div');

                item.className = 'hospital-item';

                item.innerHTML = `
                    <h4>${name}</h4>
                    <p>À proximité</p>
                    <span class="phone">
                        📞 ${phone}
                    </span>
                `;

                item.onclick = () => {
                    map.setView([hLat, hLon], 15);
                };

                hospitalList.appendChild(item);
            });
        });
}

// =========================
// GEOLOCATION
// =========================

if (navigator.geolocation) {

    navigator.geolocation.getCurrentPosition(

        position => {

            const {
                latitude,
                longitude
            } = position.coords;

            map.setView(
                [latitude, longitude],
                13
            );

            L.marker([latitude, longitude])
                .addTo(map)
                .bindPopup("Vous êtes ici");

            findHospitals(latitude, longitude);
        },

        () => {
            findHospitals(33.5731, -7.5898);
        }
    );
}

// =========================
// LOGIN MODAL
// =========================

const loginBtn = document.getElementById('login-btn');
const loginModal = document.getElementById('login-modal');
const closeModal = document.getElementById('close-modal');

// form elements
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const submitLoginBtn = document.getElementById('submit-login-btn');
const loginError = document.getElementById('login-error');

function updateLoginUI() {
    if (localStorage.getItem('access_token')) {
        loginBtn.innerText = 'Log Out';
        loginBtn.style.background = 'var(--accent)';
        if (sidebar) sidebar.style.display = 'flex';
        loadConversations();
    } else {
        loginBtn.innerText = 'Log In';
        loginBtn.style.background = 'var(--primary)';
        if (sidebar) sidebar.style.display = 'none';
        currentSessionId = null;
        chatBox.innerHTML = `
            <div class="message bot">
                Bonjour ! Je suis votre assistant médical.
                Comment puis-je vous aider ?
            </div>
        `;
    }
}

if (loginBtn && loginModal && closeModal) {
    
    // Initial UI check
    updateLoginUI();

    loginBtn.addEventListener('click', () => {
        if (localStorage.getItem('access_token')) {
            // Logout logic
            localStorage.removeItem('access_token');
            updateLoginUI();
        } else {
            // Show modal
            loginModal.classList.add('active');
            if (loginError) loginError.style.display = 'none';
            if (emailInput) emailInput.value = '';
            if (passwordInput) passwordInput.value = '';
        }
    });

    closeModal.addEventListener('click', () => {
        loginModal.classList.remove('active');
    });

    // Close when clicking outside
    loginModal.addEventListener('click', (e) => {
        if (e.target === loginModal) {
            loginModal.classList.remove('active');
        }
    });

    // Login Submission
    if (submitLoginBtn) {
        submitLoginBtn.addEventListener('click', async () => {
            const email = emailInput.value.trim();
            const password = passwordInput.value;

            if (!email || !password) {
                loginError.innerText = "Veuillez remplir tous les champs.";
                loginError.style.display = 'block';
                return;
            }

            submitLoginBtn.innerText = 'Connexion...';
            submitLoginBtn.disabled = true;

            try {
                const response = await fetch('/login', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ email, password })
                });

                if (!response.ok) {
                    const errorData = await response.json();
                    throw new Error(errorData.detail || "Erreur de connexion");
                }

                const data = await response.json();
                
                // Save token
                localStorage.setItem('access_token', data.access_token);
                
                // Close modal & update UI
                loginModal.classList.remove('active');
                updateLoginUI();

            } catch (error) {
                loginError.innerText = error.message;
                loginError.style.display = 'block';
            } finally {
                submitLoginBtn.innerText = 'LOGIN';
                submitLoginBtn.disabled = false;
            }
        });
    }
}

// =========================
// SIDEBAR LOGIC
// =========================

async function loadConversations() {
    const token = localStorage.getItem('access_token');
    if (!token) return;

    try {
        const res = await fetch('/conversations', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
            const conversations = await res.json();
            renderConversations(conversations);
        }
    } catch (e) {
        console.error("Failed to load conversations", e);
    }
}

function renderConversations(conversations) {
    if (!chatHistoryList) return;
    chatHistoryList.innerHTML = '';
    conversations.forEach(conv => {
        const div = document.createElement('div');
        div.className = 'history-item';
        if (conv.session_id === currentSessionId) {
            div.classList.add('active');
        }
        div.innerText = conv.title || 'Nouvelle conversation';
        div.onclick = () => loadConversationMessages(conv.session_id);
        chatHistoryList.appendChild(div);
    });
}

async function loadConversationMessages(sessionId) {
    const token = localStorage.getItem('access_token');
    if (!token) return;

    currentSessionId = sessionId;
    
    try {
        const res = await fetch(`/conversation/${sessionId}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
            const messages = await res.json();
            chatBox.innerHTML = '';
            messages.forEach(msg => {
                appendMessage('user', msg.user_message);
                appendMessage('bot', msg.bot_response);
            });
            loadConversations(); // refresh active state
        }
    } catch (e) {
        console.error("Failed to load messages", e);
    }
}

if (newChatBtn) {
    newChatBtn.onclick = () => {
        currentSessionId = null;
        chatBox.innerHTML = `
            <div class="message bot">
                Bonjour ! Je suis votre assistant médical.
                Comment puis-je vous aider ?
            </div>
        `;
        loadConversations(); // refresh active state
    };
}