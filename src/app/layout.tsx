import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { OfflineBanner } from "@/components/offline-banner";
import { GlobalToast } from "@/components/global-toast";
import { PrivacyConsent } from "@/components/privacy-consent";
import { MobileTabBar } from "@/components/mobile-tab-bar";
import { AgentServiceLayer } from "@/components/service/agent-service-layer";

export const metadata: Metadata = {
  title: "议见 | 议见，直到谈拢",
  description: "全龄社区博弈与共识协作平台：把吵了半天没结果的分歧，变成有阶段、有记录、有任务的议事过程。",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ea580c",
};

const seniorModeBootstrap = `try{if(window.localStorage.getItem('yijian.senior-mode')==='1'){document.documentElement.classList.add('senior-mode')}}catch(e){}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: seniorModeBootstrap }} />
      </head>
      <body className="min-h-dvh bg-[#fffbf5] antialiased">
        <OfflineBanner />
        {children}
        <PrivacyConsent />
        {/*
          同一视口只允许一个智能体悬浮入口：全局服务窗上线后，
          原 GlobalGuide（global-guide.tsx）不再渲染，避免两个悬浮头像同时出现。
        */}
        <AgentServiceLayer />
        <MobileTabBar />
        <GlobalToast />
      </body>
    </html>
  );
}
