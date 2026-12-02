// Google Apps Script Code
// Bu kodu Google Sheets'te Extensions > Apps Script kısmına yapıştırın
// Sonra Deploy > New Deployment > Web App olarak deploy edin
// "Who has access" kısmını "Anyone" yapın ve Web App URL'sini kopyalayın

function doPost(e) {
  var sheetId = "1D7XVosWi-tmGbB2Rnc9Q_YOFBGvrYviE";
  var sheetName = "Test";
  var ss = SpreadsheetApp.openById(sheetId);
  var sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    return ContentService.createTextOutput(JSON.stringify({error: "Sheet not found"}))
      .setMimeType(ContentService.MimeType.JSON);
  }

  try {
    var data = JSON.parse(e.postData.contents);
    var type = data.type; // 'GELIR' veya 'GIDER'
    var aciklama = data.aciklama || "";
    var tarih = data.tarih || "";
    var tutar = data.tutar || "";
    var kategori = data.kategori || "";

    if (type === 'GELIR') {
      // Gelen Para: F, G, H, I kolonlarına yaz
      sheet.appendRow([null, null, null, null, null, aciklama, tarih, tutar, kategori]);
    } else if (type === 'GIDER') {
      // Giden Para: B, C, D kolonlarına yaz
      sheet.appendRow([null, aciklama, tutar, kategori, null, null, null, null, null]);
    } else {
      return ContentService.createTextOutput(JSON.stringify({error: "Invalid type"}))
        .setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService.createTextOutput(JSON.stringify({success: true}))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({error: error.toString()}))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
