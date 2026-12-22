const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {defineString} = require("firebase-functions/params");
const admin = require("firebase-admin");
admin.initializeApp();
const db = admin.database();
const ADMIN_EMAIL = defineString("TRIPORA_ADMIN_EMAIL");

exports.bootstrapAdmin = onCall({enforceAppCheck: false}, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in with Google first.");
  const user = await admin.auth().getUser(request.auth.uid);
  const provider = (user.providerData || []).some(p => p.providerId === "google.com");
  const email = String(user.email || "").toLowerCase();
  if (!provider || !user.emailVerified || email !== ADMIN_EMAIL.value().toLowerCase()) {
    return {isAdmin: false};
  }
  await admin.auth().setCustomUserClaims(user.uid, {triporaAdmin: true});
  return {isAdmin: true};
});
function requireAdmin(request) {
  if (!request.auth || request.auth.token.triporaAdmin !== true) throw new HttpsError("permission-denied", "Tripora administrator access required.");
}
exports.adminOverview = onCall(async (request) => {
  requireAdmin(request);
  const snap = await db.ref("rides").get();
  const all = snap.val() || {}; const trips = []; let memberCount = 0, expenseCount = 0;
  for (const [code, ride] of Object.entries(all)) {
    const members = ride.members || {}; const expenses = ride.expenses || {};
    memberCount += Object.keys(members).length; expenseCount += Object.keys(expenses).length;
    trips.push({code, name: ride.trip?.name || code, members: Object.keys(members).length, expenses: Object.keys(expenses).length, createdAt: ride.trip?.createdAt || null});
  }
  trips.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
  const users = []; let pageToken; do { const page = await admin.auth().listUsers(1000, pageToken); for (const u of page.users) users.push({uid:u.uid,email:u.email||null,disabled:u.disabled}); pageToken = page.pageToken; } while (pageToken && users.length < 5000);
  return {tripCount: trips.length, memberCount, expenseCount, trips: trips.slice(0,100), users: users.slice(0,200)};
});
exports.adminDeleteTrip = onCall(async (request) => {
  requireAdmin(request);
  const code = String(request.data?.code || "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0,20);
  if (!code) throw new HttpsError("invalid-argument", "A valid trip code is required.");
  await db.ref(`rides/${code}`).remove();
  return {deleted: true, code};
});

exports.adminSetUserDisabled = onCall(async (request) => {
  requireAdmin(request);
  const uid = String(request.data?.uid || "");
  if (!uid || uid === request.auth.uid) throw new HttpsError("invalid-argument", "A different user UID is required.");
  await admin.auth().updateUser(uid, {disabled: request.data.disabled === true});
  return {updated: true};
});
exports.adminExportBackup = onCall({timeoutSeconds: 300, memory: "1GiB"}, async (request) => {
  requireAdmin(request);
  const snap = await db.ref("rides").get();
  return {exportedAt: new Date().toISOString(), rides: snap.val() || {}};
});
