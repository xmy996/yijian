import { NextResponse } from "next/server";
import {
  buildWechatManifest,
  buildWechatReply,
  verifyWechatSignature,
  WECHAT_CHANNELS,
  type WechatChannel,
  type WechatInbound,
} from "@/lib/wechat-embed";

function originOf(request: Request): string {
  try {
    return new URL(request.url).origin;
  } catch {
    return "";
  }
}

/** 协议清单：供微信群机器人 / 小程序 / 企微侧边栏读取 */
export async function GET(request: Request) {
  return NextResponse.json(buildWechatManifest(originOf(request)));
}

/**
 * 协议调用入口：微信群机器人 / 小程序 / 企微侧边栏 →
 *   { channel, community_code, group_id, sender_id, sender_name, text, timestamp }
 * 返回统一回复文本 + 内联确认卡 + 可跳转 Web 的 deep_link。
 * 若配置了 WECHAT_BRIDGE_TOKEN，则校验 signature / timestamp / nonce（sha1）。
 */
export async function POST(request: Request) {
  const url = new URL(request.url);
  const token = process.env.WECHAT_BRIDGE_TOKEN ?? "";
  if (token) {
    const signature = url.searchParams.get("signature") ?? "";
    const timestamp = url.searchParams.get("timestamp") ?? "";
    const nonce = url.searchParams.get("nonce") ?? "";
    if (!verifyWechatSignature(token, timestamp, nonce, signature)) {
      return NextResponse.json({ error: "INVALID_SIGNATURE" }, { status: 401 });
    }
  }

  let body: Partial<WechatInbound>;
  try {
    body = (await request.json()) as Partial<WechatInbound>;
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const text = typeof body.text === "string" ? body.text.trim().slice(0, 1000) : "";
  if (!text) return NextResponse.json({ error: "EMPTY_TEXT" }, { status: 400 });
  const channel: WechatChannel = WECHAT_CHANNELS.some((item) => item.id === body.channel)
    ? (body.channel as WechatChannel)
    : "group_bot";

  const reply = buildWechatReply(
    {
      channel,
      community_code: typeof body.community_code === "string" ? body.community_code : null,
      group_id: typeof body.group_id === "string" ? body.group_id : null,
      sender_id: typeof body.sender_id === "string" ? body.sender_id : null,
      sender_name: typeof body.sender_name === "string" ? body.sender_name : null,
      text,
      timestamp: typeof body.timestamp === "number" ? body.timestamp : Date.now(),
    },
    { origin: originOf(request) }
  );

  return NextResponse.json(reply);
}
