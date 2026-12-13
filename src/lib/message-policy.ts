import type { IssueStage } from "@/lib/stage-machine";
import type { UserRole } from "@/lib/types/db";

export type SendableMessageType = "text" | "system" | "attachment";

export interface MessagePolicyInput {
  messageType: string;
  stage: IssueStage;
  isMember: boolean;
  isHost: boolean;
  role: UserRole;
}

export type PolicyResult =
  | { ok: true }
  | { ok: false; code: string; status: number; message: string };

/**
 * 消息发送策略（服务端唯一判定，前端不参与）。
 * - 仅议题成员/主持人可发言
 * - system 消息仅 facilitator / admin / 议题发起人
 * - PAUSED / CLOSED 冻结：只读，仅允许主持人发 system
 */
export function checkMessagePolicy(input: MessagePolicyInput): PolicyResult {
  const { messageType, stage, isMember, isHost, role } = input;

  if (!isMember && !isHost) {
    return { ok: false, code: "NOT_ISSUE_MEMBER", status: 403, message: "你不是该议题成员，无法在议见厅发言" };
  }

  if (messageType !== "text" && messageType !== "system" && messageType !== "attachment") {
    return {
      ok: false,
      code: "UNSUPPORTED_MESSAGE_TYPE",
      status: 400,
      message: "本阶段消息流仅支持 text、system 与 attachment 三种消息",
    };
  }

  const canSendSystem = isHost || role === "facilitator" || role === "admin";
  if (messageType === "system" && !canSendSystem) {
    return {
      ok: false,
      code: "FORBIDDEN_SYSTEM_MESSAGE",
      status: 403,
      message: "只有主持人、管理员或议题发起人可以发送系统消息",
    };
  }

  if ((stage === "PAUSED" || stage === "CLOSED") && messageType !== "system") {
    return {
      ok: false,
      code: "ISSUE_FROZEN",
      status: 409,
      message: `议题当前处于 ${stage}，议见厅已冻结：可以查看，但不能发送新消息或提交立场卡`,
    };
  }

  return { ok: true };
}
