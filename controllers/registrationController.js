// backend/controllers/registrationController.js
const pool = require('../config/db');
const ExcelJS = require('exceljs');
const fs = require('fs/promises');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const sharp = require('sharp');
const { normalizeSchoolName, slugify, excelDateToJSDate } = require('../utils/helpers');
const { generateReceipt } = require('../utils/pdfGenerator');

const TEMP_DIR = path.join(__dirname, '../temp');

// Fungsi helper dari contoh Anda, untuk membaca nilai sel dengan andal
const getCellValue = (cell) => {
    if (!cell || cell.value === null || cell.value === undefined) return "";
    const cellValue = cell.value;
    if (typeof cellValue === 'object' && cellValue.richText) {
        return cellValue.richText.map(rt => rt.text).join('');
    }
    if (typeof cellValue === 'object' && 'result' in cellValue) {
        return String(cellValue.result || "");
    }
    if (cellValue instanceof Date) {
        return cellValue.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' });
    }
    return cellValue.toString();
};

exports.checkSchool = async (req, res) => {
    const { school_name } = req.query;

    if (!school_name || typeof school_name !== 'string' || school_name.trim().length < 3) {
        return res.status(200).json({ isAvailable: true, message: '' }); // Kirim pesan kosong
    }

    const normalized_school_name = normalizeSchoolName(school_name);
    console.log(`[Check School] Memeriksa nama: "${school_name}" -> Dinormalisasi menjadi: "${normalized_school_name}"`);

    try {
        // PERBAIKAN UTAMA: Periksa semua status KECUALI 'cancelled' atau 'pending' yang sudah lama
        // Ini mencegah pendaftaran ganda jika ada yang sedang berjalan atau sudah selesai.
        const sql = `SELECT id FROM registrations WHERE normalized_school_name = $1 AND status != 'cancelled'`;
        const { rows: existing } = await pool.query(sql, [normalized_school_name]);
        
        console.log(`[Check School] Query result length: ${existing.length}`);

        if (existing.length > 0) {
            console.log(`[Check School] Ditemukan pendaftaran yang ada. ID: ${existing[0].id}`);
            return res.status(200).json({ isAvailable: false, message: 'Sekolah ini sudah terdaftar/dalam proses.' });
        } else {
            console.log('[Check School] Nama sekolah tersedia.');
            return res.status(200).json({ isAvailable: true, message: 'Nama sekolah tersedia.' });
        }
    } catch (error) {
        console.error('Error on checkSchool:', error);
        return res.status(500).json({ message: 'Gagal memverifikasi nama sekolah.' });
    }
};

