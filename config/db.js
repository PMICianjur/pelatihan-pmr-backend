// backend/config/db.js
const { Pool } = require('pg'); // Import dari 'pg'
require('dotenv').config();

// Supabase menyediakan connection string, ini lebih mudah
// Atau Anda bisa menggunakan detail individual
const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: {
    rejectUnauthorized: false // Diperlukan untuk koneksi ke banyak database cloud
  }
});

async function checkConnection() {
  try {
    const client = await pool.connect();
    console.log('✅ Koneksi Database PostgreSQL (Supabase) berhasil.');
    client.release();
  } catch (error) {
    console.error('❌ Gagal terhubung ke Database PostgreSQL (Supabase):', error);
  }
}

checkConnection();

module.exports = pool;