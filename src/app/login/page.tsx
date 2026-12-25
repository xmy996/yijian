"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { createClient } from "@/lib/supabase/client";
import { safeRedirectPath } from "@/lib/auth-routes";
import { isWeChatUA } from "@/lib/wechat";
import { XiaoyiFace } from "@/components/room/xiaoyi-mascot";
import { REGION_TREE } from "@/lib/community-regions";
import {
  cleanCommunityName,
  communityCreatedMessage,
  communityNameCheck,
  joinSubmittedMessage,
  validateEmailInput,
  validatePasswordInput,
} from "@/lib/onboarding";

interface PublicIssueItem {
  id: string;
  title: string;
  summary: string;
  stage: string;
}

interface CommunityItem {
  id: string;
  name: string;
  province: string;
  city: string;
  district: string;
  region_label: string;
  is_builtin?: boolean;
}

type GuideStep = "role" | "community" | "create" | "auth" | "done";

interface PendingIntent {
  mode: "join" | "create";
  community_id?: string;
  community_name?: string;
  name?: string;
  province?: string;
  city?: string;
  district?: string;
  building?: string;
}

const TEST_ACCOUNTS = [
  { email: "test1@yijian.com", label: "体验账号 · 主持人视角（阳光花园演示社区）" },
  { email: "test2@yijian.com", label: "体验账号 · 居民视角（阳光花园演示社区）" },
];

const PENDING_KEY = "yijian.pending.community.intent.v2";

function humanAuthError(message: string): string {
  const text = message.toLowerCase();
  if (text.includes("invalid login credentials")) return "邮箱或密码好像对不上。再检查一下，或者点“注册并登录”重新开始。";
  if (text.includes("already registered") || text.includes("already been registered")) return "这个邮箱已经注册过了，直接点“登录”就行。";
  if (text.includes("password should be") || text.includes("at least 6")) return "密码至少 6 位，再想一个更好记的。";
  if (text.includes("unable to validate email") || text.includes("invalid email")) return "这个邮箱好像不太对，是不是少了个@？";
  if (text.includes("email not confirmed")) return "邮箱还没确认，先去邮箱点一下确认链接，再回来登录。";
  return `刚才没成功：${message}`;
}

