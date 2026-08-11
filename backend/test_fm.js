const mongoose = require('mongoose');
mongoose.connect('mongodb+srv://gauravmatariya:12081575@cluster0.0hhdzma.mongodb.net/studentDB?appName=Cluster0')
  .then(async () => {
    const { FieldMapping } = require('./models/FieldMapping');
    const fm = await FieldMapping.find({}).lean();
    console.log(JSON.stringify(fm.map(m => ({ key: m.standardKey, names: m.originalNames })), null, 2));
    process.exit(0);
  });
