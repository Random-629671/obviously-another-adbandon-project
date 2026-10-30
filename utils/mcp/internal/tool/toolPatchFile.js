const fs = require('fs-extra');
const log = require('../../../core/logger.js');
const { resolveInWorkspace } = require('../workspaceGuard.js');

const TOOL_NAME = 'patch_workspace_file';

const definition = {
  name: TOOL_NAME,
  enabled: true,
  description: "Searches for a specific block of text/code in a workspace file and replaces it with new text/code.",
  inputSchema: {
    type: "object",
    properties: {
      relative_path: {
        type: "string",
        description: "The path of the file relative to the active workspace directory."
      },
      search_block: {
        type: "string",
        description: "The precise text block to find in the file."
      },
      replace_block: {
        type: "string",
        description: "The new text block to insert instead."
      }
    },
    required: ["relative_path", "search_block", "replace_block"]
  }
};

/**
 * Trích xuất ngữ cảnh thông minh khi tìm kiếm khối patch thất bại.
 */
function findPatchContext(fileContent, searchBlock, relPath) {
  const fileLines = fileContent.split(/\r?\n/);
  const searchLinesRaw = searchBlock.split(/\r?\n/);
  
  const cleanString = (str) => str.replace(/\s+/g, ' ').trim();
  const searchBlockClean = cleanString(searchBlock);
  
  const windowSize = searchLinesRaw.length;
  let flexibleMatchIndex = -1;
  
  if (windowSize > 0 && windowSize <= fileLines.length) {
    for (let i = 0; i <= fileLines.length - windowSize; i++) {
      const slice = fileLines.slice(i, i + windowSize).join('\n');
      if (cleanString(slice) === searchBlockClean) {
        flexibleMatchIndex = i;
        break;
      }
    }
  }

  if (flexibleMatchIndex !== -1) {
    const actualBlock = fileLines.slice(flexibleMatchIndex, flexibleMatchIndex + windowSize).join('\n');
    return `The search block was not found due to whitespace or indentation mismatches. However, a similar block was found at line ${flexibleMatchIndex + 1}.\n` +
           `Here is the EXACT text from the file (lines ${flexibleMatchIndex + 1} to ${flexibleMatchIndex + windowSize}):\n` +
           `<<<<<<<<\n` +
           `${actualBlock}\n` +
           `========\n` +
           `Please use the EXACT spacing and indentation shown above in your search_block.`;
  }

  const significantSearchLines = searchLinesRaw
    .map((line, idx) => ({ text: line.trim(), originalIndex: idx }))
    .filter(item => item.text.length > 4);

  let matchedLineIndexInFile = -1;
  let matchedSearchLineText = "";

  for (const sLine of significantSearchLines) {
    const idx = fileLines.findIndex(fLine => fLine.trim().includes(sLine.text));
    if (idx !== -1) {
      matchedLineIndexInFile = idx;
      matchedSearchLineText = sLine.text;
      break;
    }
  }

  if (matchedLineIndexInFile !== -1) {
    const start = Math.max(0, matchedLineIndexInFile - 8);
    const end = Math.min(fileLines.length, matchedLineIndexInFile + 12);
    const contextLines = [];
    
    for (let i = start; i < end; i++) {
      const prefix = i === matchedLineIndexInFile ? "-> " : "   ";
      contextLines.push(`${prefix}${i + 1}: ${fileLines[i]}`);
    }

    return `The search block was not found in ${relPath}.\n` +
           `However, we detected a partial match of line "${matchedSearchLineText}" around line ${matchedLineIndexInFile + 1}.\n` +
           `Here is the surrounding context (lines ${start + 1} to ${end}):\n\n` +
           `${contextLines.join('\n')}\n\n` +
           `Please review the spacing, indentation, and exact spelling to formulate a correct search_block.`;
  }

  const totalLines = fileLines.length;
  const excerptEnd = Math.min(25, totalLines);
  const excerpt = fileLines.slice(0, excerptEnd).map((line, idx) => `   ${idx + 1}: ${line}`).join('\n');

  return `The search block was not found in ${relPath}. No partial matches were found.\n` +
         `Here is an excerpt of the first ${excerptEnd} lines of the file to help you locate the position:\n\n` +
         `${excerpt}\n\n` +
         `Please use the "read_workspace_file" tool if you need to inspect the entire file content.`;
}

function execute(args) {
  return new Promise((resolve, reject) => {
    let absolutePath;
    try {
      const paths = resolveInWorkspace(args?.relative_path, 'mcpInternalTools.patch_workspace_file');
      absolutePath = paths.absolutePath;
    } catch (err) {
      return reject(err);
    }

    const relPath = args.relative_path;
    const searchBlock = args.search_block;
    const replaceBlock = args.replace_block;

    if (searchBlock === undefined || replaceBlock === undefined) {
      const err = new Error("Missing 'search_block', or 'replace_block' arguments.");
      log.warn("[mcpInternalTools.patch_workspace_file] Thiếu tham số patch file.");
      return reject(err);
    }

    if (!fs.existsSync(absolutePath)) {
      const err = new Error(`File not found for patching: ${relPath}`);
      log.warn("[mcpInternalTools.patch_workspace_file] Không tìm thấy file cần patch:", relPath);
      return reject(err);
    }

    fs.readFile(absolutePath, 'utf8', (err, data) => {
      if (err) {
        log.alert("[mcpInternalTools.patch_workspace_file] Lỗi đọc file trước khi patch:", err);
        return reject(new Error(`Failed to read file: ${err.message}`));
      }

      const hasCRLF = data.includes('\r\n');
      const normalizedSearchBlock = hasCRLF 
        ? searchBlock.replace(/\r?\n/g, '\r\n') 
        : searchBlock.replace(/\r?\n/g, '\n');
      const normalizedReplaceBlock = hasCRLF 
        ? replaceBlock.replace(/\r?\n/g, '\r\n') 
        : replaceBlock.replace(/\r?\n/g, '\n');

      if (!data.includes(normalizedSearchBlock)) {
        const contextErrorMsg = findPatchContext(data, searchBlock, relPath);
        const mismatchErr = new Error(contextErrorMsg);
        log.warn(`[mcpInternalTools.patch_workspace_file] Khối mã nguồn tìm kiếm không khớp chính xác trong ${relPath}`);
        return reject(mismatchErr);
      }

      const patchedData = data.replace(normalizedSearchBlock, normalizedReplaceBlock);

      fs.writeFile(absolutePath, patchedData, 'utf8', (writeErr) => {
        if (writeErr) {
          log.alert("[mcpInternalTools.patch_workspace_file] Lỗi ghi file đã patch:", writeErr);
          return reject(new Error(`Failed to save patched file: ${writeErr.message}`));
        }
        resolve({
          content: [{ type: "text", text: `Successfully patched ${relPath}.` }]
        });
      });
    });
  });
}

module.exports = {
  name: TOOL_NAME,
  requiresWorkspace: true,
  definition,
  execute,
  findPatchContext
};