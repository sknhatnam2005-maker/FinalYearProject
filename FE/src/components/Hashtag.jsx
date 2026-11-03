import React, { createContext, useContext } from "react";
import { C } from "../constants";

// Mở trang hashtag từ bất kỳ bài viết nào (App cung cấp hàm openTag)
const HashtagContext = createContext({ openTag: null });

export function HashtagProvider({ openTag, children }) {
  return <HashtagContext.Provider value={{ openTag }}>{children}</HashtagContext.Provider>;
}

// Khớp với BE/models/Post.js: chữ (có dấu), số, gạch dưới; phải có ít nhất 1 chữ cái
const HASHTAG_RE = /(^|[^\p{L}\p{N}_&])#([\p{L}\p{N}_]{1,50})/gu;

// Đoạn chữ với #hashtag bấm được (nội dung đầy đủ có công thức / code: xem Markup.jsx)
export function HashtagText({ text }) {
  const { openTag } = useContext(HashtagContext);
  if (!text) return null;
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(HASHTAG_RE)) {
    const tag = m[2];
    if (!/\p{L}/u.test(tag)) continue;
    const start = m.index + m[1].length;
    parts.push(text.slice(last, start));
    parts.push(
      <button
        key={start}
        type="button"
        onClick={() => openTag?.(tag)}
        className="font-semibold hover:underline"
        style={{ color: C.green }}
      >
        #{tag}
      </button>
    );
    last = start + tag.length + 1;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}
