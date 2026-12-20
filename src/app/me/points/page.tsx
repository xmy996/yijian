import { redirect } from "next/navigation";

/** 第六十四阶段：积分商城收进议小伴能力层，不再占主导航。 */
export default function PointsRedirectPage() {
  redirect("/messages?c=companion&tool=points");
}
