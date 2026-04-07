let hfApiKey = localStorage.getItem('hf_api_key') || '';
let hfChatHistory = [];
const HF_MODEL = 'openai/gpt-oss-120b';
const HF_API_BASE = 'https://router.huggingface.co/v1/chat/completions';
const FLUX_MODEL = 'black-forest-labs/FLUX.1-schnell';
const FLUX_API_URL = `https://router.huggingface.co/hf-inference/models/${FLUX_MODEL}`;

// Initialize Supabase Client
const supabaseUrl = window.ENV ? window.ENV.SUPABASE_URL : '';
const supabaseKey = window.ENV ? window.ENV.SUPABASE_KEY : '';
let supabase = null;
if (supabaseUrl && supabaseKey && window.supabase && supabaseUrl !== 'YOUR_SUPABASE_URL') {
    supabase = window.supabase.createClient(supabaseUrl, supabaseKey);
}

document.addEventListener('DOMContentLoaded', () => {
    if (hfApiKey) {
        document.getElementById('hf-api-key').value = hfApiKey;
    }

    if (typeof marked !== 'undefined') {
        marked.use({
            breaks: true,
            gfm: true
        });
    }

    const navItems = document.querySelectorAll('.nav-item');
    const viewContainers = document.querySelectorAll('.view-container');

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            navItems.forEach(nav => nav.classList.remove('active'));
            item.classList.add('active');

            const targetId = item.getAttribute('data-target');
            viewContainers.forEach(view => {
                if (view.id === targetId) {
                    view.classList.remove('hidden');
                    view.classList.add('active');
                } else {
                    view.classList.add('hidden');
                    view.classList.remove('active');
                }
            });
        });
    });

    document.getElementById('save-hf-key').addEventListener('click', () => {
        const key = document.getElementById('hf-api-key').value.trim();
        hfApiKey = key;
        localStorage.setItem('hf_api_key', key);
        showNotification('HF API Key saved successfully!', 'success');
    });

    // Fetch History on Load
    if (supabase) {
        supabase.from('chat_history')
            .select('*')
            .order('created_at', { ascending: true })
            .then(({ data, error }) => {
                if (error) {
                    console.error('Error fetching history:', error);
                } else if (data && data.length > 0) {
                    const messagesContainer = document.getElementById('hf-messages');
                    messagesContainer.innerHTML = '';
                    
                    data.forEach(msg => {
                        hfChatHistory.push({ role: msg.role, content: msg.content });

                        const msgDiv = document.createElement('div');
                        msgDiv.className = `message ${msg.role}`;
                        if (msg.role === 'assistant') {
                            if (typeof marked !== 'undefined') {
                                msgDiv.innerHTML = `<div class="message-content">${marked.parse(msg.content)}</div>`;
                            } else {
                                msgDiv.innerHTML = `<div class="message-content"><p>${escapeHtml(msg.content)}</p></div>`;
                            }
                            if (typeof Prism !== 'undefined') {
                                msgDiv.querySelectorAll('pre code').forEach(block => Prism.highlightElement(block));
                            }
                        } else {
                            msgDiv.innerHTML = `<div class="message-content"><p>${escapeHtml(msg.content)}</p></div>`;
                        }
                        messagesContainer.appendChild(msgDiv);
                    });
                    messagesContainer.scrollTop = messagesContainer.scrollHeight;
                }
            });
    }

    // HF Chat Logic
    const hfUserInput = document.getElementById('hf-user-input');
    const hfSendBtn = document.getElementById('hf-send-btn');
    const hfClearBtn = document.getElementById('clear-hf-chat');
    const hfMessagesInfo = document.getElementById('hf-messages');

    hfUserInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendHfMessage();
        }
    });

    hfUserInput.addEventListener('input', () => {
        hfUserInput.style.height = 'auto';
        hfUserInput.style.height = Math.min(hfUserInput.scrollHeight, 200) + 'px';
    });

    hfSendBtn.addEventListener('click', sendHfMessage);

    hfClearBtn.addEventListener('click', () => {
        hfChatHistory = [];
        hfMessagesInfo.innerHTML = `
            <div class="message assistant">
                <div class="message-content">
                    <p>🗑️ Chat cleared!</p>
                </div>
            </div>`;
    });

    // Image generation
    const imgGenerateBtn = document.getElementById('img-generate-btn');
    const imgPrompt = document.getElementById('img-prompt');

    imgGenerateBtn.addEventListener('click', generateImage);

    imgPrompt.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.ctrlKey) {
            e.preventDefault();
            generateImage();
        }
    });
});

