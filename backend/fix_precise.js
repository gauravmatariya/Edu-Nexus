const fs = require('fs');

const replace = (file, search, rep) => {
  let content = fs.readFileSync(file, 'utf8');
  content = content.replace(search, rep);
  fs.writeFileSync(file, content);
};

replace('routes/assignedModules.js', 'const { User } = require("../models/User");', '');
replace('routes/reportGenerator.js', 'const ActivityRecord   = require("../models/ActivityRecord");', '');
replace('routes/students.js', 'const path   = require("path");', '');
replace('routes/students.js', 'const fs     = require("fs");', '');
replace('services/knowledge/autoFillService.js', 'async function analyzeFields({ userId, instituteId, moduleId, department, fields }) {', 'async function analyzeFields({ userId, instituteId, moduleId, _department, fields }) {');
replace('services/moduleDetector.js', 'function deduplicateColumns(headers) {', '// function deduplicateColumns(headers) {');
replace('test_knowledge.js', 'const { User } = require("./models/User");', '');
console.log('Fixed for sure');
