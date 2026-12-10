import { AppNav } from "@/components/app-nav";
import { KbBrowser } from "@/components/kb/kb-browser";
import { XiaoyiAssistant } from "@/components/xiaoyi-assistant";

export default async function KbPage({ searchParams }: { searchParams: Promise<{ entry?: string }> }) {
  const { entry } = await searchParams;

  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-5xl px-4 py-8">
        <KbBrowser initialEntryId={entry ?? null} />
      </main>
      <XiaoyiAssistant context="kb" />
    </>
  );
}
