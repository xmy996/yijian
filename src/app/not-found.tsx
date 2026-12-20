import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="text-5xl">🍂</div>
      <h1 className="mt-4 text-xl font-semibold text-stone-800">您访问的页面不存在</h1>
      <p className="mt-2 text-sm leading-6 text-stone-500">
        可能是链接被撤回、议题已归档，或者地址输入有误。
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/issues"
          className="rounded-full bg-orange-600 px-5 py-2 text-sm text-white hover:bg-orange-700"
        >
          回会话列表
        </Link>
        <Link
          href="/me/companion?tool=kb"
          className="rounded-full border border-stone-300 bg-white px-5 py-2 text-sm text-stone-700 hover:border-stone-500"
        >
          问议小伴
        </Link>
      </div>
    </main>
  );
}
