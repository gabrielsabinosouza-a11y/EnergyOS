import { buildDashboardSnapshot } from "../src/lib/db/dashboard";
const pid = process.env.DEV_PROFILE_ID || "";
buildDashboardSnapshot(pid, "Dev", "dev@local", "user").then(s => {
  console.log("OK streak:", JSON.stringify(s.streak));
  process.exit(0);
}).catch(e => { console.error("FAIL:", e); process.exit(1); });
