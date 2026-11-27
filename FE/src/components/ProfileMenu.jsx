import React from "react";
import { User, Settings, LogOut, Sun, Moon, Monitor } from "lucide-react";
import { C } from "../constants";
import { translate, useT, LanguageToggle } from "../i18n";
import { PresenceMenuSection } from "./Presence";

const THEMES = [
  { key: "light", label: translate("Sáng"), icon: Sun },
  { key: "dark", label: translate("Tối"), icon: Moon },
  { key: "system", label: translate("Hệ thống"), icon: Monitor },
];

export default function ProfileMenu({ onClose, onViewProfile, onOpenSettings, onLogout, theme, onThemeChange }) {
  const tr = useT();
  const items = [
    { icon: User, label: translate("Trang cá nhân"), onClick: onViewProfile },
    { icon: Settings, label: translate("Cài đặt"), onClick: onOpenSettings },
    { icon: LogOut, label: translate("Đăng xuất"), onClick: onLogout },
  ];
  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div className="absolute right-0 top-12 w-56 rounded-2xl overflow-hidden z-40 pb-1" style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 8px 24px rgba(28,37,65,0.12)" }}>
        <PresenceMenuSection />
        {items.map((item) => (
          <button key={item.label} onClick={item.onClick} className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:opacity-70 first-of-type:mt-1" style={{ color: C.ink2, fontFamily: "'Inter', sans-serif" }}>
            <item.icon size={16} />
            <span className="text-sm">{tr(item.label)}</span>
          </button>
        ))}
        <div className="px-4 pt-2 pb-2.5 mt-1" style={{ borderTop: `1px solid ${C.line}` }}>
          <div className="text-[10.5px] font-semibold uppercase tracking-wide mb-1.5" style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
            {tr("Giao diện")}
          </div>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl" style={{ background: C.paper }}>
            {THEMES.map((t) => (
              <button
                key={t.key}
                onClick={() => onThemeChange(t.key)}
                className="flex flex-col items-center gap-0.5 py-1.5 rounded-lg text-[11px] font-medium"
                style={{
                  fontFamily: "'Inter', sans-serif",
                  background: theme === t.key ? C.card : "transparent",
                  color: theme === t.key ? C.ink : C.mute,
                  boxShadow: theme === t.key ? "0 1px 3px rgba(0,0,0,0.15)" : "none",
                }}
              >
                <t.icon size={15} /> {tr(t.label)}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between mt-2.5">
            <span className="text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: C.mute, fontFamily: "'IBM Plex Mono', monospace" }}>
              {tr("Ngôn ngữ")}
            </span>
            <LanguageToggle style={{ background: C.paper, color: C.ink2 }} activeStyle={{ background: C.card, color: C.ink, boxShadow: "0 1px 3px rgba(0,0,0,0.15)" }} />
          </div>
        </div>
      </div>
    </>
  );
}
