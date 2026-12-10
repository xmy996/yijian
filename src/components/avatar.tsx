import {
  avatarLabel,
  bgColor,
  hairColor,
  resolveAvatar,
  skinColor,
  type AvatarConfig,
} from "@/lib/avatar";

/**
 * 2.5D 组件化头像：渐变 + 高光 + 投影，全部为轻量 SVG，不加载图片。
 * 组件之间共用同一套坐标（viewBox 0 0 100 100），可任意组合。
 */

function uidOf(config: AvatarConfig): string {
  return `av${Object.values(config).join("").replace(/[^a-z0-9]/gi, "")}`;
}

/** 头部轮廓路径：圆脸 / 方脸 / 瓜子脸 */
function facePath(face: AvatarConfig["face"]): string {
  if (face === "round") return "M50 20c11.6 0 19.5 8.2 19.5 19.2 0 11.4-8.2 20.3-19.5 20.3S30.5 50.6 30.5 39.2C30.5 28.2 38.4 20 50 20Z";
  if (face === "square") return "M36 21.5h28c3.6 0 6 2.6 6 6.2v20.6c0 7.4-6.6 12.2-20 12.2s-20-4.8-20-12.2V27.7c0-3.6 2.4-6.2 6-6.2Z";
  return "M50 19.5c9.6 0 16.4 7.4 16.4 18.6 0 13-7.2 22.4-16.4 22.4s-16.4-9.4-16.4-22.4c0-11.2 6.8-18.6 16.4-18.6Z";
}

/** 服装：按类型绘制肩背与领口，带渐变和折痕高光 */
function Outfit({ config, uid }: { config: AvatarConfig; uid: string }) {
  const palette: Record<
    AvatarConfig["outfit"],
    { from: string; to: string; accent?: string }
  > = {
    tshirt: { from: "#7fb2a6", to: "#4d8578" },
    shirt: { from: "#e8eef5", to: "#b9c8d8", accent: "#8aa0b6" },
    taichi: { from: "#f5efe0", to: "#d9cdb2", accent: "#b9a887" },
    red_vest: { from: "#dc3d3d", to: "#a51f1f", accent: "#fde68a" },
    suit: { from: "#3a4a63", to: "#22304a", accent: "#e2e8f0" },
    security: { from: "#334a72", to: "#1f2f4d", accent: "#fbbf24" },
  };
  const tone = palette[config.outfit];
  const gid = `${uid}-outfit`;

  return (
    <g>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={tone.from} />
          <stop offset="100%" stopColor={tone.to} />
        </linearGradient>
      </defs>
      {/* 肩膀与躯干 */}
      <path
        d="M13 100c2-19 14-28 37-28s35 9 37 28Z"
        fill={`url(#${gid})`}
      />
      {/* 脖子 */}
      <path d="M42 52h16v30H42Z" fill="#e8b48d" opacity="0.55" />
      {/* 布料高光 */}
      <path d="M25 96c2-8.6 8.6-13.2 18-14.4-7.4 3.4-11.6 8.2-12.6 14.4Z" fill="#ffffff" opacity="0.18" />

      {config.outfit === "tshirt" && (
        <>
          <path d="M42 79c3.2 4.2 12.8 4.2 16 0" fill="none" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M22 92c3.4-1.8 7-2.6 10-2.4" stroke="#ffffff" strokeOpacity="0.22" strokeWidth="2" strokeLinecap="round" fill="none" />
        </>
      )}

      {config.outfit === "shirt" && (
        <>
          <path d="M44 79l6 6 6-6" fill="#ffffff" opacity="0.75" />
          <path d="M50 85v13" stroke={tone.accent} strokeWidth="1.2" opacity="0.8" />
          <circle cx="50" cy="90" r="0.9" fill={tone.accent} />
          <circle cx="50" cy="95" r="0.9" fill={tone.accent} />
          <path d="M38 100c1-6.6 4.6-10.6 12-11.4" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="1.6" fill="none" />
        </>
      )}

      {config.outfit === "taichi" && (
        <>
          <path d="M40 79l10 10 10-10" fill="#ffffff" opacity="0.9" />
          <path d="M50 89c-6 2.4-9.6 6-10.6 11" stroke={tone.accent} strokeWidth="1.6" fill="none" opacity="0.8" />
          <path d="M50 89c6 2.4 9.6 6 10.6 11" stroke={tone.accent} strokeWidth="1.6" fill="none" opacity="0.8" />
          <circle cx="50" cy="93" r="2" fill={tone.accent} opacity="0.7" />
        </>
      )}

      {config.outfit === "red_vest" && (
        <>
          <path d="M43 79l7 9 7-9 3.6 2.6L50 96l-10.6-14.4Z" fill="#fff7ed" />
          <rect x="24" y="90" width="14" height="3.4" rx="1.7" fill="#fde68a" opacity="0.9" />
          <rect x="62" y="90" width="14" height="3.4" rx="1.7" fill="#fde68a" opacity="0.9" />
          <circle cx="50" cy="86" r="1.6" fill="#fde68a" />
        </>
      )}

      {config.outfit === "suit" && (
        <>
          <path d="M43 79l7 12 7-12 5 3-12 18-12-18Z" fill="#f8fafc" opacity="0.9" />
          <path d="M50 84l3 7-3 8-3-8Z" fill="#b91c1c" />
          <path d="M36 80l-4 20h8l2-14Z" fill="#1e293b" opacity="0.65" />
          <path d="M64 80l4 20h-8l-2-14Z" fill="#1e293b" opacity="0.65" />
        </>
      )}

      {config.outfit === "security" && (
        <>
          <rect x="24" y="82" width="13" height="4" rx="2" fill={tone.accent} opacity="0.85" />
          <rect x="63" y="82" width="13" height="4" rx="2" fill={tone.accent} opacity="0.85" />
          <path d="M50 79v21" stroke={tone.accent} strokeWidth="1.2" opacity="0.6" />
          <circle cx="50" cy="87" r="1.1" fill={tone.accent} />
          <circle cx="50" cy="92" r="1.1" fill={tone.accent} />
          <circle cx="50" cy="97" r="1.1" fill={tone.accent} />
        </>
      )}
      {/* 领口外缘的柔和阴影，制造微立体 */}
      <path d="M41 78c2.6 3.6 15.4 3.6 18 0" fill="none" stroke="#000000" strokeOpacity="0.08" strokeWidth="3" />
    </g>
  );
}

