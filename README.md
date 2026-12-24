<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/zync-dark.webp">
    <source media="(prefers-color-scheme: light)" srcset="public/zync-white.webp">
    <img alt="Zync Logo" src="public/zync-dark.webp" width="150" style="border-radius: 20%; margin-bottom: 20px;">
  </picture>
  
  <h1>Zync</h1>
  <p><b>An open-source, AI-native collaborative workspace. Plan, design, and write together in real-time.</b></p>
  
  <p>
    <a href="https://zync-meet.vercel.app">Live App</a> •
    <a href="https://github.com/zync-meet/Zync/discussions">Discussions</a> •
    <a href="https://github.com/zync-meet/Zync/tree/main/docs">Documentation</a> •
    <a href="https://www.linkedin.com/company/zync-meet/">LinkedIn</a> •
    <a href="mailto:consolemaster.app@gmail.com">Contact</a>
  </p>

  <p>
    <a href="https://github.com/zync-meet/Zync/stargazers"><img src="https://img.shields.io/github/stars/zync-meet/Zync?style=for-the-badge&color=000000" alt="Stars" /></a>
    <a href="https://github.com/zync-meet/Zync/network/members"><img src="https://img.shields.io/github/forks/zync-meet/Zync?style=for-the-badge&color=000000" alt="Forks" /></a>
    <a href="https://github.com/zync-meet/Zync/blob/main/LICENSE"><img src="https://img.shields.io/github/license/zync-meet/Zync?style=for-the-badge&color=000000" alt="License" /></a>
    <a href="https://github.com/zync-meet/Zync/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22"><img src="https://img.shields.io/github/issues/zync-meet/Zync/good%20first%20issue?style=for-the-badge&color=000000" alt="Good First Issues" /></a>
    <a href="https://github.com/zync-meet/Zync/actions/workflows/build.yml"><img src="https://img.shields.io/github/actions/workflow/status/zync-meet/Zync/build.yml?branch=main&style=for-the-badge&color=000000" alt="Build Status" /></a>
  </p>

  <br />
  <a href="https://zync-meet.vercel.app"><img src="public/workspace-overview.png" width="900" style="border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);" alt="Zync AI Workspace Overview" /></a>
</div>

<br/>

## 📖 What is Zync?

Modern teams are forced to fragment their workflows across many different apps: one for docs, one for tasks, one for meetings, one for chat, and another for AI generation. 

**Zync is an open-source, all-in-one workspace.** It brings live notes, tasks, meetings, a calendar and chat into a single platform. Unlike other tools, Zync is supercharged by multi-modal AI from the ground up to automate the busywork of project management. 

Your data, your servers, your workflow. Zync is built to be a better, open-source alternative to tools like Notion and Linear.

---

## ✨ Core Features

### 📝 Shared Notes
Write together in a block-based editor and see each other's changes as you type. Share a note or a whole folder, and choose who can edit and who can only read.

<br/>
<div align="center">
  <a href="https://zync-meet.vercel.app"><img src="public/notes-editor.png" width="800" style="border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);" alt="Zync Real-Time Notes & Editor" /></a>
</div>
<br/>

### 🐙 GitHub, Both Ways
- **Issues:** open Issues become tasks. After that, closing an Issue finishes its task, and finishing a task closes its Issue.
- **Pull requests:** opening one moves its task to *PR Raised*, and merging it moves the task to *Done*.
- **Commits:** write `TASK-12` in a commit message to link it, or `Fixes TASK-12` to finish the task.

### 🤖 AI That Asks First
- **Architecture from your code:** Zync reads the main files of your repository and draws how it is built.
- **Task ideas:** AI suggests the next tasks. Only the ones you pick are added.
- **Architecture assistant:** ask questions or ask for changes. You decide whether to apply them to the diagram.

When the AI cannot answer, Zync says so. It never fills the gap with a made-up result. AI services: Kilo, Groq and Gemini ([setup](docs/guides/GITHUB_APP_AND_AI_SETUP.md)).

### ⚡️ Real-Time Sync
Zync utilizes **Yjs** (a high-performance CRDT implementation) and **WebSockets** to keep documents and boards in sync across collaborators in real time without merge conflicts.

