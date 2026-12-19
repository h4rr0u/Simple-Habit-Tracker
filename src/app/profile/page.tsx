import { connection } from "next/server";

import { ProfileView } from "@/components/profile-view";
import { loadCachedProfileStats } from "@/app/profile/profile-data";

export default async function ProfilePage() {
  // Render per request (the stats are cached in-process for 60 seconds) instead
  // of prerendering at build time.
  await connection();
  const stats = await loadCachedProfileStats(new Date());

  return <ProfileView stats={stats} />;
}