/** 头发：7 种发型，统一渐变 + 高光弧 */
function Hair({ config, uid }: { config: AvatarConfig; uid: string }) {
  const tone = hairColor(config.skin);
  const gid = `${uid}-hair`;
  const defs = (
    <defs>
      <linearGradient id={gid} x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0%" stopColor={tone.light} />
        <stop offset="100%" stopColor={tone.base} />
      </linearGradient>
    </defs>
  );
  const cap = (
    <path
      d="M31.6 38c0-12.4 7.4-19.4 18.4-19.4S68.4 25.6 68.4 38c0 1.8-.2 3.4-.7 4.8-1.4-7.6-6.4-11.6-17.7-11.6S33.6 35.2 32.3 42.8c-.5-1.4-.7-3-.7-4.8Z"
      fill={`url(#${gid})`}
    />
  );
  const shine = (
    <path d="M38 27.6c3.6-3 8-4.4 12.4-4.2" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="2.2" strokeLinecap="round" fill="none" />
  );

  if (config.hairstyle === "bald") {
    return (
      <g>
        {defs}
        <ellipse cx="44" cy="24.6" rx="6.4" ry="2.8" fill="#ffffff" opacity="0.28" />
        <ellipse cx="58" cy="24.2" rx="3.4" ry="1.6" fill="#ffffff" opacity="0.18" />
      </g>
    );
  }
  if (config.hairstyle === "receding") {
    return (
      <g>
        {defs}
        <path d="M32 35c.6-9.8 8-15.6 18-15.6s17.4 5.8 18 15.6c-4.4-4.6-10-6.6-18-6.6s-13.6 2-18 6.6Z" fill={`url(#${gid})`} opacity="0.35" />
        <path d="M31 36.6c-.6 3.4-.4 6 .4 8.6 2-5 2.4-8.2 1.6-11.6Z" fill={`url(#${gid})`} />
        <path d="M69 36.6c.6 3.4.4 6-.4 8.6-2-5-2.4-8.2-1.6-11.6Z" fill={`url(#${gid})`} />
        <path d="M35.6 30.4c3.4-3.2 8.4-4.8 14.4-4.8s11 1.6 14.4 4.8" stroke="#ffffff" strokeOpacity="0.22" strokeWidth="1.6" fill="none" />
      </g>
    );
  }
  if (config.hairstyle === "long") {
    return (
      <g>
        {defs}
        <path d="M30.8 38c-.8 7 .2 12.4 2 16.4h4.4c-1.6-5-2-9.8-1.4-14.6Z" fill={`url(#${gid})`} />
        <path d="M69.2 38c.8 7-.2 12.4-2 16.4h-4.4c1.6-5 2-9.8 1.4-14.6Z" fill={`url(#${gid})`} />
        {cap}
        {shine}
      </g>
    );
  }
  if (config.hairstyle === "bun") {
    return (
      <g>
        {defs}
        <circle cx="50" cy="16.4" r="6.2" fill={`url(#${gid})`} />
        <circle cx="48.2" cy="14.6" r="2" fill="#ffffff" opacity="0.25" />
        {cap}
        {shine}
      </g>
    );
  }
  if (config.hairstyle === "twintail") {
    return (
      <g>
        {defs}
        <path d="M31.4 31.4c-4.4 3.4-6.6 9.4-5.6 16.6l4.6.8c-.6-6.4.8-11 3.8-14Z" fill={`url(#${gid})`} />
        <path d="M68.6 31.4c4.4 3.4 6.6 9.4 5.6 16.6l-4.6.8c.6-6.4-.8-11-3.8-14Z" fill={`url(#${gid})`} />
        <circle cx="27.6" cy="39.6" r="2.2" fill="#f472b6" opacity="0.85" />
        <circle cx="72.4" cy="39.6" r="2.2" fill="#f472b6" opacity="0.85" />
        {cap}
        {shine}
      </g>
    );
  }
  if (config.hairstyle === "curly") {
    return (
      <g>
        {defs}
        <circle cx="33.4" cy="32.4" r="6.2" fill={`url(#${gid})`} />
        <circle cx="41.6" cy="25.6" r="6.6" fill={`url(#${gid})`} />
        <circle cx="51.4" cy="23.6" r="6.8" fill={`url(#${gid})`} />
        <circle cx="61" cy="26.4" r="6.4" fill={`url(#${gid})`} />
        <circle cx="67.4" cy="33.4" r="5.8" fill={`url(#${gid})`} />
        {cap}
        {shine}
      </g>
    );
  }
  return (
    <g>
      {defs}
      {cap}
      {shine}
    </g>
  );
}