### ✅ Tasks, Meetings & Calendar
Plan work on a drag-and-drop board with owners, due dates, priorities, labels, subtasks and comments. Schedule meetings, get reminders, and see everything in one calendar that can sync with Google Calendar.

<br/>
<div align="center">
  <a href="https://zync-meet.vercel.app"><img src="public/kanban-board.png" width="800" style="border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);" alt="Zync Kanban & GitHub Task Board" /></a>
</div>
<br/>

### 💬 Chat
Talk one-to-one, in groups, or in the chat every project has. Reply, react, edit, send files and search old messages, without leaving your work.

### 🎨 Canvas
Draw together on a shared board, right next to your notes. Built with [Excalidraw](https://github.com/excalidraw/excalidraw).

### 📴 Works Offline
No connection? Keep reading and editing notes and canvases you opened before, change tasks and write messages. Everything is sent when you are back ([what works offline](docs/features/63-offline-and-canvas.md)).

---

## 🆚 Why Zync? (Comparison)

| Feature | Zync | Notion | Miro |
|:---|:---:|:---:|:---:|
| **Open Source** | 🟢 Yes | 🔴 No | 🔴 No |
| **Self-Hostable** | 🟢 Yes | 🔴 No | 🔴 No |
| **Native AI Workflows** | 🟢 Deeply Integrated | 🟡 Paid Add-on | 🟡 Paid Add-on |

---

## 🏗️ Architecture & How It Works

Zync is built using enterprise-grade, modern open-source tools:

- **Frontend**: A blazing fast Single Page Application built with **React**, **Vite**, and **TailwindCSS**. State is managed via **React Query** and **Jotai**.
- **Real-Time Engine**: Built on **Yjs** for conflict-free replicated data types (CRDTs), ensuring all clients stay perfectly in sync. **Socket.IO** handles the bidirectional transport layer.
- **Backend**: A robust **Node.js/Express** API that handles authentication, REST endpoints, and orchestration.
- **Database Layer**: **Prisma** handles complex relational data, while **MongoDB (Mongoose)** manages unstructured document data. **Redis** acts as our high-performance pub/sub and caching layer.
- **AI Engine**: Groq, Kilo Code Gateway and Gemini, tried in turn.

---

## 🚀 Quick Start (Local Development)

Getting Zync running locally takes less than 30 seconds thanks to our automated workspace hooks.

Setting up Zync locally is completely frictionless. Our `postinstall` hooks handle the backend dependencies automatically.

```bash
# 1. Clone the repository
git clone https://github.com/zync-meet/Zync.git
cd Zync

# 2. Install ALL dependencies (Frontend & Backend via postinstall)
npm install

# 3. Setup Environment Variables
cp .env.example .env
cp backend/.env.example backend/.env

# 4. Start the Application
npm run dev
```

*The Frontend will be running at `http://localhost:8081` | The Backend API will be running at `http://localhost:5000`*

---

## ☁️ Self-Hosting & Deployment

Take full control of your data. Zync is designed to be easily deployed on your own infrastructure.

### Managed Cloud (Vercel & Render)
Zync includes out-of-the-box configuration files for one-click deployments:
- **Frontend**: Deploy instantly via `vercel.json` on [Vercel](https://vercel.com).
- **Backend**: Deploy as a Web Service via `render.yaml` on [Render](https://render.com). Then [keep it awake and watched](docs/guides/UPTIME.md).
- **Database**: MongoDB Atlas. [Set it up, or move from another database](docs/guides/DATABASE.md).

### Oracle Cloud / Terraform
For enterprise scale, we provide complete Terraform scripts to provision a highly-available Zync cluster on Oracle Cloud Infrastructure (OCI). See our [Oracle VM Setup Guide](docs/guides/ORACLE_VM_SETUP.md).

---

## 🤝 Ecosystem & Upstreams

Zync stands on the shoulders of open-source giants. We extend our deepest gratitude to:
* **[Yjs](https://yjs.dev/)**: The fundamental CRDT engine powering our real-time state management.
* **[React](https://react.dev/) & [Vite](https://vitejs.dev/)**: For a blazing fast, component-driven frontend.
* **[Socket.IO](https://socket.io/)**: Enabling low-latency, bidirectional communication.
* **[Prisma](https://www.prisma.io/) & [MongoDB](https://www.mongodb.com/)**: Our robust database ORM and storage layer.

---

## 📚 Documentation

Dive deeper into Zync's internals by exploring our comprehensive documentation in the `docs/` folder:

**Architecture & Design**
- 🏛️ [Master Architecture & System Design](docs/architecture/ARCHITECTURE.md)
- 🏗️ [Tech Stack Overview](docs/architecture/tech_stack_overview.md)
- 🧠 [AI Project Architect](docs/architecture/ai_project_architect.md)
- 🔒 [Security & Auth Architecture](docs/architecture/security_and_auth_architecture.md)
- ⚡️ [Performance Strategy](docs/architecture/performance_and_caching_strategy.md)

**Guides & Audits**
- 🚀 [Performance Audit](docs/audit/PERFORMANCE_AUDIT.md)
- 🐙 [GitHub App and AI Setup](docs/guides/GITHUB_APP_AND_AI_SETUP.md)
- 🔑 [LinkedIn Login Guide](docs/guides/LINKEDIN_LOGIN_GUIDE.md)
- ☁️ [Oracle VM Setup](docs/guides/ORACLE_VM_SETUP.md)

---

## 🗺️ Roadmap

- [x] Block Notes Editor
- [x] Real-time CRDT Sync
- [x] AI Architecture, Task Ideas & Assistant
- [x] Task Board with Comments, Subtasks & Due Dates
- [x] Meetings, Calendar & Google Calendar Sync
- [x] GitHub Issues & Pull Request Sync
- [x] Group & Project Chat
- [x] Canvas inside Notes
- [x] Offline Mode
- [ ] Desktop App (Electron/Tauri)
- [ ] End-to-End Encryption (E2EE) for Workspaces
- [ ] Plugin System for Custom AI Agents
- [ ] Mobile App (React Native)

---

## 👥 Meet the Founders

Zync is proudly built and maintained by:

| [<img src="https://github.com/chitkullakshya.png" width="100" style="border-radius:50%; box-shadow: 0 4px 6px rgba(0,0,0,0.1);" />](https://github.com/chitkullakshya) | [<img src="https://github.com/prem22k.png" width="100" style="border-radius:50%; box-shadow: 0 4px 6px rgba(0,0,0,0.1);" />](https://github.com/prem22k) | [<img src="https://github.com/eesha264.png" width="100" style="border-radius:50%; box-shadow: 0 4px 6px rgba(0,0,0,0.1);" />](https://github.com/eesha264) | [<img src="https://github.com/thanmayeereddykotha.png" width="100" style="border-radius:50%; box-shadow: 0 4px 6px rgba(0,0,0,0.1);" />](https://github.com/thanmayeereddykotha) |
|:---:|:---:|:---:|:---:|
| **[Lakshya Chitkul](https://github.com/chitkullakshya)** | **[Prem Sai Kota](https://github.com/prem22k)** | **[Eeshitha Gone](https://github.com/eesha264)** | **[Thanmayee Reddy Kotha](https://github.com/thanmayeereddykotha)** |

---

## 💖 Contributing

We are building a vibrant, open-source community and we'd love for you to join us! Whether you are fixing a typo, optimizing a query, or building a massive new feature, all contributions are celebrated.

1. Read our [Contributing Guide](docs/CONTRIBUTING.md) to understand our workflow.
2. Review our [Contribution Workflow](docs/guides/contribution_workflow.md).
3. Check out our [Issues Board](https://github.com/zync-meet/Zync/issues) and look for issues labeled `good first issue`.
4. Connect with us on [LinkedIn](https://www.linkedin.com/company/zync-meet/), reach out via email at [consolemaster.app@gmail.com](mailto:consolemaster.app@gmail.com), or start a [GitHub Discussion](https://github.com/zync-meet/Zync/discussions) to get help.

See also: [Code of Conduct](docs/CODE_OF_CONDUCT.md) · [Security Policy](SECURITY.md) · [Governance](GOVERNANCE.md) · [Changelog](CHANGELOG.md)

---

## 📜 License

Zync is open-source software licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0).

**What that means:** AGPL is a strong copyleft license. If you run a modified
Zync backend as a network service (even your own instance), you must make your
modified source code available to the users of that service under AGPL. This
protects the project from closed-source forks while still allowing self-hosting.
