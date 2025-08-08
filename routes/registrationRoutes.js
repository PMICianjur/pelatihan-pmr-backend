// backend/routes/registrationRoutes.js
const express = require('express');
const router = express.Router();
const registrationController = require('../controllers/registrationController');
// Kita hanya butuh middleware upload Excel dan upload Bukti Bayar tunggal
const { uploadExcel, uploadProof } = require('../middlewares/uploadMiddleware');

router.get('/check-school', registrationController.checkSchool);
// Step 1: Memulai sesi pendaftaran (tidak berubah)
router.post('/start', registrationController.startRegistration);

// Step 2: Mengupload dan mem-parsing Excel, termasuk EKSTRAKSI GAMBAR
router.post('/upload/:sessionId', uploadExcel.single('excelFile'), registrationController.uploadAndParseExcel);

// Step 3: Menyimpan pilihan tenda (tidak berubah)
router.post('/tents/:sessionId', registrationController.saveTentSelection);

// Step 5: Finalisasi pendaftaran (hanya upload bukti bayar)
router.post('/finalize/:sessionId', uploadProof.single('proofFile'), registrationController.finalizeRegistration);
router.get('/verify/:orderId', registrationController.verifyReceipt);
module.exports = router;