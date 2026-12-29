import { StorymapPublicViewer } from "@/components/storymap/StorymapPublicViewer";

type Props = { params: Promise<{ slug: string }> };

export default async function PublicStorymapPage({ params }: Props) {
  const { slug } = await params;
  return <StorymapPublicViewer slug={slug} />;
}