export default function LoginPage() {
  const router = useRouter();
  // 总管家分步引导：先问住不住本小区 → 选小区/申请加入或创建 → 邮箱密码 → 下一步
  const [step, setStep] = useState<GuideStep>("role");
  const [roleChoice, setRoleChoice] = useState<"resident" | "visitor" | null>(null);
  const [province, setProvince] = useState("");
  const [city, setCity] = useState("");
  const [district, setDistrict] = useState("");
  const [communityQuery, setCommunityQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<CommunityItem[]>([]);
  const [selectedCommunity, setSelectedCommunity] = useState<CommunityItem | null>(null);
  const [intentMode, setIntentMode] = useState<"join" | "create">("join");
  const [newCommunityName, setNewCommunityName] = useState("");
  const [building, setBuilding] = useState("");
  const [authMode, setAuthMode] = useState<"signup" | "login">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailHint, setEmailHint] = useState<string | null>(null);
  const [passwordHint, setPasswordHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [doneText, setDoneText] = useState("");
  const [doneJoined, setDoneJoined] = useState(false);
  const [redirectTo, setRedirectTo] = useState("/messages");
  const [wechat, setWechat] = useState(false);
  const [wechatNickname, setWechatNickname] = useState("");
  const [wechatPhone, setWechatPhone] = useState("");
  const [wechatBusy, setWechatBusy] = useState(false);
  const [wechatMessage, setWechatMessage] = useState<string | null>(null);
  const [publicIssues, setPublicIssues] = useState<PublicIssueItem[]>([]);

  const provinceOptions = REGION_TREE.map((item) => item.province);
  const cityOptions = useMemo(
    () => REGION_TREE.find((item) => item.province === province)?.cities.map((item) => item.city) ?? [],
    [province]
  );
  const districtOptions = useMemo(
    () =>
      REGION_TREE.find((item) => item.province === province)?.cities.find((item) => item.city === city)?.districts ?? [],
    [province, city]
  );

  useEffect(() => {
    const target = new URLSearchParams(window.location.search).get("redirectTo");
    // 尊重 redirectTo；没有就默认进议事厅（/messages），不回到大厅原地打转
    setRedirectTo(safeRedirectPath(target, "/messages"));
    setWechat(isWeChatUA(window.navigator.userAgent) || new URLSearchParams(window.location.search).get("wechat") === "1");
    fetch("/api/public/issues", { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        if (payload && Array.isArray(payload.issues)) setPublicIssues(payload.issues as PublicIssueItem[]);
      })
      .catch(() => null);
  }, []);

  // 区域或关键词变化时查询小区名录；未登录也可搜索
  useEffect(() => {
    if (step !== "community") return;
    let active = true;
    const timer = window.setTimeout(() => {
      setSearching(true);
      const params = new URLSearchParams();
      if (communityQuery.trim()) params.set("q", communityQuery.trim());
      if (province) params.set("province", province);
      if (city) params.set("city", city);
      if (district) params.set("district", district);
      fetch(`/api/communities/search?${params.toString()}`, { cache: "no-store" })
        .then(async (response) => (response.ok ? await response.json() : null))
        .then((payload) => {
          if (active) setResults(Array.isArray(payload?.communities) ? (payload.communities as CommunityItem[]) : []);
        })
        .catch(() => {
          if (active) setResults([]);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [step, communityQuery, province, city, district]);

  function chooseResident() {
    setRoleChoice("resident");
    setStep("community");
  }

  function chooseVisitor() {
    setRoleChoice("visitor");
    setStep("community");
  }

  function selectJoin(community: CommunityItem) {
    setSelectedCommunity(community);
    setIntentMode("join");
    setStep("auth");
    setMessage(null);
  }

  function goCreate() {
    setIntentMode("create");
    setStep("create");
    setMessage(null);
  }

  function submitCreateChoice(event: FormEvent) {
    event.preventDefault();
    const check = communityNameCheck(newCommunityName);
    if (!check.ok) {
      setMessage(check.message);
      return;
    }
    setSelectedCommunity(null);
    setIntentMode("create");
    setMessage(null);
    setStep("auth");
  }

  async function submitIntent(intent: PendingIntent): Promise<{ status: string; joined: boolean; message: string }> {
    if (intent.mode === "create") {
      const response = await fetch("/api/community/membership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          name: intent.name,
          province: intent.province,
          city: intent.city,
          district: intent.district,
          building: intent.building || undefined,
        }),
      });
      const payload = (await response.json()) as {
        ok?: boolean;
        community_name?: string;
        community_id?: string;
        status?: string;
        message?: string;
        error?: string;
      };
      if (response.status === 409 && payload.community_id) {
        // 同名小区刚被别人创建：自动改走加入申请
        return submitIntent({
          mode: "join",
          community_id: payload.community_id,
          community_name: payload.community_name,
          building: intent.building,
        });
      }
      if (!response.ok || !payload.ok) throw new Error(payload.message ?? payload.error ?? "创建小区失败");
      const name = payload.community_name ?? intent.name ?? "新小区";
      return { status: payload.status ?? "joined", joined: true, message: communityCreatedMessage(name) };
    }
    const response = await fetch("/api/community/membership", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "apply",
        community_id: intent.community_id,
        building: intent.building || undefined,
      }),
    });
    const payload = (await response.json()) as {
      status?: string;
      community_name?: string;
      message?: string;
      error?: string;
    };
    if (!response.ok) throw new Error(payload.message ?? payload.error ?? "提交加入申请失败");
    const status = payload.status ?? "pending";
    const name = payload.community_name ?? intent.community_name ?? "该小区";
    return { status, joined: status === "joined", message: joinSubmittedMessage(name, status !== "joined") };
  }

  function currentIntent(): PendingIntent | null {
    if (intentMode === "create") {
      return {
        mode: "create",
        name: cleanCommunityName(newCommunityName),
        province,
        city,
        district,
        building,
      };
    }
    if (selectedCommunity) {
      return {
        mode: "join",
        community_id: selectedCommunity.id,
        community_name: selectedCommunity.name,
        building,
      };
    }
    return null;
  }

  /** 登录成功后的去向：无 redirectTo（默认 /messages）时进社区大群，其余按 redirectTo 回跳 */
  function afterLoginTarget(): string {
    if (redirectTo === "/" || redirectTo === "/messages") return "/messages?c=community";
    return redirectTo;
  }

  async function finishAfterAuth(intent: PendingIntent | null) {
    if (!intent) {
      router.replace(afterLoginTarget());
      router.refresh();
      return;
    }
    setBusy(true);
    try {
      const outcome = await submitIntent(intent);
      try {
        window.localStorage.removeItem(PENDING_KEY);
      } catch {
        // ignore
      }
      setDoneText(outcome.message);
      setDoneJoined(outcome.joined);
      setStep("done");
      setMessage(null);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "提交小区申请失败，请稍后重试");
      setStep("auth");
    } finally {
      setBusy(false);
    }
  }

  async function loginWith(loginEmail: string, loginPassword: string, bypassGuide = false) {
    setBusy(true);
    setMessage(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      if (error) {
        setMessage(humanAuthError(error.message));
        return;
      }
      if (bypassGuide) {
        router.replace(afterLoginTarget());
        router.refresh();
        return;
      }
      let intent = currentIntent();
      if (!intent) {
        try {
          const raw = window.localStorage.getItem(PENDING_KEY);
          if (raw) intent = JSON.parse(raw) as PendingIntent;
        } catch {
          // ignore
        }
      }
      await finishAfterAuth(intent);
    } catch (error) {
      setMessage(error instanceof Error ? `登录失败：${error.message}` : "登录失败，请稍后再试");
    } finally {
      setBusy(false);
    }
  }

  async function submitAuth(event: FormEvent) {
    event.preventDefault();
    const emailCheck = validateEmailInput(email);
    setEmailHint(emailCheck.message);
    const passwordCheck = validatePasswordInput(password);
    setPasswordHint(passwordCheck.message);
    if (!emailCheck.ok || !passwordCheck.ok) {
      setMessage(!emailCheck.ok ? emailCheck.message : passwordCheck.message);
      return;
    }
    if (authMode === "login") {
      await loginWith(email, password, false);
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
        setMessage(humanAuthError(error.message));
        return;
      }
      const intent = currentIntent();
      if (data.session) {
        await finishAfterAuth(intent);
        return;
      }
      if (intent) {
        try {
          window.localStorage.setItem(PENDING_KEY, JSON.stringify(intent));
        } catch {
          // ignore
        }
      }
      setDoneText("注册已提交。当前项目需要你先去邮箱点确认链接，再回来登录；登录后我继续替你提交小区申请。");
      setDoneJoined(false);
      setStep("done");
    } catch (error) {
      setMessage(error instanceof Error ? humanAuthError(error.message) : "注册失败，请稍后再试");
    } finally {
      setBusy(false);
    }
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
          ...(new URLSearchParams(window.location.search).get("wechat") === "1" ? { "x-yijian-wechat-demo": "1" } : {}),
        },
        body: JSON.stringify({
          nickname: wechatNickname,
          phone_tail: wechatPhone,
          issue_id: issueMatch?.[1] ?? null,
        }),
      });
      const payload = (await response.json()) as { email?: string; password?: string; message?: string; error?: string };
      if (!response.ok || !payload.email || !payload.password) {
        throw new Error(payload.message ?? payload.error ?? "极速进入失败");
      }
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({ email: payload.email, password: payload.password });
      if (error) throw new Error(`自动登录失败：${error.message}`);
      enterRoom(afterLoginTarget());
    } catch (error) {
      setWechatMessage(error instanceof Error ? error.message : "极速进入失败");
    } finally {
      setWechatBusy(false);
    }
  }

  function enterRoom(to?: string) {
    router.replace(to ?? redirectTo);
    router.refresh();
  }

  function resetGuide() {
    setStep("role");
    setRoleChoice(null);
    setSelectedCommunity(null);
    setNewCommunityName("");
    setMessage(null);
    setDoneText("");
    setEmailHint(null);
    setPasswordHint(null);
  }

  const speakerText =
    step === "role"
      ? "欢迎来到议见。先告诉我：你是住在本小区，还是来找小区的？"
      : step === "community"
        ? roleChoice === "visitor"
          ? "欢迎来访！你可以先看看下面的公开议题，不用注册；想看大群和发言，再告诉我你住哪栋。"
          : "你住哪个小区？先选省市区，或者直接搜小区名。搜到就申请加入；搜不到就申请创建新小区。"
        : step === "create"
          ? "没搜到也没关系。告诉我小区名字，提交后你就是这个新小区的首任管理员，不会再把你默认放进阳光花园。"
          : step === "auth"
            ? "最后一步：填邮箱和密码。我会在旁边提示规则，写错了也会用大白话告诉你。"
            : "记下了！下一步我会按规则带你走，不会替你表态，也不会替你决定。";

  return (
    <>
      <AppNav />
      <main className="mx-auto w-full max-w-lg px-3 pb-12 pt-4 md:px-4" data-testid="login-guide-page">
        <Link
          href="/demo"
          data-testid="demo-entry-link"
          className="mb-3 flex flex-wrap items-center justify-between gap-1 rounded-2xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-900 transition hover:border-teal-400"
        >
          <span className="font-medium">无需登录 · 先看成果预览（翠芳小区演示沙盘）</span>
          <span className="text-[11px] text-teal-700">进入演示 →</span>
        </Link>
        <div className="rounded-3xl border border-orange-200 bg-gradient-to-br from-orange-50/80 via-white to-teal-50/50 p-3.5 shadow-sm md:p-5" data-testid="guest-butler">
          <div className="flex items-start gap-2.5">
            <XiaoyiFace size={44} state={step === "done" ? "speaking" : "listening"} />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-orange-800">议管家 · 登记处（先接待，再登记）</p>
              <p
                data-testid="butler-speech"
                className="mt-1 rounded-2xl rounded-tl-md bg-white px-3 py-2 text-sm leading-6 text-stone-700 ring-1 ring-orange-100"
              >
                {speakerText}
              </p>

              {/* 步骤条 */}
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]" data-testid="butler-steps">
                {[
                  { key: "role", label: "1 住户/来访" },
                  { key: "community", label: "2 选小区" },
                  { key: "auth", label: "3 邮箱密码" },
                  { key: "done", label: "4 下一步" },
                ].map((item) => {
                  const active = step === item.key || (step === "create" && item.key === "community");
                  return (
                    <span
                      key={item.key}
                      className={`rounded-full px-2 py-0.5 ${
                        active ? "bg-orange-600 text-white" : "bg-white text-stone-500 ring-1 ring-orange-100"
                      }`}
                    >
                      {item.label}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-3">
            {step === "role" && (
              <div className="grid gap-2 sm:grid-cols-2" data-testid="butler-role-step">
                <button
                  type="button"
                  data-testid="butler-role-resident"
                  onClick={chooseResident}
                  className="rounded-2xl border border-orange-200 bg-white px-3 py-2.5 text-left transition hover:border-orange-400 hover:bg-orange-50/50"
                >
                  <span className="block text-sm font-medium text-stone-800">我住在本小区</span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-stone-500">选小区、申请加入，管理员通过后进大群</span>
                </button>
                <button
                  type="button"
                  data-testid="butler-role-visitor"
                  onClick={chooseVisitor}
                  className="rounded-2xl border border-teal-200 bg-white px-3 py-2.5 text-left transition hover:border-teal-400 hover:bg-teal-50/40"
                >
                  <span className="block text-sm font-medium text-stone-800">我是来找小区的</span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-stone-500">先看公开议题，再决定要不要注册</span>
                </button>
              </div>
            )}

            {step === "community" && roleChoice === "resident" && (
              <div className="space-y-2.5" data-testid="butler-community-step">
                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    value={province}
                    data-testid="butler-region-province"
                    onChange={(event) => {
                      setProvince(event.target.value);
                      setCity("");
                      setDistrict("");
                    }}
                    className="min-w-0 rounded-xl border border-orange-200 bg-white px-2 py-2 text-xs text-stone-700 outline-none focus:border-orange-400"
                  >
                    <option value="">省</option>
                    {provinceOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                  <select
                    value={city}
                    data-testid="butler-region-city"
                    onChange={(event) => {
                      setCity(event.target.value);
                      setDistrict("");
                    }}
                    className="min-w-0 rounded-xl border border-orange-200 bg-white px-2 py-2 text-xs text-stone-700 outline-none focus:border-orange-400"
                  >
                    <option value="">市</option>
                    {cityOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                  <select
                    value={district}
                    data-testid="butler-region-district"
                    onChange={(event) => setDistrict(event.target.value)}
                    className="min-w-0 rounded-xl border border-orange-200 bg-white px-2 py-2 text-xs text-stone-700 outline-none focus:border-orange-400"
                  >
                    <option value="">区/县</option>
                    {districtOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  value={communityQuery}
                  onChange={(event) => setCommunityQuery(event.target.value)}
                  data-testid="butler-community-search"
                  placeholder="直接搜小区名，例如：阳光花园"
                  className="w-full rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm outline-none placeholder:text-stone-400 focus:border-orange-400"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-stone-400">{searching ? "议管家正在翻小区名录…" : `找到 ${results.length} 个小区`}</span>
                  <button
                    type="button"
                    data-testid="butler-create-toggle"
                    onClick={goCreate}
                    className="shrink-0 rounded-full border border-teal-200 bg-teal-50/60 px-2.5 py-1 text-[11px] font-medium text-teal-800 hover:bg-teal-50"
                  >
                    没找到？申请创建新小区
                  </button>
                </div>
                <div className="max-h-56 space-y-1.5 overflow-y-auto" data-testid="butler-community-results">
                  {!searching && results.length === 0 && (
                    <p className="rounded-xl border border-dashed border-stone-200 bg-white px-3 py-2.5 text-xs text-stone-500">
                      没找到对应小区。可以点上面“申请创建新小区”，创建后你就是首任管理员。
                    </p>
                  )}
                  {results.map((item) => (
                    <div
                      key={item.id}
                      data-testid="butler-community-result"
                      data-community-id={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-orange-100 bg-white px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-stone-800">{item.name}</p>
                        <p className="truncate text-[10px] text-stone-400">
                          {item.region_label || "区域未填写"} · 已存在 · 需管理员审批
                        </p>
                      </div>
                      <button
                        type="button"
                        data-testid="butler-join-apply"
                        onClick={() => selectJoin(item)}
                        className="shrink-0 rounded-full bg-orange-600 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-orange-700"
                      >
                        申请加入
                      </button>
                    </div>
                  ))}
                </div>
                <button type="button" onClick={() => setStep("role")} className="text-[11px] text-stone-400 hover:underline">
                  ← 重新选身份
                </button>
              </div>
            )}

            {step === "community" && roleChoice === "visitor" && (
              <div className="space-y-2.5" data-testid="butler-visitor-step">
                <div data-testid="guest-public-issues">
                  <p className="text-[11px] font-medium text-stone-500">公开议题（未登录先看，注册后才可发言）</p>
                  {publicIssues.length === 0 ? (
                    <p className="mt-1 text-[11px] text-stone-400">暂时还没有公开议题；登录后可以发起第一个。</p>
                  ) : (
                    <div className="mt-1.5 space-y-1.5">
                      {publicIssues.slice(0, 3).map((issue) => (
                        <Link
                          key={issue.id}
                          href={`/issue/${issue.id}/room`}
                          data-testid="guest-public-issue"
                          className="block rounded-xl border border-orange-100 bg-white px-3 py-2 transition hover:border-orange-300"
                        >
                          <p className="text-xs font-medium text-stone-800">{issue.title}</p>
                          {issue.summary && <p className="mt-0.5 line-clamp-2 text-[10px] leading-4 text-stone-500">{issue.summary}</p>}
                          <p className="mt-0.5 text-[10px] text-orange-700">先看看公开讨论 →</p>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="butler-visitor-register"
                    onClick={chooseResident}
                    className="rounded-full bg-orange-600 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-orange-700"
                  >
                    我也住这儿，去选小区登记
                  </button>
                  <button type="button" onClick={() => setStep("role")} className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-[11px] text-stone-500">
                    ← 重新选身份
                  </button>
                </div>
              </div>
            )}

            {step === "create" && (
              <form onSubmit={submitCreateChoice} className="space-y-2.5" data-testid="butler-create-step">
                <p className="rounded-xl bg-teal-50/70 px-3 py-2 text-[11px] leading-5 text-teal-900">
                  当前区域：{[province, city, district].filter(Boolean).join(" · ") || "未选择（可返回上一步选择省市区）"}
                </p>
                <input
                  value={newCommunityName}
                  onChange={(event) => setNewCommunityName(event.target.value)}
                  maxLength={30}
                  data-testid="butler-create-name"
                  placeholder="新小区名称，例如：桂花苑小区"
                  className="w-full rounded-xl border border-orange-200 bg-white px-3 py-2.5 text-sm outline-none placeholder:text-stone-400 focus:border-orange-400"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    data-testid="butler-create-submit"
                    className="rounded-full bg-orange-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-orange-700"
                  >
                    申请创建并继续
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep("community")}
                    className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs text-stone-500"
                  >
                    ← 返回搜索
                  </button>
                </div>
              </form>
            )}

            {step === "auth" && (
              <div data-testid="butler-auth-step" className="space-y-2.5">
                <div className="rounded-xl bg-white/80 px-3 py-2 text-[11px] leading-5 text-stone-600 ring-1 ring-orange-100">
                  {intentMode === "create" ? (
                    <>将提交创建新小区：<span className="font-medium text-teal-800">{cleanCommunityName(newCommunityName)}</span></>
                  ) : (
                    <>将申请加入：<span className="font-medium text-orange-800">{selectedCommunity?.name}</span>（提交后状态为“待审批”）</>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] text-stone-400">选填楼栋：</span>
                    {["", "1号楼", "2号楼", "3号楼", "4号楼", "5号楼", "6号楼"].map((item) => (
                      <button
                        key={item || "none"}
                        type="button"
                        onClick={() => setBuilding(item)}
                        className={`rounded-full px-2 py-0.5 text-[10px] ${
                          building === item ? "bg-orange-600 text-white" : "border border-orange-100 bg-white text-stone-500"
                        }`}
                      >
                        {item || "暂不填"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="butler-auth-mode-signup"
                    onClick={() => setAuthMode("signup")}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium ${
                      authMode === "signup" ? "bg-teal-700 text-white" : "border border-stone-200 bg-white text-stone-500"
                    }`}
                  >
                    注册新账号
                  </button>
                  <button
                    type="button"
                    data-testid="butler-auth-mode-login"
                    onClick={() => setAuthMode("login")}
                    className={`rounded-full px-3 py-1 text-[11px] font-medium ${
                      authMode === "login" ? "bg-teal-700 text-white" : "border border-stone-200 bg-white text-stone-500"
                    }`}
                  >
                    已有账号登录
                  </button>
                </div>
                <form onSubmit={submitAuth} className="space-y-2.5" id="login-email">
                  <div>
                    <label className="block text-[11px] text-stone-500">
                      邮箱
                      <input
                        value={email}
                        onChange={(event) => {
                          setEmail(event.target.value);
                          setEmailHint(null);
                        }}
                        onBlur={() => setEmailHint(validateEmailInput(email).message)}
                        data-testid="butler-auth-email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        className="mt-1 w-full rounded-xl border border-orange-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-orange-400"
                      />
                    </label>
                    {emailHint && (
                      <p
                        data-testid="butler-email-hint"
                        className={`mt-1 text-[10px] leading-4 ${validateEmailInput(email).ok ? "text-teal-700" : "text-orange-800"}`}
                      >
                        议管家：{emailHint}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] text-stone-500">
                      密码
                      <input
                        type="password"
                        value={password}
                        onChange={(event) => {
                          setPassword(event.target.value);
                          setPasswordHint(null);
                        }}
                        onBlur={() => setPasswordHint(validatePasswordInput(password).message)}
                        data-testid="butler-auth-password"
                        autoComplete={authMode === "signup" ? "new-password" : "current-password"}
                        placeholder="至少 6 位"
                        className="mt-1 w-full rounded-xl border border-orange-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-orange-400"
                      />
                    </label>
                    {passwordHint && (
                      <p
                        data-testid="butler-password-hint"
                        className={`mt-1 text-[10px] leading-4 ${validatePasswordInput(password).ok ? "text-teal-700" : "text-orange-800"}`}
                      >
                        议管家：{passwordHint}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      data-testid="butler-auth-submit"
                      className="rounded-full bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50"
                    >
                      {busy ? "正在替你提交…" : authMode === "signup" ? "注册并提交小区申请" : "登录并继续"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setStep("community")}
                      className="rounded-full border border-stone-200 bg-white px-3 py-2 text-xs text-stone-500"
                    >
                      ← 返回改小区
                    </button>
                  </div>
                </form>
                <p className="text-[10px] leading-4 text-stone-400">
                  议管家只负责提示与整理，不替你同意任何条款，也不会把你自动加入阳光花园。
                </p>
              </div>
            )}

            {step === "done" && (
              <div data-testid="butler-done" className="rounded-2xl border border-teal-200 bg-teal-50/60 p-3">
                <p data-testid="butler-done-message" className="text-sm leading-6 text-teal-900">
                  {doneText}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="butler-continue"
                    onClick={() => enterRoom("/messages?c=community")}
                    className="rounded-full bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                  >
                    {doneJoined ? "进入社区大群 →" : "去消息工作区看审批状态 →"}
                  </button>
                  <button type="button" onClick={resetGuide} className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs text-stone-500">
                    换一个小区 / 账号
                  </button>
                </div>
                {publicIssues.length > 0 && (
                  <p className="mt-2 text-[10px] leading-4 text-stone-500">
                    等待时可以先看公开议题：{publicIssues[0].title}
                  </p>
                )}
              </div>
            )}

            {message && (
              <p data-testid="butler-auth-error" className="mt-2.5 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                议管家：{message}
              </p>
            )}
          </div>
        </div>

        {/* 次要入口：体验账号 + 微信极速体验（保留，但不抢占主流程） */}
        <details className="mt-4 rounded-2xl border border-teal-200 bg-teal-50/70 px-3 py-2.5" data-testid="test-accounts-secondary">
          <summary className="cursor-pointer text-xs font-medium text-teal-900">
            次要入口 · 体验账号一键登录 / 微信极速体验
          </summary>
          <div className="mt-2 rounded-xl bg-white p-3">
            <p className="text-[11px] leading-5 text-stone-500">
              演示社区「阳光花园」保留体验账号，只有点这里才会直接进入；普通注册不会默认绑定阳光花园。
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {TEST_ACCOUNTS.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  disabled={busy}
                  data-testid="test-account-login"
                  onClick={() => {
                    setEmail(account.email);
                    setPassword("123456");
                    void loginWith(account.email, "123456", true);
                  }}
                  className="rounded-xl border border-teal-300 bg-white px-3 py-2 text-left text-xs text-teal-900 hover:border-teal-500 disabled:opacity-50"
                >
                  <span className="block font-medium">{account.label}</span>
                  <span className="mt-0.5 block text-[11px] text-teal-700/70">{account.email} · 密码 123456</span>
                </button>
              ))}
            </div>
          </div>

          {wechat && (
            <section data-testid="wechat-quick-join" className="mt-3 rounded-xl border border-teal-200 bg-white p-3">
              <h2 className="text-xs font-semibold text-teal-900">微信环境 · 极速进入（需随后选择小区申请加入）</h2>
              <div className="mt-2 grid gap-2">
                <input
                  value={wechatNickname}
                  onChange={(event) => setWechatNickname(event.target.value)}
                  maxLength={20}
                  placeholder="怎么称呼您？例如：张大爷"
                  className="w-full rounded-xl border border-teal-200 px-3 py-2 text-sm outline-none focus:border-teal-500"
                />
                <input
                  value={wechatPhone}
                  onChange={(event) => setWechatPhone(event.target.value)}
                  inputMode="numeric"
                  maxLength={11}
                  placeholder="手机号后四位，例如：1234"
                  className="w-full rounded-xl border border-teal-200 px-3 py-2 text-sm outline-none focus:border-teal-500"
                />
                <button
                  type="button"
                  disabled={wechatBusy}
                  onClick={() => void quickJoin()}
                  className="w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                >
                  {wechatBusy ? "正在进入…" : "极速进入议见厅 →"}
                </button>
              </div>
              {wechatMessage && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{wechatMessage}</p>}
            </section>
          )}
        </details>

        <p className="mt-3 text-center text-[10px] text-stone-400">
          议见 · 议见，直到谈拢 · 小议不替你做决定
        </p>
      </main>
    </>
  );
}
