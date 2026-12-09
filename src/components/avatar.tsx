import {
  avatarLabel,
  bgColor,
  hairColor,
  resolveAvatar,
  skinColor,
  type AvatarConfig,
} from "@/lib/avatar";

/** 衣服底色：红马甲与安全帽各有专属配色，其余用沉静的制服色 */
function clothesColor(config: AvatarConfig): string {
  if (config.accessory === "red_vest") return "#b91c1c";
  if (config.accessory === "helmet") return "#475569";
  return "#5f8a80";
}

/** 头部轮廓：三种脸型共用同一套五官坐标，只改外轮廓 */
function FaceShape({ face, skin }: { face: AvatarConfig["face"]; skin: string }) {
  if (face === "round") return <ellipse cx="32" cy="28.5" rx="12" ry="11.5" fill={skin} />;
  if (face === "square") return <rect x="21" y="16.8" width="22" height="23" rx="6" fill={skin} />;
  return <ellipse cx="32" cy="28.5" rx="10.5" ry="12.5" fill={skin} />;
}

function Ears({ face, skin }: { face: AvatarConfig["face"]; skin: string }) {
  const dx = face === "oval" ? 10.6 : 12;
  return (
    <>
      <circle cx={32 - dx} cy="30" r="2.6" fill={skin} />
      <circle cx={32 + dx} cy="30" r="2.6" fill={skin} />
    </>
  );
}

function Hair({ hairstyle, color }: { hairstyle: AvatarConfig["hairstyle"]; color: string }) {
  if (hairstyle === "bald") {
    return <ellipse cx="32" cy="20.5" rx="7" ry="3.2" fill="#ffffff" opacity="0.18" />;
  }
  if (hairstyle === "long") {
    return (
      <>
        <path d="M20.8 28c-.7 6 .1 10.2 1.7 13.4h3.4c-1.3-4.2-1.7-8.2-1.2-12Z" fill={color} />
        <path d="M43.2 28c.7 6-.1 10.2-1.7 13.4h-3.4c1.3-4.2 1.7-8.2 1.2-12Z" fill={color} />
        <path
          d="M20.5 27.6c0-8.7 5-13.8 11.5-13.8s11.5 5.1 11.5 13.8c0 1.3-.2 2.4-.5 3.4-.9-5.3-4.4-8.2-11-8.2s-10.1 2.9-11 8.2c-.3-1-.5-2.1-.5-3.4Z"
          fill={color}
        />
      </>
    );
  }
  if (hairstyle === "bun") {
    return (
      <>
        <circle cx="32" cy="13.6" r="4.3" fill={color} />
        <path
          d="M20.5 27.6c0-8.7 5-13.8 11.5-13.8s11.5 5.1 11.5 13.8c0 1.3-.2 2.4-.5 3.4-.9-5.3-4.4-8.2-11-8.2s-10.1 2.9-11 8.2c-.3-1-.5-2.1-.5-3.4Z"
          fill={color}
        />
      </>
    );
  }
  if (hairstyle === "curly") {
    return (
      <>
        <circle cx="22.4" cy="24.2" r="4.6" fill={color} />
        <circle cx="28" cy="19.6" r="4.8" fill={color} />
        <circle cx="35.4" cy="19.6" r="4.8" fill={color} />
        <circle cx="41.6" cy="24.2" r="4.6" fill={color} />
        <path
          d="M21 28.2c0-6.6 4.6-10.6 11-10.6s11 4 11 10.6c0 .8-.1 1.5-.3 2.2-.9-4.2-4.5-6.6-10.7-6.6s-9.8 2.4-10.7 6.6c-.2-.7-.3-1.4-.3-2.2Z"
          fill={color}
        />
      </>
    );
  }
  // short
  return (
    <path
      d="M20.5 27.6c0-8.7 5-13.8 11.5-13.8s11.5 5.1 11.5 13.8c0 1.3-.2 2.4-.5 3.4-.9-5.3-4.4-8.2-11-8.2s-10.1 2.9-11 8.2c-.3-1-.5-2.1-.5-3.4Z"
      fill={color}
    />
  );
}

function Eyes({ expression, left, right }: { expression: AvatarConfig["expression"]; left: number; right: number }) {
  if (expression === "happy") {
    return (
      <>
        <path d={`M${left - 2.2} 30 q2.2 -2.6 4.4 0`} stroke="#3b302a" strokeWidth="1.5" fill="none" strokeLinecap="round" />
        <path d={`M${right - 2.2} 30 q2.2 -2.6 4.4 0`} stroke="#3b302a" strokeWidth="1.5" fill="none" strokeLinecap="round" />
        <path d="M29.2 36.4 q2.8 2.4 5.6 0" stroke="#a85f45" strokeWidth="1.5" fill="none" strokeLinecap="round" />
      </>
    );
  }
  if (expression === "serious") {
    return (
      <>
        <path d={`M${left - 2.4} 27.2 l4.4 0.9`} stroke="#3b302a" strokeWidth="1.3" strokeLinecap="round" />
        <path d={`M${right + 2.4} 27.2 l-4.4 0.9`} stroke="#3b302a" strokeWidth="1.3" strokeLinecap="round" />
        <circle cx={left} cy="31" r="1.2" fill="#3b302a" />
        <circle cx={right} cy="31" r="1.2" fill="#3b302a" />
        <path d="M29.6 37.2 h4.8" stroke="#a85f45" strokeWidth="1.5" strokeLinecap="round" />
      </>
    );
  }
  return (
    <>
      <circle cx={left} cy="31" r="1.25" fill="#3b302a" />
      <circle cx={right} cy="31" r="1.25" fill="#3b302a" />
      <path d="M30 37 q2 1.2 4 0" stroke="#a85f45" strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </>
  );
}

