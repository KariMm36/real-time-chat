require('dotenv').config();
const { Pool, Client } = require('pg');

const dbConfig = {
  user: process.env.PGUSER || 'postgres',
  host: process.env.PGHOST || 'localhost',
  password: process.env.PGPASSWORD || 'postgres',
  port: parseInt(process.env.PGPORT || '5432', 10),
};

const targetDatabase = process.env.PGDATABASE || 'chat_app';

// Connection pool targeting the chat database
const pool = new Pool({
  ...dbConfig,
  database: targetDatabase,
});

pool.on('error', (err) => {
  console.error('Unexpected error on idle client', err);
});

// Helper to ensure the target database exists (creates it if missing)
async function ensureDatabaseExists() {
  const client = new Client({
    ...dbConfig,
    database: 'postgres', // Connect to default postgres DB
  });

  await client.connect();
  try {
    const res = await client.query(
      `SELECT 1 FROM pg_database WHERE datname = $1`,
      [targetDatabase]
    );

    if (res.rowCount === 0) {
      // Create database (Postgres doesn't support parameterized DB names in CREATE DATABASE, so we interpolate securely)
      await client.query(`CREATE DATABASE ${targetDatabase}`);
      console.log(`Database "${targetDatabase}" created successfully.`);
    } else {
      console.log(`Database "${targetDatabase}" already exists.`);
    }
  } catch (err) {
    console.error(`Error checking/creating database "${targetDatabase}":`, err);
    throw err;
  } finally {
    await client.end();
  }
}

