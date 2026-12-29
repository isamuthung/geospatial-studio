import { PublishedCollectionViewer } from "@/components/publish/PublishedCollectionViewer";

type Ctx = { params: Promise<{ slug: string }> };

export default async function PublishedCollectionPage({ params }: Ctx) {
  const { slug } = await params;
  return <PublishedCollectionViewer slug={slug} />;
}
