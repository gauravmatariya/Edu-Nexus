const axios = require('axios');
const mongoose = require('mongoose');
const { Module } = require('./models/Module');
const Bundle = require('./models/Bundle');
const ActivityRecord = require('./models/ActivityRecord');
require('dotenv').config();

const API_URL = 'http://localhost:5000/api';
// We need a valid token. We can bypass auth or generate one using a mock user, or just hit the DB directly to simulate the backend function.
// Since simulating API requests requires auth, let's just test the backend functions directly.

async function runTests() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/edunexus');
  console.log('Connected to DB for Testing');
  
  // Clean up any test data first
  await Bundle.deleteMany({ name: 'Test_Phase2_Bundle' });
  await Module.deleteMany({ name: 'Test_Phase2_Form' });
  const SourceDocument = require('./models/SourceDocument');
  await SourceDocument.deleteMany({ documentId: 'test_doc_1' });
  
  // Mock req and res
  const mockUser = { _id: new mongoose.Types.ObjectId(), userId: 'test-user-123', instituteName: 'TestInst' };
  
  console.log('Test 1: Create a new module with one form');
  // We will directly require the documents route logic if possible, or just simulate the exact DB operations that generate-modules uses.
  // Actually, the best way to test the exact API is to make a real HTTP request.
  // Let's generate a valid JWT token.
  const jwt = require('jsonwebtoken');
  const token = jwt.sign({ userId: mockUser.userId, _id: mockUser._id, role: 'faculty', instituteName: mockUser.instituteName }, process.env.JWT_SECRET || 'secret');
  
  const headers = { Authorization: `Bearer ${token}` };
  
  try {
    // We will test the generate-modules endpoint. First we need a source document.
    const SourceDocument = require('./models/SourceDocument');
    const doc = await SourceDocument.create({
      documentId: 'test_doc_1',
      originalName: 'Test_Phase2_Bundle.xlsx',
      fileType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      status: 'UPLOADED',
      uploadedBy: mockUser._id,
      instituteName: mockUser.instituteName
    });
    
    const payload = {
      bundleName: 'Test_Phase2_Bundle',
      modules: [{
        name: 'Test_Phase2_Form',
        fields: [{ name: 'field1', type: 'text' }, { name: 'field2', type: 'text' }],
        importedRecords: [{ field1: 'value1', field2: 'same_value' }, { field1: 'value2', field2: 'same_value_2' }]
      }]
    };
    
    console.log('Test 3 & 5: Trigger API (generate-modules) multiple times to simulate AI Import');
    console.log('Doc in DB:', await SourceDocument.findOne({ documentId: 'test_doc_1' }));
    await axios.post(`${API_URL}/documents/test_doc_1/generate-modules`, payload, { headers });
    console.log('First generation complete.');
    
    // Wait to let async background ActivityRecord inserts finish
    await new Promise(r => setTimeout(r, 5000));
    
    // Simulate updating a value (Test 2 / 4 / 7)
    payload.modules[0].importedRecords = [
      { field1: 'value1_updated', field2: 'same_value' },
      { field1: 'value2_updated', field2: 'same_value_2' }
    ];

    // Trigger again (Test 5 / Test 7)
    await axios.post(`${API_URL}/documents/test_doc_1/generate-modules`, payload, { headers });
    console.log('Second generation complete.');
    
    // Verify DB (Test 9)
    const bundles = await Bundle.find({ name: 'Test_Phase2_Bundle' });
    const modules = await Module.find({ name: 'Test_Phase2_Form' });
    const records = await ActivityRecord.find({ moduleName: 'Test_Phase2_Form' });
    
    console.log(`\n--- TEST RESULTS ---`);
    console.log(`Expected Bundles: 1 | Actual: ${bundles.length}`);
    console.log(`Expected Modules: 1 | Actual: ${modules.length}`);
    console.log(`Expected Records: 2 | Actual: ${records.length}`);
    
    if(bundles.length === 1 && modules.length === 1 && records.length === 2) {
      console.log('✅ ALL TESTS PASSED: No duplicates created on repeated imports.');
    } else {
      console.log('❌ TESTS FAILED: Duplicates detected.');
      console.log('Records in DB:', records.map(r => r.formFields));
    }
    
    // Clean up
    await Bundle.deleteMany({ name: 'Test_Phase2_Bundle' });
    await Module.deleteMany({ name: 'Test_Phase2_Form' });
    await ActivityRecord.deleteMany({ moduleName: 'Test_Phase2_Form' });
    await SourceDocument.deleteMany({ documentId: 'test_doc_1' });
    
  } catch (e) {
    console.error('Test error:', e.response ? e.response.data : e.message);
  }

  process.exit(0);
}

runTests();