/** 配饰：眼镜、老花镜、安全帽、红马甲；红马甲的衣服在底部单独画 */
function Accessory({
  accessory,
  left,
  right,
  officialRole,
}: {
  accessory: AvatarConfig["accessory"];
  left: number;
  right: number;
  officialRole?: string | null;
}) {
  if (accessory === "glasses") {
    return (
      <>
        <circle cx={left} cy="31" r="4.4" fill="#ffffff" fillOpacity="0.28" stroke="#3b302a" strokeWidth="1.5" />
        <circle cx={right} cy="31" r="4.4" fill="#ffffff" fillOpacity="0.28" stroke="#3b302a" strokeWidth="1.5" />
        <path d={`M${left + 4.4} 31 h${right - left - 8.8}`} stroke="#3b302a" strokeWidth="1.5" strokeLinecap="round" />
        <path d={`M${left - 4.4} 30.4 h-1.8 M${right + 4.4} 30.4 h1.8`} stroke="#3b302a" strokeWidth="1.4" strokeLinecap="round" />
      </>
    );
  }
  if (accessory === "reading_glasses") {
    return (
      <>
        <circle cx={left} cy="32.4" r="3.7" fill="#ffffff" fillOpacity="0.24" stroke="#8b5e3c" strokeWidth="1.4" />
        <circle cx={right} cy="32.4" r="3.7" fill="#ffffff" fillOpacity="0.24" stroke="#8b5e3c" strokeWidth="1.4" />
        <path d={`M${left + 3.7} 32.4 h${right - left - 7.4}`} stroke="#8b5e3c" strokeWidth="1.4" strokeLinecap="round" />
        <path d={`M${right + 3.7} 32.4 q3 2.2 1.6 6.2`} stroke="#8b5e3c" strokeWidth="1" fill="none" opacity="0.7" />
        <path d={`M${left - 3.7} 32.4 q-3 2.2 -1.6 6.2`} stroke="#8b5e3c" strokeWidth="1" fill="none" opacity="0.7" />
      </>
    );
  }
  if (accessory === "helmet") {
    return (
      <>
        <path d="M18.5 27c0-8.8 6-14 13.5-14s13.5 5.2 13.5 14v1.2h-27Z" fill="#f59e0b" />
        <rect x="15" y="27.6" width="34" height="3.8" rx="1.9" fill="#d97706" />
        <rect x="29.4" y="12.2" width="5.2" height="4.2" rx="1" fill="#fbbf24" />
      </>
    );
  }
  if (accessory === "red_vest" && officialRole === "committee") {
    return <circle cx="41.5" cy="54" r="3.4" fill="#facc15" stroke="#fff7ed" strokeWidth="1" />;
  }
  return null;
}

/** 轻量 2D SVG 头像：不加载图片，议见厅里几十条消息也能保持流畅 */
export function AvatarFigure({
  avatar,
  size = 40,
  officialRole,
  className = "",
}: {
  avatar: AvatarConfig | null | undefined;
  size?: number;
  officialRole?: string | null;
  className?: string;
}) {
  const config = resolveAvatar(avatar, officialRole);
  const skin = skinColor(config.skin);
  const hair = hairColor(config.skin);
  const bg = bgColor(config.bg);
  const clothes = clothesColor(config);
  const label = avatarLabel(config);

  const eyeGap = config.face === "oval" ? 4.6 : 5;
  const left = 32 - eyeGap;
  const right = 32 + eyeGap;
  const wearingHelmet = config.accessory === "helmet";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={label}
      className={`shrink-0 rounded-2xl ${className}`}
    >
      <rect width="64" height="64" rx="18" fill={bg.color} />
      <rect x="1" y="1" width="62" height="62" rx="17" fill="none" stroke={bg.ring} strokeOpacity="0.55" />

      {/* 肩背 / 衣服 */}
      <path d="M9 64c1.4-11.5 10.4-17 23-17s21.6 5.5 23 17Z" fill={clothes} />
      {config.accessory === "red_vest" && (
        <>
          <path d="M24 64c0-7 3.2-11 8-11s8 4 8 11Z" fill="#fff7ed" />
          <path d="M27 47l5 5 5-5" fill="#ef4444" />
        </>
      )}
      {config.accessory === "helmet" && <path d="M22 64v-8h20v8Z" fill="#94a3b8" opacity="0.5" />}

      {/* 头部 */}
      <FaceShape face={config.face} skin={skin} />
      <Ears face={config.face} skin={skin} />

      {/* 头发（戴安全帽时被帽子覆盖） */}
      {!wearingHelmet && <Hair hairstyle={config.hairstyle} color={hair} />}

      {/* 配饰：眼镜 / 老花镜 / 安全帽 */}
      <Accessory accessory={config.accessory} left={left} right={right} officialRole={officialRole} />

      {/* 五官 */}
      <Eyes expression={config.expression} left={left} right={right} />

      {/* 腮红 */}
      <circle cx={left - 3.4} cy="35.6" r="1.8" fill="#f7a58b" opacity="0.4" />
      <circle cx={right + 3.4} cy="35.6" r="1.8" fill="#f7a58b" opacity="0.4" />
    </svg>
  );
}
