// backend/utils/helpers.js

// Fungsi untuk menormalisasi nama sekolah sesuai aturan
function normalizeSchoolName(name) {
  let normalized = name.toUpperCase().trim();
  
  // Aturan 1: SMK/SMA/MA Negeri
  normalized = normalized.replace(/(SMK)\s*N(EGERI)?/g, 'SMK NEGERI');
  normalized = normalized.replace(/(SMA)\s*N(EGERI)?/g, 'SMA NEGERI');
  normalized = normalized.replace(/(MA)\s*N(EGERI)?/g, 'MA NEGERI');
  // Aturan 2: SMP Negeri
  normalized = normalized.replace(/SMP\s*N(EGERI)?/g, 'SMP NEGERI');

  // Aturan 3: MTS Negeri
  normalized = normalized.replace(/MTS\s*N(EGERI)?/g, 'MTS NEGERI');
  
  // Aturan 4: Islam Terpadu
  normalized = normalized.replace(/(SMA|SMP)\s*IT/g, '$1 ISLAM TERPADU');
  normalized = normalized.replace(/(SMA|SMP)IT/g, '$1 ISLAM TERPADU');
  
  return normalized;
}

// Fungsi untuk mengubah nama file menjadi "slug" yang aman untuk URL/nama folder
function slugify(text) {
  return text
    .toString()
    .toLowerCase()
    .replace(/\s+/g, '-')     // Ganti spasi dengan -
    .replace(/[^\w\-]+/g, '') // Hapus karakter non-word
    .replace(/\-\-+/g, '-')   // Ganti -- dengan -
    .replace(/^-+/, '')       // Hapus - dari awal
    .replace(/-+$/, '');      // Hapus - dari akhir
}


// Fungsi untuk memformat tanggal dari Excel (nomor seri) ke format YYYY-MM-DD
function excelDateToJSDate(excelDate) {
    if (typeof excelDate !== 'number') {
        // Jika formatnya sudah string tanggal, coba parse langsung
        const d = new Date(excelDate);
        if (!isNaN(d.getTime())) {
            return d.toISOString().split('T')[0];
        }
        return null; // atau handle error
    }
    const date = new Date((excelDate - (25567 + 2)) * 86400 * 1000);
    return date.toISOString().split('T')[0];
}


module.exports = {
  normalizeSchoolName,
  slugify,
  excelDateToJSDate,
};