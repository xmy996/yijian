"use client";

import Link from "next/link";
import { useEffect } from "react";

/** 全局错误边界：不让居民看到 500 代码栈，给出可执行的两条路 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // 只记录到控制台，避免把敏感堆栈渲染到页面
    console.error("页面渲染异常", error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="text-5xl">🫖</div>
      <h1 className="mt-4 text-xl font-semibold text-stone-800">抱歉，网络开小差了</h1>
      <p className="mt-2 text-sm leading-6 text-stone-500">
        页面暂时没能加载出来。你填写的内容已自动保存在本机，不会丢失。可以重试，或先回首页。
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-full bg-orange-600 px-5 py-2 text-sm text-white hover:bg-orange-700"
        >
          重试加载
        </button>
        <Link
          href="/"
          className="rounded-full border border-stone-300 bg-white px-5 py-2 text-sm text-stone-700 hover:border-stone-500"
        >
          返回首页
        </Link>
      </div>
    </main>
  );
}
