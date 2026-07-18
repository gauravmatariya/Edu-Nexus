const mongoose = require("mongoose");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const { ingestRecord, archiveRecord, buildProfile } = require("./services/knowledge");
const ActivityRecord = require("./models/ActivityRecord");
const KnowledgeRecord = require("./models/KnowledgeRecord");
const KnowledgeAudit = require("./models/KnowledgeAudit");
const { User } = require("./models/User");

async function runTests() {
  try {
    console.log("Connecting to MongoDB...");
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("Connected.");

    // Clean up previous test data
    await KnowledgeRecord.deleteMany({ instituteId: "test_institute" });
    await KnowledgeAudit.deleteMany({ instituteId: "test_institute" });

    // Mock User and Record for testing
    const testUser = { _id: new mongoose.Types.ObjectId(), name: "Test User" };
    const instituteId = "test_institute";
    const departmentId = "test_dept";

    console.log("\n--- TEST 1: Ingest New Form (Multiple Fields) ---");
    const recordId = new mongoose.Types.ObjectId();
    const formFields = {
      "Faculty Name": "Dr. John Doe",
      "Phone": "9876543210",
      "Official Email": "john.doe@university.edu",
      "Designation": "Assistant Professor"
    };
    
    await ingestRecord({
      recordId,
      userId: testUser._id,
      moduleId: "faculty_profile",
      instituteId,
      department: departmentId,
      formFields,
      username: testUser.name
    });
    
    const records1 = await KnowledgeRecord.find({ recordId }).lean();
    console.log(`Ingested ${records1.length} fields. Expected 4.`);
    if (records1.length !== 4) throw new Error("Test 1 Failed: Incorrect field count.");
    console.log("Test 1 Passed: Initial Ingestion");

    console.log("\n--- TEST 2: Update Existing Form (Versioning & Duplicates) ---");
    // Update Designation, keep Name same, add new field
    const updateFormFields = {
      "Faculty Name": "Dr. John Doe", // unchanged
      "Phone": "9876543210", // unchanged
      "Official Email": "john.doe@university.edu", // unchanged
      "Designation": "Associate Professor", // changed
      "Experience": "10 Years" // new
    };

    await ingestRecord({
      recordId,
      userId: testUser._id,
      moduleId: "faculty_profile",
      instituteId,
      department: departmentId,
      formFields: updateFormFields,
      username: testUser.name
    });

    const records2 = await KnowledgeRecord.find({ recordId, status: "active" }).lean();
    console.log(`Active fields after update: ${records2.length}. Expected 5.`);
    if (records2.length !== 5) throw new Error("Test 2 Failed: Incorrect active field count.");

    const designationField = await KnowledgeRecord.findOne({ recordId, standardKey: "designation", status: "active" });
    if (!designationField || designationField.version !== 2) throw new Error("Test 2 Failed: Designation version not incremented.");
    
    const oldDesignation = await KnowledgeRecord.findOne({ recordId, standardKey: "designation", status: "archived" });
    if (!oldDesignation || oldDesignation.version !== 1) throw new Error("Test 2 Failed: Old designation not archived.");
    
    console.log("Test 2 Passed: Versioning & Deduplication");

    console.log("\n--- TEST 3: Build Master Profile ---");
    const profile = await buildProfile(testUser._id, instituteId);
    console.log(`Profile built with ${Object.keys(profile).length} properties.`);
    if (!profile.person_name || profile.person_name.value !== "Dr. John Doe") throw new Error("Test 3 Failed: Profile missing person_name");
    if (!profile.designation || profile.designation.value !== "Associate Professor") throw new Error("Test 3 Failed: Profile has incorrect designation");
    console.log("Test 3 Passed: Profile Engine");

    console.log("\n--- TEST 4: Archive Record (Soft Delete) ---");
    await archiveRecord({ recordId, userId: testUser._id, instituteId, username: testUser.name });
    
    const activeRecords = await KnowledgeRecord.find({ recordId, status: "active" }).lean();
    console.log(`Active fields after archive: ${activeRecords.length}. Expected 0.`);
    if (activeRecords.length !== 0) throw new Error("Test 4 Failed: Fields not archived.");
    
    const archivedRecords = await KnowledgeRecord.find({ recordId, status: "archived" }).lean();
    console.log(`Archived fields: ${archivedRecords.length}. Expected 6 (4 original + 1 updated + 1 new).`);
    if (archivedRecords.length !== 6) throw new Error("Test 4 Failed: Incorrect archived field count.");

    console.log("Test 4 Passed: Soft Delete Archive");

    console.log("\n--- TEST 5: Audit Log Integrity ---");
    const auditCount = await KnowledgeAudit.countDocuments({ instituteId });
    // Creation (4) + Update (1 new, 1 modify->archive old + new version = 3 ops) + Archive (5 ops) = 12 ops total
    console.log(`Total audit entries: ${auditCount}`);
    if (auditCount < 10) throw new Error("Test 5 Failed: Insufficient audit logs.");
    console.log("Test 5 Passed: Audit Logs");

    console.log("\n✅ ALL TESTS PASSED SUCCESSFULLY!");

  } catch (err) {
    console.error("\n❌ TEST FAILED:");
    console.error(err.message);
  } finally {
    await mongoose.disconnect();
    console.log("Disconnected from MongoDB.");
  }
}

runTests();