function Eyes({ config }: { config: AvatarConfig }) {
  const left = 41.6;
  const right = 58.4;
  const y = 40;
  if (config.expression === "happy") {
    return (
      <g>
        <path d={`M${left - 3.2} ${y + 0.6} q3.2 -3.6 6.4 0`} stroke="#3b302a" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <path d={`M${right - 3.2} ${y + 0.6} q3.2 -3.6 6.4 0`} stroke="#3b302a" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      </g>
    );
  }
  if (config.expression === "serious") {
    return (
      <g>
        <path d={`M${left - 3.6} ${y - 3.4} l5.6 1.4`} stroke="#3b302a" strokeWidth="1.9" strokeLinecap="round" />
        <path d={`M${right + 3.6} ${y - 3.4} l-5.6 1.4`} stroke="#3b302a" strokeWidth="1.9" strokeLinecap="round" />
        <ellipse cx={left} cy={y + 0.4} rx="1.7" ry="2.1" fill="#3b302a" />
        <ellipse cx={right} cy={y + 0.4} rx="1.7" ry="2.1" fill="#3b302a" />
        <path d="M46.4 48h7.2" stroke="#a85f45" strokeWidth="2" strokeLinecap="round" />
      </g>
    );
  }
  return (
    <g>
      <ellipse cx={left} cy={y} rx="2" ry="2.4" fill="#3b302a" />
      <ellipse cx={right} cy={y} rx="2" ry="2.4" fill="#3b302a" />
      <circle cx={left + 0.7} cy={y - 0.9} r="0.7" fill="#ffffff" opacity="0.9" />
      <circle cx={right + 0.7} cy={y - 0.9} r="0.7" fill="#ffffff" opacity="0.9" />
      <path d="M46.4 47.4q3.6 2.4 7.2 0" stroke="#a85f45" strokeWidth="1.9" fill="none" strokeLinecap="round" />
    </g>
  );
}