async function initDb() {
  // 1. First ensure the database exists
  await ensureDatabaseExists();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Create users table
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        avatar VARCHAR(50) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Create messages table
    await client.query(`
      CREATE TABLE IF NOT EXISTS messages (
        id SERIAL PRIMARY KEY,
        room VARCHAR(100) NOT NULL,
        sender_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        sender_username VARCHAR(50) NOT NULL,
        sender_avatar VARCHAR(50) NOT NULL,
        type VARCHAR(20) DEFAULT 'text',
        text TEXT NOT NULL,
        poll_options JSONB DEFAULT NULL,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Ensure columns for advanced features exist
    await client.query('ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_edited BOOLEAN DEFAULT FALSE');
    await client.query('ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT FALSE');

    // Create reactions table
    await client.query(`
      CREATE TABLE IF NOT EXISTS reactions (
        message_id INTEGER REFERENCES messages(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        username VARCHAR(50) NOT NULL,
        emoji VARCHAR(20) NOT NULL,
        PRIMARY KEY (message_id, user_id, emoji)
      )
    `);

    // Create poll_votes table
    await client.query(`
      CREATE TABLE IF NOT EXISTS poll_votes (
        message_id INTEGER REFERENCES messages(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        option_index INTEGER NOT NULL,
        PRIMARY KEY (message_id, user_id)
      )
    `);

    // Create indexes for faster queries
    await client.query('CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room)');
    await client.query('CREATE INDEX IF NOT EXISTS idx_reactions_message ON reactions(message_id)');
    await client.query('CREATE INDEX IF NOT EXISTS idx_votes_message ON poll_votes(message_id)');
    // Add text search index for fast message search in room
    await client.query('CREATE INDEX IF NOT EXISTS idx_messages_text_search ON messages(room, text)');

    await client.query('COMMIT');
    console.log('PostgreSQL tables initialized successfully.');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Failed to initialize database tables:', error);
    throw error;
  } finally {
    client.release();
  }
}

// User-related DB Operations
async function createUser(username, passwordHash, avatar) {
  const query = `
    INSERT INTO users (username, password_hash, avatar)
    VALUES ($1, $2, $3)
    RETURNING id, username, avatar, created_at
  `;
  const res = await pool.query(query, [username, passwordHash, avatar]);
  return res.rows[0];
}

async function getUserByUsername(username) {
  const query = `SELECT * FROM users WHERE username = $1`;
  const res = await pool.query(query, [username]);
  return res.rows[0];
}

async function getUserById(id) {
  const query = `SELECT id, username, avatar, created_at FROM users WHERE id = $1`;
  const res = await pool.query(query, [id]);
  return res.rows[0];
}

async function getAllUsers() {
  const query = `SELECT id, username, avatar FROM users ORDER BY username ASC`;
  const res = await pool.query(query);
  return res.rows;
}

// Message-related DB Operations
async function createMessage({ room, senderId, senderUsername, senderAvatar, type, text, pollOptions }) {
  const query = `
    INSERT INTO messages (room, sender_id, sender_username, sender_avatar, type, text, poll_options)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    RETURNING id, room, sender_id, sender_username, sender_avatar, type, text, poll_options, timestamp
  `;
  const res = await pool.query(query, [
    room,
    senderId,
    senderUsername,
    senderAvatar,
    type || 'text',
    text,
    pollOptions ? JSON.stringify(pollOptions) : null
  ]);

  const message = res.rows[0];
  message.reactions = [];
  message.votes = [];
  return message;
}

async function getMessagesByRoom(room) {
  const query = `
    SELECT m.*,
      COALESCE(
        (SELECT json_agg(json_build_object('username', r.username, 'emoji', r.emoji, 'user_id', r.user_id))
         FROM reactions r
         WHERE r.message_id = m.id),
        '[]'::json
      ) AS reactions,
      COALESCE(
        (SELECT json_agg(json_build_object('user_id', pv.user_id, 'option_index', pv.option_index))
         FROM poll_votes pv
         WHERE pv.message_id = m.id),
        '[]'::json
      ) AS votes
    FROM messages m
    WHERE m.room = $1
    ORDER BY m.timestamp ASC
    LIMIT 100
  `;
  const res = await pool.query(query, [room]);
  return res.rows;
}

// Reaction Operations
async function addReaction(messageId, userId, username, emoji) {
  const query = `
    INSERT INTO reactions (message_id, user_id, username, emoji)
    VALUES ($1, $2, $3, $4)
    ON CONFLICT (message_id, user_id, emoji) DO NOTHING
    RETURNING message_id, user_id, username, emoji
  `;
  const res = await pool.query(query, [messageId, userId, username, emoji]);
  return res.rows[0];
}

async function removeReaction(messageId, userId, emoji) {
  const query = `
    DELETE FROM reactions
    WHERE message_id = $1 AND user_id = $2 AND emoji = $3
  `;
  await pool.query(query, [messageId, userId, emoji]);
}

// Poll voting
async function votePoll(messageId, userId, optionIndex) {
  const query = `
    INSERT INTO poll_votes (message_id, user_id, option_index)
    VALUES ($1, $2, $3)
    ON CONFLICT (message_id, user_id) 
    DO UPDATE SET option_index = EXCLUDED.option_index
    RETURNING message_id, user_id, option_index
  `;
  const res = await pool.query(query, [messageId, userId, optionIndex]);
  return res.rows[0];
}

// Update message text (Edit message)
async function updateMessage(messageId, userId, newText) {
  const query = `
    UPDATE messages 
    SET text = $1, is_edited = true 
    WHERE id = $2 AND sender_id = $3
    RETURNING id, room, sender_id, sender_username, sender_avatar, type, text, poll_options, timestamp, is_edited, is_read
  `;
  const res = await pool.query(query, [newText, messageId, userId]);
  return res.rows[0];
}

// Delete message
async function deleteMessage(messageId, userId) {
  const query = `
    DELETE FROM messages 
    WHERE id = $1 AND sender_id = $2
    RETURNING id, room
  `;
  const res = await pool.query(query, [messageId, userId]);
  return res.rows[0];
}

// Mark messages as read in a room (when active room is focused or a new message arrives)
async function markMessagesAsRead(room, currentUserId) {
  const query = `
    UPDATE messages
    SET is_read = true
    WHERE room = $1 AND sender_id != $2 AND is_read = false
  `;
  await pool.query(query, [room, currentUserId]);
}

// Search messages in a room
async function searchMessagesInRoom(room, queryText) {
  const query = `
    SELECT m.*,
      COALESCE(
        (SELECT json_agg(json_build_object('username', r.username, 'emoji', r.emoji, 'user_id', r.user_id))
         FROM reactions r
         WHERE r.message_id = m.id),
        '[]'::json
      ) AS reactions,
      COALESCE(
        (SELECT json_agg(json_build_object('user_id', pv.user_id, 'option_index', pv.option_index))
         FROM poll_votes pv
         WHERE pv.message_id = m.id),
        '[]'::json
      ) AS votes
    FROM messages m
    WHERE m.room = $1 AND m.type = 'text' AND m.text ILIKE $2
    ORDER BY m.timestamp ASC
    LIMIT 100
  `;
  const res = await pool.query(query, [room, `%${queryText}%`]);
  return res.rows;
}

module.exports = {
  pool,
  initDb,
  createUser,
  getUserByUsername,
  getUserById,
  getAllUsers,
  createMessage,
  getMessagesByRoom,
  addReaction,
  removeReaction,
  votePoll,
  updateMessage,
  deleteMessage,
  markMessagesAsRead,
  searchMessagesInRoom
};