async function sendHfMessage() {
    const userInputField = document.getElementById('hf-user-input');
    const text = userInputField.value.trim();
    if (!text) return;
    if (!hfApiKey) {
        showNotification('Please enter your HF API Token first', 'error');
        return;
    }

    const messagesContainer = document.getElementById('hf-messages');

    const userMsg = document.createElement('div');
    userMsg.className = 'message user';
    userMsg.innerHTML = `<div class="message-content"><p>${escapeHtml(text)}</p></div>`;
    messagesContainer.appendChild(userMsg);

    hfChatHistory.push({ role: 'user', content: text });
    
    if (supabase) {
        supabase.from('chat_history').insert([{ role: 'user', content: text }]).then(({ error }) => {
            if (error) console.error("Error saving user message to Supabase:", error);
        });
    }

    userInputField.value = '';
    userInputField.style.height = 'auto';
    messagesContainer.scrollTop = messagesContainer.scrollHeight;

    const loadingView = document.createElement('div');
    loadingView.className = 'message assistant typing-container';
    loadingView.innerHTML = `
        <div class="typing">
            <span></span><span></span><span></span>
        </div>`;
    messagesContainer.appendChild(loadingView);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;

    try {
        const reply = await callHfApi(hfChatHistory);
        
        loadingView.remove();

        const assistantMsg = document.createElement('div');
        assistantMsg.className = 'message assistant';
        if (typeof marked !== 'undefined') {
            assistantMsg.innerHTML = `<div class="message-content">${marked.parse(reply)}</div>`;
        } else {
            assistantMsg.innerHTML = `<div class="message-content"><p>${escapeHtml(reply)}</p></div>`;
        }
        
        if (typeof Prism !== 'undefined') {
            assistantMsg.querySelectorAll('pre code').forEach((block) => {
                Prism.highlightElement(block);
            });
        }

        messagesContainer.appendChild(assistantMsg);
        hfChatHistory.push({ role: 'assistant', content: reply });
        messagesContainer.scrollTop = messagesContainer.scrollHeight;

        if (supabase) {
            supabase.from('chat_history').insert([{ role: 'assistant', content: reply }]).then(({ error }) => {
                if (error) console.error("Error saving assistant message to Supabase:", error);
            });
        }

    } catch (err) {
        loadingView.remove();
        showNotification(err.message, 'error');
    }
}

async function callHfApi(history) {
    const payload = {
        model: HF_MODEL,
        messages: [{role: 'system', content: 'You are a helpful AI assistant.'}, ...history],
        max_tokens: 2048,
        temperature: 0.7,
        stream: false
    };

    const res = await fetch(HF_API_BASE, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${hfApiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
    });

    if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `API Error: ${res.status}`);
    }

    const data = await res.json();
    return data.choices[0].message.content;
}

function setImgLoading(isLoading) {
    const btn = document.getElementById('img-generate-btn');
    const outputContainer = document.getElementById('img-output');
    
    if (isLoading) {
        btn.disabled = true;
        btn.innerHTML = `<div class="btn-spinner"></div> <span>Generating...</span>`;
        
        outputContainer.innerHTML = `
            <div class="flux-loader">
                <div class="flux-bar"></div>
                <div class="flux-bar"></div>
                <div class="flux-bar"></div>
                <div class="flux-bar"></div>
            </div>`;
    } else {
        btn.disabled = false;
        btn.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> <span>Generate Image</span>`;
    }
}

async function generateImage() {
    const promptField = document.getElementById('img-prompt');
    const prompt = promptField.value.trim();
    const steps = document.getElementById('img-steps').value;
    const seed = document.getElementById('img-seed').value;

    if (!prompt) {
        showNotification('Please enter a prompt', 'error');
        return;
    }
    if (!hfApiKey) {
        showNotification('Please enter your HF API Token first', 'error');
        return;
    }

    setImgLoading(true);
    document.getElementById('img-actions').classList.add('hidden');

    const bodyObj = {
        inputs: prompt,
        parameters: { num_inference_steps: parseInt(steps) }
    };
    if (seed) bodyObj.parameters.seed = parseInt(seed);

    try {
        const res = await fetch(FLUX_API_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${hfApiKey}`,
                'Content-Type': 'application/json',
                'Accept': 'image/png'
            },
            body: JSON.stringify(bodyObj)
        });

        if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || `Image API Error: ${res.status}`);
        }

        const blob = await res.blob();
        const objectUrl = URL.createObjectURL(blob);
        
        const outputContainer = document.getElementById('img-output');
        outputContainer.innerHTML = '';
        outputContainer.className = 'img-output-result';
        
        const img = document.createElement('img');
        img.className = 'generated-image';
        img.src = objectUrl;
        outputContainer.appendChild(img);

        const dlObj = document.getElementById('img-download');
        dlObj.href = objectUrl;
        dlObj.download = `flux-${Date.now()}.png`;
        
        document.getElementById('img-actions').classList.remove('hidden');
        showNotification('Image generated! 🎨', 'success');

    } catch (err) {
        const outputContainer = document.getElementById('img-output');
        outputContainer.innerHTML = `<div class="placeholder-content"><p style="color:#ef4444;">Error: ${err.message}</p></div>`;
        showNotification(err.message, 'error');
    } finally {
        setImgLoading(false);
    }
}

function showNotification(message, type) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = message;
    
    container.appendChild(toast);
    
    setTimeout(() => {
        toast.style.animation = 'fadeOut 0.3s forwards';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function escapeHtml(unsafe) {
    return unsafe
         .replace(/&/g, "&amp;")
         .replace(/</g, "&lt;")
         .replace(/>/g, "&gt;")
         .replace(/"/g, "&quot;")
         .replace(/'/g, "&#039;");
}
