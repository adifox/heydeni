import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { ownedHotels } from "@/lib/hotels";
import { readKnowledge } from "@/lib/knowledge";
import { latestImport } from "@/lib/import-jobs";
import { importSummary } from "@/lib/information";
import { Dashboard } from "@/components/dashboard";
import { chatAIConfig } from "@/lib/deni-provider";
import { appConfig } from "@/lib/app-config";
export const dynamic = "force-dynamic";
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ hotel?: string | string[] }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/");
  const webImportEnabled = appConfig().mode === "emulator";
  const hotels = await ownedHotels(user.uid);
  const { hotel: selectedId } = await searchParams;
  const adding = selectedId === "nuevo";
  const hotel = adding
    ? null
    : selectedId === undefined
      ? (hotels[0] ?? null)
      : hotels.find(({ id }) => id === selectedId);
  if (hotel === undefined) notFound();
  const [knowledge, job] = hotel
    ? await Promise.all([
        readKnowledge(user.uid, hotel.id),
        webImportEnabled ? latestImport(user.uid, hotel.id) : null,
      ])
    : [null, null];
  return (
    <Dashboard
      key={hotel?.id ?? "nuevo"}
      email={user.email}
      hotels={hotels.map(({ id, name, website }) => ({ id, name, website }))}
      hotel={hotel}
      initialKnowledge={knowledge}
      initialImport={importSummary(job)}
      webImportEnabled={webImportEnabled}
      chatAIEnabled={Boolean(chatAIConfig())}
    />
  );
}
