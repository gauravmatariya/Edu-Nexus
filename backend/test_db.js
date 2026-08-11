const mongoose = require('mongoose');
const uri = 'mongodb+srv://gauravmatariya:12081575@cluster0.0hhdzma.mongodb.net/studentDB?appName=Cluster0';
mongoose.connect(uri)
  .then(async () => {
    const ActivityRecord = require('./models/ActivityRecord');
    const KnowledgeRecord = require('./models/KnowledgeRecord');
    const AssignedModule = require('./models/AssignedModule');
    const Module = require('./models/Module');
    
    const modules = await Module.find().limit(2).lean();
    console.log('=== MODULES ===\n', JSON.stringify(modules.map(m => ({ id: m.moduleId, title: m.title, fields: m.fields.map(f => f.name) })), null, 2));

    const activities = await ActivityRecord.find().limit(2).lean();
    console.log('=== ACTIVITY RECORDS ===\n', JSON.stringify(activities.map(a => ({ module: a.moduleId, data: a.formFields })), null, 2));
    
    const kr = await KnowledgeRecord.find().limit(2).lean();
    console.log('=== KNOWLEDGE RECORDS ===\n', kr.length);

    const assigned = await AssignedModule.find().limit(2).lean();
    console.log('=== ASSIGNED MODULES ===\n', assigned.length);
    
    process.exit(0);
  })
  .catch(err => { console.error(err); process.exit(1); });
