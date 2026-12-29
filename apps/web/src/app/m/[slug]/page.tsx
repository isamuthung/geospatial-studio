import { PublishedMapViewer } from "@/components/publish/PublishedMapViewer";

type Ctx = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ v?: string }>;
};

export default async function PublishedMapPage({ params, searchParams }: Ctx) {
  const { slug } = await params;
  const { v } = await searchParams;
  return <PublishedMapViewer slug={slug} version={v} />;
}
