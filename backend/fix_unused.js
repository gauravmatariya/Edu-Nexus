const fs = require('fs');
const files = {
  'ai/core/PluginArchitecture.js': [
    ['constructor(serviceLocator, eventSystem, configurationManager)', 'constructor(_serviceLocator, _eventSystem, _configurationManager)'],
    ['async execute(context, input)', 'async execute(_context, _input)']
  ],
  'ai/routes/copilotRoutes.js': [
    ['const { verifyCopilotAccess } = require("../middlewares/CopilotErrorHandler");', '']
  ],
  'routes/assignedModules.js': [
    ['const User = require("../models/User");', '']
  ],
  'routes/queue.js': [
    ['const { getUserJobs } = require("../services/backgroundService");', '']
  ],
  'routes/reportGenerator.js': [
    ['const ActivityRecord = require("../models/ActivityRecord");', ''],
    ['const { reportType, department, filters } = req.body;', 'const { reportType, department } = req.body;']
  ],
  'routes/search.js': [
    ['const subQuery = ', '// const subQuery = ']
  ],
  'routes/students.js': [
    ['const path = require("path");', ''],
    ['const fs = require("fs");', '']
  ],
  'services/knowledge/autoFillService.js': [
    ['async function gatherContext(user, moduleId, department) {', 'async function gatherContext(user, moduleId, _department) {']
  ],
  'services/moduleDetector.js': [
    ['const deduplicateColumns = (cols) => {', '// const deduplicateColumns = (cols) => {']
  ],
  'test_knowledge.js': [
    ['const ActivityRecord = require("./models/ActivityRecord");', ''],
    ['const User = require("./models/User");', '']
  ]
};

for (const [file, replacements] of Object.entries(files)) {
  let content = fs.readFileSync(file, 'utf8');
  for (const [search, replace] of replacements) {
    content = content.replace(search, replace);
  }
  fs.writeFileSync(file, content);
}
console.log('Fixed unused variables!');