function Eyewear({ config }: { config: AvatarConfig }) {
  const y = 39.6;
  const left = 41.6;
  const right = 58.4;
  if (config.eyewear === "none") return null;
  if (config.eyewear === "sunglasses") {
    return (
      <g>
        <rect x="34.6" y={y - 3.6} width="13" height="7.6" rx="3.4" fill="#1f2937" />
        <rect x="52.4" y={y - 3.6} width="13" height="7.6" rx="3.4" fill="#1f2937" />
        <path d={`M47.6 ${y} h4.8`} stroke="#1f2937" strokeWidth="2.6" />
        <path d="M37.4 37.4h4.4M55.2 37.4h4.4" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.4" strokeLinecap="round" />
      </g>
    );
  }
  const frame = config.eyewear === "reading_glasses" ? "#8b5e3c" : config.eyewear === "black_frame" ? "#111827" : "#3f3f46";
  const r = config.eyewear === "reading_glasses" ? 4.6 : 5;
  return (
    <g>
      <circle cx={left} cy={y} r={r} fill="#ffffff" fillOpacity="0.3" stroke={frame} strokeWidth={config.eyewear === "black_frame" ? 2 : 1.7} />
      <circle cx={right} cy={y} r={r} fill="#ffffff" fillOpacity="0.3" stroke={frame} strokeWidth={config.eyewear === "black_frame" ? 2 : 1.7} />
      <path d={`M${left + r} ${y} h${right - left - r * 2}`} stroke={frame} strokeWidth="1.6" />
      <path d={`M${left - r} ${y - 0.4} h-2.4 M${right + r} ${y - 0.4} h2.4`} stroke={frame} strokeWidth="1.4" strokeLinecap="round" />
      {config.eyewear === "reading_glasses" && (
        <>
          <path d={`M${left - r - 1.6} ${y + 1.4} q-2.4 2.6 -1 6.4`} stroke={frame} strokeWidth="1.1" fill="none" opacity="0.7" />
          <path d={`M${right + r + 1.6} ${y + 1.4} q2.4 2.6 1 6.4`} stroke={frame} strokeWidth="1.1" fill="none" opacity="0.7" />
        </>
      )}
    </g>
  );
}

function FacialHair({ config }: { config: AvatarConfig }) {
  if (config.facial_hair === "mustache") {
    return (
      <g>
        <path d="M45.6 46.6c1.4-1.8 3.2-2.2 4.4-0.8 1.2-1.4 3-1 4.4 0.8-2.8-0.6-6-0.6-8.8 0Z" fill="#3b302a" />
        <path d="M50 47.4v1.6" stroke="#3b302a" strokeWidth="1" strokeLinecap="round" />
      </g>
    );
  }
  if (config.facial_hair === "white_beard") {
    return (
      <g>
        <path d="M41.4 46.4c1.8-2 5.4-2.8 8.6-2.8s6.8.8 8.6 2.8c-1.6 6.6-4.4 11-8.6 11s-7-4.4-8.6-11Z" fill="#f8fafc" opacity="0.95" />
        <path d="M46.6 45.8c2.2-0.8 4.6-0.8 6.8 0" stroke="#cbd5e1" strokeWidth="1" fill="none" />
        <path d="M45.4 49.6c2.8 0.8 6.4 0.8 9.2 0" stroke="#cbd5e1" strokeWidth="0.9" fill="none" opacity="0.8" />
      </g>
    );
  }
  return null;
}

