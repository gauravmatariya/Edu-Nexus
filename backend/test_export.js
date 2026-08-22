const mongoose = require('mongoose');
require('dotenv').config({path: '.env'});
mongoose.connect(process.env.MONGODB_URI).then(async () => {
  const User = require('./models/User').User;
  const user = await User.findOne({ role: 'admin' });
  if(!user) { console.log('No admin user'); process.exit(0); }
  
  const Module = require('./models/Module').Module;
  const modules = await Module.find({});
  if(modules.length === 0) { console.log('No modules'); process.exit(0); }
  
  const jwt = require('jsonwebtoken');
  const token = jwt.sign({ userId: user.userId, role: user.role, instituteName: user.instituteName }, process.env.JWT_SECRET);
  
  const axios = require('axios');
  try {
    const res = await axios.post('http://localhost:5000/api/exports/request', {
      strategy: 'TEMPLATE_REPLICA',
      moduleIds: [modules[0].moduleId]
    }, {
      headers: { Authorization: `Bearer ${token}` },
      responseType: 'arraybuffer'
    });
    console.log('Export success, size:', res.data.length);
  } catch(e) {
    console.log('Export failed:', e.response ? Buffer.from(e.response.data).toString() : e.message);
  }
  process.exit(0);
});
