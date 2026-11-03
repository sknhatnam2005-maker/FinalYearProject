import React from "react";
import { C, BRAND } from "../constants";

export default function Avatar({ label, size = 40, color, src }) {
  if (src) {
    return (
      <img
        src={src}
        alt={label}
        className="rounded-full object-cover shrink-0"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div
      className="flex items-center justify-center rounded-full font-semibold shrink-0"
      style={{
        width: size,
        height: size,
        // C.ink / C.ink2 thành màu sáng ở chế độ tối → dùng navy cố định để chữ sáng vẫn đọc được
        background: !color || color === C.ink || color === C.ink2 ? BRAND.navy : color,
        color: BRAND.cream,
        fontFamily: "'Fraunces', serif",
        fontSize: size * 0.42,
      }}
    >
      {label.charAt(0).toUpperCase()}
    </div>
  );
}
