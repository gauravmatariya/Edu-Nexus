/**
 * create_superadmin.js
 * Run this script ONCE to automatically create the master Super Admin account.
 * 
 * Usage from the root folder:
 * node create_superadmin.js
 */

require('dotenv').config({ path: './.env' });
const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error("❌ Error: Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in backend/.env!");
  process.exit(1);
}



// 1. Initialize Supabase Admin Client
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});

async function setupSuperAdmin() {
  console.log("🚀 Setting up your Super Admin account on Supabase...");

  const adminEmail    = "admin@example.com";
  const adminPassword = "SuperAdmin@1234"; 

  try {
    // 2. Create the user in auth.users via Admin API (bypasses email confirmation)
    const { data: userData, error: userError } = await supabase.auth.admin.createUser({
      email: adminEmail,
      password: adminPassword,
      email_confirm: true,
    });

    if (userError) {
      if (userError.message.includes("already registered")) {
        console.log("ℹ️ User already exists in auth.users. Please check the DB manually.");
      } else {
        throw new Error(`Failed to create user: ${userError.message}`);
      }
      return;
    }

    const userId = userData.user.id;
    console.log(`✅ User created in auth.users (ID: ${userId})`);

    // 3. Create their profile in public.profiles with role = 'super_admin'
    const { error: profileError } = await supabase.from('profiles').insert({
      id: userId,
      username: "superadmin",
      full_name: "Master Super Admin",
      display_name: "Super Admin",
      email: adminEmail,
      role: "super_admin"
    });

    if (profileError) {
      throw new Error(`Failed to insert profile: ${profileError.message}`);
    }

    console.log(`✅ Profile created in public.profiles!`);
    console.log("\n🎉 YOU ARE READY TO GO! 🎉");
    console.log(`Email:    ${adminEmail}`);
    console.log(`Password: ${adminPassword}`);
    console.log("\nYou can now delete this script if you want.");

  } catch (err) {
    console.error("❌ Setup failed:", err.message);
  }
}

setupSuperAdmin();