// STEP 1: startRegistration (TETAP SAMA)
exports.startRegistration = async (req, res) => {
  const { school_name, coach_name, whatsapp_number, school_category } = req.body;

  // 1. Validasi Input Dasar
  if (!school_name || !coach_name || !whatsapp_number || !school_category) {
    return res.status(400).json({ message: 'Semua field wajib diisi.' });
  }
  
  const normalized_school_name = normalizeSchoolName(school_name);
  console.log(`[Start Registration] Memulai proses untuk: "${school_name}" -> Dinormalisasi menjadi: "${normalized_school_name}"`);

  try {
    // 2. Periksa Database untuk Pendaftaran yang Aktif atau Selesai
    // Ini adalah lapisan keamanan kedua setelah pemeriksaan real-time di frontend.
    // Query ini memeriksa semua pendaftaran untuk nama sekolah yang dinormalisasi
    // yang statusnya BUKAN 'cancelled'.
    const sql = `
        SELECT id FROM registrations 
        WHERE normalized_school_name = ? 
        AND status != 'cancelled'
    `;
    const [existing] = await pool.execute(sql, [normalized_school_name]);

    // 3. Jika ditemukan, tolak permintaan
    if (existing.length > 0) {
      console.log(`[Start Registration] Ditolak: Pendaftaran untuk sekolah ini sudah ada (ID: ${existing[0].id}).`);
      return res.status(409).json({ message: 'Sekolah ini sudah terdaftar atau sedang dalam proses pendaftaran.' });
    }
  } catch (dbError) {
    console.error('DB Error on startRegistration:', dbError);
    return res.status(500).json({ message: 'Gagal memverifikasi data sekolah di database.' });
  }

  // 4. Jika tidak ada duplikat, buat sesi pendaftaran sementara
  const sessionId = uuidv4();
  const sessionDir = path.join(TEMP_DIR, sessionId);
  console.log(`[Start Registration] Tidak ada duplikat. Membuat sesi baru dengan ID: ${sessionId}`);

  try {
    // Buat direktori untuk sesi sementara
    await fs.mkdir(sessionDir, { recursive: true });
    // Tulis data sekolah ke file school.json di dalam direktori sesi
    await fs.writeFile(
      path.join(sessionDir, 'school.json'), 
      JSON.stringify(req.body, null, 2)
    );
    
    console.log(`[Start Registration] Berhasil menulis data sekolah ke file untuk sesi ${sessionId}.`);
    
    // 5. Kirim respons sukses kembali ke frontend dengan sessionId
    res.status(201).json({ 
      message: 'Sesi pendaftaran berhasil dimulai.', 
      sessionId: sessionId 
    });
  } catch (error) {
    console.error('File System Error on startRegistration:', error);
    res.status(500).json({ message: 'Gagal membuat sesi pendaftaran di server.' });
  }
};
// STEP 2: uploadAndParseExcel (VERSI BARU DENGAN EKSTRAKSI GAMBAR)
exports.uploadAndParseExcel = async (req, res) => {
  const { sessionId } = req.params;
  if (!req.file) return res.status(400).json({ message: 'File Excel tidak ditemukan.' });

  const excelPath = req.file.path;
  const sessionDir = path.join(TEMP_DIR, sessionId);
  const tempPhotosDir = path.join(sessionDir, 'photos');

  try {
    await fs.mkdir(tempPhotosDir, { recursive: true });
    const fileBuffer = await fs.readFile(excelPath);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(fileBuffer);

    // --- PROSES DATA PESERTA ---
    const participantsSheet = workbook.getWorksheet('PESERTA');
    if (!participantsSheet) throw new Error("Sheet 'Data Peserta' tidak ditemukan.");
    
    const participantHeaderRow = participantsSheet.getRow(6);
    if (!participantHeaderRow.hasValues) throw new Error("Header tidak ditemukan di baris ke-6 pada sheet Peserta.");

    let photoColumnIndex = -1;
    participantHeaderRow.eachCell((cell, colNumber) => {
        if (getCellValue(cell).toUpperCase().trim() === 'FOTO') photoColumnIndex = colNumber - 1;
    });

    const participantImageMap = new Map();
    participantsSheet.getImages().forEach(image => {
        if (photoColumnIndex !== -1 && Math.floor(image.range.tl.col) === photoColumnIndex) {
            const row = Math.floor(image.range.tl.row);
            const imgData = workbook.getImage(parseInt(image.imageId));
            if (imgData) participantImageMap.set(row, imgData);
        }
    });

    const participantPromises = participantsSheet.getRows(7, participantsSheet.rowCount - 6)?.map(async (row) => {
        const rawRowData = {};
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const header = getCellValue(participantHeaderRow.getCell(colNumber)).toUpperCase().trim();
            if (header) rawRowData[header] = cell.value;
        });
            
        if (!rawRowData["NAMA LENGKAP"]) return null;
            
        let tempPhotoUrl = null;
        let processedPhotoFilename = null;
        const image = participantImageMap.get(row.number - 1);

        if (image && image.buffer) {
            const personName = String(rawRowData["NAMA LENGKAP"]);
            processedPhotoFilename = `peserta-${slugify(personName)}-${rawRowData["NO"]}.webp`;
            const tempPhotoPath = path.join(tempPhotosDir, processedPhotoFilename);
            
            await sharp(Buffer.from(image.buffer)).resize(300, 400, { fit: 'cover' }).webp({ quality: 80 }).toBuffer().then(buffer => fs.writeFile(tempPhotoPath, buffer));
            tempPhotoUrl = `http://localhost:5000/temp-files/${sessionId}/photos/${processedPhotoFilename}`;
        }
        
        return {
            full_name: getCellValue({value: rawRowData["NAMA LENGKAP"]}),
            birth_info: getCellValue({value: rawRowData["TEMPAT, TANGGAL LAHIR"]}),
            address: getCellValue({value: rawRowData["ALAMAT"]}),
            religion: getCellValue({value: rawRowData["AGAMA"]}),
            blood_type: getCellValue({value: rawRowData["GOL DARAH"]}),
            entry_year: Number(rawRowData["TAHUN MASUK"]) || null,
            phone_number: rawRowData["NO HP"] ? String(rawRowData["NO HP"]) : null,
            gender: getCellValue({value: rawRowData["GENDER (L/P)"]}),
            photo_filename: processedPhotoFilename, // Nama file untuk disimpan, penting untuk finalisasi
            tempPhotoUrl: tempPhotoUrl, // URL untuk pratinjau di frontend
        };
    }) || [];

    const resolvedParticipants = (await Promise.all(participantPromises)).filter(Boolean);
    
    // --- PROSES DATA PENDAMPING ---
    const processedCompanions = [];
    const companionsSheet = workbook.getWorksheet('PENDAMPING');
    if (companionsSheet) {
        const companionHeaderRow = companionsSheet.getRow(6);
        if (companionHeaderRow.hasValues) {
            companionsSheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
                if (rowNumber <= 6) return;
                const rawRowData = {};
                row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
                    const header = getCellValue(companionHeaderRow.getCell(colNumber)).toUpperCase().trim();
                    if (header) rawRowData[header] = cell.value;
                });
                if (rawRowData["NAMA LENGKAP"]) processedCompanions.push({
                    full_name: getCellValue({value: rawRowData["NAMA LENGKAP"]}),
                    birth_info: getCellValue({value: rawRowData["TEMPAT, TANGGAL LAHIR"]}),
                    address: getCellValue({value: rawRowData["ALAMAT"]}),
                    religion: getCellValue({value: rawRowData["AGAMA"]}),
                    blood_type: getCellValue({value: rawRowData["GOL DARAH"]}),
                    entry_year: Number(rawRowData["TAHUN MASUK"]) || null,
                    phone_number: rawRowData["NO HP"] ? String(rawRowData["NO HP"]) : null,
                    gender: getCellValue({value: rawRowData["GENDER (L/P)"]}),
                });
            });
        }
    }

    const totalCost = (resolvedParticipants.length * 35000) + (processedCompanions.length * 25000);
    const parsedData = {
      summary: { pesertaCount: resolvedParticipants.length, pendampingCount: processedCompanions.length, totalCost },
      data: { peserta: resolvedParticipants, pendamping: processedCompanions },
    };

    await fs.writeFile(path.join(sessionDir, 'parsedData.json'), JSON.stringify(parsedData, null, 2));
    await fs.unlink(excelPath);

    res.status(200).json(parsedData);
  } catch (error) {
    console.error("Excel processing error:", error);
    await fs.unlink(excelPath).catch(() => {});
    res.status(500).json({ message: error.message || "Gagal memproses file Excel." });
  }
};

