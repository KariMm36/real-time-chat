# 💬 Real-Time Chat & Poll Application

A modern, full-featured real-time chat application built with **React**, **Vite**, **Express**, **Socket.io**, and **PostgreSQL**. This application supports real-time group/private messaging, interactive polls, message reactions, typing indicators, read receipts, and full message editing/deletion.

---

## 🚀 Key Features

*   **User Authentication**: Register and login securely with JWT-based authentication. Choose from multiple preset avatars.
*   **Real-time Messaging**: Instant message delivery using WebSocket protocols via Socket.io.
*   **Room/DM Selection**: Join public rooms or start private direct messages.
*   **Interactive Polls**: Create polls in the chat area using the command `/poll "Question" "Option 1" "Option 2" ...`. Real-time vote updates and visual progress bars display client votes.
*   **Message Reactions**: React to messages with popular emojis (❤️, 👍, 😂, 😮, 😢, 🔥).
*   **Edit & Delete Messages**: Edit typos or delete your own messages. The UI updates instantly across all connected clients.
*   **Typing Indicators**: See when someone is actively typing.
*   **Read Status**: Visual indicators show when messages have been read by other users in the room.
*   **Dockerized Database**: Simple PostgreSQL configuration utilizing Docker Compose for quick database deployment.

---

## 🛠️ Tech Stack

### Client
*   **Framework**: [React](https://react.dev/) + [Vite](https://vite.dev/)
*   **Styling**: Vanilla CSS (Fluid layouts, custom dark variables, scroll animations)
*   **Icons**: [Lucide React](https://lucide.dev/)
*   **Socket Communication**: `socket.io-client`

### Server
*   **Runtime & Framework**: [Node.js](https://nodejs.org/) & [Express](https://expressjs.com/)
*   **WebSocket Engine**: [Socket.io](https://socket.io/)
*   **Authentication**: [JSON Web Tokens (JWT)](https://jwt.io/) & [bcryptjs](https://github.com/dcodeIO/bcrypt.js)
*   **Database Client**: `pg` (PostgreSQL Client for Node.js)

### Database & Environment
*   **Database**: [PostgreSQL](https://www.postgresql.org/) (Running on alpine inside Docker)
*   **Orchestration**: Docker Compose

---

## 📁 Project Directory Structure

```text
├── client/                 # React frontend application
│   ├── src/
│   │   ├── components/     # UI Components (AuthScreen, ChatArea, PollCard)
│   │   ├── App.jsx         # Main App state and navigation logic
│   │   ├── index.css       # Core styling & theme layout
│   │   └── main.jsx        # React entrypoint
│   └── package.json
│
├── server/                 # Express & Socket.io backend server
│   ├── db.js               # PostgreSQL configuration, connection pool & query helpers
│   ├── index.js            # Express API endpoints & Socket.io event handlers
│   ├── .env                # Server configuration and credentials
│   └── package.json
│
└── docker-compose.yml      # Docker container specification for PostgreSQL database
```

---

## ⚙️ Getting Started & Installation

### Prerequisites
*   [Node.js](https://nodejs.org/) (v16+ recommended)
*   [Docker Desktop](https://www.docker.com/products/docker-desktop/) (For hosting PostgreSQL database)

---

### Step 1: Run the Database (Docker)
In the root directory of the project, run:
```bash
docker compose up -d
```
This spins up a PostgreSQL container named `chat_postgres` mapping to port `5432`.

---

### Step 2: Configure & Start the Server

1.  Navigate into the `server` directory:
    ```bash
    cd server
    ```
2.  Install the required dependencies:
    ```bash
    npm install
    ```
3.  Create or verify the `.env` configuration file in the `server` folder:
    ```env
    PORT=3001
    JWT_SECRET=super_secret_chat_token_key_123!
    PGUSER=postgres
    PGPASSWORD=postgres
    PGHOST=localhost
    PGDATABASE=chat_app
    PGPORT=5432
    ```
4.  Start the development server (runs with `nodemon` for auto-reloading):
    ```bash
    npm run dev
    ```
    *Note: The server will automatically connect to Postgres, ensure the database `chat_app` exists (creates it if missing), and provision all necessary tables (`users`, `messages`, `reactions`).*

---

### Step 3: Configure & Start the Client

1.  Open a new terminal and navigate into the `client` directory:
    ```bash
    cd client
    ```
2.  Install the client dependencies:
    ```bash
    npm install
    ```
3.  Start the Vite dev server:
    ```bash
    npm run dev
    ```
4.  Open your browser and navigate to `http://localhost:5173`.

---

## 💬 Chat Command Guide

### Interactive Polls
You can create a poll inside any room by typing a command in the input box:
```text
/poll "What feature should we build next?" "Voice Chat" "File Sharing" "Themes"
```
*   **Format**: `/poll "<Question>" "<Option 1>" "<Option 2>" ...`
*   Any user in the room can click on a choice to vote. Votes are calculated dynamically and broadcasted in real-time.

---

## 🔌 Socket.io API Events Reference

| Event Name | Type | Direction | Payload Description |
| :--- | :--- | :--- | :--- |
| `join_room` | Emit | Client -> Server | `{ room: string }` |
| `send_message` | Emit | Client -> Server | `{ room: string, text: string, clientTempId?: string }` |
| `edit_message` | Emit | Client -> Server | `{ room: string, messageId: number, newText: string }` |
| `delete_message` | Emit | Client -> Server | `{ room: string, messageId: number }` |
| `read_messages` | Emit | Client -> Server | `{ room: string }` |
| `typing` | Emit | Client -> Server | `{ room: string, isTyping: boolean }` |
| `add_reaction` | Emit | Client -> Server | `{ room: string, messageId: number, emoji: string }` |
| `remove_reaction`| Emit | Client -> Server | `{ room: string, messageId: number, emoji: string }` |
| `vote_poll` | Emit | Client -> Server | `{ room: string, messageId: number, optionIndex: number }` |
| `online_users` | Listen | Server -> Client | `Array<{ id: number, username: string, avatar: string }>` |
| `message_history` | Listen | Server -> Client | `{ room: string, messages: Array<any> }` |
| `new_message` | Listen | Server -> Client | Created message object |
| `message_edited` | Listen | Server -> Client | `{ messageId, text, is_edited: true }` |
| `message_deleted` | Listen | Server -> Client | `{ messageId }` |
| `user_typing` | Listen | Server -> Client | `{ room, username, isTyping }` |
| `reaction_updated`| Listen | Server -> Client | `{ messageId, userId, username, emoji, action: 'add'/'remove' }` |
| `poll_voted` | Listen | Server -> Client | `{ messageId, userId, optionIndex }` |
