import type { Metadata } from "next";

import { MyFavorites } from "@/components/favorites/MyFavorites";

export const metadata: Metadata = { title: "My favorites · Breaking Bread" };

export default function FavoritesPage() {
  return <MyFavorites />;
}
