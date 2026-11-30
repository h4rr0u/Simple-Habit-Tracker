import { ProfileView } from "@/components/profile-view";
import { loadProfileStats } from "@/app/profile/profile-data";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const stats = await loadProfileStats(new Date());

  return <ProfileView stats={stats} />;
}
