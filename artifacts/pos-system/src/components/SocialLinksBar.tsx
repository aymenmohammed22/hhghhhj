import React from "react";
import { useToast } from "@/hooks/use-toast";

export type SocialPlatformId =
  | "facebook"
  | "whatsapp"
  | "instagram"
  | "telegram"
  | "youtube"
  | "twitter";

export interface SocialPlatformConfig {
  id: SocialPlatformId;
  labelAr: string;
  enabledKey: string;
  urlKey: string;
  placeholder: string;
  hoverBg: string;
  textColor: string;
}

export const SOCIAL_PLATFORMS: SocialPlatformConfig[] = [
  {
    id: "facebook",
    labelAr: "فيسبوك",
    enabledKey: "socialFacebookEnabled",
    urlKey: "socialFacebookUrl",
    placeholder: "https://www.facebook.com/yourpage",
    hoverBg: "hover:bg-[#1877F2]/25 hover:border-[#1877F2]/50",
    textColor: "text-[#60a5fa]",
  },
  {
    id: "whatsapp",
    labelAr: "واتساب",
    enabledKey: "socialWhatsappEnabled",
    urlKey: "socialWhatsappUrl",
    placeholder: "967777146387 أو https://wa.me/967777146387",
    hoverBg: "hover:bg-[#25D366]/25 hover:border-[#25D366]/50",
    textColor: "text-[#4ade80]",
  },
  {
    id: "instagram",
    labelAr: "إنستغرام",
    enabledKey: "socialInstagramEnabled",
    urlKey: "socialInstagramUrl",
    placeholder: "https://www.instagram.com/youraccount",
    hoverBg: "hover:bg-[#E4405F]/25 hover:border-[#E4405F]/50",
    textColor: "text-[#f472b6]",
  },
  {
    id: "telegram",
    labelAr: "تيليجرام",
    enabledKey: "socialTelegramEnabled",
    urlKey: "socialTelegramUrl",
    placeholder: "https://t.me/username أو @username",
    hoverBg: "hover:bg-[#26A5E4]/25 hover:border-[#26A5E4]/50",
    textColor: "text-[#38bdf8]",
  },
  {
    id: "youtube",
    labelAr: "يوتيوب",
    enabledKey: "socialYoutubeEnabled",
    urlKey: "socialYoutubeUrl",
    placeholder: "https://www.youtube.com/@yourchannel",
    hoverBg: "hover:bg-[#FF0000]/25 hover:border-[#FF0000]/50",
    textColor: "text-[#f87171]",
  },
  {
    id: "twitter",
    labelAr: "منصة X (تويتر)",
    enabledKey: "socialTwitterEnabled",
    urlKey: "socialTwitterUrl",
    placeholder: "https://x.com/username",
    hoverBg: "hover:bg-white/20 hover:border-white/40",
    textColor: "text-slate-200",
  },
];

