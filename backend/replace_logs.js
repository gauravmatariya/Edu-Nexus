const fs = require('fs');

const path = 'c:\\Users\\PC\\OneDrive\\Desktop\\Edunexus\\backend\\routes\\importedFiles.js';
let content = fs.readFileSync(path, 'utf8');

// Replace console.log
content = content.replace(/console\.log\(`\[AI Import\] Processing: \$\{fileName\} \(\$\{\(req\.file\.size \/ 1024\)\.toFixed\(1\)\} KB\) by \$\{getUploadedBy\(req\)\}`\);/g, 'logger.info("AI Import", `Processing: ${fileName} (${(req.file.size / 1024).toFixed(1)} KB) by ${getUploadedBy(req)}`);');
content = content.replace(/console\.log\(`\[AI Import\] Parsed \$\{cleanedRows\.length\} rows, \$\{cleanedHeaders\.length\} columns`\);/g, 'logger.info("AI Import", `Parsed ${cleanedRows.length} rows, ${cleanedHeaders.length} columns`);');
content = content.replace(/console\.log\(`\[AI Import\] Detected \$\{modules\.length\} modules:`, modules\.map\(m => m\.name\)\);/g, 'logger.info("AI Import", `Detected ${modules.length} modules`, { modules: modules.map(m => m.name) });');
content = content.replace(/console\.log\(`\[AI Import\] Saved "\$\{doc\.fileName\}" \(ID: \$\{doc\._id\}\) — \$\{rawData\.length\} records`\);/g, 'logger.info("AI Import", `Saved "${doc.fileName}" (ID: ${doc._id}) — ${rawData.length} records`);');
content = content.replace(/console\.log\(`\[Data Isolation\] GET \/imported-files \| user=\$\{currentUserId\} \(\$\{username \|\| "unknown"\}\) role=\$\{role\}`\);/g, 'logger.info("Data Isolation", `GET /imported-files | user=${currentUserId} (${username || "unknown"}) role=${role}`);');
content = content.replace(/console\.log\(`\[AI Files\] Deleted "\$\{doc\.fileName\}" \(ID: \$\{doc\._id\}\)`\);/g, 'logger.info("AI Files", `Deleted "${doc.fileName}" (ID: ${doc._id})`);');

// Replace console.warn
content = content.replace(/console\.warn\(`\[Security\] User \$\{req\.user\.userId\} attempted to access file \$\{req\.params\.id\}`\);/g, 'logger.warn("Security", `User ${req.user.userId} attempted to access file ${req.params.id}`);');
content = content.replace(/console\.warn\(`\[Security\] User \$\{req\.user\.userId\} attempted to delete file \$\{req\.params\.id\}`\);/g, 'logger.warn("Security", `User ${req.user.userId} attempted to delete file ${req.params.id}`);');
content = content.replace(/console\.warn\(`\[Security\] User \$\{req\.user\.userId\} attempted to export file \$\{req\.params\.id\}`\);/g, 'logger.warn("Security", `User ${req.user.userId} attempted to export file ${req.params.id}`);');

// Replace console.error
content = content.replace(/console\.error\("\[AI Import\] Parse error:", parseErr\.message\);/g, 'logger.error("AI Import", "Parse error", { error: parseErr.message });');
content = content.replace(/console\.error\("\[AI Import\] Clean error:", cleanErr\.message\);/g, 'logger.error("AI Import", "Clean error", { error: cleanErr.message });');
content = content.replace(/console\.error\("\[AI Import\] Detection error:", detectErr\.message\);/g, 'logger.error("AI Import", "Detection error", { error: detectErr.message });');
content = content.replace(/console\.error\("\[AI Import\] Unexpected error:", err\);/g, 'logger.error("AI Import", "Unexpected error", { error: err.message, stack: err.stack });');
content = content.replace(/console\.error\("\[AI Files\] List error:", err\);/g, 'logger.error("AI Files", "List error", { error: err.message, stack: err.stack });');
content = content.replace(/console\.error\("\[AI Files\] Get error:", err\);/g, 'logger.error("AI Files", "Get error", { error: err.message, stack: err.stack });');
content = content.replace(/console\.error\("\[AI Files\] Update row error:", err\);/g, 'logger.error("AI Files", "Update row error", { error: err.message, stack: err.stack });');
content = content.replace(/console\.error\("\[AI Files\] Add row error:", err\);/g, 'logger.error("AI Files", "Add row error", { error: err.message, stack: err.stack });');
content = content.replace(/console\.error\("\[AI Files\] Delete row error:", err\);/g, 'logger.error("AI Files", "Delete row error", { error: err.message, stack: err.stack });');
content = content.replace(/console\.error\("\[AI Files\] Schema update error:", err\);/g, 'logger.error("AI Files", "Schema update error", { error: err.message, stack: err.stack });');
content = content.replace(/console\.error\("\[AI Files\] Delete error:", err\);/g, 'logger.error("AI Files", "Delete error", { error: err.message, stack: err.stack });');
content = content.replace(/console\.error\("\[AI Files\] Export error:", err\);/g, 'logger.error("AI Files", "Export error", { error: err.message, stack: err.stack });');

fs.writeFileSync(path, content, 'utf8');
console.log("Done");
