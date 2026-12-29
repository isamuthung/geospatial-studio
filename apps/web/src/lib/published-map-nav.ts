/** Deep-link into Home or Group published-map management. */

export function projectGroupId(project: {
  group_id?: string | null;
  collab_group_ids?: string[] | null;
}): string | null {
  const direct = project.group_id?.trim();
  if (direct) return direct;
  const shared = project.collab_group_ids?.find((id) => id?.trim());
  return shared || null;
}

export function publishedMapManageHref(opts: {
  slug: string;
  groupId?: string | null;
}): string {
  const slug = opts.slug.trim();
  if (opts.groupId) {
    const q = new URLSearchParams();
    q.set("group", opts.groupId);
    q.set("section", "maps");
    q.set("slug", slug);
    q.set("manage", "1");
    return `/home/groups?${q.toString()}`;
  }
  const q = new URLSearchParams();
  q.set("tab", "published-maps");
  q.set("slug", slug);
  q.set("manage", "1");
  return `/home/exports?${q.toString()}`;
}
