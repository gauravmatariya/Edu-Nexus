/**
 * tests/fixtures/users.js — Realistic test user fixtures for EduNexus.
 *
 * Usage:
 *   const { users, createTestUsers } = require("../fixtures/users");
 *   await createTestUsers();
 */

const bcrypt = require("bcryptjs");
const crypto = require("crypto");

const PASSWORD        = "TestPassword@123";
const HASHED_PASSWORD = bcrypt.hashSync(PASSWORD, 10);

const users = {
  superAdmin: {
    userId:        crypto.randomUUID(),
    name:          "Super Admin",
    username:      "super_admin_test",
    email:         "super@edunexus.test",
    password:      HASHED_PASSWORD,
    role:          "super_admin",
    instituteName: "",
    department:    "",
    permissions:   [],
    sessions:      [],
    failedLoginAttempts: 0,
    lockedUntil:   null,
  },
  universityAdmin: {
    userId:        crypto.randomUUID(),
    name:          "University Admin",
    username:      "university_admin_test",
    email:         "uniadmin@edunexus.test",
    password:      HASHED_PASSWORD,
    role:          "university_admin",
    instituteName: "UVPCE",
    department:    "",
    permissions:   [],
    sessions:      [],
    failedLoginAttempts: 0,
    lockedUntil:   null,
  },
  instituteAdminUVPCE: {
    userId:        crypto.randomUUID(),
    name:          "Institute Admin UVPCE",
    username:      "inst_admin_uvpce",
    email:         "instadmin@uvpce.test",
    password:      HASHED_PASSWORD,
    role:          "institute_admin",
    instituteName: "UVPCE",
    department:    "",
    permissions:   [],
    sessions:      [],
    failedLoginAttempts: 0,
    lockedUntil:   null,
  },
  instituteAdminBSPP: {
    userId:        crypto.randomUUID(),
    name:          "Institute Admin BSPP",
    username:      "inst_admin_bspp",
    email:         "instadmin@bspp.test",
    password:      HASHED_PASSWORD,
    role:          "institute_admin",
    instituteName: "BSPP",
    department:    "",
    permissions:   [],
    sessions:      [],
    failedLoginAttempts: 0,
    lockedUntil:   null,
  },
  admin: {
    userId:        crypto.randomUUID(),
    name:          "Admin User",
    username:      "admin_test",
    email:         "admin@edunexus.test",
    password:      HASHED_PASSWORD,
    role:          "admin",
    instituteName: "UVPCE",
    department:    "CE",
    permissions:   [],
    sessions:      [],
    failedLoginAttempts: 0,
    lockedUntil:   null,
  },
  facultyCE: {
    userId:        crypto.randomUUID(),
    name:          "Faculty CE",
    username:      "faculty_ce_test",
    email:         "faculty_ce@uvpce.test",
    password:      HASHED_PASSWORD,
    role:          "faculty",
    instituteName: "UVPCE",
    department:    "CE",
    permissions:   [],
    sessions:      [],
    failedLoginAttempts: 0,
    lockedUntil:   null,
  },
  facultyIT: {
    userId:        crypto.randomUUID(),
    name:          "Faculty IT",
    username:      "faculty_it_test",
    email:         "faculty_it@uvpce.test",
    password:      HASHED_PASSWORD,
    role:          "faculty",
    instituteName: "UVPCE",
    department:    "IT",
    permissions:   [],
    sessions:      [],
    failedLoginAttempts: 0,
    lockedUntil:   null,
  },
  student: {
    userId:        crypto.randomUUID(),
    name:          "Student User",
    username:      "student_test",
    email:         "student@uvpce.test",
    password:      HASHED_PASSWORD,
    role:          "student",
    instituteName: "UVPCE",
    department:    "CE",
    enrollment_no: "22CE001",
    permissions:   [],
    sessions:      [],
    failedLoginAttempts: 0,
    lockedUntil:   null,
  },
};

/**
 * Seed all test users into the provided Mongoose User model.
 */
async function createTestUsers(UserModel) {
  const created = {};
  for (const [key, data] of Object.entries(users)) {
    created[key] = await UserModel.create(data);
  }
  return created;
}

module.exports = { users, PASSWORD, createTestUsers };