export function normalizeSocialUrl(platform: SocialPlatformId, rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const val = String(rawUrl).trim();
  if (!val || val === "null") return null;
  if (/^(javascript|data|vbscript):/i.test(val)) return null;

  if (platform === "whatsapp") {
    if (/^https?:\/\//i.test(val)) return val;
    if (/^whatsapp:\/\//i.test(val)) return val;
    const digits = val.replace(/[^\d]/g, "").replace(/^00/, "");
    if (!digits) return null;
    return `https://wa.me/${digits}`;
  }

  if (/^https?:\/\//i.test(val)) return val;

  if (platform === "telegram") {
    const clean = val.replace(/^@/, "");
    if (clean.includes("t.me/")) return `https://${clean}`;
    return `https://t.me/${clean}`;
  }

  if (platform === "facebook") {
    if (val.includes(".")) return `https://${val}`;
    return `https://www.facebook.com/${val.replace(/^@/, "")}`;
  }

  if (platform === "instagram") {
    if (val.includes(".")) return `https://${val}`;
    return `https://www.instagram.com/${val.replace(/^@/, "")}`;
  }

  if (platform === "youtube") {
    if (val.includes(".")) return `https://${val}`;
    return `https://www.youtube.com/${val.startsWith("@") ? val : `@${val}`}`;
  }

  if (platform === "twitter") {
    if (val.includes(".")) return `https://${val}`;
    return `https://x.com/${val.replace(/^@/, "")}`;
  }

  return `https://${val}`;
}

export function SocialBrandIcon({ platform, className = "w-5 h-5" }: { platform: SocialPlatformId; className?: string }) {
  switch (platform) {
    case "facebook":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M22.675 0h-21.35C.595 0 0 .592 0 1.325v21.351C0 23.408.595 24 1.325 24h11.495v-9.294H9.692v-3.622h3.128V8.413c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24l-1.918.001c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.622h-3.12V24h6.116c.73 0 1.323-.592 1.323-1.324V1.325C24 .593 23.407 0 22.675 0z" />
        </svg>
      );
    case "whatsapp":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.375c1.469.797 3.109 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.531.078-1.203.109-1.938-.125-.453-.141-1.031-.344-1.766-.656-3.094-1.328-5.109-4.453-5.266-4.656-.156-.203-1.266-1.688-1.266-3.219 0-1.531.797-2.281 1.078-2.594.281-.312.609-.391.813-.391.203 0 .406 0 .578.016.188.016.438-.078.688.531.25.609.859 2.094.938 2.25.078.156.125.344.031.547-.094.203-.141.328-.281.5-.141.172-.297.391-.422.516-.141.141-.281.297-.125.578.156.281.703 1.156 1.5 1.875 1.031.922 1.906 1.203 2.188 1.344.281.141.438.109.609-.078.172-.188.703-.828.891-1.109.188-.281.375-.234.625-.141.25.094 1.609.766 1.891.906.281.141.469.203.531.312.062.109.062.641-.188 1.344z" />
        </svg>
      );
    case "instagram":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
        </svg>
      );
    case "telegram":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
        </svg>
      );
    case "youtube":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
        </svg>
      );
    case "twitter":
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      );
  }
}

export function SocialLinksBar({ settings }: { settings?: Record<string, any> }) {
  const { toast } = useToast();

  const visiblePlatforms = SOCIAL_PLATFORMS.filter((platform) => {
    if (!settings) return true;
    return settings[platform.enabledKey] !== false;
  });

  if (visiblePlatforms.length === 0) {
    return null;
  }

  const handleSocialClick = (e: React.MouseEvent<HTMLAnchorElement>, platform: SocialPlatformConfig, href: string | null) => {
    if (!href) {
      e.preventDefault();
      toast({
        title: `رابط ${platform.labelAr} غير مضاف بعد`,
        description: "يمكن لمطور النظام إضافة رابط الصفحة أو الرقم من إعدادات النظام (حساب المطور).",
      });
      return;
    }

    const electronApi = (window as any).electronAPI;
    if (electronApi && typeof electronApi.openExternal === "function") {
      e.preventDefault();
      electronApi.openExternal(href);
    }
  };

  return (
    <div className="flex items-center gap-1.5" dir="ltr">
      {visiblePlatforms.map((platform) => {
        const rawUrl = settings ? settings[platform.urlKey] : "";
        const href = normalizeSocialUrl(platform.id, rawUrl);

        return (
          <a
            key={platform.id}
            href={href || "#"}
            target={href ? "_blank" : undefined}
            rel={href ? "noopener noreferrer" : undefined}
            onClick={(e) => handleSocialClick(e, platform, href)}
            title={href ? `فتح ${platform.labelAr}` : `${platform.labelAr} (لم يتم تعيين الرابط)`}
            aria-label={platform.labelAr}
            className={`w-8 h-8 rounded-lg border border-transparent flex items-center justify-center transition-all duration-150 ${platform.textColor} ${platform.hoverBg} hover:scale-105 cursor-pointer`}
          >
            <SocialBrandIcon platform={platform.id} className="w-[18px] h-[18px]" />
          </a>
        );
      })}
    </div>
  );
}
