import Link from "next/link";
import { getFavorites } from "@/lib/db";
import { FavoritesScreen } from "@/components/favorites-screen";
import { Icon, PageTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

/** Bottom-nav Favorites: one tap + a meal adds it to today. My foods lives behind the link. */
export default async function FavoritesPage() {
  const favorites = await getFavorites();
  return (
    <main className="mx-auto max-w-md px-4 pb-28">
      <PageTitle title="Favorites" sub={`${favorites.length} saved`} action={
        <Link href="/foods" className="press mb-1 flex min-h-10 items-center gap-1 rounded-full bg-surface px-4 text-sm font-semibold text-accent-ink shadow-card">
          <Icon name="foods" className="h-4 w-4" /> My foods
        </Link>
      } />
      <FavoritesScreen favorites={favorites} />
    </main>
  );
}
