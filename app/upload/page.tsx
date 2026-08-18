import { redirect } from "next/navigation";
import { localePath } from "@/lib/i18n/config";
import { getRequestLocale } from "@/lib/i18n/server";

export default async function UploadPage() {
  redirect(localePath("/create", await getRequestLocale()));
}
