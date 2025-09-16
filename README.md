# ChatKeeper 💬

> **Keep your AI conversations organized!** Capture and save chats from ChatGPT, Claude, and Gemini for easy reference.

[![Chrome Web Store](https://img.shields.io/badge/Chrome-Extension-blue)](https://github.com/SachinHg/chatkeeper)
[![Version](https://img.shields.io/badge/version-1.0.0-green)](https://github.com/SachinHg/chatkeeper)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

## ✨ Features

- **🎯 Smart Selection**: Click to select specific messages from your AI conversations
- **📚 Organized Storage**: Categorize conversations (Work, Code, Learning, Research, etc.)
- **🔍 Easy Reference**: Browse and search your saved conversations
- **🛡️ Privacy First**: All data stored locally in your browser
- **🚀 Template System**: Pre-made prompts for common conversation starters
- **⚙️ Smart Compression**: Intelligent conversation summarization for long chats

## 🌐 Supported Platforms

- **ChatGPT** (chat.openai.com, chatgpt.com)
- **Claude** (claude.ai)
- **Google Gemini/Bard** (gemini.google.com, bard.google.com)
- **Bing Chat** (chat.bing.com)

## 🚀 Quick Start

### Installation

1. **Chrome Web Store** (Coming Soon)
   - Install directly from Chrome Web Store
   - One-click installation

2. **Manual Installation** (Developer Mode)
   ```bash
   git clone https://github.com/SachinHg/chatkeeper.git
   cd chatkeeper
   ```
   - Open Chrome → Extensions → Enable Developer Mode
   - Click "Load unpacked" → Select `extension` folder

### Usage

1. **Browse** any supported AI chat platform
2. **Click** the ChatKeeper extension icon
3. **Select** the messages you want to save
4. **Organize** with categories and smart naming
5. **Reference** anytime from the extension popup

## 🎯 Perfect For

- **Developers**: Save code solutions and debugging sessions
- **Students**: Organize learning conversations and explanations
- **Professionals**: Keep track of work-related AI assistance
- **Researchers**: Collect and categorize AI-generated insights

## 🏗️ Project Structure

```
chatkeeper/
├── extension/              # Chrome extension files
│   ├── manifest.json      # Extension configuration
│   ├── popup.html         # Extension popup interface
│   ├── popup.js           # Popup functionality
│   ├── content_script.js  # Page interaction logic
│   ├── background.js      # Background service worker
│   └── icons/             # Extension icons
├── backend/               # Optional local backend
│   ├── main.go           # Go server for advanced features
│   ├── ai_service.go     # AI integration (OpenAI, Anthropic)
│   └── config.go         # Configuration management
└── docs/                 # Documentation and assets
```

## 🔧 Advanced Features (Optional Backend)

For users who want AI-powered analysis:

1. **Setup Local Backend**:
   ```bash
   cd backend
   go run .
   ```

2. **Configure AI Keys** (Optional):
   ```bash
   cp env.example .env
   # Add your OpenAI or Anthropic API key
   ```

3. **Features Unlocked**:
   - AI-powered conversation analysis
   - Smart summaries and insights
   - Advanced export options

## 🛡️ Privacy & Security

- **100% Local Storage**: Your conversations never leave your device
- **No Account Required**: Works immediately after installation
- **Minimal Permissions**: Only accesses supported chat platforms
- **Open Source**: Transparent and auditable code

## 🔄 Development

### Prerequisites
- Chrome Browser
- Node.js (for development tools)
- Go 1.19+ (for backend features)

### Setup
```bash
git clone https://github.com/SachinHg/chatkeeper.git
cd chatkeeper

# Load extension in Chrome
# Chrome → Extensions → Developer Mode → Load Unpacked → Select 'extension' folder

# Optional: Run backend
cd backend
go run .
```

### Contributing
1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🤝 Support

- **Issues**: [GitHub Issues](https://github.com/SachinHg/chatkeeper/issues)
- **Discussions**: [GitHub Discussions](https://github.com/SachinHg/chatkeeper/discussions)
- **Email**: [Create an issue for support](https://github.com/SachinHg/chatkeeper/issues/new)

## 🎉 Acknowledgments

- Built with modern Chrome Extension Manifest V3
- Inspired by the need to organize AI conversations
- Thanks to the open-source community

---

**⭐ Star this repository if you find ChatKeeper useful!**

*Transform your AI conversations into lasting knowledge with ChatKeeper.*