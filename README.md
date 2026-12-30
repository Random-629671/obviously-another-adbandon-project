# Companion (Legacy Electron Prototype)

> **Superseded by [`ten-ngau` (`tên ngầu`)](https://github.com/Random-629671/ten-ngau)** — the active Tauri v2 + Rust + React rewrite with a pure Rust backend, integrated `llama.cpp` / `Basalt` local LLM runtime manager, Hugging Face Hub browser, Git worktree swarm isolation, and non-blocking MCP bridge.

## About

This repository holds the original Electron/JavaScript prototype (`companion-bc-i-lonely`, v2.2.3) of a personal AI companion and multi-agent chat workspace.

It included:
- Streaming chat UI with markdown rendering, syntax highlighting, and expressive message bubbles
- Multi-provider LLM adapters (including Google GenAI and OpenAI-compatible endpoints)
- Orchestrator loop runner with independent subagents and swarm experiments
- Live session token estimation and basic audio/TTS playback hooks

## Running (Legacy)

```bash
npm install
cp config.json.example config.json
# Add your API keys to config.json (gitignored)
npm start
```

For active development and the modern desktop build, please see **[`Random-629671/ten-ngau`](https://github.com/Random-629671/ten-ngau)**.
