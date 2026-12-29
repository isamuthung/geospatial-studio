import { redirect } from "next/navigation";

type Props = { searchParams: Promise<{ tab?: string }> };

/** Storymaps live under Home → Exports → Storymap. */
export default async function StorymapsPage({ searchParams }: Props) {
  const { tab } = await searchParams;
  const raw = (tab || "unpublished").toLowerCase();
  const sm =
    raw === "published" ? "published" : "unpublished";
  redirect(`/home/exports?tab=storymap&sm=${sm}`);
}
