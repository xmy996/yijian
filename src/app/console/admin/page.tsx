"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { CommunityTimeline } from "@/components/console/community-timeline";
import { Skeleton } from "@/components/ui/skeleton";
import { COMMUNITY_TAG_OPTIONS } from "@/lib/community";
import { GRID_CSV_TEMPLATE, parseGridCsv, type GridImportRow } from "@/lib/grid-import";
import { drawWarReport, measureWarReport, WAR_WIDTH, type WarReportModel } from "@/lib/war-report-canvas";
import { XiaoyiAssistant } from "@/components/xiaoyi-assistant";
import { CompanionTextareaGuide } from "@/components/companion-textarea-guide";
import { templateLabel, type IssueListItem, type KbReviewItem } from "@/lib/app-options";
import {
  formatDays,
  formatRate,
  TIMELINE_TAG_META,
  type EffectivenessData,
} from "@/lib/effectiveness";
import { HEAT_META } from "@/lib/sentiment";
import {
  TIME_SLOT_LABELS,
  WEEKDAY_LABELS,
  type CockpitData,
} from "@/lib/cockpit";
import { isManagementRole } from "@/lib/roles";
import { SystemSettingsPanel } from "@/components/console/system-settings-panel";
import { PointsMallPanel } from "@/components/console/points-mall-panel";
import { GovernanceCommandCenter } from "@/components/console/governance-command-center";
import { CoordinationPanel } from "@/components/console/coordination-panel";
import { CommunityTrustPanel } from "@/components/console/community-trust-panel";

const STAGE_LABEL: Record<string, string> = {
  DRAFT: "草稿",
  FRAMING: "议题塑形",
  POSITIONING: "立场表达",
  HYBRIDIZING: "方案杂交",
  CONSOLIDATING: "共识固化",
  PAUSED: "已暂停",
  PAUSED_REPORT: "阶段报告",
  CLOSED: "已结案",
};

const LAYER_LABEL: Record<string, string> = {
  normative: "规范层",
  case: "案例层",
  procedural: "程序层",
};

const LAYER_STYLE: Record<string, string> = {
  normative: "bg-amber-100 text-amber-800",
  case: "bg-teal-100 text-teal-800",
  procedural: "bg-violet-100 text-violet-800",
};

type ReviewStatus = "pending" | "approved" | "rejected";

interface HealthItem {
  id: string;
  title: string;
  current_stage: string;
  last_message_at: string | null;
  created_at: string;
  hours_silent: number;
  member_count: number;
  stale: boolean;
}

