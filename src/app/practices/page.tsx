import { redirect } from "next/navigation";

/** 第六十四阶段：案例库/判例库收进议小伴能力层，不再占主导航。 */
export default function PracticesRedirectPage() {
  redirect("/messages?c=companion&tool=precedent");
}
