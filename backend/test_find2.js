const mongoose = require('mongoose');
const KnowledgeRecord = require('./models/KnowledgeRecord');
mongoose.connect('mongodb+srv://gauravmatariya:12081575@cluster0.0hhdzma.mongodb.net/studentDB?appName=Cluster0')
  .then(async () => {
    const records = await KnowledgeRecord.find({ instituteId: 'UVPCE' }).lean();
    console.log(records);
    process.exit(0);
  });
