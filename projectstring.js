/**
 * trace-assets.js
 * Tiện ích quét tĩnh mã nguồn để theo vết (trace) vị trí sử dụng của các trường
 * trong projectConstants.json và projectString.json, kết xuất báo cáo Markdown.
 */

const fs = require("fs");
const path = require("path");

// ==================== CẤU HÌNH THƯ MỤC & FILE ====================
const EXCLUDE_DIRS = [
    "node_modules",
    ".next",
    "dist",
    "build",
    ".git",
    ".cache",
    "tests",
    "unused",
    "models",
    "logs",
    "history",
    ".venv",
    "server"
];

// Chỉ quét các file mã nguồn có khả năng chứa tham chiếu hằng số/chuỗi
const INCLUDE_EXTS = [
    ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".html", ".py"
];

const CONSTANTS_FILE_PATH = path.join(__dirname, "data", "projectConstants.json");
const STRINGS_FILE_PATH = path.join(__dirname, "data", "projectString.json");
const OUTPUT_FILE_NAME = "codebase-const-string.md";
// ===================================================================

const rootDir = process.cwd();

// --- Các hàm tiện ích bổ trợ ---

// Thoát các ký tự đặc biệt phục vụ việc sinh Regex an toàn
function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Đọc đệ quy tất cả các file mã nguồn thỏa mãn cấu hình
function getAllSourceFiles(dirPath, arrayOfFiles = []) {
    const files = fs.readdirSync(dirPath);

    files.forEach((file) => {
        const fullPath = path.join(dirPath, file);
        if (fs.statSync(fullPath).isDirectory()) {
            if (!EXCLUDE_DIRS.includes(file) && !file.startsWith(".")) {
                getAllSourceFiles(fullPath, arrayOfFiles);
            }
        } else {
            const ext = path.extname(file).toLowerCase();
            if (INCLUDE_EXTS.includes(ext)) {
                // Tránh quét chính file script này và file đầu ra markdown
                if (file !== path.basename(__filename) && file !== OUTPUT_FILE_NAME) {
                    arrayOfFiles.push(fullPath);
                }
            }
        }
    });

    return arrayOfFiles;
}

// Làm phẳng JSON của Constants thành các đường dẫn dạng dot-notation (ví dụ: "typing.speed")
function flattenConstants(obj, prefix = '') {
    let paths = [];
    for (let key in obj) {
        if (obj.hasOwnProperty(key)) {
            const currentPath = prefix ? `${prefix}.${key}` : key;
            if (typeof obj[key] === 'object' && obj[key] !== null && !Array.isArray(obj[key])) {
                paths.push(...flattenConstants(obj[key], currentPath));
            } else {
                paths.push(currentPath);
            }
        }
    }
    return paths;
}

// Bóc tách các chuỗi định danh dịch (String Keys) bất kể cấu trúc phẳng hay chia theo nhóm ngôn ngữ vi/en
function extractUniqueStringKeys(obj) {
    const keys = new Set();
    const languageCodes = ["vi", "en", "vi-vn", "en-us"];

    for (let key in obj) {
        if (obj.hasOwnProperty(key)) {
            if (languageCodes.includes(key.toLowerCase()) && typeof obj[key] === 'object' && obj[key] !== null) {
                // Nếu là khối ngôn ngữ, trích xuất các khóa con bên trong
                for (let subKey in obj[key]) {
                    keys.add(subKey);
                }
            } else if (typeof obj[key] === 'object' && obj[key] !== null) {
                // Trường hợp cấu trúc lồng nhau thông thường
                const deepKeys = extractUniqueStringKeys(obj[key]);
                deepKeys.forEach(k => keys.add(k));
            } else {
                keys.add(key);
            }
        }
    }
    return Array.from(keys);
}

// --- Tiến trình xử lý chính ---

