// backend/middlewares/uploadMiddleware.js
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Pastikan semua folder temp ada
fs.mkdirSync(path.join(__dirname, '../temp/excel'), { recursive: true });
fs.mkdirSync(path.join(__dirname, '../temp/proofs'), { recursive: true });
fs.mkdirSync(path.join(__dirname, '../temp'), { recursive: true });

const excelStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'temp/excel'),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`)
});

const proofStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'temp/proofs'),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`)
});

const excelFilter = (req, file, cb) => {
  if (file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') {
    cb(null, true);
  } else {
    cb(new Error('Hanya file .xlsx yang diizinkan.'), false);
  }
};

const imageFilter = (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) {
        cb(null, true);
    } else {
        cb(new Error('Hanya file gambar yang diizinkan.'), false);
    }
};

const uploadExcel = multer({ storage: excelStorage, fileFilter: excelFilter });
const uploadProof = multer({ storage: proofStorage, fileFilter: imageFilter });

module.exports = { uploadExcel, uploadProof };