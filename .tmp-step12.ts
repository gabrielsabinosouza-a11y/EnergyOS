import { getUserLeagueSnapshot } from "./src/lib/db/league-new";
import { getRecaps } from "./src/lib/db/recap";
import { getGardenEntries } from "./src/lib/db/focus";
import { spMonthStartIso, spMonthEndIso } from "./src/lib/db/recap";

const PROFILE = process.env.DEV_PROFILE_ID!;

async function main() {
  const snapshot = await getUserLeagueSnapshot(PROFILE);
  console.log("Liga page currentTier:", snapshot.currentTier);

  const recaps = await getRecaps(PROFILE);
  const current = recaps.find((r) => r.recapMonth === "2026-12-01");
  console.log("Recap leagueTier:", current?.leagueTier, "| gardenCount:", current?.gardenCount);

  const entries = await getGardenEntries(PROFILE);
  const start = new Date(spMonthStartIso("2026-12-01")).getTime();
  const end = new Date(spMonthEndIso("2026-12-01")).getTime();
  const month = entries.filter((e) => {
    const t = new Date(e.plantedAt).getTime();
    return t >= start && t < end;
  });
  const year = entries.filter((e) => e.plantedAt.startsWith("2026"));
  console.log("Garden page month entries:", month.length, "| year entries:", year.length);
}

void main();
