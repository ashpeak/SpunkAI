const { PDFParse } = require("pdf-parse");
console.log("PDFParse Class:", PDFParse);

// Create a dummy PDF buffer (still invalid content, but let's see if constructor works)
// A real PDF header starts with %PDF-
const buffer = Buffer.from("%PDF-1.4\n%...\n"); 

async function test() {
    try {
        console.log("Creating parser instance...");
        const parser = new PDFParse({ data: buffer });
        console.log("Parser created.");
        
        console.log("Attempting to get text (expecting failure due to invalid PDF content, but API usage check)...");
        try {
            const result = await parser.getText();
            console.log("Text:", result.text);
        } catch (e) {
            console.log("Expected error during parsing (invalid PDF):", e.message);
            // If the error is about format, it means the library is working and trying to parse.
        }
        
        if (parser.destroy) {
            console.log("Destroying parser...");
            await parser.destroy();
            console.log("Destroyed.");
        }
    } catch (e) {
        console.error("Crash during test:", e);
    }
}

test();
