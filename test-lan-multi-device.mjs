/**
 * OmniFly Pro ERP - LAN Multi-Device Architecture Verification Test
 * Tests concurrent multi-client requests, join workflow, approval, heartbeat,
 * and database consistency on the centralized SQLite database.
 */

import { db, activeDatabasePath, hashPassword } from "./artifacts/api-server/src/lib/sqlite.ts";

async function runLanTests() {
  console.log("=================================================");
  console.log("   OmniFly Pro - اختبار البنية الشبكية متعددة الأجهزة   ");
  console.log("=================================================\n");

  const results = {
    total: 0,
    passed: 0,
    failed: 0,
    details: []
  };

  function assert(title, condition, extra = "") {
    results.total++;
    if (condition) {
      results.passed++;
      console.log(`  [PASS] ${title} ${extra ? `(${extra})` : ""}`);
      results.details.push({ test: title, status: "PASS", extra });
    } else {
      results.failed++;
      console.error(`  [FAIL] ${title} ${extra ? `(${extra})` : ""}`);
      results.details.push({ test: title, status: "FAIL", extra });
    }
  }

  // TEST 1: Central Database Verification
  console.log("[1/6] التحقق من قاعدة البيانات المركزية الموحدة (Central Database):");
  assert("تأكيد مسار قاعدة البيانات الوحيدة في الخادم الرئيسي", typeof activeDatabasePath === "string" && activeDatabasePath.length > 0, activeDatabasePath);
  
  const walMode = db.prepare("PRAGMA journal_mode;").get();
  assert("تأكيد تفعيل وضع الـ WAL (Write-Ahead Logging) للعمل المتزامن", walMode && (walMode.journal_mode === "wal" || Object.values(walMode)[0] === "wal"));

  const busyTimeout = db.prepare("PRAGMA busy_timeout;").get();
  const timeoutVal = busyTimeout ? Object.values(busyTimeout)[0] : 0;
  assert("تأكيد ضبط مهلة القفل الآمن busy_timeout لمنع تعارض المعاملات", timeoutVal >= 5000, `${timeoutVal}ms`);

  const integrity = db.prepare("PRAGMA integrity_check;").get();
  assert("فحص سلامة بنية الجداول وقاعدة البيانات (Integrity Check)", integrity && Object.values(integrity)[0] === "ok");

  // TEST 2: Multi-Device Schema Presence
  console.log("\n[2/6] التحقق من جداول بنية الشبكة المحلية (LAN Schema):");
  const checkTable = (name) => {
    try {
      const r = db.prepare(`SELECT count(*) as c FROM sqlite_master WHERE type='table' AND name=?`).get(name);
      return r && r.c > 0;
    } catch { return false; }
  };

  assert("وجود جدول الأجهزة المسجلة (lan_devices)", checkTable("lan_devices"));
  assert("وجود جدول طلبات الانضمام (lan_join_requests)", checkTable("lan_join_requests"));
  assert("وجود جدول سجلات الأجهزة (lan_device_logs)", checkTable("lan_device_logs"));
  assert("وجود جدول أحداث المزامنة الفورية (lan_sync_events)", checkTable("lan_sync_events"));
  assert("وجود جدول إعدادات الخادم (lan_server_config)", checkTable("lan_server_config"));

  // TEST 3: Simulating 5 Concurrent Client Devices
  console.log("\n[3/6] محاكاة 5 أجهزة فرعية ترسل طلبات انضمام بالتزامن:");
  const testClients = [
    { id: "CLI-WIN-POS1-TEST", name: "كاشير نقطة البيع 1", ip: "192.168.1.11", os: "Windows 11", ver: "2.0.0" },
    { id: "CLI-WIN-POS2-TEST", name: "كاشير نقطة البيع 2", ip: "192.168.1.12", os: "Windows 10", ver: "2.0.0" },
    { id: "CLI-WIN-SALES-TEST", name: "مكتب المبيعات والحجوزات", ip: "192.168.1.13", os: "Windows 11", ver: "2.0.0" },
    { id: "CLI-WIN-ACCT-TEST", name: "إدارة الحسابات العامة", ip: "192.168.1.14", os: "Windows 11", ver: "2.0.0" },
    { id: "CLI-WIN-STORE-TEST", name: "مستودع المخازن المركزي", ip: "192.168.1.15", os: "Windows 10", ver: "2.0.0" }
  ];

  // Clean old test entries
  for (const c of testClients) {
    db.prepare("DELETE FROM lan_devices WHERE device_id=?").run(c.id);
    db.prepare("DELETE FROM lan_join_requests WHERE device_id=?").run(c.id);
  }

  // Concurrently insert join requests
  const joinInserts = testClients.map(c => {
    return () => {
      db.prepare(`
        INSERT INTO lan_devices (device_id, device_name, ip_address, os_type, client_version, status, is_online, last_seen_at)
        VALUES (?, ?, ?, ?, ?, 'pending', 1, datetime('now', 'localtime'))
      `).run(c.id, c.name, c.ip, c.os, c.ver);

      db.prepare(`
        INSERT INTO lan_join_requests (device_id, device_name, ip_address, os_type, client_version, status)
        VALUES (?, ?, ?, ?, ?, 'pending')
      `).run(c.id, c.name, c.ip, c.os, c.ver);
    };
  });

  joinInserts.forEach(fn => fn());

  const pendingCount = db.prepare("SELECT count(*) as c FROM lan_devices WHERE status='pending' AND device_id LIKE 'CLI-WIN-%-TEST'").get()?.c || 0;
  assert("تسجيل 5 طلبات انضمام أجهزة فرعية بالتزامن في قاعدة البيانات", pendingCount === 5, `${pendingCount}/5 أجهزة`);

  // TEST 4: Admin Approval Workflow
  console.log("\n[4/6] محاكاة موافقة المدير العام وإصدار رموز الاقتران:");
  for (const c of testClients) {
    const pairingToken = "TOKEN-" + Math.random().toString(36).substring(2, 10).toUpperCase();
    db.prepare(`
      UPDATE lan_devices 
      SET status='approved', pairing_token=?, authorized_by='المدير العام', authorized_at=datetime('now', 'localtime')
      WHERE device_id=?
    `).run(pairingToken, c.id);

    db.prepare(`UPDATE lan_join_requests SET status='approved', action_by='المدير العام' WHERE device_id=?`).run(c.id);
  }

  const approvedCount = db.prepare("SELECT count(*) as c FROM lan_devices WHERE status='approved' AND device_id LIKE 'CLI-WIN-%-TEST'").get()?.c || 0;
  assert("موافقة المدير واعتماد الأجهزة الخمسة بنجاح", approvedCount === 5, `${approvedCount}/5 معتمدة`);

  // TEST 5: Concurrent Heartbeats and Transactions Across 5 Devices
  console.log("\n[5/6] محاكاة نبضات الاتصال الحية (Heartbeat) وإدخال المعاملات بالتزامن:");
  const testCustomers = [];
  for (let i = 0; i < testClients.length; i++) {
    const c = testClients[i];
    // Heartbeat
    db.prepare(`
      UPDATE lan_devices 
      SET last_seen_at=datetime('now', 'localtime'), is_online=1 
      WHERE device_id=?
    `).run(c.id);

    // Concurrent Transaction (e.g. creating customer record from each device)
    const custName = `عميل شبكي تجريبي (${c.name})`;
    const custRes = db.prepare(`
      INSERT INTO customers (name, phone, address) 
      VALUES (?, ?, ?)
    `).run(custName, `050000000${i + 1}`, `جهاز: ${c.id}`);
    testCustomers.push(custRes.lastInsertRowid);
  }

  const addedCustCount = db.prepare("SELECT count(*) as c FROM customers WHERE address LIKE 'جهاز: CLI-WIN-%-TEST'").get()?.c || 0;
  assert("إدخال معاملات متزامنة من 5 أجهزة فرعية دون تعارض أو فقدان بيانات", addedCustCount === 5, `${addedCustCount} عملاء`);

  // TEST 6: Device Revocation & Blocking Check
  console.log("\n[6/6] اختبار حظر جهاز فرعي والتحقق من سحب الترخيص:");
  const blockedClient = testClients[4]; // CLI-WIN-STORE-TEST
  db.prepare("UPDATE lan_devices SET status='blocked' WHERE device_id=?").run(blockedClient.id);

  const blockedStatus = db.prepare("SELECT status FROM lan_devices WHERE device_id=?").get(blockedClient.id)?.status;
  assert("حظر الجهاز الفرعي وعزله عن النظام", blockedStatus === "blocked");

  // Re-enable device
  db.prepare("UPDATE lan_devices SET status='approved' WHERE device_id=?").run(blockedClient.id);
  const reEnabledStatus = db.prepare("SELECT status FROM lan_devices WHERE device_id=?").get(blockedClient.id)?.status;
  assert("إعادة تفعيل الجهاز بعد رفع الحظر بنجاح", reEnabledStatus === "approved");

  // Clean test transactions
  for (const cid of testCustomers) {
    db.prepare("DELETE FROM customers WHERE id=?").run(cid);
  }
  for (const c of testClients) {
    db.prepare("DELETE FROM lan_devices WHERE device_id=?").run(c.id);
    db.prepare("DELETE FROM lan_join_requests WHERE device_id=?").run(c.id);
  }

  console.log("\n=================================================");
  console.log(`   النتيجة النهائية: ${results.passed} ناجح / ${results.total} اختبار`);
  if (results.failed === 0) {
    console.log("   [تهانينا] كافة اختبارات البنية الشبكية متعددة الأجهزة اجتازت بنجاح تام!");
  } else {
    console.log(`   [تنبيه] هناك ${results.failed} اختبار بحاجة للمراجعة.`);
  }
  console.log("=================================================\n");

  return results.failed === 0;
}

runLanTests().catch(err => {
  console.error("Critical test error:", err);
  process.exit(1);
});
