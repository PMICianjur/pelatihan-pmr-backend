const { PDFDocument, rgb, StandardFonts, PageSizes } = require('pdf-lib');
const fs = require('fs/promises');
const path = require('path');
const QRCode = require('qrcode');

async function generateReceipt(receiptData, baseUrl) {
  try {
    // 1. Persiapan Dokumen dan Aset
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage(PageSizes.A5); // Ukuran A5 (lebih profesional)
    const { width, height } = page.getSize();
    
    // Warna tema
    const pmiRed = rgb(188/255, 32/255, 38/255); // #BC2026
    const darkGray = rgb(0.2, 0.2, 0.2);
    const lightGray = rgb(0.6, 0.6, 0.6);

    // Fonts
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    
    // Logo
    const logoPath = path.join(__dirname, '../assets/logo-pmi.png');
    const logoImageBytes = await fs.readFile(logoPath);
    const logoImage = await pdfDoc.embedPng(logoImageBytes);
    const logoDims = logoImage.scale(0.15); // Skala logo

    // QR Code
    const verificationUrl = `${baseUrl}/verifikasi/${receiptData.orderId}`;
    const qrImageBytes = await QRCode.toBuffer(verificationUrl, { errorCorrectionLevel: 'H' });
    const qrImage = await pdfDoc.embedPng(qrImageBytes);

    // 2. Desain Layout
    // -- Header --
    page.drawImage(logoImage, {
      x: 50,
      y: height - 50 - logoDims.height,
      width: logoDims.width,
      height: logoDims.height,
    });
    
    page.drawText('KWITANSI PEMBAYARAN RESMI', {
      x: width - 50,
      y: height - 60,
      font: fontBold,
      size: 18,
      color: pmiRed,
      xAlign: 'right',
    });
    page.drawText('Pelatihan & Pelantikan PMR Cianjur 2025', {
      x: width - 50,
      y: height - 80,
      font: fontRegular,
      size: 10,
      color: darkGray,
      xAlign: 'right',
    });
    
    // -- Garis Pemisah --
    page.drawLine({
      start: { x: 50, y: height - 110 },
      end: { x: width - 50, y: height - 110 },
      thickness: 2,
      color: pmiRed,
    });

    // -- Informasi Kuitansi --
    let yPosition = height - 140;
    const drawLine = (label, value, isBold = false) => {
        page.drawText(label, { x: 50, y: yPosition, font: fontRegular, size: 10, color: lightGray });
        page.drawText(value, { x: 150, y: yPosition, font: isBold ? fontBold : fontRegular, size: 10, color: darkGray });
        yPosition -= 20;
    };
    
    drawLine('Order ID', receiptData.orderId, true);
    drawLine('Tanggal Diterbitkan', new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric'}));
    yPosition -= 10;
    
    page.drawRectangle({
      x: 50, y: yPosition - 85, width: width - 100, height: 80,
      borderColor: rgb(0.9, 0.9, 0.9), borderWidth: 1,
      color: rgb(0.98, 0.98, 0.98),
      borderRadius: 5
    });

    yPosition -= 25;
    drawLine('DITERIMA DARI', receiptData.schoolName, true);
    drawLine('PEMBINA', receiptData.coachName);
    drawLine('PEMBAYARAN UNTUK', 'Pendaftaran PMR Se-Kabupaten Cianjur 2025');

    // -- Total Pembayaran --
    yPosition -= 40;
    page.drawRectangle({
        x: 50, y: yPosition, width: width - 100, height: 50,
        color: pmiRed,
        borderRadius: 5
    });
    page.drawText('TOTAL PEMBAYARAN', {
        x: 65, y: yPosition + 28, font: fontBold, size: 11, color: rgb(1, 1, 1),
    });
    page.drawText(`Rp ${receiptData.totalCost.toLocaleString('id-ID')},-`, {
        x: width - 65, y: yPosition + 18, font: fontBold, size: 22, color: rgb(1, 1, 1), xAlign: 'right',
    });

    // -- Tanda Tangan & QR Code --
    const qrSize = 80;
    page.drawImage(qrImage, {
        x: 50, y: 50,
        width: qrSize, height: qrSize,
    });
    page.drawText('Scan untuk Verifikasi', {
        x: 50 + qrSize / 2, y: 40, font: fontRegular, size: 7, color: lightGray, xAlign: 'center',
    });

    page.drawText('Cianjur, ' + new Date().toLocaleDateString('id-ID'), { x: width - 50, y: 100, font: fontRegular, size: 10, xAlign: 'right' });
    page.drawText('Panitia Pelaksana', { x: width - 50, y: 85, font: fontRegular, size: 10, xAlign: 'right' });
    page.drawText('PMI KAB. CIANJUR', { x: width - 50, y: 30, font: fontBold, size: 10, xAlign: 'right' });

    // 3. Simpan PDF
    const pdfBytes = await pdfDoc.save();
    const receiptDir = path.join(__dirname, '../uploads/receipts');
    await fs.mkdir(receiptDir, { recursive: true });
    
    const fileName = `kuitansi-${receiptData.orderId.split('/')[0]}.pdf`;
    const filePath = path.join(receiptDir, fileName);
    await fs.writeFile(filePath, pdfBytes);
    
    return `uploads/receipts/${fileName}`;
  } catch (error) {
    console.error("Gagal membuat PDF kuitansi:", error);
    throw error;
  }
}

module.exports = { generateReceipt };