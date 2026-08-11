const mongoose = require('mongoose');
const KnowledgeRecord = require('./models/KnowledgeRecord');
mongoose.connect('mongodb+srv://gauravmatariya:12081575@cluster0.0hhdzma.mongodb.net/studentDB?appName=Cluster0')
  .then(async () => {
    const records = await KnowledgeRecord.find({ instituteId: 'UVPCE' }, { fieldName:1, standardKey:1, value:1 });
    console.log(records);
    process.exit(0);
  });
