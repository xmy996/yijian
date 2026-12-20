import { redirect } from "next/navigation";

/** 第六十四阶段：智库收进议小伴能力层，不再占主导航。 */
export default function KbRedirectPage() {
  redirect("/messages?c=companion&tool=kb");
}
