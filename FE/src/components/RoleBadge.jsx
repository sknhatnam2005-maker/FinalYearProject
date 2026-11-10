import React from "react";
import { alpha } from "../constants";
import { ROLES } from "../roles";
import { useT } from "../i18n";

// Nhãn nhỏ cạnh tên: GV / SV / HS. full = hiện cả chữ ("Giảng viên")
export default function RoleBadge({ role, full = false }) {
  const t = useT();
  const r = ROLES[role];
  if (!r) return null;
  return (
    <span
      title={t(r.label)}
      className="inline-flex items-center text-[10px] font-bold px-1.5 py-[1px] rounded-md shrink-0 align-middle"
      style={{ background: `${alpha(r.color, "1f")}`, color: r.color, fontFamily: "'Inter', sans-serif", letterSpacing: "0.02em" }}
    >
      {full ? t(r.label) : t(r.short)}
    </span>
  );
}