export default function AdminConsolePage() {
  const [tab, setTab] = useState<
    | "home"
    | "cockpit"
    | "issues"
    | "kb"
    | "community"
    | "settings"
    | "effectiveness"
    | "health"
    | "alerts"
    | "export"
    | "points"
  >("home");
  const [cockpit, setCockpit] = useState<CockpitData | null>(null);
  const [cockpitLoading, setCockpitLoading] = useState(true);
  const [access, setAccess] = useState<"checking" | "ok" | "denied">("checking");
  const [communityNameState, setCommunityNameState] = useState("");
  const [usingPlatformAi, setUsingPlatformAi] = useState(false);
  const [aiExhausted, setAiExhausted] = useState(false);
  const [poolFilter, setPoolFilter] = useState<"active" | "archived" | "all">("active");
  const [stageFilter, setStageFilter] = useState("ALL");
  const [reviews, setReviews] = useState<Record<string, ReviewStatus>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [issues, setIssues] = useState<IssueListItem[]>([]);
  const [entries, setEntries] = useState<KbReviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  const [community, setCommunity] = useState<{
    community_id: string;
    name: string;
    description: string;
    tags: string[];
  } | null>(null);
  const [communityDescription, setCommunityDescription] = useState("");
  const [communityTags, setCommunityTags] = useState<string[]>([]);
  const [communityNotice, setCommunityNotice] = useState<string | null>(null);
  const [communityBusy, setCommunityBusy] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const [demoIssueId, setDemoIssueId] = useState<string | null>(null);
  const [modelConfig, setModelConfig] = useState<{
    llm_base_url: string | null;
    llm_model: string | null;
    has_llm_key: boolean;
    llm_key_masked: string | null;
    embedding_base_url: string | null;
    embedding_model: string | null;
    has_embedding_key: boolean;
    embedding_key_masked: string | null;
    updated_at: string | null;
  } | null>(null);
  const [modelInput, setModelInput] = useState({
    llm_base_url: "",
    llm_api_key: "",
    llm_model: "",
    embedding_base_url: "",
    embedding_api_key: "",
    embedding_model: "",
  });
  const [modelDirty, setModelDirty] = useState({
    llm_base_url: false,
    llm_api_key: false,
    llm_model: false,
    embedding_base_url: false,
    embedding_api_key: false,
    embedding_model: false,
  });
  const [modelBusy, setModelBusy] = useState(false);
  const [modelTestBusy, setModelTestBusy] = useState(false);
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const [modelTestResult, setModelTestResult] = useState<{ ok: boolean; error: string | null } | null>(null);
  const [effectiveness, setEffectiveness] = useState<EffectivenessData | null>(null);
  const [effLoading, setEffLoading] = useState(false);
  // 治理战报长图
  const [warBusy, setWarBusy] = useState(false);
  const [warNotice, setWarNotice] = useState<string | null>(null);
  const [warPreview, setWarPreview] = useState<string | null>(null);
  const [warModel, setWarModel] = useState<WarReportModel | null>(null);
  const warCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pool, setPool] = useState<{
    total: number;
    year: number;
    updated_at: string | null;
  } | null>(null);
  const [poolUsage, setPoolUsage] = useState<{
    total: number;
    spent: number;
    reserved: number;
    available: number;
    usage_ratio: number;
    issues_with_budget: number;
  } | null>(null);
  const [poolIssues, setPoolIssues] = useState<
    Array<{ id: string; title: string; budget: number; stage: string; closure_type: string | null }>
  >([]);
  const [poolInput, setPoolInput] = useState("");
  const [poolBusy, setPoolBusy] = useState(false);
  const [poolNotice, setPoolNotice] = useState<string | null>(null);
  const [upload, setUpload] = useState({
    layer: "procedural",
    title: "",
    source_ref: "",
    content: "",
  });
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [healthItems, setHealthItems] = useState<HealthItem[]>([]);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthThreshold, setHealthThreshold] = useState(72);
  const [nudgeBusy, setNudgeBusy] = useState<string | null>(null);
  const [nudgedIds, setNudgedIds] = useState<string[]>([]);
  const [gridRows, setGridRows] = useState<GridImportRow[]>([]);
  const [gridErrors, setGridErrors] = useState<string[]>([]);
  const [gridFileName, setGridFileName] = useState("");
  const [gridBusy, setGridBusy] = useState(false);
  const [gridResult, setGridResult] = useState<{
    imported: number;
    created: number;
    reused: number;
    buildings: Array<{ name: string; count: number }>;
    sample_accounts: Array<{ email: string; name: string; building: string; password: string }>;
  } | null>(null);
  const [resetName, setResetName] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [blankResetBusy, setBlankResetBusy] = useState(false);

  // 角色守卫 + API 引导：居民直达治理台给出无权提示；检测是否仍用平台默认额度
  useEffect(() => {
    let active = true;
    fetch("/api/session", { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        if (!active) return;
        const role = payload?.logged_in ? (payload.user?.role as string | undefined) : null;
        setAccess(isManagementRole(role) ? "ok" : "denied");
      })
      .catch(() => {
        if (active) setAccess("denied");
      });

    fetch("/api/community/model-config", { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((payload) => {
        if (!active || !payload) return;
        const configured = Boolean(payload.has_llm_key && payload.llm_base_url && payload.llm_model);
        setUsingPlatformAi(!configured);
      })
      .catch(() => undefined);

    // 支持从议见厅「AI 算力耗尽」卡片跳转过来，也支持主任台「工具抽屉」按 Tab 深链
    try {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      const allowedTabs = [
        "home",
        "cockpit",
        "issues",
        "kb",
        "community",
        "settings",
        "effectiveness",
        "health",
        "alerts",
        "export",
        "points",
      ];
      if (tabParam && allowedTabs.includes(tabParam)) setTab(tabParam as typeof tab);
      if (params.get("ai") === "exhausted") {
        setAiExhausted(true);
        setTab("settings");
      }
    } catch {
      // 忽略 URL 解析失败
    }

    return () => {
      active = false;
    };
  }, []);

  /** 生成《社区治理战报》长图：真实数据 + 社区二维码，可直接长按保存或下载。 */
  async function generateWarReport() {
    if (warBusy) return;
    setWarBusy(true);
    setWarNotice(null);
    setWarPreview(null);
    try {
      const response = await fetch("/api/admin/war-report", { cache: "no-store" });
      const payload = (await response.json()) as WarReportModel & { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "战报生成失败");

      const model: WarReportModel = {
        community_name: payload.community_name,
        month_label: payload.month_label,
        stats: payload.stats,
        facts: payload.facts ?? [],
      };
      setWarModel(model);

      const canvas = warCanvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) throw new Error("当前浏览器不支持 Canvas，请换一个浏览器再试");

      // 二维码加载失败不影响长图生成
      const qrImage = await new Promise<HTMLImageElement | null>((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = `/api/qr?size=240&url=${encodeURIComponent(`${window.location.origin}/community`)}`;
      });

      const scale = 3;
      const height = measureWarReport(ctx, model);
      canvas.width = WAR_WIDTH * scale;
      canvas.height = height * scale;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      drawWarReport(ctx, model, qrImage);
      setWarPreview(canvas.toDataURL("image/png"));
    } catch (reason) {
      setWarNotice(reason instanceof Error ? reason.message : "战报生成失败");
    } finally {
      setWarBusy(false);
    }
  }

  async function resetToBlank() {
    if (blankResetBusy) return;
    const confirmed = window.confirm(
      "确定清空当前社区的所有测试数据吗？\n\n将被清空：议题、消息、立场卡、方案包、谈拢卡、任务、社区专属案例和楼栋绑定。\n不会删除：你的登录账号、全局政策知识、其他社区数据。\n\n此操作无法恢复，建议只在见居委会主任前使用。"
    );
    if (!confirmed) return;
    const typed = window.prompt("请输入“清空”两个字确认（输入其他内容将取消）：");
    if (typed?.trim() !== "清空") return;
    setBlankResetBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/community-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "blank" }),
      });
      const payload = (await response.json()) as { message?: string; error?: string; removed_issues?: number };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "清空失败");
      window.location.href = "/";
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "清空失败");
      setBlankResetBusy(false);
    }
  }

  async function resetCommunity() {
    const name = resetName.trim();
    if (name.length < 2 || resetBusy) return;
    const confirmed = window.confirm(
      `确定初始化“${name}”吗？\n\n当前社区的演示议题、消息、社区专属案例和楼栋绑定将被清空，且无法恢复。全局政策知识与其他社区不受影响。`
    );
    if (!confirmed) return;
    setResetBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/community-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "初始化失败");
      window.location.href = "/";
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "初始化失败");
      setResetBusy(false);
    }
  }

  function downloadGridTemplate() {
    const blob = new Blob(["\uFEFF" + GRID_CSV_TEMPLATE], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "议见-楼栋住户导入模板.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function pickGridCsv(file: File | null) {
    if (!file) return;
    setGridResult(null);
    setGridFileName(file.name);
    const parsed = parseGridCsv(await file.text());
    setGridRows(parsed.rows);
    setGridErrors(parsed.errors);
  }

  async function submitGridImport() {
    if (gridRows.length === 0) return;
    setGridBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/grid-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: gridRows }),
      });
      const payload = (await response.json()) as {
        imported?: number;
        created?: number;
        reused?: number;
        buildings?: Array<{ name: string; count: number }>;
        sample_accounts?: Array<{ email: string; name: string; building: string; password: string }>;
        message?: string;
        error?: string;
      };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "批量导入失败");
      setGridResult({
        imported: payload.imported ?? 0,
        created: payload.created ?? 0,
        reused: payload.reused ?? 0,
        buildings: payload.buildings ?? [],
        sample_accounts: payload.sample_accounts ?? [],
      });
      setNotice(`已导入 ${payload.imported ?? 0} 户，覆盖 ${(payload.buildings ?? []).length} 个楼栋。`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "批量导入失败");
    } finally {
      setGridBusy(false);
    }
  }

  async function nudgeIssue(item: HealthItem) {
    setNudgeBusy(item.id);
    setNotice(null);
    try {
      const response = await fetch(`/api/issues/${item.id}/nudge`, { method: "POST" });
      const payload = (await response.json().catch(() => null)) as { message?: string; error?: string } | null;
      if (!response.ok) throw new Error(payload?.message ?? payload?.error ?? "催办失败");
      setNudgedIds((previous) => [...previous, item.id]);
      setNotice(`已催办《${item.title}》：小议的提醒已发入议见厅，${item.member_count} 位参与者的通知中心会出现未读红点。`);
      window.dispatchEvent(new CustomEvent("yijian:notifications-refresh"));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "催办失败");
    } finally {
      setNudgeBusy(null);
    }
  }

  async function exportCommunityData() {
    setExportBusy(true);
    setExportNotice(null);
    try {
      const response = await fetch("/api/admin/export");
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { message?: string; error?: string } | null;
        throw new Error(payload?.message ?? payload?.error ?? "导出失败");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `议见社区数据-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportNotice("已导出当前社区的议题、谈拢卡、纪要核心与数据指纹。");
    } catch (error) {
      setExportNotice(error instanceof Error ? error.message : "导出失败");
    } finally {
      setExportBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    void fetch("/api/admin/overview")
      .then(async (response) => {
        const payload = (await response.json()) as {
          issues?: IssueListItem[];
          entries?: KbReviewItem[];
          error?: string;
          message?: string;
        };
        if (!response.ok) throw new Error(payload.message ?? payload.error ?? "治理台数据加载失败");
        if (!active) return;
        setIssues(payload.issues ?? []);
        setEntries(payload.entries ?? []);
        setReviews(
          Object.fromEntries(
            (payload.entries ?? []).map((entry) => [entry.id, (entry.review_status ?? "pending") as ReviewStatus])
          ) as Record<string, ReviewStatus>
        );
      })
      .catch((reason: unknown) => {
        if (active) setNotice(reason instanceof Error ? reason.message : "治理台数据加载失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  // 第四十三阶段：社区健康驾驶舱（话题词频 / 情绪热力图 / 化解漏斗）
  useEffect(() => {
    let active = true;
    void fetch("/api/admin/cockpit", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return null;
        return (await response.json()) as CockpitData;
      })
      .then((payload) => {
        if (active && payload) setCockpit(payload);
      })
      .catch(() => null)
      .finally(() => {
        if (active) setCockpitLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    void fetch("/api/admin/health")
      .then(async (response) => {
        if (!response.ok) return;
        const payload = (await response.json()) as { issues?: HealthItem[] };
        if (active) setHealthItems(payload.issues ?? []);
      })
      .catch(() => null)
      .finally(() => {
        if (active) setHealthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    void fetch("/api/community/profile")
      .then(async (response) => {
        if (!response.ok) return;
        const payload = (await response.json()) as {
          community_id: string;
          name: string;
          description: string;
          tags: string[];
        };
        if (!active) return;
        setCommunity(payload);
        setCommunityDescription(payload.description ?? "");
        setCommunityTags(payload.tags ?? []);
      })
      .catch(() => {
        // 社区名片读取失败不影响议题池
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (tab !== "effectiveness" && tab !== "community") return;
    let active = true;
    setEffLoading(true);
    void fetch("/api/admin/effectiveness")
      .then(async (response) => {
        const payload = (await response.json()) as EffectivenessData & { error?: string; message?: string };
        if (!response.ok) throw new Error(payload.message ?? payload.error ?? "治理成效加载失败");
        if (active) setEffectiveness(payload);
      })
      .catch((reason: unknown) => {
        if (active) setNotice(reason instanceof Error ? reason.message : "治理成效加载失败");
      })
      .finally(() => {
        if (active) setEffLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tab, refreshKey]);

  useEffect(() => {
    if (tab !== "community") return;
    let active = true;
    void fetch("/api/admin/resource-pool")
      .then(async (response) => {
        if (!response.ok) return;
        const payload = (await response.json()) as {
          pool?: { total: number; year: number; updated_at: string | null };
          usage?: {
            total: number;
            spent: number;
            reserved: number;
            available: number;
            usage_ratio: number;
            issues_with_budget: number;
          };
          issues?: Array<{ id: string; title: string; budget: number; stage: string; closure_type: string | null }>;
        };
        if (!active) return;
        setPool(payload.pool ?? null);
        setPoolUsage(payload.usage ?? null);
        setPoolIssues(payload.issues ?? []);
        setPoolInput(String(payload.pool?.total ?? ""));
      })
      .catch(() => {
        // 资源池读取失败不影响社区名片
      });
    return () => {
      active = false;
    };
  }, [tab, refreshKey]);

  useEffect(() => {
    if (tab !== "community") return;
    let active = true;
    void fetch("/api/community/model-config")
      .then(async (response) => {
        if (!response.ok) return;
        const payload = (await response.json()) as {
          llm_base_url: string | null;
          llm_model: string | null;
          has_llm_key: boolean;
          llm_key_masked: string | null;
          embedding_base_url: string | null;
          embedding_model: string | null;
          has_embedding_key: boolean;
          embedding_key_masked: string | null;
          updated_at: string | null;
        };
        if (!active) return;
        setModelConfig(payload);
        // 只回填非敏感字段；密钥输入框保持空，用旁边掩码提示展示“已配置”，
        // 绝不能把掩码字符串写进 input value 再当成真实 key 保存/测试。
        setModelInput((prev) => ({
          ...prev,
          llm_base_url: payload.llm_base_url ?? "",
          llm_model: payload.llm_model ?? "",
          embedding_base_url: payload.embedding_base_url ?? "",
          embedding_model: payload.embedding_model ?? "",
          llm_api_key: "",
          embedding_api_key: "",
        }));
        setModelDirty({
          llm_base_url: false,
          llm_api_key: false,
          llm_model: false,
          embedding_base_url: false,
          embedding_api_key: false,
          embedding_model: false,
        });
        setModelTestResult(null);
      })
      .catch(() => {
        // 模型配置读取失败不影响社区名片
      });
    return () => {
      active = false;
    };
  }, [tab, refreshKey]);

  async function saveModelConfig(event: FormEvent) {
    event.preventDefault();
    setModelBusy(true);
    setModelNotice(null);
    try {
      const body: Record<string, string> = {};
      (Object.keys(modelDirty) as (keyof typeof modelDirty)[]).forEach((key) => {
        if (modelDirty[key] && modelInput[key].trim()) body[key] = modelInput[key].trim();
      });
      const response = await fetch("/api/community/model-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
        config?: typeof modelConfig;
      };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "保存失败");
      if (payload.config) setModelConfig(payload.config);
      setModelDirty({
        llm_base_url: false,
        llm_api_key: false,
        llm_model: false,
        embedding_base_url: false,
        embedding_api_key: false,
        embedding_model: false,
      });
      setModelInput((prev) => ({ ...prev, llm_api_key: "", embedding_api_key: "" }));
      setModelNotice("AI 模型配置已保存。本社区后续所有 AI 交互将优先使用你填写的接口与额度。");
    } catch (reason) {
      setModelNotice(reason instanceof Error ? reason.message : "保存失败");
    } finally {
      setModelBusy(false);
    }
  }

  async function testModelConfig() {
    setModelTestBusy(true);
    setModelTestResult(null);
    setModelNotice(null);
    try {
      const body: Record<string, string> = {};
      // 用户在 key 框输入了新值 → 用新值测；否则服务端用已保存（解密后）的配置测
      if (modelDirty.llm_api_key && modelInput.llm_api_key.trim()) {
        body.llm_api_key = modelInput.llm_api_key.trim();
      }
      if (modelDirty.llm_base_url) body.llm_base_url = modelInput.llm_base_url.trim();
      if (modelDirty.llm_model) body.llm_model = modelInput.llm_model.trim();
      const response = await fetch("/api/community/model-config/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as { ok: boolean; error: string | null; latency_ms?: number };
      if (!response.ok) throw new Error(payload.error ?? "测试失败");
      setModelTestResult({ ok: payload.ok, error: payload.error });
    } catch (reason) {
      setModelTestResult({ ok: false, error: reason instanceof Error ? reason.message : "测试失败" });
    } finally {
      setModelTestBusy(false);
    }
  }

  async function savePool(event: FormEvent) {
    event.preventDefault();
    setPoolBusy(true);
    setPoolNotice(null);
    try {
      const total = Number(poolInput);
      if (!Number.isFinite(total) || total < 0) throw new Error("请输入有效的金额");
      const response = await fetch("/api/admin/resource-pool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ total, year: pool?.year ?? new Date().getFullYear() }),
      });
      const payload = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "保存失败");
      setPoolNotice(`已保存本年度资源池：¥${Math.round(total).toLocaleString("zh-CN")}。`);
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      setPoolNotice(reason instanceof Error ? reason.message : "保存失败");
    } finally {
      setPoolBusy(false);
    }
  }

  async function saveCommunityProfile(event: FormEvent) {
    event.preventDefault();
    setCommunityBusy(true);
    setCommunityNotice(null);
    try {
      const response = await fetch("/api/community/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: communityDescription, tags: communityTags }),
      });
      const payload = (await response.json()) as {
        community_id?: string;
        name?: string;
        description?: string;
        tags?: string[];
        message?: string;
      };
      if (!response.ok) throw new Error(payload.message ?? "社区名片保存失败");
      setCommunity({
        community_id: payload.community_id ?? community?.community_id ?? "",
        name: payload.name ?? community?.name ?? "",
        description: payload.description ?? communityDescription,
        tags: payload.tags ?? communityTags,
      });
      setCommunityNotice("社区名片已保存。它会用于解释本社区的检索优先级与议事背景。");
    } catch (reason) {
      setCommunityNotice(reason instanceof Error ? reason.message : "社区名片保存失败");
    } finally {
      setCommunityBusy(false);
    }
  }

  async function uploadCommunityKb(event: FormEvent) {
    event.preventDefault();
    setCommunityBusy(true);
    setCommunityNotice(null);
    try {
      const response = await fetch("/api/admin/kb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(upload),
      });
      const payload = (await response.json()) as { message?: string; error?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "上传失败");
      setUpload({ layer: "procedural", title: "", source_ref: "", content: "" });
      setCommunityNotice("已上传到本社区专属知识库，议见厅检索时会优先展示。");
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      setCommunityNotice(reason instanceof Error ? reason.message : "上传失败");
    } finally {
      setCommunityBusy(false);
    }
  }

  function toggleTag(tag: string) {
    setCommunityTags((current) =>
      current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]
    );
  }

  async function injectDemoScript() {
    setDemoBusy(true);
    setDemoNotice(null);
    try {
      const response = await fetch("/api/admin/demo-script", { method: "POST" });
      const payload = (await response.json()) as {
        issue_id?: string;
        existing?: boolean;
        message?: string;
        error?: string;
      };
      if (!response.ok || !payload.issue_id) {
        throw new Error(payload.message ?? payload.error ?? "剧本注入失败");
      }
      setDemoIssueId(payload.issue_id);
      setDemoNotice(
        payload.existing
          ? "这个演示剧本已经存在，直接进入即可。"
          : "测试剧本已注入：3 个角色立场卡、AI 劝架、2 个方案包、3 条休会待办都已就位。"
      );
      setRefreshKey((key) => key + 1);
    } catch (reason) {
      setDemoNotice(reason instanceof Error ? reason.message : "剧本注入失败");
    } finally {
      setDemoBusy(false);
    }
  }

  const filteredIssues = issues.filter((issue) => {
    if (poolFilter === "active" && issue.archived) return false;
    if (poolFilter === "archived" && !issue.archived) return false;
    if (stageFilter !== "ALL" && issue.current_stage !== stageFilter) return false;
    return true;
  });

  const pending = entries.filter((entry) => (reviews[entry.id] ?? "pending") === "pending");
  const approved = entries.filter((entry) => reviews[entry.id] === "approved");
  const rejected = entries.filter((entry) => reviews[entry.id] === "rejected");
  const staleCount = healthItems.filter((item) => item.hours_silent >= healthThreshold).length;

  async function review(entry: KbReviewItem, decision: ReviewStatus) {
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/kb/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const payload = (await response.json()) as { error?: string; message?: string };
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "审核失败");
      setReviews((current) => ({ ...current, [entry.id]: decision }));
      setNotice(
        `《${entry.title}》的审核状态已写入 Supabase：${
          decision === "approved" ? "已批准" : decision === "rejected" ? "已退回补充来源" : "已恢复待审核"
        }。`
      );
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : "审核失败");
    }
  }

  const activeCount = issues.filter((issue) => !issue.archived).length;
  const archivedCount = issues.filter((issue) => issue.archived).length;
  const communityEntries = entries.filter(
    (entry) => community && entry.community_id === community.community_id
  );
  const timeline = issues
    .filter((issue) => issue.archived)
    .slice()
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  // 权限守卫：非管理端角色不渲染任何治理台内容
  if (access !== "ok") {
    return (
      <>
        <AppNav mobileHidden={false} />
        <main className="mx-auto max-w-md px-4 py-16">
          {access === "checking" ? (
            <p className="text-sm text-stone-500">正在校验权限…</p>
          ) : (
            <section className="rounded-2xl border border-orange-200 bg-white p-6 shadow-sm">
              <h1 className="text-lg font-semibold text-stone-900">这里是管理端</h1>
              <p className="mt-2 text-sm leading-6 text-stone-600">
                治理台仅供居委会主任与物业协管员使用。如果你是本社区工作人员，请前往【我的 · 官方认证】输入邀请码完成身份认证。
              </p>
              <Link
                href="/me"
                data-testid="console-access-denied"
                className="mt-4 inline-block rounded-xl bg-orange-600 px-4 py-2 text-sm font-medium text-white"
              >
                去【我的】完成官方认证
              </Link>
            </section>
          )}
        </main>
      </>
    );
  }

  return (
    <>
      <AppNav mobileHidden={false} />
      <main className="mx-auto max-w-5xl px-4 pb-16 pt-5 sm:pt-8">
        {usingPlatformAi && (
          <div
            data-testid="ai-default-banner"
            className="mb-4 flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between"
          >
            <span>💡 建议您配置专属的 AI 模型，以保证本社区议事数据的安全与独立额度。</span>
            <button
              type="button"
              onClick={() => setTab("settings")}
              className="shrink-0 self-start rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-medium text-white sm:self-auto"
            >
              去配置
            </button>
          </div>
        )}
        {aiExhausted && (
          <div
            data-testid="ai-exhausted-card"
            className="mb-4 rounded-2xl border-2 border-rose-300 bg-rose-50 p-4"
          >
            <h2 className="text-sm font-semibold text-rose-900">AI 算力已耗尽</h2>
            <p className="mt-1 text-xs leading-5 text-rose-800">
              请社区管理员前往【系统设置 · AI 模型】填入您自己的 API Key，马上恢复使用。
            </p>
            <button
              type="button"
              onClick={() => {
                setAiExhausted(false);
                setTab("settings");
              }}
              className="mt-3 rounded-lg bg-rose-700 px-4 py-2 text-xs font-medium text-white"
            >
              前往【系统设置 · AI 模型】
            </button>
          </div>
        )}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link href="/console" className="text-xs text-black/45 hover:text-black">
              ← 返回主任台
            </Link>
            <h1 className="mt-2 text-xl font-semibold sm:text-2xl">议见治理台</h1>
            <p className="mt-1 text-xs text-black/50">议题池与知识库审核队列 · Supabase 云端真实数据</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/console/precedents"
              data-testid="practices-entry"
              className="rounded-full border border-teal-300 bg-white px-3 py-1 text-xs text-teal-800 hover:border-teal-500"
            >
              本小区判例库
            </Link>
            <button
              type="button"
              onClick={() => void exportCommunityData()}
              disabled={exportBusy}
              data-testid="export-community"
              className="rounded-full border border-orange-300 bg-white px-3 py-1 text-xs text-orange-800 hover:border-orange-500 disabled:opacity-50"
            >
              {exportBusy ? "导出中…" : "一键导出社区数据"}
            </button>
            <span className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs text-teal-800">
              云端模式
            </span>
          </div>
        </div>
        {exportNotice && (
          <p className="mt-3 rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-600">{exportNotice}</p>
        )}

        <CommunityTrustPanel />

        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
            <dt className="text-xs text-black/50">进行中议题</dt>
            <dd className="mt-1 text-2xl font-semibold">{activeCount}</dd>
          </div>
          <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
            <dt className="text-xs text-black/50">已归档议题</dt>
            <dd className="mt-1 text-2xl font-semibold">{archivedCount}</dd>
          </div>
          <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
            <dt className="text-xs text-black/50">待审核知识条目</dt>
            <dd className="mt-1 text-2xl font-semibold">{pending.length}</dd>
          </div>
          <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
            <dt className="text-xs text-black/50">已批准知识条目</dt>
            <dd className="mt-1 text-2xl font-semibold">{approved.length}</dd>
          </div>
        </dl>

        <div className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-orange-100 bg-white/80 p-2 shadow-sm">
          <button
            type="button"
            data-testid="tab-home"
            onClick={() => setTab("home")}
            className={
              tab === "home"
                ? "rounded-xl bg-[#123f3b] px-3 py-1.5 text-xs font-medium text-white"
                : "rounded-xl px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800"
            }
          >
            🧭 AI 指挥中心
          </button>
          <button
            type="button"
            data-testid="tab-settings"
            onClick={() => setTab("settings")}
            className={
              tab === "settings"
                ? "rounded-xl bg-stone-900 px-3 py-1.5 text-xs font-medium text-white"
                : "rounded-xl px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800"
            }
          >
            ⚙️ 系统设置
          </button>
          <a
            href="/console/dashboard"
            className="rounded-xl px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800"
          >
            🖥️ 全息大屏
          </a>
          <a
            href="/console/handover"
            className="rounded-xl px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800"
          >
            🗂️ 交接报告
          </a>
          <a
            href="/console/care"
            className="rounded-xl px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800"
          >
            🧡 关怀雷达
          </a>
          <a
            href="/console/yearbook"
            className="rounded-xl px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800"
          >
            📖 微年鉴
          </a>
          <a
            href="/console/precedents"
            className="rounded-xl px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800"
          >
            ⚖️ 判例库
          </a>
          <a
            href="/console/street"
            className="rounded-xl px-3 py-1.5 text-xs text-stone-500 hover:text-stone-800"
          >
            🏛️ 街道只读
          </a>
          <span className="ml-auto hidden text-[10px] text-stone-400 sm:block">
            其余功能已交给主任助手，直接说需求即可
          </span>
        </div>

        {tab !== "home" && (
          <button
            type="button"
            onClick={() => setTab("home")}
            className="mt-3 text-[11px] text-stone-400 hover:text-orange-700"
          >
            ← 返回 AI 指挥中心
          </button>
        )}

        {loading && (
          <div aria-busy="true" aria-label="正在加载治理台数据" className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Skeleton className="h-24 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
            <Skeleton className="h-12 w-full rounded-2xl" />
            <Skeleton className="h-12 w-full rounded-2xl" />
            <Skeleton className="h-12 w-full rounded-2xl" />
          </div>
        )}

        {notice && (
          <p className="mt-4 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-800">{notice}</p>
        )}

        {tab === "alerts" && (
          <section className="mt-4 space-y-3" data-testid="admin-alerts">
            <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
              <h2 className="text-sm font-medium">治理提醒</h2>
              <p className="mt-1 text-xs text-stone-500">
                把需要人工介入的议题和知识集中在这里，手机上打开治理台就能处理。
              </p>
            </div>

            <div className="rounded-2xl border border-rose-200 bg-rose-50/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-rose-900">濒死议题（72 小时无发言）</h3>
                <button
                  type="button"
                  onClick={() => setTab("health")}
                  className="text-xs text-rose-700 underline underline-offset-2"
                >
                  去健康巡检调整阈值 →
                </button>
              </div>
              {healthItems.filter((item) => item.hours_silent >= 72).length === 0 ? (
                <p className="mt-2 text-xs text-stone-500">暂无超过 72 小时未发言的议题。</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {healthItems
                    .filter((item) => item.hours_silent >= 72)
                    .map((item) => (
                      <li key={item.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white/80 p-3">
                        <span className="text-sm">{item.title}</span>
                        <span className="text-[11px] text-stone-500">静默 {item.hours_silent} 小时</span>
                        <button
                          type="button"
                          disabled={nudgeBusy === item.id || nudgedIds.includes(item.id)}
                          onClick={() => void nudgeIssue(item)}
                          className="ml-auto rounded-lg bg-rose-600 px-3 py-1.5 text-xs text-white disabled:bg-stone-300"
                        >
                          {nudgedIds.includes(item.id) ? "已催办" : nudgeBusy === item.id ? "催办中…" : "一键催办"}
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-amber-900">待核实的知识 / AI 经验</h3>
                <button
                  type="button"
                  onClick={() => setTab("kb")}
                  className="text-xs text-amber-800 underline underline-offset-2"
                >
                  去审核队列 →
                </button>
              </div>
              <p className="mt-2 text-xs text-stone-600">
                当前有 <strong>{pending.length}</strong> 条待审核。未核实的 AI 经验在议见厅会显示“仅供参考，未核实”。
              </p>
            </div>
          </section>
        )}

        {tab === "export" && (
          <section className="mt-4" data-testid="admin-export">
            <div className="rounded-2xl border border-orange-100 bg-white/95 p-5 shadow-sm">
              <h2 className="text-base font-medium">一键导出社区数据</h2>
              <p className="mt-1 text-xs leading-5 text-stone-500">
                导出当前社区的议题、谈拢卡、纪要核心与数据指纹，文件为 JSON。手机上可直接下载，也可以发给街道办留档。
              </p>
              <button
                type="button"
                onClick={() => void exportCommunityData()}
                disabled={exportBusy}
                data-testid="export-community-mobile"
                className="mt-4 w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-medium text-white disabled:opacity-50"
              >
                {exportBusy ? "正在打包…" : "下载社区数据 JSON"}
              </button>
              {exportNotice && (
                <p className="mt-3 rounded-lg bg-stone-100 px-3 py-2 text-xs leading-5 text-stone-600">{exportNotice}</p>
              )}
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800">
                微信内如果提示“无法打开”，请点右上角「…」→「在浏览器打开」再下载；文件会保存在手机的“下载”里。
              </p>
            </div>
          </section>
        )}

        {tab === "health" && (
          <section className="mt-4" data-testid="health-inspection">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium">议题健康度巡检</h2>
              <div className="flex items-center gap-2 text-xs text-stone-500">
                <span>静默阈值</span>
                <select
                  value={healthThreshold}
                  onChange={(event) => setHealthThreshold(Number(event.target.value))}
                  className="rounded-lg border border-orange-100 bg-white px-2 py-1 text-xs"
                >
                  <option value={72}>72 小时（默认）</option>
                  <option value={24}>24 小时</option>
                  <option value={1}>1 小时</option>
                  <option value={0}>全部议题</option>
                </select>
              </div>
            </div>

            {healthLoading ? (
              <p className="mt-4 text-sm text-stone-500">正在巡检…</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {healthItems.map((item) => {
                  const nudged = nudgedIds.includes(item.id);
                  const stale = item.hours_silent >= healthThreshold;
                  return (
                    <li
                      key={item.id}
                      className={`rounded-2xl border p-4 shadow-sm ${
                        stale ? "border-rose-200 bg-rose-50/40" : "border-orange-100 bg-white/95"
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-600">
                          {STAGE_LABEL[item.current_stage] ?? item.current_stage}
                        </span>
                        <span className="text-sm font-medium">{item.title}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] ${
                            stale ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"
                          }`}
                        >
                          {stale ? "濒死 · 需介入" : "活跃"}
                        </span>
                        <span className="ml-auto text-xs text-stone-500">
                          已静默 {item.hours_silent} 小时 · {item.member_count} 人
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-stone-500">
                        最近发言：
                        {item.last_message_at
                          ? new Date(item.last_message_at).toLocaleString("zh-CN", { hour12: false })
                          : `尚无发言（创建于 ${new Date(item.created_at).toLocaleString("zh-CN", { hour12: false })}）`}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {stale ? (
                          <button
                            type="button"
                            disabled={nudgeBusy === item.id || nudged}
                            onClick={() => void nudgeIssue(item)}
                            data-testid="nudge-issue"
                            className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs text-white disabled:bg-stone-300"
                          >
                            {nudged ? "已催办 · 等待响应" : nudgeBusy === item.id ? "催办中…" : "一键催办"}
                          </button>
                        ) : (
                          <span className="text-xs text-stone-400">仍在讨论节奏内</span>
                        )}
                        <Link
                          href={`/console/issue/${item.id}`}
                          className="text-xs text-orange-700 underline underline-offset-2"
                        >
                          查看工作台
                        </Link>
                      </div>
                    </li>
                  );
                })}
                {healthItems.length === 0 && (
                  <li className="rounded-2xl border border-orange-100 bg-white/95 p-4 text-sm text-stone-500">
                    当前没有进行中的议题。
                  </li>
                )}
              </ul>
            )}

            <p className="mt-3 text-xs leading-5 text-stone-400">
              催办会以“小议”身份发一条温和提醒，并在所有参与者的通知中心生成未读消息；同一议题 6 小时内只能催办一次。
            </p>
          </section>
        )}

        {tab === "home" && (
          <>
            <GovernanceCommandCenter onNavigate={(next) => setTab(next as typeof tab)} />
            <CoordinationPanel />
          </>
        )}

        {tab === "cockpit" && (
          <section className="mt-4 space-y-4" data-testid="health-cockpit">
            <div className="rounded-3xl bg-gradient-to-br from-[#123f3b] via-[#155e56] to-[#0D9488] p-6 text-white shadow-sm">
              <p className="text-[11px] tracking-[0.24em] text-teal-200">COMMUNITY HEALTH</p>
              <h2 className="mt-2 text-2xl font-semibold">社区健康驾驶舱</h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-teal-50/85">
                <span data-testid="stats-scope">
                  {cockpit?.scope_label ?? `统计范围：${cockpit?.community_name ?? communityNameState ?? "本社区"} · 累计（全部历史）`}
                </span>
                ；发言热力与词频为近 28 天真实发言。
                每一格、每一根柱都能追溯到原话，可以直接截图作为向街道办申请资源与经费的依据。
              </p>
              <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: "进行中议题", value: cockpit?.summary.active_issues ?? 0 },
                  { label: "本月发言", value: cockpit?.summary.month_messages ?? 0 },
                  { label: "已谈拢", value: cockpit?.summary.closed_with_consensus ?? 0 },
                  { label: "本月激烈表达", value: cockpit?.summary.month_extreme_words ?? 0 },
                ].map((item) => (
                  <div key={item.label} className="rounded-2xl bg-white/10 px-3 py-2.5">
                    <dt className="text-[11px] text-teal-100/80">{item.label}</dt>
                    <dd className="mt-0.5 text-xl font-semibold">{item.value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {cockpitLoading && !cockpit && (
              <div className="space-y-3">
                <Skeleton className="h-32 w-full rounded-2xl" />
                <Skeleton className="h-52 w-full rounded-2xl" />
              </div>
            )}

            <div className="rounded-3xl bg-white/95 p-5 shadow-sm">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold">本月居民最关心的三件事</h3>
                  <p className="mt-1 text-xs text-stone-500">
                    按本月议题标题与真实发言的词频统计，占比 = 该话题命中次数 / 全部话题命中次数。
                  </p>
                </div>
                <span className="rounded-full bg-orange-50 px-3 py-1 text-[11px] text-orange-700">
                  可直接写进申请材料
                </span>
              </div>
              {cockpit && cockpit.topics.length > 0 ? (
                <ul className="mt-4 space-y-3">
                  {cockpit.topics.map((topic, index) => (
                    <li key={topic.label}>
                      <div className="flex items-baseline justify-between text-sm">
                        <span className="font-medium">
                          {index + 1}. {topic.label}
                        </span>
                        <span className="text-stone-500">
                          {topic.ratio}% · {topic.count} 次提及
                        </span>
                      </div>
                      <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-stone-100">
                        <div
                          className={`h-full rounded-full ${
                            index === 0 ? "bg-[#FF7A45]" : index === 1 ? "bg-[#0D9488]" : "bg-amber-400"
                          }`}
                          style={{ width: `${Math.max(6, Number(topic.ratio))}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 rounded-2xl bg-stone-50 p-4 text-sm text-stone-500">
                  本月还没有足够的发言可以归纳话题。等第一轮议事开始，这里会自动长出来。
                </p>
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-3xl bg-white/95 p-5 shadow-sm" data-testid="emotion-heatmap">
                <h3 className="text-base font-semibold">社区情绪热力图</h3>
                <p className="mt-1 text-xs text-stone-500">
                  近 28 天按「周几 × 时段」聚合。绿色越深越愿意商量，红色越深火药味越重；灰色代表没有发言。
                </p>
                {cockpit && cockpit.heatmap.total_messages > 0 ? (
                  <>
                    <div className="mt-4 grid grid-cols-[52px_repeat(4,minmax(0,1fr))] gap-1 text-[10px]">
                      <span />
                      {TIME_SLOT_LABELS.map((label) => (
                        <span key={label} className="text-center text-stone-400">
                          {label}
                        </span>
                      ))}
                      {WEEKDAY_LABELS.map((weekday, dayIndex) => (
                        <Fragment key={weekday}>
                          <span className="flex items-center text-stone-400">{weekday}</span>
                          {cockpit.heatmap.cells
                            .filter((cell) => cell.weekday === dayIndex)
                            .map((cell) => (
                              <span
                                key={`${cell.weekday}-${cell.slot}`}
                                title={
                                  cell.score === null
                                    ? "该时段没有发言"
                                    : `健康度 ${cell.score} · ${cell.messages} 条发言 · ${cell.extreme} 次激烈表达`
                                }
                                className={`flex h-9 items-center justify-center rounded-lg text-[10px] font-medium ${
                                  cell.score === null
                                    ? "bg-stone-100 text-stone-300"
                                    : cell.score >= 70
                                      ? "bg-emerald-200 text-emerald-900"
                                      : cell.score >= 45
                                        ? "bg-amber-200 text-amber-900"
                                        : "bg-rose-200 text-rose-900"
                                }`}
                              >
                                {cell.messages > 0 ? cell.messages : ""}
                              </span>
                            ))}
                        </Fragment>
                      ))}
                    </div>
                    <p className="mt-3 text-[11px] text-stone-400">
                      综合健康度 {cockpit.heatmap.average_score ?? "—"}（50 为中性）· 样本{" "}
                      {cockpit.heatmap.total_messages} 条发言
                    </p>
                  </>
                ) : (
                  <p className="mt-4 rounded-2xl bg-stone-50 p-4 text-sm text-stone-500">
                    还没有足够的发言生成热力图。先开一场议事，情绪就会在这里沉淀成可解释的数据。
                  </p>
                )}
              </div>

              <div className="rounded-3xl bg-white/95 p-5 shadow-sm" data-testid="consensus-funnel">
                <h3 className="text-base font-semibold">矛盾化解漏斗</h3>
                <p className="mt-1 text-xs text-stone-500">
                  看议题卡在哪一步：越往下掉得越多，越说明这一步需要人手和资源。
                </p>
                {cockpit ? (
                  <ul className="mt-4 space-y-2.5">
                    {cockpit.funnel.map((step, index) => (
                      <li key={step.stage}>
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="font-medium text-stone-700">{step.label}</span>
                          <span className="text-stone-500">
                            {step.count} 个
                            {step.conversion !== null && (
                              <span className={step.conversion >= 60 ? "ml-2 text-teal-700" : "ml-2 text-rose-600"}>
                                转化 {step.conversion}%
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="mt-1 h-6 overflow-hidden rounded-lg bg-stone-100">
                          <div
                            className="flex h-full items-center justify-end rounded-lg bg-gradient-to-r from-teal-500 to-teal-700 px-2 text-[10px] font-medium text-white"
                            style={{ width: `${Math.max(8, Number(step.ratio))}%`, opacity: 1 - index * 0.08 }}
                          >
                            {step.ratio}%
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-4 text-sm text-stone-500">正在统计…</p>
                )}
              </div>
            </div>
          </section>
        )}

        {tab === "issues" && (
          <section className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1 rounded-full border border-orange-100 bg-white p-1 text-xs">
                {[
                  { value: "active", label: "进行中" },
                  { value: "archived", label: "已归档" },
                  { value: "all", label: "全部" },
                ].map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setPoolFilter(item.value as typeof poolFilter)}
                    className={
                      poolFilter === item.value
                        ? "rounded-full bg-teal-700 px-3 py-1 text-white"
                        : "rounded-full px-3 py-1 text-stone-500 hover:text-orange-700"
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <select
                value={stageFilter}
                onChange={(event) => setStageFilter(event.target.value)}
                className="rounded-lg border border-orange-100 bg-white px-3 py-1.5 text-xs"
              >
                <option value="ALL">全部阶段</option>
                {Object.entries(STAGE_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-3 overflow-x-auto rounded-2xl border border-orange-100 bg-white/95 shadow-sm">
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-orange-100 bg-orange-50/40 text-left text-xs text-stone-500">
                    <th className="px-4 py-3">议题</th>
                    <th className="px-4 py-3">模板</th>
                    <th className="px-4 py-3">阶段</th>
                    <th className="px-4 py-3">相关方</th>
                    <th className="px-4 py-3">状态 / 待处理</th>
                    <th className="px-4 py-3">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredIssues.map((issue) => (
                    <tr key={issue.id} className="border-b border-orange-50 last:border-b-0">
                      <td className="px-4 py-3">
                        <p className="font-medium">{issue.title}</p>
                        <p className="mt-0.5 max-w-[280px] truncate text-xs text-black/45">{issue.description}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-black/55">{templateLabel(issue.template_type)}</td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] text-stone-500">
                          {STAGE_LABEL[issue.current_stage] ?? issue.current_stage}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">{issue.member_count}</td>
                      <td className="px-4 py-3 text-xs text-black/55">
                        {issue.archived && (
                          <span className="mr-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                            已归档
                          </span>
                        )}
                        {issue.pending_action}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-x-3 gap-y-1">
                          <Link href={`/issue/${issue.id}/room`} className="text-xs text-black/60 hover:text-black">
                            {issue.archived ? "查看归档 →" : "进入议见厅 →"}
                          </Link>
                          <Link href={`/issue/${issue.id}/poster`} className="text-xs text-orange-700 hover:underline" target="_blank">
                            打印海报 →
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {filteredIssues.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-xs text-black/40">
                        当前筛选条件下没有议题。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === "kb" && (
          <section className="mt-4">
            <h2 className="text-sm font-medium">知识库审核队列</h2>
            <p className="mt-1 text-xs text-black/50">
              议题结案后，AI 会自动复盘并生成“社区经验卡片”进入案例层待审核；批准后成为本小区专属智慧。
            </p>

            <ul className="mt-3 space-y-3">
              {pending.map((entry) => (
                <li key={entry.id} className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] ${LAYER_STYLE[entry.layer]}`}>
                      {LAYER_LABEL[entry.layer]}
                    </span>
                    <h3 className="text-sm font-medium">{entry.title}</h3>
                    {entry.title.startsWith("【AI复盘】") && (
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] text-violet-800">
                        AI 自动生成
                      </span>
                    )}
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800">待审核</span>
                  </div>
                  <p className="mt-1 text-xs text-black/50">来源：{entry.source_ref}</p>
                  {entry.content && (
                    <details className="mt-2 rounded-xl border border-violet-100 bg-violet-50/40 p-2.5">
                      <summary className="cursor-pointer text-xs font-medium text-violet-900">
                        查看 AI 复盘全文（{entry.content.length} 字）
                      </summary>
                      <pre className="experience-card mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-6 text-black/70">
                        {entry.content}
                      </pre>
                    </details>
                  )}
                  <p className="mt-1 text-xs text-black/40">
                    提交方：{entry.submitted_by} · {entry.submitted_at}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => review(entry, "approved")}
                      className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs text-white"
                    >
                      {entry.title.startsWith("【AI复盘】") ? "由居委会核实" : "批准"}
                    </button>
                    <button
                      type="button"
                      onClick={() => review(entry, "rejected")}
                      className="rounded-lg border border-orange-200 px-3 py-1.5 text-xs"
                    >
                      退回补充来源
                    </button>
                  </div>
                </li>
              ))}
              {pending.length === 0 && (
                <li className="rounded-2xl border border-dashed border-orange-200 p-8 text-center text-xs text-stone-400">
                  待审核队列已清空。
                </li>
              )}
            </ul>

            {approved.length > 0 && (
              <div className="mt-6">
                <h3 className="text-sm font-medium text-teal-800">已批准（{approved.length}）</h3>
                <ul className="mt-2 space-y-2">
                  {approved.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-wrap items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50/60 p-3 text-sm"
                    >
                      <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[11px] text-teal-800">已批准</span>
                      <span className="font-medium">{entry.title}</span>
                      <span className="text-xs text-black/45">{entry.source_ref}</span>
                      <button
                        type="button"
                        onClick={() => review(entry, "pending")}
                        className="ml-auto text-xs text-black/45 hover:text-black"
                      >
                        恢复待审
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {rejected.length > 0 && (
              <div className="mt-6">
                <h3 className="text-sm font-medium text-black/60">已退回（{rejected.length}）</h3>
                <ul className="mt-2 space-y-2">
                  {rejected.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-wrap items-center gap-2 rounded-2xl border border-orange-100 bg-white p-3 text-sm"
                    >
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">已退回</span>
                      <span>{entry.title}</span>
                      <button
                        type="button"
                        onClick={() => review(entry, "pending")}
                        className="ml-auto text-xs text-black/45 hover:text-black"
                      >
                        恢复待审
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {tab === "effectiveness" && (
          <section className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">治理成效看板</h2>
                <p className="mt-1 text-xs text-black/50">
                  给居委会主任看的一页数据：{effectiveness?.community_name ?? "当前社区"}议事工作的真实汇总。
                </p>
                <p data-testid="stats-scope" className="mt-1 text-[11px] text-black/45">
                  {effectiveness?.scope_label ?? `统计范围：${effectiveness?.community_name ?? "当前社区"} · 累计（全部历史）`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="effectiveness-refresh"
                  onClick={() => setRefreshKey((key) => key + 1)}
                  disabled={effLoading}
                  className="rounded-lg border border-orange-200 bg-white px-3 py-2 text-xs text-stone-700 disabled:opacity-50"
                >
                  {effLoading ? "刷新中…" : "刷新数据"}
                </button>
                <Link
                  href="/console/report"
                  target="_blank"
                  className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-medium text-white hover:bg-orange-700"
                >
                  生成《议事工作汇报》PDF →
                </Link>
              </div>
            </div>

            {effLoading && !effectiveness && (
              <p className="text-sm text-black/50">正在汇总治理成效…</p>
            )}

            {effectiveness && (
              <>
                <dl className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
                    <dt className="text-xs text-black/50">累计解决议题</dt>
                    <dd className="mt-1 text-3xl font-semibold text-teal-700">
                      {effectiveness.metrics.closed_total}
                    </dd>
                    <dd className="mt-1 text-[11px] text-black/45">
                      共 {effectiveness.metrics.total_issues} 个议题
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
                    <dt className="text-xs text-black/50">平均解决周期</dt>
                    <dd className="mt-1 text-3xl font-semibold text-orange-700">
                      {formatDays(effectiveness.metrics.avg_cycle_days)}
                    </dd>
                    <dd className="mt-1 text-[11px] text-black/45">从发起到结案</dd>
                  </div>
                  <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
                    <dt className="text-xs text-black/50">共识达成率</dt>
                    <dd className="mt-1 text-3xl font-semibold text-teal-700">
                      {formatRate(effectiveness.metrics.consensus_rate)}
                    </dd>
                    <dd className="mt-1 text-[11px] text-black/45">
                      达成 {effectiveness.metrics.closed_with_consensus} / 未达成{" "}
                      {effectiveness.metrics.closed_without_consensus}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
                    <dt className="text-xs text-black/50">进行中议题</dt>
                    <dd className="mt-1 text-3xl font-semibold text-stone-700">
                      {effectiveness.metrics.active_issues}
                    </dd>
                    <dd className="mt-1 text-[11px] text-black/45">仍在博弈或推进中</dd>
                  </div>
                </dl>

                <div
                  data-testid="community-health"
                  className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-medium">社区健康度与情感雷达</h3>
                      <p className="mt-1 text-xs text-black/50">
                        统计真实发言中的妥协词与极端词，每个数字都能追溯到原话。
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-medium ${
                        HEAT_META[effectiveness.sentiment.heat].className
                      }`}
                    >
                      {HEAT_META[effectiveness.sentiment.heat].emoji}{" "}
                      {HEAT_META[effectiveness.sentiment.heat].label} · 健康度{" "}
                      {effectiveness.sentiment.score}
                    </span>
                  </div>

                  {effectiveness.sentiment.alert && (
                    <p
                      data-testid="sentiment-alert"
                      className="mt-3 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs leading-5 text-rose-900"
                    >
                      ⚠️ {effectiveness.sentiment.alert}
                    </p>
                  )}

                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-teal-100 bg-teal-50/60 p-3">
                      <p className="text-xs text-teal-900/70">妥协 / 合作词</p>
                      <p className="mt-1 text-2xl font-semibold text-teal-800">
                        {effectiveness.sentiment.cooperation_total}
                      </p>
                      <p className="text-[11px] text-teal-900/60">如“商量、理解、各让一步”</p>
                    </div>
                    <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-3">
                      <p className="text-xs text-rose-900/70">极端 / 对立词</p>
                      <p className="mt-1 text-2xl font-semibold text-rose-800">
                        {effectiveness.sentiment.extreme_total}
                      </p>
                      <p className="text-[11px] text-rose-900/60">如“绝对不行、没得谈、滚”</p>
                    </div>
                    <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-3">
                      <p className="text-xs text-amber-900/70">近 24 小时极端词</p>
                      <p className="mt-1 text-2xl font-semibold text-amber-800">
                        {effectiveness.sentiment.extreme_recent_24h}
                      </p>
                      <p className="text-[11px] text-amber-900/60">突然升高时优先线下安抚</p>
                    </div>
                  </div>

                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] text-black/55">
                      <span>火药味指数（越高越需要介入）</span>
                      <span className="font-medium">{100 - effectiveness.sentiment.score}</span>
                    </div>
                    <div className="mt-1 h-3 overflow-hidden rounded-full bg-stone-100">
                      <div
                        className={
                          effectiveness.sentiment.heat === "hot"
                            ? "h-full bg-rose-500"
                            : effectiveness.sentiment.heat === "warm"
                              ? "h-full bg-amber-500"
                              : "h-full bg-emerald-500"
                        }
                        style={{ width: `${100 - effectiveness.sentiment.score}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-3 space-y-2">
                    <h4 className="text-xs font-medium text-black/60">分议题火药味</h4>
                    {effectiveness.sentiment.issues.filter((item) => item.message_count > 0).length === 0 ? (
                      <p className="rounded-lg border border-dashed border-orange-200 p-3 text-xs text-stone-500">
                        还没有可统计的发言。居民开始在议见厅说话后，这里会出现真实词频。
                      </p>
                    ) : (
                      effectiveness.sentiment.issues
                        .filter((item) => item.message_count > 0)
                        .slice(0, 5)
                        .map((item) => (
                          <div
                            key={item.issue_id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 bg-stone-50/60 px-3 py-2"
                          >
                            <span className="text-xs font-medium text-stone-800">
                              {item.issue_title ?? "议题"}
                            </span>
                            <span className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span
                                className={`rounded-full px-2 py-0.5 ${HEAT_META[item.heat].className}`}
                              >
                                {HEAT_META[item.heat].emoji} {HEAT_META[item.heat].label}
                              </span>
                              <span className="text-teal-700">合作 {item.cooperation}</span>
                              <span className="text-rose-700">极端 {item.extreme}</span>
                              <span className="text-black/40">{item.message_count} 条发言</span>
                            </span>
                            {(item.extreme_hits.length > 0 || item.cooperation_hits.length > 0) && (
                              <p className="w-full text-[10px] leading-4 text-black/40">
                                {item.extreme_hits.length > 0 && `极端词：${item.extreme_hits.join("、")}`}
                                {item.extreme_hits.length > 0 && item.cooperation_hits.length > 0 && " · "}
                                {item.cooperation_hits.length > 0 && `合作词：${item.cooperation_hits.join("、")}`}
                              </p>
                            )}
                          </div>
                        ))
                    )}
                  </div>
                </div>

                <section data-testid="undercurrent-radar" className="overflow-hidden rounded-2xl border border-teal-900/15 bg-[#123f3b] text-white shadow-sm">
                  <div className="border-b border-white/10 px-4 py-4 sm:px-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-semibold tracking-[0.24em] text-amber-200">UNDERCURRENT RADAR</p>
                        <h3 className="mt-1 text-base font-semibold">社区暗流雷达</h3>
                      </div>
                      <span className="rounded-full border border-white/15 px-2.5 py-1 text-[10px] text-teal-50/70">只提示线下工作，不给人贴标签</span>
                    </div>
                    <p className="mt-2 max-w-3xl text-xs leading-5 text-teal-50/70">
                      结合最后一次快速表态的弃权情况，以及近 14 天关键通知“未读且未回应”记录，找找系统通过之后仍值得上门再听一句的人。
                    </p>
                  </div>
                  {effectiveness.undercurrent.length === 0 ? (
                    <p className="px-4 py-5 text-xs leading-5 text-teal-50/70 sm:px-5">
                      当前没有发现弃权或未读未回应信号。没有信号不等于没有顾虑，线下沟通仍然重要。
                    </p>
                  ) : (
                    <ul className="divide-y divide-white/10">
                      {effectiveness.undercurrent.map((item) => (
                        <li key={item.issue_id} className="px-4 py-4 sm:px-5">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link href={`/console/issue/${item.issue_id}`} className="text-sm font-medium text-white underline decoration-white/30 underline-offset-4 hover:decoration-amber-200">
                                  {item.issue_title}
                                </Link>
                                {item.closed_with_consensus && (
                                  <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-medium text-amber-950">系统已通过 · 仍建议回访</span>
                                )}
                              </div>
                              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-teal-50/75">
                                <span>弃权 {item.abstain_count} 人 / {item.quick_stance_count} 人表态（{item.abstain_rate === null ? "暂无" : `${item.abstain_rate}%`}）</span>
                                <span>未读未回应 {item.unread_unanswered_count} 次 / {item.notification_target_count} 次送达（{item.unread_unanswered_rate === null ? "暂无" : `${item.unread_unanswered_rate}%`}）</span>
                              </div>
                            </div>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {item.members.map((member) => (
                              <span key={member.user_id} className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[10px] text-teal-50/85">
                                {member.display_name} · {member.stakeholder_type}
                                {member.abstained ? " · 弃权" : ""}
                                {member.unread_unanswered > 0 ? ` · ${member.unread_unanswered} 次未读未回应` : ""}
                              </span>
                            ))}
                          </div>
                          <p className="mt-3 rounded-xl bg-amber-100/95 p-3 text-xs leading-6 text-amber-950">{item.suggestion}</p>
                          <p className="mt-2 text-[10px] leading-4 text-teal-50/50">{item.caveat}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
                    <h3 className="text-sm font-medium">参与度分析</h3>
                    <p className="mt-1 text-xs text-black/50">
                      深度发言人数 vs 快速表态人数 vs 沉默成员，看清谁是意见领袖、谁还没被触达。
                    </p>
                    {(() => {
                      const deep = effectiveness.participation.deep_speakers.length;
                      const quick =
                        effectiveness.participation.leaders.length +
                        effectiveness.participation.quick_only.length;
                      const silent = effectiveness.participation.silent_count;
                      const max = Math.max(deep, quick, silent, 1);
                      const rows = [
                        { label: "深度发言（发过立场卡）", value: deep, color: "bg-teal-600" },
                        { label: "快速表态（只点了支持/反对）", value: quick, color: "bg-amber-500" },
                        { label: "沉默成员（加入但未表态）", value: silent, color: "bg-slate-400" },
                      ];
                      return (
                        <div className="mt-3 space-y-3">
                          {rows.map((row) => (
                            <div key={row.label}>
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-black/65">{row.label}</span>
                                <span className="font-medium text-black/80">{row.value} 人</span>
                              </div>
                              <div className="mt-1 h-3 overflow-hidden rounded-full bg-stone-100">
                                <div
                                  className={`h-full ${row.color}`}
                                  style={{ width: `${(row.value / max) * 100}%` }}
                                />
                              </div>
                            </div>
                          ))}
                          <p className="text-[11px] text-black/40">
                            柱状图宽度由真实人数按比例计算（最高为 {max} 人）。
                          </p>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
                    <h3 className="text-sm font-medium">社区意见领袖</h3>
                    <p className="mt-1 text-xs text-black/50">
                      既深度发言、又参与快速表态的活跃居民，是议事的关键推动者。
                    </p>
                    {effectiveness.participation.leaders.length === 0 ? (
                      <p className="mt-3 rounded-lg border border-dashed border-orange-200 p-3 text-xs text-stone-500">
                        还没有同时深度发言并快速表态的居民。
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-2">
                        {effectiveness.participation.leaders.map((stat) => (
                          <li
                            key={stat.user_id}
                            className="flex items-center justify-between rounded-xl border border-teal-100 bg-teal-50/50 px-3 py-2 text-sm"
                          >
                            <span className="font-medium text-teal-900">{stat.display_name}</span>
                            <span className="text-[11px] text-teal-700">
                              立场卡 {stat.card_count} · 快速表态 {stat.stance_count}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {effectiveness.participation.quick_only.length > 0 && (
                      <p className="mt-3 text-[11px] text-black/45">
                        另有 {effectiveness.participation.quick_only.length} 人只快速表态、尚未深度发言；
                        沉默成员 {effectiveness.participation.silent_count} 人，建议线下动员。
                      </p>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
                  <h3 className="text-sm font-medium">近期治理轨迹</h3>
                  <p className="mt-1 text-xs text-black/50">结案与休会议题的时间线，点击可查看当时的红头纪要。</p>
                  <CommunityTimeline items={effectiveness.timeline} />
                </div>
              </>
            )}

            <div
              data-testid="war-report"
              className="rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50 to-teal-50/60 p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-medium text-stone-900">生成社区治理战报长图</h3>
                  <p className="mt-1 text-xs leading-5 text-stone-600">
                    把累计讨论的议题、达成的共识、办结的实事排成一张长图，底部带本社区二维码。
                    生成后可长按保存，发到业主群和朋友圈。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void generateWarReport()}
                  disabled={warBusy}
                  data-testid="generate-war-report"
                  className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  {warBusy ? "正在生成…" : "生成战报长图"}
                </button>
              </div>

              {warNotice && (
                <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">{warNotice}</p>
              )}

              {/* 绘制用画布：生成前隐藏 */}
              <canvas ref={warCanvasRef} className="hidden" aria-hidden />

              {warPreview && (
                <div className="mt-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={warPreview}
                    alt={`${warModel?.community_name ?? "社区"}治理战报长图`}
                    className="mx-auto w-full max-w-[300px] rounded-xl border border-orange-200 shadow-sm"
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                    <a
                      href={warPreview}
                      download={`${warModel?.community_name ?? "社区"}-${warModel?.month_label ?? ""}治理战报.png`}
                      data-testid="download-war-report"
                      className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-medium text-white"
                    >
                      下载长图
                    </a>
                    <span className="text-[11px] text-stone-500">手机端可长按图片保存</span>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {tab === "community" && (
          <section className="mt-4 space-y-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-4 text-xs text-stone-500 shadow-sm">
              数据导出与社区重置已迁移到独立的【系统设置 · 数据与安全】。
              <button
                type="button"
                onClick={() => setTab("settings")}
                className="ml-1 font-medium text-teal-800 underline"
              >
                前往系统设置 →
              </button>
            </div>

            <div data-testid="grid-import" className="rounded-2xl border border-teal-200 bg-teal-50/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-medium text-teal-900">批量导入楼栋 / 住户</h2>
                  <p className="mt-1 text-xs leading-5 text-teal-900/70">
                    下载模板填好后上传，系统会按楼栋生成网格住户（默认测试居民，密码 123456），不用一户户手录。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadGridTemplate}
                  className="rounded-lg border border-teal-300 bg-white px-3 py-2 text-xs text-teal-800"
                >
                  下载 CSV 模板
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <label className="cursor-pointer rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white">
                  选择 CSV 文件
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(event) => void pickGridCsv(event.target.files?.[0] ?? null)}
                  />
                </label>
                <span className="text-xs text-stone-500">
                  {gridFileName ? `${gridFileName} · 可导入 ${gridRows.length} 户` : "支持 1—6 号楼，单次最多 200 户"}
                </span>
                {gridRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void submitGridImport()}
                    disabled={gridBusy}
                    data-testid="submit-grid-import"
                    className="ml-auto rounded-lg bg-orange-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                  >
                    {gridBusy ? "导入中…" : `确认导入 ${gridRows.length} 户`}
                  </button>
                )}
              </div>

              {gridErrors.length > 0 && (
                <ul className="mt-2 space-y-1 rounded-lg bg-amber-50 p-2 text-[11px] leading-5 text-amber-900">
                  {gridErrors.slice(0, 5).map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              )}

              {gridResult && (
                <div className="mt-3 rounded-xl border border-teal-200 bg-white p-3 text-xs" data-testid="grid-import-result">
                  <p className="font-medium text-teal-900">
                    已导入 {gridResult.imported} 户（新建 {gridResult.created}，复用 {gridResult.reused}）
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {gridResult.buildings.map((building) => (
                      <span key={building.name} className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] text-teal-800">
                        {building.name} · {building.count} 户
                      </span>
                    ))}
                  </div>
                  {gridResult.sample_accounts.length > 0 && (
                    <div className="mt-2 text-[11px] leading-5 text-stone-500">
                      测试居民账号（可直接登录手机端）：
                      {gridResult.sample_accounts.map((account) => (
                        <span key={account.email} className="ml-1 inline-block rounded bg-stone-100 px-1.5">
                          {account.name} {account.email}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div data-testid="demo-script" className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium text-rose-900">演示剧本 · 加装电梯争议</h2>
                  <p className="mt-1 text-xs text-rose-900/70">
                    一键生成一个正在激烈博弈的完整议题：3 个角色立场卡、AI 劝架、2 个方案包、3 条休会待办与任务。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={injectDemoScript}
                  disabled={demoBusy}
                  className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  {demoBusy ? "注入中…" : "注入测试剧本"}
                </button>
              </div>
              {demoNotice && (
                <p className="mt-2 rounded-lg border border-rose-200 bg-white/80 p-2 text-xs text-rose-800">
                  {demoNotice}
                  {demoIssueId && (
                    <Link href={`/issue/${demoIssueId}/room`} className="ml-2 font-medium underline">
                      进入议题 →
                    </Link>
                  )}
                </p>
              )}
            </div>

            <div
              data-testid="resource-pool"
              className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-medium text-amber-900">社区资源池 · 年度预算</h2>
                <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] text-amber-800">
                  {pool?.year ?? new Date().getFullYear()} 年度
                </span>
              </div>
              <p className="mt-1 text-xs text-amber-900/70">
                例如本年度维修基金余额。议题可设置预算上限；生成方案包时会自动估算成本，超出预算会红色提醒居民。
              </p>

              {poolNotice && (
                <p className="mt-2 rounded-lg border border-amber-300 bg-white/80 p-2 text-xs text-amber-900">
                  {poolNotice}
                </p>
              )}

              <form onSubmit={savePool} className="mt-3 flex flex-wrap items-end gap-2">
                <label className="block flex-1 text-xs text-black/60">
                  资源池总额（元）
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={poolInput}
                    onChange={(event) => setPoolInput(event.target.value)}
                    placeholder="例如：50000"
                    className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm outline-none focus:border-amber-500"
                  />
                </label>
                <button
                  type="submit"
                  disabled={poolBusy}
                  className="rounded-lg bg-amber-700 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                >
                  {poolBusy ? "保存中…" : "保存资源池"}
                </button>
              </form>

              {poolUsage && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-white p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-xs text-black/55">已占用（已支出 + 已预留）</p>
                    <p className="resource-pool-value text-lg font-semibold text-amber-900">
                      ¥{(poolUsage.spent + poolUsage.reserved).toLocaleString("zh-CN")}
                      <span className="ml-1 text-xs font-normal text-black/45">
                        / ¥{poolUsage.total.toLocaleString("zh-CN")}
                      </span>
                    </p>
                  </div>
                  <div className="mt-2 h-3 overflow-hidden rounded-full bg-stone-100">
                    <div
                      className="h-full rounded-full bg-amber-500"
                      style={{ width: `${Math.round(poolUsage.usage_ratio * 100)}%` }}
                    />
                  </div>
                  <div className="mt-2 grid grid-cols-1 gap-2 text-center text-[11px] sm:grid-cols-3">
                    <div className="rounded-lg bg-rose-50 px-2 py-1.5 text-rose-700">
                      已支出
                      <span className="mt-0.5 block text-sm font-semibold">
                        ¥{poolUsage.spent.toLocaleString("zh-CN")}
                      </span>
                    </div>
                    <div className="rounded-lg bg-amber-50 px-2 py-1.5 text-amber-800">
                      已预留
                      <span className="mt-0.5 block text-sm font-semibold">
                        ¥{poolUsage.reserved.toLocaleString("zh-CN")}
                      </span>
                    </div>
                    <div className="rounded-lg bg-emerald-50 px-2 py-1.5 text-emerald-700">
                      可用余额
                      <span className="mt-0.5 block text-sm font-semibold">
                        ¥{poolUsage.available.toLocaleString("zh-CN")}
                      </span>
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] leading-4 text-black/45">
                    口径：已结案且有共识的议题计入“已支出”，进行中议题按其预算上限计入“已预留”。当前有{" "}
                    {poolUsage.issues_with_budget} 个议题设置了预算。
                  </p>
                </div>
              )}

              {poolIssues.length > 0 && (
                <ul className="mt-3 space-y-1.5">
                  {poolIssues.slice(0, 5).map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5 text-xs">
                      <span className="min-w-0 flex-1 truncate text-stone-700">{item.title}</span>
                      <span className="font-medium text-amber-900">¥{item.budget.toLocaleString("zh-CN")}</span>
                      <span className="text-[11px] text-black/40">
                        {item.stage === "CLOSED"
                          ? item.closure_type === "closed_with_consensus"
                            ? "已支出"
                            : "未达成"
                          : "已预留"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-teal-200 bg-teal-50/60 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-medium text-teal-900">社区名片 · {community?.name ?? "当前社区"}</h2>
                <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] text-teal-800">
                  本社区上下文
                </span>
              </div>
              <p className="mt-1 text-xs text-teal-900/70">
                写下本小区的现实条件（老旧、老人多、无地下车库…）。它不会替居民说话，只帮助检索时理解“这个小区是什么样”。
              </p>

              {communityNotice && (
                <p className="mt-2 rounded-lg border border-teal-200 bg-white/80 p-2 text-xs text-teal-800">
                  {communityNotice}
                </p>
              )}

              <form onSubmit={saveCommunityProfile} className="mt-3">
                <label className="block text-xs text-black/55">
                  社区简介
                  <CompanionTextareaGuide scene="community_profile" className="mt-1">
                    <textarea
                      value={communityDescription}
                      onChange={(event) => setCommunityDescription(event.target.value)}
                      rows={3}
                      maxLength={500}
                      placeholder="例如：2000 年前建成的老旧小区，60 岁以上居民占 40%，无地下车库，地面车位约 80 个。"
                      className="w-full rounded-lg border border-teal-200 bg-white px-3 py-2 text-sm outline-none focus:border-teal-500"
                    />
                  </CompanionTextareaGuide>
                </label>

                <p className="mt-3 text-xs text-black/55">社区特征标签</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {COMMUNITY_TAG_OPTIONS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={
                        communityTags.includes(tag)
                          ? "rounded-full bg-teal-700 px-3 py-1 text-[11px] text-white"
                          : "rounded-full border border-teal-200 bg-white px-3 py-1 text-[11px] text-stone-600 hover:border-teal-400"
                      }
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={communityBusy}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                  >
                    {communityBusy ? "正在保存…" : "保存社区名片"}
                  </button>
                  <span className="text-[11px] text-black/40">数据写入 audit_logs，不新增数据表。</span>
                </div>
              </form>
            </div>

            <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
              <h2 className="text-sm font-medium">上传本社区专属知识</h2>
              <p className="mt-1 text-xs text-black/50">
                例如《本小区业主大会议事规则（草稿）》《本小区电动车充电桩管理办法》。上传后直接进入智库，并在议见厅“查依据”中优先展示。
              </p>

              <form onSubmit={uploadCommunityKb} className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block text-xs text-black/55">
                  层级
                  <select
                    value={upload.layer}
                    onChange={(event) => setUpload((current) => ({ ...current, layer: event.target.value }))}
                    className="mt-1 w-full rounded-lg border border-orange-100 bg-white px-3 py-2 text-sm outline-none focus:border-orange-400"
                  >
                    <option value="normative">法律法规（规范层）</option>
                    <option value="case">他山之石（案例层）</option>
                    <option value="procedural">议事程序（程序层）</option>
                  </select>
                </label>
                <label className="block text-xs text-black/55">
                  标题
                  <input
                    value={upload.title}
                    onChange={(event) => setUpload((current) => ({ ...current, title: event.target.value }))}
                    placeholder="例如：阳光花园电动车充电桩管理办法"
                    className="mt-1 w-full rounded-lg border border-orange-100 px-3 py-2 text-sm outline-none focus:border-orange-400"
                  />
                </label>
                <label className="block text-xs text-black/55 sm:col-span-2">
                  来源（必须可追溯）
                  <input
                    value={upload.source_ref}
                    onChange={(event) => setUpload((current) => ({ ...current, source_ref: event.target.value }))}
                    placeholder="例如：阳光花园业主大会 2026 年 3 月通过 / 本小区业委会（草稿）"
                    className="mt-1 w-full rounded-lg border border-orange-100 px-3 py-2 text-sm outline-none focus:border-orange-400"
                  />
                </label>
                <label className="block text-xs text-black/55 sm:col-span-2">
                  正文
                  <CompanionTextareaGuide scene="kb_entry" className="mt-1">
                    <textarea
                      value={upload.content}
                      onChange={(event) => setUpload((current) => ({ ...current, content: event.target.value }))}
                      rows={4}
                      placeholder="粘贴本小区的规则原文、管理办法或历史处理办法…"
                      className="w-full rounded-lg border border-orange-100 px-3 py-2 text-sm outline-none focus:border-orange-400"
                    />
                  </CompanionTextareaGuide>
                </label>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={
                      communityBusy || !upload.title.trim() || !upload.source_ref.trim() || !upload.content.trim()
                    }
                    className="rounded-lg bg-orange-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
                  >
                    {communityBusy ? "正在上传…" : "上传到本社区知识库"}
                  </button>
                </div>
              </form>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
                <h2 className="text-sm font-medium">本社区专属知识（{communityEntries.length}）</h2>
                {communityEntries.length === 0 ? (
                  <p className="mt-2 rounded-lg border border-dashed border-orange-200 p-3 text-xs text-stone-500">
                    还没有上传本社区专属内容。上传后，居民在议见厅查依据时它会排在全局知识前面。
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {communityEntries.map((entry) => (
                      <li key={entry.id} className="rounded-xl border border-orange-100 p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] ${LAYER_STYLE[entry.layer]}`}>
                            {LAYER_LABEL[entry.layer]}
                          </span>
                          <span className="font-medium">{entry.title}</span>
                        </div>
                        <p className="mt-1 text-xs text-black/45">来源：{entry.source_ref}</p>
                        <Link href={`/kb?entry=${entry.id}`} className="mt-1 inline-block text-xs text-orange-700 hover:underline">
                          在智库中查看 →
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-orange-100 bg-white/95 p-4 shadow-sm">
                <h2 className="text-sm font-medium">社区历史时间胶囊 · 议事大事记</h2>
                <p className="mt-1 text-xs text-black/50">
                  每一次结案或休会都留在这条时间线上。点击任意节点，可调出当时的《红头议事纪要》——这是社区的一笔宝贵财富。
                </p>
                {effLoading && !effectiveness ? (
                  <p className="mt-3 text-xs text-black/40">正在加载社区大事记…</p>
                ) : (
                  <CommunityTimeline
                    items={
                      effectiveness?.timeline ??
                      timeline.map((issue) => ({
                        id: issue.id,
                        title: issue.title,
                        current_stage: issue.current_stage,
                        closure_type: issue.closure_type ?? null,
                        closed_at: null,
                        created_at: issue.updated_at,
                        updated_at: issue.updated_at,
                        cycle_days: null,
                        tag:
                          issue.closure_type === "closed_with_consensus"
                            ? ("consensus" as const)
                            : issue.closure_type
                              ? ("failed" as const)
                              : ("closed" as const),
                      }))
                    }
                  />
                )}
              </div>
            </div>
          </section>
        )}
        {tab === "points" && <PointsMallPanel />}

        {tab === "settings" && (
          <SystemSettingsPanel
            initialSection={aiExhausted ? "ai" : "basic"}
            onCommunityNameChanged={setCommunityNameState}
          />
        )}
      </main>
      <XiaoyiAssistant context="console" />
    </>
  );
}
