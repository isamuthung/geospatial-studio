import { redirect } from "next/navigation";

export default function ArchivedPage() {
  redirect("/home?folder=archived");
}
