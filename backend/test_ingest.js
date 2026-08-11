const mongoose = require('mongoose');
mongoose.connect('mongodb+srv://gauravmatariya:12081575@cluster0.0hhdzma.mongodb.net/studentDB?appName=Cluster0')
  .then(async () => {
    const knowledge = require('./services/knowledge/index');
    console.log('Ingesting test record...');
    await knowledge.ingestRecord({
      recordId: '123456789012345678901234',
      userId: '88a2ec86-3041-4cd0-8650-052a8d105abe',
      moduleId: 'research_grant_1',
      instituteId: 'UVPCE',
      formFields: { fundingAgency: 'DST', projectTitle: 'AI in Ed' },
      moduleFields: [],
      username: 'test_user'
    }, { user: { role: 'super_admin' }, headers: {} });
    console.log('Ingestion call completed.');
    const count = await mongoose.model('KnowledgeRecord').countDocuments();
    console.log('KnowledgeRecord count:', count);
    process.exit(0);
  });