function Headwear({ config, uid }: { config: AvatarConfig; uid: string }) {
  if (config.headwear === "none") return null;
  if (config.headwear === "helmet") {
    const gid = `${uid}-helmet`;
    return (
      <g>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fbbf24" />
            <stop offset="100%" stopColor="#d97706" />
          </linearGradient>
        </defs>
        <path d="M30 30.6c0-10.6 8-16.6 20-16.6s20 6 20 16.6v1.2H30Z" fill={`url(#${gid})`} />
        <rect x="26.6" y="31" width="46.8" height="4.6" rx="2.3" fill="#b45309" />
        <rect x="45.4" y="14.8" width="9.2" height="5.2" rx="1.6" fill="#fde68a" />
        <path d="M36 22c4-4.4 9-6.4 14.6-6.4" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      </g>
    );
  }
  const gid = `${uid}-cap`;
  return (
    <g>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <path d="M31.4 32.6c0-10.2 7.6-16 18.6-16s18.6 5.8 18.6 16v1.8H31.4Z" fill={`url(#${gid})`} />
      <path d="M31.4 34.6c-4.6.4-7.8 1.6-9 3.4 3.4 1.4 8.6 1.6 13.4.6Z" fill="#1d4ed8" />
      <circle cx="50" cy="18.4" r="1.6" fill="#bfdbfe" />
      <path d="M38 24.4c3.2-3 7-4.4 11.4-4.4" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" fill="none" />
    </g>
  );
}

/** 佩戴物：红袖标 / 工牌挂绳 / 蓝牙耳机 */
function Worn({ config }: { config: AvatarConfig }) {
  if (config.worn === "armband") {
    return (
      <g>
        <rect x="17.6" y="79.4" width="9.4" height="5" rx="2.5" fill="#dc2626" transform="rotate(-16 22.3 81.9)" />
        <path d="M19.4 81.6l1.6 1.2M22.4 80.8l1.6 1.2" stroke="#fecaca" strokeWidth="0.9" strokeLinecap="round" />
      </g>
    );
  }
  if (config.worn === "badge") {
    return (
      <g>
        <path d="M44.6 79.6l5.4 9 5.4-9" stroke="#0f766e" strokeWidth="1.8" fill="none" />
        <rect x="45.6" y="88.6" width="8.8" height="7.6" rx="1.6" fill="#ffffff" stroke="#0f766e" strokeWidth="1" />
        <rect x="47" y="90.4" width="6" height="1.2" rx="0.6" fill="#0f766e" opacity="0.7" />
        <rect x="47" y="92.4" width="4.2" height="1" rx="0.5" fill="#94a3b8" />
      </g>
    );
  }
  if (config.worn === "earbuds") {
    return (
      <g>
        <circle cx="32.4" cy="40.4" r="2.4" fill="#f8fafc" stroke="#334155" strokeWidth="1" />
        <path d="M32.4 42.8c-0.4 2.6-1.4 4.4-2.8 5.6" stroke="#334155" strokeWidth="1.1" fill="none" />
        <circle cx="67.6" cy="40.4" r="2.4" fill="#f8fafc" stroke="#334155" strokeWidth="1" />
        <path d="M67.6 42.8c0.4 2.6 1.4 4.4 2.8 5.6" stroke="#334155" strokeWidth="1.1" fill="none" />
      </g>
    );
  }
  return null;
}

/** 道具：蒲扇 / 买菜车 / 遛狗绳 / 保温杯（放在身体两侧，不挡脸） */
function Prop({ config }: { config: AvatarConfig }) {
  if (config.prop === "fan") {
    return (
      <g transform="translate(76 82) rotate(14)">
        <path d="M0 0c7-6 16-3 17 5-5 4-13 4-17-5Z" fill="#f5d08a" stroke="#d9a94e" strokeWidth="0.9" />
        <path d="M1 1l6 4M4 -1l5 6M8 -2l4 7" stroke="#d9a94e" strokeWidth="0.7" />
        <path d="M1 1l-4 7" stroke="#a16207" strokeWidth="1.6" strokeLinecap="round" />
      </g>
    );
  }
  if (config.prop === "cart") {
    return (
      <g transform="translate(8 74)">
        <path d="M4 2h10l2 12H6Z" fill="#ef4444" opacity="0.9" stroke="#b91c1c" strokeWidth="0.9" />
        <path d="M4 2L2 -2M14 14l2 6M8 14l-1 6" stroke="#334155" strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="10" cy="22" r="1.6" fill="#334155" />
        <circle cx="17" cy="22" r="1.6" fill="#334155" />
      </g>
    );
  }
  if (config.prop === "leash") {
    return (
      <g>
        <path d="M78 76c6 4 8 10 5 16" stroke="#b45309" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <circle cx="82" cy="94" r="3.4" fill="#fbbf24" stroke="#92400e" strokeWidth="1" />
        <circle cx="81" cy="93" r="0.7" fill="#92400e" />
      </g>
    );
  }
  if (config.prop === "thermos") {
    return (
      <g transform="translate(78 78)">
        <rect x="0" y="2" width="7" height="13" rx="2.4" fill="#0e7490" />
        <rect x="0.6" y="0" width="5.8" height="3.4" rx="1.4" fill="#155e75" />
        <path d="M2 5.4h3" stroke="#a5f3fc" strokeWidth="0.9" />
        <path d="M1.4 3.6h4.2" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="0.8" />
      </g>
    );
  }
  return null;
}

