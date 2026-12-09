"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { createClient } from "@/lib/supabase/client";
import { safeRedirectPath } from "@/lib/auth-routes";
import { isWeChatUA } from "@/lib/wechat";

const TEST_ACCOUNTS = [
  { email: "test1@yijian.com", label: "体验账号 · 主持人视角" },
  { email: "test2@yijian.com", label: "体验账号 · 居民视角" },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [redirectTo, setRedirectTo] = useState("/");
  const [wechat, setWechat] = useState(false);
  const [wechatNickname, setWechatNickname] = useState("");
  const [wechatPhone, setWechatPhone] = useState("");
  const [wechatBusy, setWechatBusy] = useState(false);
  const [wechatMessage, setWechatMessage] = useState<string | null>(null);

  useEffect(() => {
    // 用 location 而不是 useSearchParams，避免整页被迫进入 Suspense 边界
    const target = new URLSearchParams(window.location.search).get("redirectTo");
    setRedirectTo(safeRedirectPath(target));
    // 电脑上可用 ?wechat=1 预览微信极速体验；真机微信内自动识别
    setWechat(isWeChatUA(window.navigator.userAgent) || new URLSearchParams(window.location.search).get("wechat") === "1");
  }, []);

  function enterRoom() {
    router.replace(redirectTo);
    router.refresh();
  }

  async function login(loginEmail: string, loginPassword: string) {
    setBusy(true);
    setMessage(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      if (error) {
        setMessage(
          error.message === "Invalid login credentials"
            ? "邮箱或密码不正确。若是新账号，请点击“注册并登录”；体验账号可联系管理员开通。"
            : `登录失败：${error.message}`
        );
        return;
      }
      enterRoom();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "登录失败");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    await login(email, password);
  }

  async function quickJoin() {
    if (!wechatNickname.trim() || wechatPhone.replace(/\D/g, "").length < 4) {
      setWechatMessage("请填写称呼和手机号后四位，用于区分同名邻居。");
      return;
    }
    setWechatBusy(true);
    setWechatMessage(null);
    try {
      const issueMatch = redirectTo.match(/\/issue\/([0-9a-fA-F-]{36})/);
      const response = await fetch("/api/auth/wechat-quick", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(new URLSearchParams(window.location.search).get("wechat") === "1"
            ? { "x-yijian-wechat-demo": "1" }
            : {}),
        },
        body: JSON.stringify({
          nickname: wechatNickname,
          phone_tail: wechatPhone,
          issue_id: issueMatch?.[1] ?? null,
        }),
      });
      const payload = (await response.json()) as {
        email?: string;
        password?: string;
        message?: string;
        error?: string;
      };
      if (!response.ok || !payload.email || !payload.password) {
        throw new Error(payload.message ?? payload.error ?? "极速进入失败");
      }
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: payload.email,
        password: payload.password,
      });
      if (error) throw new Error(`自动登录失败：${error.message}`);
      enterRoom();
    } catch (error) {
      setWechatMessage(error instanceof Error ? error.message : "极速进入失败");
    } finally {
      setWechatBusy(false);
    }
  }

  async function signUp() {
    if (!email.trim() || !password) {
      setMessage("请先填写邮箱和至少 6 位密码。");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { display_name: email.split("@")[0] || "居民" } },
      });
      if (error) {
        setMessage(`注册失败：${error.message}`);
        return;
      }
      if (data.session) {
        enterRoom();
        return;
      }
      setMessage("注册成功。当前项目未返回登录会话，请使用刚注册的账号密码直接登录。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "注册失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-md px-4 py-12">
        <h1 className="text-xl font-semibold">登录议见</h1>
        <p className="mt-1 text-sm text-black/50">
          使用 Supabase Auth 邮箱和密码登录，无需接收邮件。
          {redirectTo !== "/" && (
            <span className="mt-1 block text-xs text-orange-700">登录后将自动回到你刚才访问的页面。</span>
          )}
        </p>

        {wechat && (
          <section
            data-testid="wechat-quick-join"
            className="mt-5 rounded-2xl border-2 border-teal-500 bg-white p-4 shadow-sm"
          >
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-teal-700 px-2 py-0.5 text-[11px] text-white">微信环境</span>
              <h2 className="text-sm font-semibold text-teal-900">极速进入议事，不用记密码</h2>
            </div>
            <p className="mt-1 text-xs leading-5 text-stone-500">
              填一个称呼和手机号后四位即可。系统会为你建一个临时议事身份，下次用同样的后四位回来还是你。
            </p>
            <div className="mt-3 grid gap-2">
              <input
                value={wechatNickname}
                onChange={(event) => setWechatNickname(event.target.value)}
                maxLength={20}
                placeholder="怎么称呼您？例如：张大爷"
                className="w-full rounded-xl border border-teal-200 px-3 py-2.5 text-sm outline-none focus:border-teal-500"
              />
              <input
                value={wechatPhone}
                onChange={(event) => setWechatPhone(event.target.value)}
                inputMode="numeric"
                maxLength={11}
                placeholder="手机号后四位，例如：1234"
                className="w-full rounded-xl border border-teal-200 px-3 py-2.5 text-sm outline-none focus:border-teal-500"
              />
              <button
                type="button"
                disabled={wechatBusy}
                onClick={() => void quickJoin()}
                className="w-full rounded-xl bg-teal-700 px-4 py-3 text-sm font-medium text-white disabled:opacity-50"
              >
                {wechatBusy ? "正在进入…" : "一键进入议见厅 →"}
              </button>
            </div>
            {wechatMessage && (
              <p className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs leading-5 text-amber-900">{wechatMessage}</p>
            )}
          </section>
        )}

        <details open={!wechat} className="mt-6">
          <summary className={wechat ? "cursor-pointer text-sm text-stone-500" : "hidden"}>
            我是居委会 / 使用邮箱账号登录
          </summary>

        <div className="mt-6 rounded-2xl border border-teal-200 bg-teal-50 p-4">
          <h2 className="text-sm font-medium text-teal-900">体验账号一键登录</h2>
          <p className="mt-1 text-xs leading-5 text-teal-800/70">
            无需注册，点击下方账号即可分别体验主持人、居民两种视角。密码统一为 123456。
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {TEST_ACCOUNTS.map((account) => (
              <button
                key={account.email}
                type="button"
                disabled={busy}
                onClick={() => {
                  setEmail(account.email);
                  setPassword("123456");
                  void login(account.email, "123456");
                }}
                className="rounded-xl border border-teal-300 bg-white px-3 py-2 text-left text-xs text-teal-900 hover:border-teal-500 disabled:opacity-50"
              >
                <span className="block font-medium">{account.label}</span>
                <span className="mt-0.5 block text-[11px] text-teal-700/70">{account.email}</span>
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={submit} className="mt-6 space-y-3">
          <label className="block text-xs text-black/55">
            邮箱
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
            />
          </label>
          <label className="block text-xs text-black/55">
            密码
            <input
              type="password"
              autoComplete="current-password"
              required
              minLength={6}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="至少 6 位"
              className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-orange-600 px-3 py-2 text-sm text-white hover:bg-orange-700 disabled:opacity-50"
          >
            {busy ? "处理中…" : "登录"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void signUp()}
            className="w-full rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm text-stone-700 hover:border-orange-400 disabled:opacity-50"
          >
            注册并登录
          </button>
        </form>
        {message && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm leading-6 text-amber-900">{message}</p>}
        </details>
      </main>
    </>
  );
}
