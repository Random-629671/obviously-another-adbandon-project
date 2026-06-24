// File: renderer/uiMng.js
export const UIElements = {
    // Tabs (Chỉ còn Chat và Config)
    tabs: document.querySelectorAll('.tab-button'),
    contents: document.querySelectorAll('.tab-content'),

    // Chat
    chatWindow: document.querySelector('.chat-window'),
    chatInput: document.getElementById('chat-input'),
    sendButton: document.getElementById('send-button'),

    // Config
    configDropdown: document.getElementById('config-file-dropdown'),
    configView: document.getElementById('config-view'),
    configSaveButton: document.getElementById('config-save-button'),
};

export function addChatMessage(sender, message, timestamp, thoughts = "") {
    const wrapper = document.createElement('div');
    wrapper.classList.add('message', sender);

    const bubble = document.createElement('div');
    bubble.classList.add('chat-bubble', sender);

    const time = document.createElement('span');
    time.classList.add('time');

    if (timestamp) time.textContent = new Date(timestamp).toLocaleTimeString();

    if (thoughts && sender === 'bot') {
        const details = document.createElement('details');
        details.className = 'thought-details';
        
        const summary = document.createElement('summary');
        summary.textContent = 'Thinking Process';
        
        const thoughtContent = document.createElement('pre');
        thoughtContent.className = 'thought-content';
        thoughtContent.textContent = thoughts;
        
        details.appendChild(summary);
        details.appendChild(thoughtContent);
        bubble.appendChild(details);
    }

    const textNode = document.createElement('div');
    textNode.className = 'message-text';
    textNode.textContent = message;
    bubble.appendChild(textNode);

    if (sender === 'user') {
        if (time.textContent) wrapper.appendChild(time);
        wrapper.appendChild(bubble);
    } else {
        wrapper.appendChild(bubble);
        if (time.textContent) wrapper.appendChild(time);
    }

    UIElements.chatWindow.appendChild(wrapper);
    return wrapper;
}

export function addDateSeparator(date) {
    const separator = document.createElement('div');
    separator.classList.add('chat-date-separator');
    separator.textContent = date;
    UIElements.chatWindow.appendChild(separator);
    return separator;
}