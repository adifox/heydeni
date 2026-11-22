import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { ownHotel } from "@/lib/hotels";
import { readKnowledge } from "@/lib/knowledge";
import { latestImport } from "@/lib/import-jobs";
import { importSummary } from "@/lib/information";
import { Dashboard } from "@/components/dashboard";
export const dynamic = "force-dynamic";
export default async function DashboardPage() {
  const user = await currentUser();
  if (!user) redirect("/");
  const hotel = await ownHotel(user.uid);
  const knowledge = hotel ? await readKnowledge(user.uid, hotel.id) : null;
  const job = hotel
    ? importSummary(await latestImport(user.uid, hotel.id))
    : null;
  return (
    <Dashboard
      email={user.email}
      hotel={hotel}
      initialKnowledge={knowledge}
      initialImport={job}
    />
  );
}