// STEP 3: saveTentSelection (TETAP SAMA)
exports.saveTentSelection = async (req, res) => {
    const { sessionId } = req.params;
    const sessionDir = path.join(TEMP_DIR, sessionId);
    
    // Tambahkan log untuk melacak permintaan masuk
    console.log(`[Step 3] Menerima permintaan untuk sesi: ${sessionId}`);
    
    try {
        const parsedDataPath = path.join(sessionDir, 'parsedData.json');
        
        // Pastikan file parsedData.json ada sebelum mencoba membacanya
        try {
            await fs.access(parsedDataPath);
        } catch (e) {
            console.error(`[Step 3] FATAL: File parsedData.json tidak ditemukan untuk sesi ${sessionId}`);
            // Kirim respons error agar tidak pending
            return res.status(404).json({ message: 'Data sesi sebelumnya (Excel) tidak ditemukan.' });
        }
        
        console.log(`[Step 3] Membaca file: ${parsedDataPath}`);
        const parsedDataBuffer = await fs.readFile(parsedDataPath);
        const parsedData = JSON.parse(parsedDataBuffer.toString('utf-8'));
        console.log('[Step 3] File parsedData.json berhasil dibaca.');

        const tentSelection = req.body;
        
        let tentCost = 0;
        const tentOptions = { '15': { price: 250000 }, '20': { price: 400000 }, '50': { price: 700000 } };
        for (const capacity in tentSelection.rented) {
            tentCost += (tentSelection.rented[capacity] || 0) * tentOptions[capacity].price;
        }

        // PENTING: Hitung biaya awal HANYA dari data peserta/pendamping
        // Jangan gunakan totalCost yang mungkin sudah diubah sebelumnya.
        const initialCost = (parsedData.summary.pesertaCount * 35000) + (parsedData.summary.pendampingCount * 25000);
        const newTotalCost = initialCost + tentCost;
        console.log(`[Step 3] Biaya baru dihitung: ${newTotalCost}`);
        
        // Simpan data tenda
        const tentDataPath = path.join(sessionDir, 'tentData.json');
        await fs.writeFile(tentDataPath, JSON.stringify(tentSelection, null, 2));
        console.log(`[Step 3] Pilihan tenda berhasil ditulis ke ${tentDataPath}`);

        // Update total biaya di file parsedData.json
        parsedData.summary.totalCost = newTotalCost;
        await fs.writeFile(parsedDataPath, JSON.stringify(parsedData, null, 2));
        console.log(`[Step 3] Biaya total berhasil diperbarui di ${parsedDataPath}`);

        // Kirim respons kembali ke klien
        console.log('[Step 3] Mengirim respons sukses ke klien.');
        res.status(200).json({ message: 'Pilihan tenda disimpan', newTotalCost });

    } catch (error) {
        console.error('======================================');
        console.error('FATAL ERROR DI STEP 3 (saveTentSelection):', error);
        console.error('======================================');
        // Pastikan selalu ada respons error agar tidak pending
        if (!res.headersSent) {
            res.status(500).json({ message: 'Gagal menyimpan pilihan tenda di server.' });
        }
    }
};
// STEP 5: finalizeRegistration (VERSI BARU DENGAN PEMINDAHAN FOTO)
exports.finalizeRegistration = async (req, res) => {
  const { sessionId } = req.params;
  if (!req.file) return res.status(400).json({ message: 'Bukti pembayaran wajib diupload.' });

  const tempProofPath = req.file.path;
  const sessionDir = path.join(TEMP_DIR, sessionId);
  let connection;

  try {
    const schoolData = JSON.parse(await fs.readFile(path.join(sessionDir, 'school.json'), 'utf-8'));
    const parsedData = JSON.parse(await fs.readFile(path.join(sessionDir, 'parsedData.json'), 'utf-8'));
    const tentData = JSON.parse(await fs.readFile(path.join(sessionDir, 'tentData.json'), 'utf-8'));

    connection = await pool.getConnection();
    await connection.beginTransaction();

    const normalized_school_name = normalizeSchoolName(schoolData.school_name);
    const orderId = `${Date.now()}-${slugify(schoolData.school_name)}/PP-PMICJR/${new Date().getMonth()+1}/2025`.toUpperCase();
    const tentOptionType = tentData.bringOwn ? (Object.values(tentData.rented).some(v => v > 0) ? 'mixed' : 'own') : 'rent';
    
    const regSql = `INSERT INTO registrations (school_name, normalized_school_name, coach_name, whatsapp_number, school_category, order_id, total_cost, tent_option, rented_tents_details, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    const [regResult] = await connection.execute(regSql, [
      schoolData.school_name, normalized_school_name, schoolData.coach_name, schoolData.whatsapp_number, schoolData.school_category,
      orderId, parsedData.summary.totalCost, tentOptionType, JSON.stringify(tentData.rented), 'awaiting_confirmation'
    ]);
    const registrationId = regResult.insertId;
    
    const schoolSlug = slugify(schoolData.school_name);
    const permanentRegDir = path.join(__dirname, `../uploads/registrations/${schoolSlug}`);
    const permanentPhotosDir = path.join(permanentRegDir, 'photos');
    await fs.mkdir(permanentPhotosDir, { recursive: true });

    for (const p of parsedData.data.peserta) {
        let finalPhotoPath = null;
        if (p.photo_filename) {
            const tempPhotoPath = path.join(sessionDir, 'photos', p.photo_filename);
            const permanentPhotoPath = path.join(permanentPhotosDir, p.photo_filename);
            try {
                await fs.rename(tempPhotoPath, permanentPhotoPath);
                finalPhotoPath = `uploads/registrations/${schoolSlug}/photos/${p.photo_filename}`;
            } catch (moveError) {
                console.warn(`Gagal memindahkan foto ${p.photo_filename}:`, moveError);
            }
        }
        const sql = `INSERT INTO participants (registration_id, full_name, birth_info, address, religion, blood_type, entry_year, phone_number, gender, photo_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
        await connection.execute(sql, [registrationId, p.full_name, p.birth_info, p.address, p.religion, p.blood_type, p.entry_year, p.phone_number, p.gender, finalPhotoPath]);
    }
    
    for (const c of parsedData.data.pendamping) {
        const sql = `INSERT INTO companions (registration_id, full_name, birth_info, address, religion, blood_type, entry_year, phone_number, gender) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
        await connection.execute(sql, [registrationId, c.full_name, c.birth_info, c.address, c.religion, c.blood_type, c.entry_year, c.phone_number, c.gender]);
    }

    const permanentProofPath = path.join(permanentRegDir, `bukti-pembayaran${path.extname(tempProofPath)}`);
    await fs.rename(tempProofPath, permanentProofPath);
    const proofUrlPath = `uploads/registrations/${schoolSlug}/bukti-pembayaran${path.extname(tempProofPath)}`;
    const baseUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    const receiptUrlPath = await generateReceipt({ orderId, schoolName: schoolData.school_name, coachName: schoolData.coach_name, totalCost: parsedData.summary.totalCost }, baseUrl);
    await connection.execute('UPDATE registrations SET payment_proof_path = ?, receipt_path = ? WHERE id = ?', [proofUrlPath, receiptUrlPath, registrationId]);

    await connection.commit();
    await fs.rm(sessionDir, { recursive: true, force: true });
    
    res.status(200).json({ 
      message: 'Pendaftaran Berhasil!', 
      orderId: orderId, // orderId sudah ada
      schoolName: schoolData.school_name, // <-- TAMBAHKAN INI
      receiptUrl: `http://localhost:5000/${receiptUrlPath}` 
    });
  } catch (error) {
    if(connection) await connection.rollback();
    console.error('FATAL ERROR saat finalisasi:', error);
    await fs.unlink(tempProofPath).catch(err => {});
    res.status(500).json({ message: 'Gagal menyelesaikan pendaftaran.' });
  } finally {
    if(connection) connection.release();
  }

  exports.verifyReceipt = async (req, res) => {
    const { orderId } = req.params;
    try {
        const [rows] = await pool.execute(
            'SELECT school_name, status, total_cost FROM registrations WHERE order_id = ?',
            [orderId]
        );

        if (rows.length > 0) {
            res.status(200).json({
                isValid: true,
                message: 'Pendaftaran ini sah dan tercatat dalam sistem kami.',
                data: rows[0]
            });
        } else {
            res.status(404).json({ isValid: false, message: 'Order ID tidak ditemukan dalam sistem.' });
        }
    } catch (error) {
        res.status(500).json({ isValid: false, message: 'Terjadi kesalahan pada server saat verifikasi.' });
    }
};
};