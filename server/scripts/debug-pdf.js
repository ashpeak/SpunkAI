const pdfParse = require("pdf-parse");
console.log("Type of pdf-parse:", typeof pdfParse);
console.log("Is function?", typeof pdfParse === 'function');
console.log("Keys:", Object.keys(pdfParse));
if (typeof pdfParse !== 'function') {
    console.log("Has default?", typeof pdfParse.default === 'function');
}

const fs = require('fs');
// Create a dummy PDF buffer (not valid, but enough to test import)
const buffer = Buffer.from("dummy pdf content");

try {
    if (typeof pdfParse === 'function') {
        pdfParse(buffer).then(() => console.log("Called successfully")).catch(e => console.log("Error calling:", e.message));
    } else if (pdfParse.default) {
        pdfParse.default(buffer).then(() => console.log("Called default successfully")).catch(e => console.log("Error calling default:", e.message));
    }
} catch (e) {
    console.log("Crash:", e);
}