/** 轻量 2.5D SVG 头像：渐变、高光、投影俱全，议见厅几十条消息也能保持流畅 */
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
  const bg = bgColor(config.bg);
  const uid = uidOf(config);
  const label = avatarLabel(config);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label={label}
      className={`shrink-0 rounded-2xl ${className}`}
    >
      <defs>
        <linearGradient id={`${uid}-bg`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor={bg.from} />
          <stop offset="100%" stopColor={bg.to} />
        </linearGradient>
        <radialGradient id={`${uid}-glow`} cx="0.3" cy="0.18" r="0.75">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-skin`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor={skin.base} />
          <stop offset="100%" stopColor={skin.shade} />
        </linearGradient>
        <radialGradient id={`${uid}-ground`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#3f2d1c" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#3f2d1c" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* 背景：渐变 + 左上柔光 + 细描边 */}
      <rect width="100" height="100" rx="27" fill={`url(#${uid}-bg)`} />
      <rect width="100" height="100" rx="27" fill={`url(#${uid}-glow)`} />
      <rect x="1" y="1" width="98" height="98" rx="26" fill="none" stroke={bg.ring} strokeOpacity="0.55" />
      <ellipse cx="50" cy="97" rx="26" ry="5" fill={`url(#${uid}-ground)`} />

      <Outfit config={config} uid={uid} />

      {/* 耳朵 */}
      <circle cx="31.6" cy="41" r="3.4" fill={`url(#${uid}-skin)`} />
      <circle cx="68.4" cy="41" r="3.4" fill={`url(#${uid}-skin)`} />
      <circle cx="31.6" cy="41" r="1.5" fill={skin.shade} opacity="0.45" />
      <circle cx="68.4" cy="41" r="1.5" fill={skin.shade} opacity="0.45" />

      {/* 头与颈部投影 */}
      <path d="M43 55h14v9H43Z" fill={skin.base} opacity="0.9" />
      <path d="M43 55h14v3.4H43Z" fill={skin.shade} opacity="0.5" />

      {/* 脸型：渐变 + 侧光高光 */}
      <path d={facePath(config.face)} fill={`url(#${uid}-skin)`} />
      <ellipse cx="43" cy="30.4" rx="6.4" ry="4.4" fill="#ffffff" opacity="0.22" />
      <path d={facePath(config.face)} fill="none" stroke={skin.shade} strokeOpacity="0.35" strokeWidth="0.8" />

      {config.headwear !== "helmet" && <Hair config={config} uid={uid} />}

      <Eyes config={config} />
      <FacialHair config={config} />
      <Eyewear config={config} />
      <Headwear config={config} uid={uid} />

      {/* 腮红与鼻尖高光 */}
      <circle cx="38.4" cy="45.4" r="2.6" fill="#f7a58b" opacity="0.38" />
      <circle cx="61.6" cy="45.4" r="2.6" fill="#f7a58b" opacity="0.38" />
      <ellipse cx="50" cy="43.6" rx="1.1" ry="1.5" fill={skin.shade} opacity="0.4" />
      <circle cx="50" cy="42.6" r="0.5" fill="#ffffff" opacity="0.6" />

      <Worn config={config} />
      <Prop config={config} />
    </svg>
  );
}
