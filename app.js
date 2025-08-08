// backend/app.js
const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();
require('./config/db');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Rute untuk file permanen (kuitansi, bukti bayar)
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
// RUTE BARU: Untuk menyajikan file dari folder temp (foto pratinjau)
app.use('/temp-files', express.static(path.join(__dirname, 'temp')));

const registrationRoutes = require('./routes/registrationRoutes');
app.use('/api/registration', registrationRoutes);

app.get('/api', (req, res) => {
    res.json({ message: "API Pendaftaran PMR Cianjur 2025 Siap!" });
});

app.listen(PORT, () => {
    console.log(`🚀 Backend server berjalan di http://localhost:${PORT}`);
});