function main() {
    console.log("=== ĐANG KHỞI CHẠY TIỆN ÍCH TRACE CONSTANTS & STRINGS ===");

    // 1. Kiểm tra và nạp tệp cấu hình hằng số
    let constantsList = [];
    if (fs.existsSync(CONSTANTS_FILE_PATH)) {
        try {
            const rawConstants = fs.readJsonSync ? fs.readJsonSync(CONSTANTS_FILE_PATH) : JSON.parse(fs.readFileSync(CONSTANTS_FILE_PATH, "utf8"));
            constantsList = flattenConstants(rawConstants);
            console.log(`- Đã nạp thành công ${constantsList.length} đường dẫn hằng số.`);
        } catch (e) {
            console.error("❌ Không thể phân tích projectConstants.json:", e.message);
        }
    } else {
        console.warn(`⚠️ Cảnh báo: Không tìm thấy tệp hằng số tại ${CONSTANTS_FILE_PATH}`);
    }

    // 2. Kiểm tra và nạp tệp ngôn ngữ
    let stringKeysList = [];
    if (fs.existsSync(STRINGS_FILE_PATH)) {
        try {
            const rawStrings = fs.readJsonSync ? fs.readJsonSync(STRINGS_FILE_PATH) : JSON.parse(fs.readFileSync(STRINGS_FILE_PATH, "utf8"));
            stringKeysList = extractUniqueStringKeys(rawStrings);
            console.log(`- Đã nạp thành công ${stringKeysList.length} khóa ngôn ngữ.`);
        } catch (e) {
            console.error("❌ Không thể phân tích projectString.json:", e.message);
        }
    } else {
        console.warn(`⚠️ Cảnh báo: Không tìm thấy tệp ngôn ngữ tại ${STRINGS_FILE_PATH}`);
    }

    if (constantsList.length === 0 && stringKeysList.length === 0) {
        console.log("Không có tài nguyên nào để tiến hành phân tích.");
        return;
    }

    // 3. Khởi tạo cấu trúc lưu trữ kết quả phân tích
    const constantsTrace = {};
    constantsList.forEach(cPath => {
        constantsTrace[cPath] = [];
    });

    const stringsTrace = {};
    stringKeysList.forEach(sKey => {
        stringsTrace[sKey] = [];
    });

    // Tạo biểu thức Regex tối ưu cho từng trường
    // Đối với hằng số: Hỗ trợ tìm kiếm cả dạng thông thường (typing.speed) và an toàn (typing?.speed)
    const constantRegexes = {};
    constantsList.forEach(cPath => {
        const parts = cPath.split('.');
        const regexStr = parts.map(p => escapeRegExp(p)).join('\\??\\.');
        constantRegexes[cPath] = new RegExp(regexStr);
    });

    // Đối với chuỗi dịch: Tìm kiếm từ khóa nằm trong dấu nháy hoặc ranh giới từ độc lập
    const stringRegexes = {};
    stringKeysList.forEach(sKey => {
        stringRegexes[sKey] = new RegExp(`['"]${escapeRegExp(sKey)}['"]|\\b${escapeRegExp(sKey)}\\b`);
    });

    // 4. Quét mã nguồn
    console.log("- Đang thực hiện quét hệ thống file mã nguồn...");
    const sourceFiles = getAllSourceFiles(rootDir);
    console.log(`- Tìm thấy ${sourceFiles.length} file mã nguồn phù hợp để phân tích.`);

    sourceFiles.forEach(file => {
        const relativePath = path.relative(rootDir, file).replace(/\\/g, "/");
        try {
            const content = fs.readFileSync(file, "utf8");
            const lines = content.split("\n");

            lines.forEach((line, index) => {
                const lineNum = index + 1;
                const trimmedLine = line.trim();
                if (!trimmedLine) return;

                // Quét tìm hằng số
                constantsList.forEach(cPath => {
                    if (constantRegexes[cPath].test(line)) {
                        constantsTrace[cPath].push({
                            file: relativePath,
                            lineNum,
                            text: trimmedLine
                        });
                    }
                });

                // Quét tìm chuỗi ngôn ngữ
                stringKeysList.forEach(sKey => {
                    if (stringRegexes[sKey].test(line)) {
                        stringsTrace[sKey].push({
                            file: relativePath,
                            lineNum,
                            text: trimmedLine
                        });
                    }
                });
            });
        } catch (err) {
            console.error(`❌ Gặp lỗi khi đọc file ${relativePath}:`, err.message);
        }
    });

    // 5. Kết xuất tệp báo cáo `codebase-const-string.md`
    const outputFilePath = path.join(rootDir, OUTPUT_FILE_NAME);
    const writeStream = fs.createWriteStream(outputFilePath, { encoding: "utf8" });

    writeStream.write(`# Báo cáo Phân Tích Vị Trí Sử Dụng Hằng Số & Chuỗi Ngôn Ngữ\n`);
    writeStream.write(`*Thời gian tạo: ${new Date().toLocaleString()}*\n\n`);

    // --- Thống kê sơ bộ ---
    const activeConsts = Object.keys(constantsTrace).filter(k => constantsTrace[k].length > 0);
    const inactiveConsts = Object.keys(constantsTrace).filter(k => constantsTrace[k].length === 0);
    const activeStrings = Object.keys(stringsTrace).filter(k => stringsTrace[k].length > 0);
    const inactiveStrings = Object.keys(stringsTrace).filter(k => stringsTrace[k].length === 0);

    writeStream.write(`## 📊 Thống Kê Tổng Quan\n\n`);
    writeStream.write(`| Chỉ số phân tích | Hằng số (Constants) | Chuỗi ngôn ngữ (Strings) |\n`);
    writeStream.write(`| :--- | :---: | :---: |\n`);
    writeStream.write(`| **Tổng số lượng trường định nghĩa** | ${constantsList.length} | ${stringKeysList.length} |\n`);
    writeStream.write(`| **Số trường đang được sử dụng** | ${activeConsts.length} (${((activeConsts.length / (constantsList.length || 1)) * 100).toFixed(1)}%) | ${activeStrings.length} (${((activeStrings.length / (stringKeysList.length || 1)) * 100).toFixed(1)}%) |\n`);
    writeStream.write(`| **Số trường chưa được sử dụng (Dead Code)** | ${inactiveConsts.length} | ${inactiveStrings.length} |\n\n`);

    writeStream.write(`---\n\n`);

    // --- Bảng tổng hợp Hằng số ---
    writeStream.write(`## ⚙️ Bảng Tổng Hợp Sử Dụng Hằng Số (\`projectConstants.json\`)\n\n`);
    writeStream.write(`| Đường dẫn hằng số | Số lần dùng | Danh sách file tham chiếu |\n`);
    writeStream.write(`| :--- | :---: | :--- |\n`);
    constantsList.forEach(cPath => {
        const references = constantsTrace[cPath];
        const uniqueFiles = [...new Set(references.map(r => r.file))];
        const fileLinks = uniqueFiles.length > 0 ? uniqueFiles.map(f => `\`${f}\``).join(", ") : "*Chưa sử dụng*";
        writeStream.write(`| \`${cPath}\` | **${references.length}** | ${fileLinks} |\n`);
    });
    writeStream.write(`\n---\n\n`);

    // --- Bảng tổng hợp Chuỗi dịch ---
    writeStream.write(`## 💬 Bảng Tổng Hợp Sử Dụng Chuỗi Dịch (\`projectString.json\`)\n\n`);
    writeStream.write(`| Khóa dịch (String Key) | Số lần dùng | Danh sách file tham chiếu |\n`);
    writeStream.write(`| :--- | :---: | :--- |\n`);
    stringKeysList.forEach(sKey => {
        const references = stringsTrace[sKey];
        const uniqueFiles = [...new Set(references.map(r => r.file))];
        const fileLinks = uniqueFiles.length > 0 ? uniqueFiles.map(f => `\`${f}\``).join(", ") : "*Chưa sử dụng*";
        writeStream.write(`| \`${sKey}\` | **${references.length}** | ${fileLinks} |\n`);
    });
    writeStream.write(`\n---\n\n`);

    // --- Chi tiết vết hằng số ---
    writeStream.write(`## 🔍 Chi Tiết Vị Trí Xuất Hiện Của Hằng Số\n\n`);
    let hasConstDetails = false;
    constantsList.forEach(cPath => {
        const references = constantsTrace[cPath];
        if (references.length > 0) {
            hasConstDetails = true;
            writeStream.write(`### 🛑 \`${cPath}\` (${references.length} vị trí)\n`);
            references.forEach(ref => {
                writeStream.write(`- File \`${ref.file}\` (Dòng ${ref.lineNum}):\n`);
                writeStream.write(`  \`\`\`javascript\n  ${ref.text}\n  \`\`\`\n`);
            });
            writeStream.write(`\n`);
        }
    });
    if (!hasConstDetails) {
        writeStream.write(`*Không phát hiện tham chiếu hằng số nào trong mã nguồn.*\n\n`);
    }

    writeStream.write(`---\n\n`);

    // --- Chi tiết vết chuỗi dịch ---
    writeStream.write(`## 🔍 Chi Tiết Vị Trí Xuất Hiện Của Chuỗi Dịch\n\n`);
    let hasStringDetails = false;
    stringKeysList.forEach(sKey => {
        const references = stringsTrace[sKey];
        if (references.length > 0) {
            hasStringDetails = true;
            writeStream.write(`### 📝 \`${sKey}\` (${references.length} vị trí)\n`);
            references.forEach(ref => {
                writeStream.write(`- File \`${ref.file}\` (Dòng ${ref.lineNum}):\n`);
                writeStream.write(`  \`\`\`javascript\n  ${ref.text}\n  \`\`\`\n`);
            });
            writeStream.write(`\n`);
        }
    });
    if (!hasStringDetails) {
        writeStream.write(`*Không phát hiện tham chiếu khóa dịch nào trong mã nguồn.*\n\n`);
    }

    writeStream.end();

    writeStream.on("finish", () => {
        console.log(`\n🎉 Đã hoàn tất việc phân tích vết hằng số & chuỗi ngôn ngữ!`);
        console.log(`- Báo cáo đã được ghi thành công tại: ${outputFilePath}`);
        console.log(`- Hãy mở tệp "${OUTPUT_FILE_NAME}" để xem chi tiết.`);
    });
}

main();